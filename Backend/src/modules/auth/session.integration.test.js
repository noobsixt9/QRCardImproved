/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/auth/session.integration.test.js
 *
 * Sessions from end to end, through the real app on a free port and the database in
 * DATABASE_URL (a local one only): what signs in, and everything that must end a session.
 * Accounts are throwaway and deleted at the end; no email is sent, no outside service called.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Each request names its own client address, so the per-address limiters stay out of the way.
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  process.env.LEGACY_TOKENS_UNTIL = ''
  process.env.JWT_EXPIRES_IN = '7d'
  process.env.ADMIN_JWT_EXPIRES_IN = '12h'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const hex = (bytes) => crypto.randomBytes(bytes).toString('hex')

test('sessions: issue, carry, expire and revoke', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const bcrypt = require('bcrypt')
  const jwt = require('jsonwebtoken')
  const { hashOtp, hashResetToken } = require('./auth.service')

  const made = []
  let server
  let clients = 0

  t.after(async () => {
    await prisma.oTP.deleteMany({ where: { email: { endsWith: `_${tag}@qrcard.test` } } })
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    const left = await prisma.user.count({ where: { email: { endsWith: `_${tag}@qrcard.test` } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway accounts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(token, method, path, body) {
    clients += 1
    const headers = { 'x-forwarded-for': `10.9.${(clients >> 8) & 255}.${clients & 255}`, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1' }
    if (token) headers.authorization = `Bearer ${token}`
    let payload
    if (method !== 'GET') {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body ?? {})
    }
    const res = await fetch(base + path, { method, headers, body: payload })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, headers: res.headers }
  }

  async function makeAccount(label, { role = 'USER' } = {}) {
    const username = `ss${label}_${tag}`.slice(0, 20)
    const password = `pw-${hex(9)}`
    const user = await prisma.user.create({
      data: {
        email: `${username}_${tag}@qrcard.test`, username, role, is_verified: true,
        password_hash: await bcrypt.hash(password, 4),
        profile: { create: { full_name: `Session ${label}` } },
      },
    })
    made.push(user.id)
    return { id: user.id, username, email: user.email, password }
  }

  async function signIn(account, password = account.password) {
    const res = await call(null, 'POST', '/api/auth/login', { email: account.email, password })
    assert.equal(res.status, 200, `sign-in as ${account.username}: ${res.status} ${res.json?.message}`)
    return res.json.data.token
  }

  const works = async (token, path = '/api/auth/me') => (await call(token, 'GET', path)).status
  const ended = async (token, code, path = '/api/auth/me') => {
    const res = await call(token, 'GET', path)
    assert.equal(res.status, 401, `${path}: ${res.status} ${res.json?.message}`)
    if (code) assert.equal(res.json.code, code)
    assert.equal(res.json.message, 'Your session has ended. Please sign in again.')
  }
  const version = async (id) => (await prisma.user.findUnique({ where: { id }, select: { token_version: true } })).token_version

  await t.test('signing in gives a new token each time, and it works', async () => {
    const account = await makeAccount('in')
    const first = await signIn(account)
    const second = await signIn(account)
    assert.notEqual(first, second)
    assert.equal(await works(first), 200)
    assert.equal(await works(second), 200)
    assert.equal(await works(first, '/api/contacts'), 200)

    const claims = jwt.decode(first)
    assert.equal(claims.sub, account.id)
    assert.equal(claims.ver, 0)
    assert.equal(claims.role, 'USER')
    assert.notEqual(claims.jti, jwt.decode(second).jti)
    // The answer that carries a token says nothing private beyond it, and is never stored.
    const res = await call(null, 'POST', '/api/auth/login', { email: account.email, password: account.password })
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Object.keys(res.json.data.user).sort(), ['email', 'id', 'needs_plan_choice', 'role', 'username'])
    // A wrong password is also not stored anywhere, and gives no token.
    const wrong = await call(null, 'POST', '/api/auth/login', { email: account.email, password: 'not-the-password' })
    assert.equal(wrong.status, 401)
    assert.equal(wrong.json.data, undefined)
    assert.equal(wrong.headers.get('cache-control'), 'no-store')
  })

  await t.test('an admin session is shorter than a user session', async () => {
    const person = await makeAccount('usr')
    const staff = await makeAccount('adm', { role: 'ADMIN' })
    const userClaims = jwt.decode(await signIn(person))
    const adminClaims = jwt.decode(await signIn(staff))
    assert.equal(userClaims.exp - userClaims.iat, 7 * 86400)
    assert.equal(adminClaims.exp - adminClaims.iat, 12 * 3600)
    assert.ok(adminClaims.exp - adminClaims.iat < userClaims.exp - userClaims.iat)
    assert.equal(adminClaims.role, 'ADMIN')
  })

  await t.test('authenticated answers are never stored, with a good token or a bad one', async () => {
    const account = await makeAccount('cc')
    const token = await signIn(account)
    for (const path of ['/api/auth/me', '/api/contacts', '/api/links', '/api/orders', '/api/teams', '/api/notifications']) {
      const res = await call(token, 'GET', path)
      assert.equal(res.status, 200, path)
      assert.match(res.headers.get('cache-control') || '', /no-store/, path)
    }
    for (const bad of ['not.a.token', null]) {
      const res = await call(bad, 'GET', '/api/contacts')
      assert.equal(res.status, 401)
      assert.match(res.headers.get('cache-control') || '', /no-store/)
    }
    // Helmet's transport headers are on API answers too.
    const res = await call(token, 'GET', '/api/auth/me')
    assert.match(res.headers.get('strict-transport-security') || '', /max-age=\d+/)
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('set-cookie'), null)
  })

  await t.test('changing the password ends every other session and keeps this device signed in', async () => {
    const account = await makeAccount('cp')
    const phone = await signIn(account)
    const laptop = await signIn(account)
    const newPassword = `new-${hex(9)}`

    // The wrong current password changes nothing and ends nothing.
    const wrong = await call(laptop, 'POST', '/api/auth/change-password', { current_password: 'nope-nope-nope', new_password: newPassword })
    assert.equal(wrong.status, 400)
    assert.equal(await version(account.id), 0)
    assert.equal(await works(phone), 200)

    const before = Date.now()
    const res = await call(laptop, 'POST', '/api/auth/change-password', { current_password: account.password, new_password: newPassword })
    assert.equal(res.status, 200, res.json?.message)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(res.json.data.other_sessions_ended, true)
    const fresh = res.json.data.token
    assert.ok(fresh && fresh !== laptop)
    assert.equal(jwt.decode(fresh).ver, 1)
    assert.equal(await version(account.id), 1)

    await ended(phone, 'SESSION_REVOKED')
    await ended(laptop, 'SESSION_REVOKED')
    await ended(phone, 'SESSION_REVOKED', '/api/contacts')
    assert.equal(await works(fresh), 200)
    assert.equal(await works(fresh, '/api/contacts'), 200)

    // The date is recorded and shown to the owner; the old password no longer signs in.
    const me = await call(fresh, 'GET', '/api/auth/me')
    assert.equal(me.json.data.has_password, true)
    assert.ok(Date.parse(me.json.data.password_changed_at) >= before - 1000)
    assert.equal(me.json.data.password_hash, undefined)
    assert.equal(me.json.data.token_version, undefined)
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: account.email, password: account.password })).status, 401)
    assert.equal(await works(await signIn(account, newPassword)), 200)
  })

  await t.test('resetting the password ends every session, and the reset link works once', async () => {
    const account = await makeAccount('rp')
    const first = await signIn(account)
    const second = await signIn(account)

    // The emailed code, as the server stores it: a keyed hash, not the digits.
    const code = '482913'
    await prisma.oTP.create({ data: { email: account.email, code: hashOtp(account.email, 'PASSWORD_RESET', code), purpose: 'PASSWORD_RESET', expires_at: new Date(Date.now() + 600000) } })
    const stored = await prisma.oTP.findFirst({ where: { email: account.email } })
    assert.notEqual(stored.code, code)
    assert.match(stored.code, /^[0-9a-f]{64}$/)

    const wrongCode = await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code: '000000', purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })
    assert.equal(wrongCode.status, 400)
    // A code for one purpose is no code for another.
    const wrongPurpose = await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code, purpose: 'REGISTRATION', recaptchaToken: 'x' })
    assert.equal(wrongPurpose.status, 400)

    const verified = await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code, purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })
    assert.equal(verified.status, 200, verified.json?.message)
    assert.equal(verified.headers.get('cache-control'), 'no-store')
    const resetToken = verified.json.data.reset_token
    assert.match(resetToken, /^[0-9a-f]{64}$/)
    // The code is used up, and only a hash of the reset token is kept.
    assert.equal((await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code, purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })).status, 400)
    const row = await prisma.user.findUnique({ where: { id: account.id }, select: { reset_token: true } })
    assert.notEqual(row.reset_token, resetToken)
    assert.equal(row.reset_token, hashResetToken(resetToken))
    // The stored value itself opens nothing.
    assert.equal((await call(null, 'POST', '/api/auth/reset-password', { token: row.reset_token, password: `x-${hex(9)}` })).status, 400)
    assert.equal(await works(first), 200)

    const newPassword = `reset-${hex(9)}`
    const reset = await call(null, 'POST', '/api/auth/reset-password', { token: resetToken, password: newPassword })
    assert.equal(reset.status, 200, reset.json?.message)
    // A reset signs nobody in by itself.
    assert.equal(reset.json.data, undefined)

    await ended(first, 'SESSION_REVOKED')
    await ended(second, 'SESSION_REVOKED')
    assert.equal(await version(account.id), 1)
    assert.ok((await prisma.user.findUnique({ where: { id: account.id } })).password_changed_at)

    // Single use.
    assert.equal((await call(null, 'POST', '/api/auth/reset-password', { token: resetToken, password: `again-${hex(9)}` })).status, 400)
    assert.equal(await version(account.id), 1)
    assert.equal(await works(await signIn(account, newPassword)), 200)
  })

  await t.test('an expired reset link changes nothing', async () => {
    const account = await makeAccount('rx')
    const token = await signIn(account)
    const resetToken = hex(32)
    await prisma.user.update({ where: { id: account.id }, data: { reset_token: hashResetToken(resetToken), reset_expires: new Date(Date.now() - 1000) } })
    assert.equal((await call(null, 'POST', '/api/auth/reset-password', { token: resetToken, password: `late-${hex(9)}` })).status, 400)
    assert.equal(await works(token), 200)
    assert.equal(await works(await signIn(account)), 200)
  })

  await t.test('"sign out everywhere" ends every session; this device may keep a replacement', async () => {
    const account = await makeAccount('la')
    const phone = await signIn(account)
    const laptop = await signIn(account)
    const tablet = await signIn(account)

    assert.equal((await call(null, 'POST', '/api/auth/logout-all')).status, 401)
    assert.equal((await call(laptop, 'POST', '/api/auth/logout-all', { include_this_device: 'yes' })).status, 400)
    assert.equal(await version(account.id), 0)

    // Keeping this device: the others end, this one carries on with a new token.
    const kept = await call(laptop, 'POST', '/api/auth/logout-all')
    assert.equal(kept.status, 200, kept.json?.message)
    assert.equal(kept.headers.get('cache-control'), 'no-store')
    assert.equal(kept.json.data.kept_this_device, true)
    const replacement = kept.json.data.token
    for (const old of [phone, laptop, tablet]) await ended(old, 'SESSION_REVOKED')
    assert.equal(await works(replacement), 200)
    // No password was asked for, so the replacement lasts no longer than the session it replaces.
    assert.equal(jwt.decode(replacement).exp, jwt.decode(laptop).exp)
    assert.equal(jwt.decode(replacement).auth_time, jwt.decode(laptop).auth_time)
    assert.equal(jwt.decode(replacement).ver, 1)

    // Everywhere, this device included: no token comes back, and nothing works any more.
    const all = await call(replacement, 'POST', '/api/auth/logout-all', { include_this_device: true })
    assert.equal(all.status, 200)
    assert.equal(all.json.data.token, null)
    await ended(replacement, 'SESSION_REVOKED')
    await ended(replacement, 'SESSION_REVOKED', '/api/orders')
    assert.equal(await version(account.id), 2)
    // Signing in again works, as always.
    assert.equal(await works(await signIn(account)), 200)
  })

  await t.test('one account ending its sessions leaves every other account alone', async () => {
    const one = await makeAccount('o1')
    const two = await makeAccount('o2')
    const tokenOne = await signIn(one)
    const tokenTwo = await signIn(two)
    assert.equal((await call(tokenOne, 'POST', '/api/auth/logout-all', { include_this_device: true })).status, 200)
    await ended(tokenOne)
    assert.equal(await works(tokenTwo), 200)
    assert.equal(await version(two.id), 0)
  })

  await t.test('an admin deactivating an account ends its sessions for good', async () => {
    const staff = await makeAccount('da', { role: 'ADMIN' })
    const person = await makeAccount('dp')
    const adminToken = await signIn(staff)
    const token = await signIn(person)
    assert.equal(await works(token), 200)

    const off = await call(adminToken, 'PATCH', `/api/admin/users/${person.id}/status`, { is_active: false })
    assert.equal(off.status, 200, off.json?.message)
    assert.equal(off.json.data.token_version, undefined)
    // The very next request: refused, and told why.
    const next = await call(token, 'GET', '/api/auth/me')
    assert.equal(next.status, 403)
    assert.equal(next.json.code, 'ACCOUNT_DEACTIVATED')
    assert.equal((await call(token, 'GET', '/api/contacts')).status, 403)
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: person.email, password: person.password })).status, 403)
    assert.equal(await version(person.id), 1)

    // Switched back on: the token from before does NOT come back to life. They sign in again.
    const on = await call(adminToken, 'PATCH', `/api/admin/users/${person.id}/status`, { is_active: true })
    assert.equal(on.status, 200)
    await ended(token, 'SESSION_REVOKED')
    assert.equal(await works(await signIn(person)), 200)
    // Saying "active" to an account that already is changes nothing and ends nothing.
    const fresh = await signIn(person)
    const before = await version(person.id)
    assert.equal((await call(adminToken, 'PATCH', `/api/admin/users/${person.id}/status`, { is_active: true })).status, 200)
    assert.equal(await version(person.id), before)
    assert.equal(await works(fresh), 200)
    // The admin's own session was never touched.
    assert.equal(await works(adminToken, '/api/admin/dashboard'), 200)
  })

  await t.test('an admin changing a role ends that account\'s sessions; the new role needs a new sign-in', async () => {
    const staff = await makeAccount('ra', { role: 'ADMIN' })
    const person = await makeAccount('rp2')
    const adminToken = await signIn(staff)
    const userToken = await signIn(person)
    assert.equal(await works(userToken, '/api/admin/dashboard'), 403)

    const promote = await call(adminToken, 'PATCH', `/api/admin/users/${person.id}/role`, { role: 'ADMIN', password: staff.password })
    assert.equal(promote.status, 200, promote.json?.message)
    // The token issued to a USER is finished: not an admin with it, and not a user either.
    await ended(userToken, 'SESSION_REVOKED')
    await ended(userToken, 'SESSION_REVOKED', '/api/admin/dashboard')
    const asAdmin = await signIn(person)
    assert.equal(jwt.decode(asAdmin).role, 'ADMIN')
    assert.equal(jwt.decode(asAdmin).exp - jwt.decode(asAdmin).iat, 12 * 3600)
    assert.equal(await works(asAdmin, '/api/admin/dashboard'), 200)

    const demote = await call(adminToken, 'PATCH', `/api/admin/users/${person.id}/role`, { role: 'USER', password: staff.password })
    assert.equal(demote.status, 200, demote.json?.message)
    await ended(asAdmin, 'SESSION_REVOKED', '/api/admin/dashboard')
    await ended(asAdmin, 'SESSION_REVOKED')
    const asUser = await signIn(person)
    assert.equal(await works(asUser, '/api/admin/dashboard'), 403)
    assert.equal(await works(asUser), 200)
    assert.equal(await version(person.id), 2)

    // Even with the version left alone (a change made straight in the database), a token that
    // names a role the account no longer has is refused.
    await prisma.user.update({ where: { id: person.id }, data: { role: 'ADMIN' } })
    await ended(asUser, 'SESSION_ROLE_CHANGED')
    await ended(asUser, 'SESSION_ROLE_CHANGED', '/api/admin/dashboard')
  })

  await t.test('routes that only look at a sign-in if there is one treat an ended session as a visitor', async () => {
    const owner = await makeAccount('ov')
    const token = await signIn(owner)
    const view = (bearer) => call(bearer, 'POST', `/api/profile/public/${owner.username}/view`, { vid: hex(12), src: 'link' })
    const scans = () => prisma.scanEvent.count({ where: { user_id: owner.id } })

    // Signed in as the owner: their own visit is not counted.
    const own = await view(token)
    assert.equal(own.status, 200)
    assert.equal(own.json.data.reason, 'owner')
    assert.equal(await scans(), 0)

    // The same token after "sign out everywhere": a visitor like any other, so it counts.
    assert.equal((await call(token, 'POST', '/api/auth/logout-all', { include_this_device: true })).status, 200)
    const asVisitor = await view(token)
    assert.equal(asVisitor.status, 200)
    assert.equal(asVisitor.json.data.reason, 'ok')
    assert.equal(await scans(), 1)
    // And a made-up token is the same visitor, never an error.
    assert.equal((await view('not.a.token')).status, 200)
    assert.equal(await scans(), 2)

    // The invitation page says nothing about a viewer whose session has ended.
    const fresh = await signIn(owner)
    const team = await prisma.team.create({ data: { name: `Session Team ${tag}`, slug: `session-team-${tag}`, owner_id: owner.id } })
    const { newInvite } = require('../teams/team.public')
    const invite = newInvite()
    await prisma.teamMember.create({ data: { team_id: team.id, name: 'Invited Person', email: owner.email, status: 'INVITED', invite_token_hash: invite.invite_token_hash, invite_expires: invite.invite_expires, invited_at: invite.invited_at } })
    const signedIn = await call(fresh, 'GET', `/api/teams/invites/${invite.token}`)
    assert.equal(signedIn.status, 200, signedIn.json?.message)
    assert.ok(signedIn.json.data.viewer, 'a signed-in viewer is recognised')
    assert.equal((await call(fresh, 'POST', '/api/auth/logout-all', { include_this_device: true })).status, 200)
    const afterwards = await call(fresh, 'GET', `/api/teams/invites/${invite.token}`)
    assert.equal(afterwards.status, 200)
    assert.equal(afterwards.json.data.viewer, null)
    await prisma.team.delete({ where: { id: team.id } })
  })

  await t.test('a session token is accepted in the Authorization header and nowhere else', async () => {
    const account = await makeAccount('hd')
    const token = await signIn(account)
    assert.equal(await works(token), 200)
    assert.equal((await call(null, 'GET', `/api/auth/me?token=${token}`)).status, 401)
    assert.equal((await call(null, 'GET', `/api/auth/me?access_token=${token}`)).status, 401)
    const cookie = await fetch(`${base}/api/auth/me`, { headers: { cookie: `token=${token}; session=${token}` } })
    assert.equal(cookie.status, 401)
    const inBody = await call(null, 'POST', '/api/auth/logout-all', { token })
    assert.equal(inBody.status, 401)
  })

  await t.test('wrong codes for one address are counted wherever they come from', async () => {
    const account = await makeAccount('gl')
    await prisma.oTP.create({ data: { email: account.email, code: hashOtp(account.email, 'PASSWORD_RESET', '135790'), purpose: 'PASSWORD_RESET', expires_at: new Date(Date.now() + 600000) } })
    const statuses = []
    // Every request below comes from a different address (see call()).
    for (let i = 0; i < 8; i += 1) {
      const guess = String(200000 + i)
      statuses.push((await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code: guess, purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })).status)
    }
    assert.deepEqual(statuses.slice(0, 6), [400, 400, 400, 400, 400, 400])
    assert.deepEqual(statuses.slice(6), [429, 429])
    // Locked out: even the right code waits now.
    assert.equal((await call(null, 'POST', '/api/auth/verify-otp', { email: account.email, code: '135790', purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })).status, 429)
  })
})
