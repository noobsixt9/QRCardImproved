/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/admin/admin.audit.integration.test.js
 *
 * The admin audit log against the database in DATABASE_URL (a local one only), through the
 * real app on a free port: what an admin does leaves a line (who, what, the before and
 * after, never a secret); failed confirmations and admin sign-ins leave one too; the log
 * can be read, filtered and exported by admins only, and cannot be changed by anyone; a
 * line that cannot be written never fails the action. Everything it creates is deleted.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  // Lines ARE written in this file (other database suites leave the log alone: admin.audit.js).
  process.env.AUDIT_LOG_IN_TESTS = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const PASSWORD = `Right-${crypto.randomBytes(9).toString('hex')}-A1!`
const WRONG = `Wrong-${crypto.randomBytes(9).toString('hex')}-Z9!`
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('admin audit log: written with every action, read-only, admin-only', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  const bcrypt = require('bcrypt')
  const express = require('express')
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const audit = require('./admin.audit')

  const made = { users: [], targets: [] }
  let server
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  const mine = () => ({ OR: [{ actor_id: { in: made.users } }, { target_id: { in: [...made.users, ...made.targets] } }, { actor_email: { contains: tag } }, { summary: { contains: tag } }] })
  t.after(async () => {
    await sleep(150)
    await prisma.adminAuditLog.deleteMany({ where: mine() })
    await prisma.coupon.deleteMany({ where: { code: { contains: tag.toUpperCase() } } })
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: made.users } }, { username: { contains: tag } }] } })
    const left = await prisma.adminAuditLog.count({ where: mine() })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'audit lines of this run were left behind')
  })

  const hash = await bcrypt.hash(PASSWORD, 4)
  async function makeUser(label, role = 'USER', extra = {}) {
    const username = `au${label}_${tag}`
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role, is_verified: true, password_hash: hash, profile: { create: { full_name: `Audit ${label}`, notification_prefs: QUIET } }, ...extra },
    })
    made.users.push(user.id)
    return { id: user.id, username, email: user.email, token: signToken({ id: user.id, username, role }) }
  }
  const boss = await makeUser('boss', 'ADMIN')
  const other = await makeUser('other', 'ADMIN')
  const alice = await makeUser('alice')
  const bob = await makeUser('bob')
  // Never changed by an admin below, so her session stays good.
  const carol = await makeUser('carol')

  let hop = 0
  async function call(method, path, caller, body, headers = {}) {
    hop += 1
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Forwarded-For': `10.88.${Math.floor(hop / 250)}.${hop % 250}`,
        'User-Agent': `audit-test/${tag}`,
        ...(caller?.token ? { Authorization: `Bearer ${caller.token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers, ip: `10.88.${Math.floor(hop / 250)}.${hop % 250}` }
  }
  /** The lines about one target (or by one actor), oldest first, once the answer's line has landed. */
  async function linesFor(where, atLeast = 1) {
    for (let i = 0; i < 40; i += 1) {
      const rows = await prisma.adminAuditLog.findMany({ where, orderBy: [{ created_at: 'asc' }] })
      if (rows.length >= atLeast) return rows
      await sleep(25)
    }
    return prisma.adminAuditLog.findMany({ where, orderBy: [{ created_at: 'asc' }] })
  }
  // `word` is off for sign-in lines, whose method is honestly called "password".
  const noSecrets = (rows, { word = true } = {}) => {
    const text = JSON.stringify(rows)
    for (const banned of [PASSWORD, WRONG, hash, 'token_version', 'password_hash', '$2b$', ...(word ? ['password'] : [])]) assert.ok(!text.includes(banned), `${banned} is in the audit log`)
  }

  await t.test('deactivating and reactivating an account: one line each with before and after; no change, no line', async () => {
    const off = await call('PATCH', `/api/admin/users/${alice.id}/status`, boss, { is_active: false })
    assert.equal(off.status, 200, off.text)
    assert.equal((await call('PATCH', `/api/admin/users/${alice.id}/status`, boss, { is_active: false })).status, 200)
    assert.equal((await call('PATCH', `/api/admin/users/${alice.id}/status`, boss, { is_active: true })).status, 200)
    await sleep(120)
    const rows = await linesFor({ target_id: alice.id, action: 'USER_STATUS_CHANGED' }, 2)
    assert.equal(rows.length, 2)
    assert.deepEqual(rows.map((row) => [row.detail.before.is_active, row.detail.after.is_active]), [[true, false], [false, true]])
    const [row] = rows
    assert.equal(row.actor_id, boss.id)
    assert.equal(row.actor_email, boss.email)
    assert.equal(row.target_type, 'USER')
    assert.equal(row.ip, off.ip)
    assert.equal(row.user_agent, `audit-test/${tag}`)
    assert.match(row.summary, new RegExp(`${alice.username} deactivated`))
    noSecrets(rows)
  })

  await t.test('changing a role: a wrong password is logged as a failed confirmation (never what was typed); the right one logs the change', async () => {
    const wrong = await call('PATCH', `/api/admin/users/${bob.id}/role`, boss, { role: 'ADMIN', password: WRONG })
    assert.equal(wrong.status, 403)
    assert.equal(wrong.json.code, 'PASSWORD_INCORRECT')
    const failed = await linesFor({ actor_id: boss.id, action: 'STEP_UP_FAILED' })
    assert.equal(failed.length, 1)
    assert.equal(failed[0].target_id, bob.id)
    assert.deepEqual(failed[0].detail, { attempted: 'USER_ROLE_CHANGED', reason: 'PASSWORD_INCORRECT' })
    assert.equal((await prisma.user.findUnique({ where: { id: bob.id } })).role, 'USER')
    assert.equal((await prisma.adminAuditLog.count({ where: { target_id: bob.id, action: 'USER_ROLE_CHANGED' } })), 0)

    const right = await call('PATCH', `/api/admin/users/${bob.id}/role`, boss, { role: 'ADMIN', password: PASSWORD })
    assert.equal(right.status, 200, right.text)
    const changed = await linesFor({ target_id: bob.id, action: 'USER_ROLE_CHANGED' })
    assert.equal(changed.length, 1)
    assert.deepEqual(changed[0].detail.before, { role: 'USER' })
    assert.deepEqual(changed[0].detail.after, { role: 'ADMIN' })
    assert.equal(changed[0].detail.username, bob.username)
    await call('PATCH', `/api/admin/users/${bob.id}/role`, boss, { role: 'USER', password: PASSWORD })
    noSecrets([...failed, ...(await linesFor({ target_id: bob.id }, 3))])
  })

  await t.test('the line commits WITH the change: a refused change (the last admin, yourself) leaves no line', async () => {
    const before = await prisma.adminAuditLog.count({ where: { target_id: boss.id } })
    assert.equal((await call('PATCH', `/api/admin/users/${boss.id}/status`, boss, { is_active: false })).status, 400)
    assert.equal((await call('PATCH', `/api/admin/users/${crypto.randomUUID()}/status`, boss, { is_active: false })).status, 404)
    assert.equal((await call('PATCH', `/api/admin/users/${alice.id}/status`, boss, { is_active: 'no' })).status, 400)
    await sleep(150)
    assert.equal(await prisma.adminAuditLog.count({ where: { target_id: boss.id } }), before)
  })

  await t.test('creating a user: the line names the account and never its password', async () => {
    const username = `aunew_${tag}`
    const res = await call('POST', '/api/admin/users', boss, { email: `${username}@qrcard.test`, username, password: PASSWORD, role: 'USER' })
    assert.equal(res.status, 201, res.text)
    made.users.push(res.json.data.id)
    const rows = await linesFor({ target_id: res.json.data.id, action: 'USER_CREATED' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].detail.after.username, username)
    noSecrets(rows)
  })

  await t.test('a route with no hand-written line still gets one: its action, the record, the sanitized input', async () => {
    const code = `AU${tag.toUpperCase()}`
    const created = await call('POST', '/api/admin/coupons', boss, { code, kind: 'PERCENT', value: 10 })
    assert.equal(created.status, 201, created.text)
    const id = created.json.data.id
    made.targets.push(id)
    assert.equal((await call('PATCH', `/api/admin/coupons/${id}`, boss, { is_active: false })).status, 200)
    assert.equal((await call('DELETE', `/api/admin/coupons/${id}`, boss)).status, 200)
    const rows = await linesFor({ target_id: id }, 3)
    assert.deepEqual(rows.map((row) => row.action), ['COUPON_CREATED', 'COUPON_UPDATED', 'COUPON_DELETED'])
    assert.equal(rows[0].target_type, 'COUPON')
    assert.equal(rows[0].detail.input.code, code)
    assert.deepEqual(rows[1].detail.input, { is_active: false })
    // A refused request (bad body, missing record) leaves nothing.
    assert.equal((await call('POST', '/api/admin/coupons', boss, { code: 'x' })).status, 400)
    assert.equal((await call('DELETE', `/api/admin/coupons/${id}`, boss)).status, 404)
    await sleep(150)
    assert.equal((await prisma.adminAuditLog.count({ where: { target_id: id } })), 3)
  })

  await t.test('an export is logged with its filter and row count, never its rows', async () => {
    const res = await call('GET', `/api/admin/users/export.csv?q=${alice.username}`, boss)
    assert.equal(res.status, 200)
    assert.ok(res.text.includes(alice.email))
    const rows = await linesFor({ actor_id: boss.id, action: 'USERS_EXPORTED' })
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0].detail.filter, { q: alice.username })
    assert.equal(rows[0].detail.rows, Number(res.headers.get('x-export-rows')))
    assert.ok(!JSON.stringify(rows[0]).includes(alice.email), 'exported data was copied into the log')
    // Reading a page of users is not an export and is not logged.
    await call('GET', '/api/admin/users?limit=5', boss)
    await call('GET', `/api/admin/users/${alice.id}`, boss)
    await sleep(150)
    assert.equal(await prisma.adminAuditLog.count({ where: { actor_id: boss.id, target_id: alice.id, action: { notIn: ['USER_STATUS_CHANGED'] } } }), 0)
  })

  await t.test('admin sign-ins: success and failure are logged, an ordinary account\'s are not, and no password is kept', async () => {
    const good = await call('POST', '/api/auth/login', null, { email: other.email, password: PASSWORD })
    assert.equal(good.status, 200, good.text)
    const bad = await call('POST', '/api/auth/login', null, { email: other.username, password: WRONG })
    assert.equal(bad.status, 401)
    // An ordinary account: nothing, right or wrong.
    assert.equal((await call('POST', '/api/auth/login', null, { email: alice.email, password: PASSWORD })).status, 200)
    assert.equal((await call('POST', '/api/auth/login', null, { email: alice.email, password: WRONG })).status, 401)
    // A password typed into the address box of an unknown account is not written down.
    assert.equal((await call('POST', '/api/auth/login', null, { email: `nobody${tag}`, password: WRONG })).status, 401)

    const rows = await linesFor({ target_id: other.id, action: { in: ['ADMIN_SIGN_IN', 'ADMIN_SIGN_IN_FAILED'] } }, 2)
    assert.deepEqual(rows.map((row) => row.action).sort(), ['ADMIN_SIGN_IN', 'ADMIN_SIGN_IN_FAILED'])
    const ok = rows.find((row) => row.action === 'ADMIN_SIGN_IN')
    const failed = rows.find((row) => row.action === 'ADMIN_SIGN_IN_FAILED')
    assert.equal(ok.actor_id, other.id)
    assert.equal(ok.ip, good.ip)
    assert.equal(failed.actor_id, null)
    assert.equal(failed.actor_email, other.email)
    assert.equal(failed.detail.account, 'admin')
    await sleep(150)
    assert.equal(await prisma.adminAuditLog.count({ where: { OR: [{ target_id: alice.id, action: { startsWith: 'ADMIN_SIGN_IN' } }, { summary: { contains: `nobody${tag}` } }, { actor_email: { contains: `nobody${tag}` } }] } }), 0)
    noSecrets(rows, { word: false })
    // The sign-in answer itself is unchanged by any of this.
    assert.deepEqual(Object.keys(bad.json).sort(), ['message', 'success'])
  })

  await t.test('a line that cannot be written never fails the admin action', async () => {
    const real = prisma.adminAuditLog.create
    const quiet = console.error
    const logged = []
    prisma.adminAuditLog.create = async () => { throw new Error('audit table is on fire') }
    console.error = (...args) => logged.push(args.join(' '))
    try {
      const code = `AV${tag.toUpperCase()}`
      const res = await call('POST', '/api/admin/coupons', boss, { code, kind: 'PERCENT', value: 5 })
      assert.equal(res.status, 201, res.text)
      made.targets.push(res.json.data.id)
      await sleep(150)
    } finally {
      prisma.adminAuditLog.create = real
      console.error = quiet
    }
    assert.ok(logged.some((line) => line.includes('[audit]') && line.includes('COUPON_CREATED') && line.includes('on fire')), 'the failure was not written to the server log')
  })

  await t.test('a state-changing admin request on a route nobody listed is still logged', async () => {
    const mini = express()
    mini.use(express.json())
    mini.use('/api/admin', (req, _res, next) => { req.user = { id: boss.id }; next() }, audit.auditAdminRequests)
    mini.post('/api/admin/brand-new/:id/explode', (_req, res) => res.json({ success: true }))
    mini.get('/api/admin/brand-new', (_req, res) => res.json({ success: true }))
    const srv = await new Promise((resolve) => { const s = mini.listen(0, '127.0.0.1', () => resolve(s)) })
    try {
      const url = `http://127.0.0.1:${srv.address().port}/api/admin/brand-new`
      await fetch(`${url}/x-${tag}/explode`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ why: 'test', password: WRONG }) })
      await fetch(url)
    } finally { await new Promise((resolve) => srv.close(resolve)) }
    const rows = await linesFor({ actor_id: boss.id, action: 'ADMIN_ACTION_UNLISTED' })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].detail.route, `POST /api/admin/brand-new/x-${tag}/explode`)
    assert.deepEqual(rows[0].detail.input, { why: 'test' })
  })

  await t.test('the Audit Log page: filtered and paged by the database, detail on its own, strict queries', async () => {
    const all = await call('GET', `/api/admin/audit-log?actor=${boss.id}&limit=3`, boss)
    assert.equal(all.status, 200, all.text)
    assert.equal(all.json.data.length, 3)
    assert.ok(all.json.meta.total >= 8)
    assert.ok(all.json.data.every((row) => row.actor_id === boss.id && !('detail' in row)))
    // Newest first, and the second page continues where the first stopped.
    const page2 = await call('GET', `/api/admin/audit-log?actor=${boss.id}&limit=3&page=2`, boss)
    const times = [...all.json.data, ...page2.json.data].map((row) => new Date(row.at).getTime())
    assert.deepEqual(times, [...times].sort((a, b) => b - a))
    assert.equal(new Set([...all.json.data, ...page2.json.data].map((row) => row.id)).size, 6)

    const byAction = await call('GET', `/api/admin/audit-log?action=user_role_changed&target_id=${bob.id}`, boss)
    assert.equal(byAction.json.meta.total, 2)
    const byText = await call('GET', `/api/admin/audit-log?q=${encodeURIComponent(`${alice.username} deactivated`)}`, boss)
    assert.equal(byText.json.meta.total, 1)
    const byMail = await call('GET', `/api/admin/audit-log?actor=${encodeURIComponent(`auboss_${tag}@`)}&target_type=coupon`, boss)
    assert.ok(byMail.json.meta.total >= 3)
    const today = new Date(Date.now() + (5 * 60 + 45) * 60000).toISOString().slice(0, 10)
    assert.ok((await call('GET', `/api/admin/audit-log?actor=${boss.id}&from=${today}&to=${today}`, boss)).json.meta.total >= 8)
    assert.equal((await call('GET', `/api/admin/audit-log?actor=${boss.id}&to=2020-01-01`, boss)).json.meta.total, 0)

    const one = await call('GET', `/api/admin/audit-log/${byAction.json.data[0].id}`, boss)
    assert.equal(one.status, 200)
    assert.ok(one.json.data.detail.before && one.json.data.detail.after)
    assert.equal((await call('GET', `/api/admin/audit-log/${crypto.randomUUID()}`, boss)).status, 404)
    assert.equal((await call('GET', '/api/admin/audit-log/not-an-id', boss)).status, 400)

    for (const query of ['limit=1000', 'page=0', 'sort=ip', 'action=a;b', 'from=yesterday', 'from=2026-05-02&to=2026-05-01', `q=${'x'.repeat(101)}`, "actor[]=a&actor[]=b"]) {
      assert.equal((await call('GET', `/api/admin/audit-log?${query}`, boss)).status, 400, query)
    }
    // A filter is a value, never a piece of a query.
    const injected = await call('GET', `/api/admin/audit-log?q=${encodeURIComponent("' OR 1=1 --")}`, boss)
    assert.equal(injected.status, 200)
    assert.equal(injected.json.meta.total, 0)

    const facets = await call('GET', '/api/admin/audit-log/facets', boss)
    assert.ok(facets.json.data.actions.includes('USER_ROLE_CHANGED') && facets.json.data.actions.includes('ADMIN_SIGN_IN'))
    assert.ok(facets.json.data.target_types.includes('ORDER'))
    assert.ok(facets.json.data.actors.some((actor) => actor.id === boss.id && actor.email === boss.email))
  })

  await t.test('the log\'s own CSV export: safe cells, a fixed file name, and the export is itself logged', async () => {
    // A line whose text a spreadsheet would run.
    await audit.recordAdminAction({ user: { id: boss.id, email: boss.email }, headers: { 'user-agent': '=HYPERLINK("http://evil","x")' }, ip: '10.0.0.1' }, { action: 'USER_CREATED', targetType: 'USER', targetId: `@${tag}`, summary: `=1+1 ${tag}`, detail: { note: '+cmd' } })
    const res = await call('GET', `/api/admin/audit-log/export.csv?actor=${boss.id}`, boss)
    assert.equal(res.status, 200)
    assert.match(res.headers.get('content-type'), /^text\/csv/)
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="qrcard-audit-log-\d{4}-\d{2}-\d{2}\.csv"$/)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.match(res.headers.get('cache-control'), /no-store/)
    const body = res.text.replace(/^﻿/, '')
    const rows = body.trim().split('\r\n')
    assert.equal(rows[0], 'Time (Nepal),Admin,Admin ID,Action,Target Type,Target ID,Summary,IP Address,Browser,Detail')
    assert.equal(rows.length - 1, Number(res.headers.get('x-export-rows')))
    const risky = rows.find((line) => line.includes(`1+1 ${tag}`))
    assert.ok(risky.includes(`,'@${tag},'=1+1 ${tag},`), risky)
    assert.ok(risky.includes(`"'=HYPERLINK(""http://evil"",""x"")"`), risky)
    // No cell of any row starts a formula.
    for (const line of rows.slice(1)) assert.ok(!/(^|,)"?[=+\-@]/.test(line), line)

    const logged = await linesFor({ actor_id: boss.id, action: 'AUDIT_LOG_EXPORTED' })
    assert.equal(logged.length, 1)
    assert.deepEqual(logged[0].detail.filter, { actor: boss.id })
    assert.equal(logged[0].detail.rows, rows.length - 1)
    assert.equal((await call('GET', '/api/admin/audit-log/export.csv?page=2', boss)).status, 400)
  })

  await t.test('READ ONLY and ADMIN ONLY: nobody can change or remove a line, and only an active admin can read one', async () => {
    const [line] = await prisma.adminAuditLog.findMany({ where: { actor_id: boss.id }, take: 1 })
    const before = await prisma.adminAuditLog.count({ where: mine() })
    for (const method of ['PUT', 'PATCH', 'DELETE', 'POST']) {
      for (const path of [`/api/admin/audit-log/${line.id}`, '/api/admin/audit-log']) {
        const res = await call(method, path, boss, { summary: 'nothing happened', action: 'X' })
        assert.equal(res.status, 404, `${method} ${path}`)
      }
    }
    await sleep(150)
    const after = await prisma.adminAuditLog.findUnique({ where: { id: line.id } })
    assert.deepEqual(after, line)
    // Those attempts are themselves on record (as unlisted actions would be) or left no trace; none removed anything.
    assert.ok(await prisma.adminAuditLog.count({ where: mine() }) >= before)

    for (const path of ['/api/admin/audit-log', '/api/admin/audit-log/facets', '/api/admin/audit-log/export.csv', `/api/admin/audit-log/${line.id}`]) {
      assert.equal((await call('GET', path, null)).status, 401, path)
      assert.equal((await call('GET', path, { token: 'not.a.token' })).status, 401, path)
      assert.equal((await call('GET', path, carol)).status, 403, path)
      // A token that says ADMIN for an account that is not one.
      assert.equal((await call('GET', path, { token: signToken({ id: carol.id, username: carol.username, role: 'ADMIN' }) })).status, 401, path)
    }
    // Nothing in the whole log of this run holds a secret.
    noSecrets(await prisma.adminAuditLog.findMany({ where: { ...mine(), action: { notIn: ['ADMIN_SIGN_IN', 'ADMIN_SIGN_IN_FAILED'] } } }))
    noSecrets(await prisma.adminAuditLog.findMany({ where: mine() }), { word: false })
  })
})
