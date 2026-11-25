/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/teams/team.verify.integration.test.js
 *
 * The public ID check end to end, against the real app and a local database: what the public
 * answer holds, that everything with nothing to show answers identically, that codes are
 * unique also when made at once, the rate limit, and who may do what (owner / member /
 * stranger / signed out). Everything created is deleted at the end.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(3).toString('hex')
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('the public ID check', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const rules = require('./team.verify.rules')
  const service = require('./team.verify.service')

  const made = []
  let server
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
  })
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label, profile = {}) {
    const username = `iv${label}_${tag}`
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role: 'USER', is_active: true, is_verified: true, profile: { create: { full_name: `Person ${label}`, phone: '9800000009', avatar_url: `https://cdn.example/${label}.jpg`, notification_prefs: QUIET, ...profile } } },
    })
    made.push(user.id)
    return { id: user.id, username, email: user.email, token: signToken({ id: user.id, username, role: 'USER', token_version: user.token_version }) }
  }

  let clients = 0
  async function call(method, path, { token, body, ip } = {}) {
    clients += 1
    const headers = { 'user-agent': BROWSER, 'x-forwarded-for': ip || `10.79.${(clients >> 8) & 255}.${clients & 255}`, 'content-type': 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`
    const res = await fetch(base + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }
  const check = (code, extra) => call('GET', `/api/teams/verify/${encodeURIComponent(code)}`, extra)

  const O = await makeUser('o', { company: `Himal Finance ${tag}` })
  const M = await makeUser('m')
  const D = await makeUser('d')
  const S = await makeUser('s')

  // The owner makes the team through the API, as a school, then it is changed to a business.
  const created = await call('POST', '/api/teams', { token: O.token, body: { name: `Himal Finance ${tag}`, kind: 'SCHOOL' } })
  assert.equal(created.status, 201, created.text)
  assert.deepEqual([created.json.data.kind, created.json.data.public_verify], ['SCHOOL', false])
  const teamId = created.json.data.id
  const row = (user, extra = {}) => ({ team_id: teamId, user_id: user.id, name: `Person ${user.username.slice(2, 3)}`, email: user.email, job_title: 'Collector', status: 'ACTIVE', joined_at: new Date(), ...extra })
  const m = await prisma.teamMember.create({ data: row(M, { member_no: 'HF-0042' }) })
  const d = await prisma.teamMember.create({ data: row(D, { status: 'DEACTIVATED' }) })
  const invited = await prisma.teamMember.create({ data: { team_id: teamId, name: 'Not Yet', email: `inv_${tag}@qrcard.test`, status: 'INVITED', card_slug: `ivinv_${tag}` } })
  const verifyPath = `/api/teams/${teamId}/verify`
  const codeOf = async (id) => (await prisma.teamMember.findUnique({ where: { id } })).verify_code

  let nothing

  await t.test('switched off: no member has a code and nothing answers', async () => {
    assert.equal(await codeOf(m.id), null)
    nothing = await check('ABCDE12345')
    assert.deepEqual([nothing.status, nothing.json], [404, rules.NOT_FOUND.body])
    assert.equal(nothing.headers.get('cache-control'), 'no-store')
    // A member whose team has the check off has no line on their card.
    assert.equal((await call('GET', `/api/profile/public/${M.username}`)).json.data.staff_check, undefined)
  })

  await t.test('only the owner switches it on; every joined member then has a code of their own', async () => {
    for (const actor of [M, D, S]) {
      assert.equal((await call('GET', verifyPath, { token: actor.token })).status, 404)
      assert.equal((await call('PATCH', verifyPath, { token: actor.token, body: { public_verify: true } })).status, 404)
    }
    assert.equal((await call('PATCH', verifyPath, { body: { public_verify: true } })).status, 401)
    assert.equal((await prisma.team.findUnique({ where: { id: teamId } })).public_verify, false)

    const on = await call('PATCH', verifyPath, { token: O.token, body: { public_verify: true, kind: 'BUSINESS' } })
    assert.equal(on.status, 200, on.text)
    assert.deepEqual([on.json.data.public_verify, on.json.data.kind, on.json.data.show_member_no, on.json.data.hide_former], [true, 'BUSINESS', false, false])
    const codes = on.json.data.members.map((member) => member.code)
    // The owner, the member and the switched-off member; not the person who has not joined.
    assert.deepEqual(on.json.data.members.map((member) => Boolean(member.code)), [true, true, true, false])
    assert.equal(new Set(codes.filter(Boolean)).size, 3)
    for (const code of codes.filter(Boolean)) assert.match(code, rules.CODE_PATTERN)
    assert.equal(await codeOf(invited.id), null)
    // Strict: nothing but the four known fields.
    for (const body of [{ owner_id: S.id }, { plan: 'ENTERPRISE' }, { kind: 'CASINO' }, { public_verify: 'yes' }]) {
      assert.equal((await call('PATCH', verifyPath, { token: O.token, body })).status, 400, JSON.stringify(body))
    }
  })

  await t.test('the answer: the exact key list, and nothing private', async () => {
    const code = await codeOf(m.id)
    const res = await check(`${code.slice(0, 5).toLowerCase()}-${code.slice(5)}`)
    assert.equal(res.status, 200, res.text)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.match(res.headers.get('x-robots-tag'), /noindex/)
    assert.deepEqual(Object.keys(res.json.data).sort(), [...rules.PUBLIC_KEYS, 'checked_at'].sort())
    assert.deepEqual(Object.keys(res.json.data.company).sort(), [...rules.COMPANY_KEYS].sort())
    const { checked_at: _at, ...data } = res.json.data
    assert.deepEqual(data, {
      kind: 'BUSINESS', status: 'ACTIVE', name: 'Person m', job_title: 'Collector', photo_url: 'https://cdn.example/m.jpg',
      member_no: null, valid_until: null, company: { name: `Himal Finance ${tag}`, logo_url: null, verified: false },
    })
    for (const secret of [M.email, M.username, M.id, m.id, teamId, '9800000009', 'HF-0042', O.username, O.email]) assert.equal(res.text.includes(secret), false, secret)
  })

  await t.test('the member\'s card links to the check; the staff number shows only when the owner says so', async () => {
    const code = await codeOf(m.id)
    assert.deepEqual((await call('GET', `/api/profile/public/${M.username}`)).json.data.staff_check, { company: `Himal Finance ${tag}`, code, kind: 'BUSINESS' })
    assert.equal((await call('PATCH', verifyPath, { token: O.token, body: { show_member_no: true } })).status, 200)
    assert.equal((await check(code)).json.data.member_no, 'HF-0042')
    // Saving the team's card settings keeps the ID check's choices.
    assert.equal((await call('PATCH', `/api/teams/${teamId}`, { token: O.token, body: { template_config: { disclaimer: 'Small print', verifyShowNumber: false } } })).status, 200)
    assert.equal((await check(code)).json.data.member_no, 'HF-0042')
    assert.equal((await call('PATCH', verifyPath, { token: O.token, body: { show_member_no: false } })).status, 200)
    assert.equal((await check(code)).json.data.member_no, null)
    assert.equal((await prisma.team.findUnique({ where: { id: teamId } })).template_config.disclaimer, 'Small print')
  })

  await t.test('staff number and last valid day: validated, and EXPIRED after the day', async () => {
    const path = `${verifyPath}/members/${m.id}`
    for (const body of [{ member_no: '=HYPERLINK("x")' }, { member_no: '+977' }, { member_no: 'x'.repeat(41) }, { valid_until: '2026-02-30' }, { valid_until: 'soon' }, { status: 'ACTIVE' }, { verify_code: 'AAAAAAAAAA' }, { role: 'OWNER' }]) {
      assert.equal((await call('PATCH', path, { token: O.token, body })).status, 400, JSON.stringify(body))
    }
    for (const actor of [M, S]) assert.equal((await call('PATCH', path, { token: actor.token, body: { member_no: 'X1' } })).status, 404)
    const code = await codeOf(m.id)
    assert.equal((await call('PATCH', path, { token: O.token, body: { valid_until: '2020-01-01' } })).status, 200)
    const expired = (await check(code)).json.data
    assert.deepEqual([expired.status, expired.valid_until], ['EXPIRED', '2020-01-01'])
    assert.equal((await call('GET', `/api/profile/public/${M.username}`)).json.data.staff_check, undefined, 'an expired ID has no line on the card')

    const all = await call('POST', `${verifyPath}/validity`, { token: O.token, body: { valid_until: '2031-04-13' } })
    assert.equal(all.status, 200, all.text)
    assert.equal(all.json.data.changed, 4)
    assert.deepEqual((await check(code)).json.data.valid_until, '2031-04-13')
    assert.equal((await call('POST', `${verifyPath}/validity`, { token: S.token, body: { valid_until: null } })).status, 404)
    assert.equal((await call('POST', `${verifyPath}/validity`, { token: O.token, body: {} })).status, 400)
  })

  await t.test('a member who was switched off: "no longer with", or hidden entirely if the owner prefers', async () => {
    const code = await codeOf(d.id)
    const former = await check(code)
    assert.equal(former.status, 200)
    const { checked_at: _at, ...data } = former.json.data
    assert.deepEqual(data, { kind: 'BUSINESS', status: 'FORMER', name: 'Person d', job_title: null, photo_url: null, member_no: null, valid_until: null, company: { name: `Himal Finance ${tag}`, logo_url: null, verified: false } })
    assert.equal((await call('PATCH', verifyPath, { token: O.token, body: { hide_former: true } })).status, 200)
    const hidden = await check(code)
    assert.deepEqual([hidden.status, hidden.json], [nothing.status, nothing.json])
  })

  await t.test('UNIFORM: unknown, malformed, not joined, hidden and switched-off-team codes answer identically, and nothing sent is repeated', async () => {
    await prisma.teamMember.update({ where: { id: invited.id }, data: { verify_code: 'ZZZZZ00001' } })
    const probes = [
      'ZZZZZ99999', // well formed, nobody's
      'ZZZZZ00001', // someone who was invited and never joined
      await codeOf(d.id), // a former member the owner hides
      'short', 'ABCDE1234U', 'x'.repeat(200), '<script>alert(1)</script>', '%00', "' OR '1'='1", '..%2F..%2Fetc', 'ＡＢＣＤＥ１２３４５',
    ]
    for (const probe of probes) {
      const res = await check(probe)
      assert.deepEqual([res.status, res.json], [nothing.status, nothing.json], probe)
      assert.equal(res.headers.get('cache-control'), 'no-store')
      assert.equal(res.headers.get('content-type'), nothing.headers.get('content-type'))
      if (probe.length > 4) assert.equal(res.text.includes(probe), false, 'the input is never echoed')
    }
    await prisma.teamMember.update({ where: { id: invited.id }, data: { verify_code: null } })
  })

  await t.test('a member sees their own ID, code and QR; never anyone else\'s', async () => {
    const mine = await call('GET', '/api/teams/membership/id', { token: M.token })
    assert.equal(mine.status, 200, mine.text)
    assert.deepEqual([mine.json.data.name, mine.json.data.code, mine.json.data.member_no, mine.json.data.status, mine.json.data.enabled], ['Person m', await codeOf(m.id), 'HF-0042', 'ACTIVE', true])
    assert.ok(mine.json.data.url.endsWith(`/verify-id/${await codeOf(m.id)}`))
    assert.match(mine.json.data.qr_data_url, /^data:image\/png;base64,/)
    assert.equal(mine.text.includes(await codeOf(d.id)), false)
    assert.equal((await call('GET', '/api/teams/membership/id', { token: S.token })).json.data, null)
    assert.equal((await call('GET', '/api/teams/membership/id')).status, 401)
    // The owner reads one member's ID; a member cannot read a colleague's.
    assert.equal((await call('GET', `${verifyPath}/members/${d.id}/card`, { token: O.token })).json.data.status, 'FORMER')
    assert.equal((await call('GET', `${verifyPath}/members/${d.id}/card`, { token: M.token })).status, 404)
    // A member of another team's id under this team's address is not found.
    const other = await prisma.team.create({ data: { name: `Other ${tag}`, slug: `other-${tag}`, owner_id: S.id } })
    const foreign = await prisma.teamMember.create({ data: { team_id: other.id, user_id: S.id, name: 'Owner s', email: S.email, role: 'OWNER', status: 'ACTIVE' } })
    for (const [method, path, body] of [['PATCH', `${verifyPath}/members/${foreign.id}`, { member_no: 'X1' }], ['POST', `${verifyPath}/members/${foreign.id}/regenerate`], ['GET', `${verifyPath}/members/${foreign.id}/card`]]) {
      assert.equal((await call(method, path, { token: O.token, body })).status, 404, `${method} ${path}`)
    }
    assert.deepEqual([(await prisma.teamMember.findUnique({ where: { id: foreign.id } })).member_no, await codeOf(foreign.id)], [null, null])
    await prisma.team.delete({ where: { id: other.id } })
  })

  await t.test('a new code replaces the old one, which stops working at once', async () => {
    const before = await codeOf(m.id)
    for (const actor of [M, S]) assert.equal((await call('POST', `${verifyPath}/members/${m.id}/regenerate`, { token: actor.token })).status, 404)
    assert.equal(await codeOf(m.id), before)
    const res = await call('POST', `${verifyPath}/members/${m.id}/regenerate`, { token: O.token })
    assert.equal(res.status, 200, res.text)
    const after = await codeOf(m.id)
    assert.notEqual(after, before)
    assert.equal(res.json.data.code, after)
    const old = await check(before)
    assert.deepEqual([old.status, old.json], [nothing.status, nothing.json])
    assert.equal((await check(after)).status, 200)
    assert.equal((await call('POST', `${verifyPath}/members/${invited.id}/regenerate`, { token: O.token })).status, 400)
  })

  await t.test('RACE: codes made at once are never shared, and one member never gets two', async () => {
    const people = await Promise.all(Array.from({ length: 8 }, (_, n) => prisma.teamMember.create({ data: { team_id: teamId, name: `Race ${n}`, email: `race${n}_${tag}@qrcard.test`, status: 'ACTIVE', joined_at: new Date() } })))
    // Every first draw is the same code: only one member may keep it.
    const real = rules.generateCode
    const fixed = real()
    const drawn = new Map()
    rules.generateCode = () => { const n = (drawn.get('n') || 0) + 1; drawn.set('n', n); return n <= people.length ? fixed : real() }
    try {
      const codes = await Promise.all(people.map((person) => service.assignCode(person.id)))
      assert.equal(new Set(codes).size, people.length, JSON.stringify(codes))
      assert.equal(codes.filter((code) => code === fixed).length, 1)
    } finally {
      rules.generateCode = real
    }
    assert.equal(await prisma.teamMember.count({ where: { verify_code: fixed } }), 1)
    // The same member asked for many times at once keeps one code.
    const fresh = await prisma.teamMember.create({ data: { team_id: teamId, name: 'Once', email: `once_${tag}@qrcard.test`, status: 'ACTIVE', joined_at: new Date() } })
    const same = await Promise.all(Array.from({ length: 6 }, () => service.assignCode(fresh.id)))
    assert.equal(new Set(same).size, 1)
    assert.equal(await codeOf(fresh.id), same[0])
  })

  await t.test('bulk import carries a number and a last valid day; a formula is refused', async () => {
    const good = await call('POST', `/api/teams/${teamId}/members/bulk`, { token: O.token, body: { members: [{ name: 'Student One', email: `st1_${tag}@qrcard.test`, job_title: 'BCA 6th', member_no: '2081/BCA/17', valid_until: '2027-04-13' }] } })
    assert.equal(good.status, 201, good.text)
    const stored = await prisma.teamMember.findFirst({ where: { team_id: teamId, email: `st1_${tag}@qrcard.test` } })
    assert.deepEqual([stored.member_no, rules.dayOf(stored.valid_until), stored.status, stored.verify_code], ['2081/BCA/17', '2027-04-13', 'INVITED', null])
    const bad = await call('POST', `/api/teams/${teamId}/members/bulk`, { token: O.token, body: { members: [{ name: 'Bad', email: `st2_${tag}@qrcard.test`, member_no: '=cmd|calc' }] } })
    assert.equal(bad.status, 400)
  })

  await t.test('RATE LIMIT: one address gets 30 lookups in 10 minutes, hits and misses alike', async () => {
    const ip = '10.99.99.99'
    const code = await codeOf(m.id)
    const statuses = []
    for (let n = 0; n < 32; n += 1) statuses.push((await check(n % 2 ? code : 'ZZZZZ99998', { ip })).status)
    assert.deepEqual(statuses.slice(0, 30).filter((s) => s === 429), [])
    assert.deepEqual(statuses.slice(30), [429, 429])
    // Another address is not held back by it.
    assert.equal((await check(code)).status, 200)
  })

  await t.test('switched off again: every code stops answering, and the card loses its line', async () => {
    const code = await codeOf(m.id)
    assert.equal((await call('PATCH', verifyPath, { token: O.token, body: { public_verify: false } })).status, 200)
    const off = await check(code)
    assert.deepEqual([off.status, off.json], [nothing.status, nothing.json])
    assert.equal((await call('GET', `/api/profile/public/${M.username}`)).json.data.staff_check, undefined)
    assert.equal((await call('GET', '/api/teams/membership/id', { token: M.token })).json.data.code, null)
  })
})
