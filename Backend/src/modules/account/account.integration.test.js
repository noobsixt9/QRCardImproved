/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/account/account.integration.test.js
 *
 * Two-step sign-in, changing the email address, downloading the account's
 * data, the mailbox key and the language, through the real app and database.
 *
 * No email is sent (the mail service is switched off). Confirmation links are read the way a
 * developer reads them locally: LOG_SIGNUP_LINKS=1 makes the server write them to its log.
 * Google is a stub. Every account is a throwaway, removed at the end.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Each request names its own client address, so the per-address limiters stay out of the way.
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  process.env.SMS_PROVIDER = ''
  process.env.GOOGLE_CLIENT_ID = 'account-test-client'
  process.env.LOG_SIGNUP_LINKS = '1'
  process.env.NODE_ENV = 'test'
  process.env.REQUIRE_ADMIN_2FA = ''
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = Array.from(crypto.randomBytes(6), (byte) => 'abcdefghijklmnopqrstuvwxyz'[byte % 26]).join('')
const DOMAIN = `acc-${tag}.test`
const PASSWORD = `Pw-${crypto.randomBytes(9).toString('base64url')}`

test('account security and identity', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const bcrypt = require('bcrypt')
  const totp = require('../../utils/totp')
  const identity = require('../../utils/identity')
  const identityStore = require('../../utils/identityStore')
  const { signToken } = require('../../utils/jwt')
  const codes = require('./twostep.codes')
  const twoStep = require('./twostep.service')
  const attempts = require('./account.attempts')
  const emailChange = require('./email.service')
  const exporter = require('./export.service')
  const { hashResetToken } = require('../auth/auth.service')

  const mine = { OR: [{ username: { contains: tag, mode: 'insensitive' } }, { email: { contains: tag, mode: 'insensitive' } }] }
  const password_hash = await bcrypt.hash(PASSWORD, 4)

  const links = []
  const realLog = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[email-change-link] ')) { links.push(args[0]); return }
    realLog(...args)
  }
  const realFetch = global.fetch
  let googleAnswer = null
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/tokeninfo')) return { ok: Boolean(googleAnswer), json: async () => googleAnswer }
    return realFetch(url, options)
  }
  const google = (email) => ({ aud: 'account-test-client', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email, email_verified: 'true', name: 'Account Test' })

  let server
  let clients = 0
  const made = []
  t.after(async () => {
    console.log = realLog
    global.fetch = realFetch
    const ids = (await prisma.user.findMany({ where: mine, select: { id: true } })).map((row) => row.id)
    await prisma.identityChange.deleteMany({ where: { OR: [{ user_id: { in: [...ids, ...made] } }, { new_value: { contains: tag } }] } })
    await prisma.oTP.deleteMany({ where: { email: { contains: tag, mode: 'insensitive' } } })
    await prisma.adminAuditLog.deleteMany({ where: { actor_id: { in: [...ids, ...made] } } })
    await prisma.user.deleteMany({ where: mine })
    const left = await prisma.user.count({ where: mine })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway accounts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(token, method, path, body, extraHeaders = {}) {
    clients += 1
    const headers = { 'x-forwarded-for': `10.9.${(clients >> 8) & 255}.${clients & 255}`, ...extraHeaders }
    if (token) headers.authorization = `Bearer ${token}`
    let payload
    if (method !== 'GET') {
      headers['content-type'] = 'application/json'
      payload = JSON.stringify(body ?? {})
    }
    const res = await realFetch(base + path, { method, headers, body: payload })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }

  const name = (label) => `${label}_${tag}`.slice(0, 20)
  const addr = (label) => `${label}.${tag}@${DOMAIN}`
  let counter = 0
  async function makeUser(label, extra = {}) {
    counter += 1
    const email = extra.email === undefined ? addr(`${label}${counter}`) : extra.email
    const user = await prisma.user.create({
      data: {
        email,
        email_key: email ? identity.emailIdentityKey(email) : null,
        username: name(`${label}${counter}`),
        password_hash,
        is_verified: true,
        profile: { create: { full_name: `Test ${label}` } },
        ...extra,
      },
    })
    made.push(user.id)
    return { ...user, token: signToken(user) }
  }
  const row = (id) => prisma.user.findUnique({ where: { id } })
  const secretOf = async (id) => codes.decryptSecret((await row(id)).totp_secret_enc, id)
  /** A code that works now: as if enough time had passed since the last one was used. */
  async function freshCode(id) {
    await prisma.user.update({ where: { id }, data: { totp_last_step: null } })
    return totp.totp(await secretOf(id))
  }
  /** Turns two-step sign-in on over the API. → { token, recovery } */
  async function enrol(user) {
    const setup = await call(user.token, 'POST', '/api/auth/2fa/setup', { password: PASSWORD })
    assert.equal(setup.status, 200, setup.text)
    const code = totp.totp(totp.base32Decode(setup.json.data.secret))
    const on = await call(user.token, 'POST', '/api/auth/2fa/enable', { code })
    assert.equal(on.status, 200, on.text)
    return { token: on.json.data.token, recovery: on.json.data.recovery_codes, enableCode: code }
  }
  const login = (user, extra = {}) => call(null, 'POST', '/api/auth/login', { email: user.username, password: PASSWORD, ...extra })
  const lastLink = (email) => {
    const line = [...links].reverse().find((entry) => entry.includes(` ${email} `))
    return line ? new URL(line.split(' ').pop()) : null
  }

  /* ── Two-step sign-in ────────────────────────────────────────────────── */

  await t.test('enrolment: password, a secret stored encrypted, a code, ten recovery codes, other sessions end', async () => {
    const user = await makeUser('tsa')
    const other = signToken(user) // a second device
    assert.equal((await call(null, 'GET', '/api/auth/2fa')).status, 401)
    assert.deepEqual((await call(user.token, 'GET', '/api/auth/2fa')).json.data, { enabled: false, enabled_at: null, recovery_codes_left: 0, has_password: true, is_admin: false, recommended: false, required: false })

    assert.equal((await call(user.token, 'POST', '/api/auth/2fa/setup', {})).status, 400)
    const wrong = await call(user.token, 'POST', '/api/auth/2fa/setup', { password: 'not-the-password' })
    assert.equal(wrong.status, 403)
    assert.equal(wrong.json.code, 'PASSWORD_INCORRECT')
    assert.equal((await call(user.token, 'POST', '/api/auth/2fa/setup', { password: PASSWORD, extra: 1 })).status, 400, 'strict body')

    const setup = await call(user.token, 'POST', '/api/auth/2fa/setup', { password: PASSWORD })
    assert.equal(setup.status, 200)
    assert.equal(setup.headers.get('cache-control'), 'no-store')
    const secret = totp.base32Decode(setup.json.data.secret)
    assert.equal(secret.length, 20)
    assert.ok(setup.json.data.otpauth_uri.startsWith('otpauth://totp/QRCard:'))
    let stored = await row(user.id)
    assert.ok(stored.totp_secret_enc.startsWith('v1.'))
    assert.ok(!stored.totp_secret_enc.includes(setup.json.data.secret), 'never the secret itself')
    assert.equal(stored.totp_enabled_at, null, 'not active until a code proves it')
    // Not yet on: signing in still gives a session.
    assert.ok((await login(user)).json.data.token)

    const bad = await call(user.token, 'POST', '/api/auth/2fa/enable', { code: '000000' === totp.totp(secret) ? '111111' : '000000' })
    assert.equal(bad.status, 403)
    assert.equal(bad.json.code, 'TWO_STEP_INVALID')
    const on = await call(user.token, 'POST', '/api/auth/2fa/enable', { code: totp.totp(secret) })
    assert.equal(on.status, 200, on.text)
    assert.equal(on.json.data.recovery_codes.length, 10)
    assert.equal(new Set(on.json.data.recovery_codes).size, 10)
    stored = await row(user.id)
    assert.ok(stored.totp_enabled_at)
    assert.equal(stored.totp_recovery_hashes.length, 10)
    for (const hash of stored.totp_recovery_hashes) assert.match(hash, /^[0-9a-f]{64}$/)
    assert.ok(!JSON.stringify(stored.totp_recovery_hashes).includes(on.json.data.recovery_codes[0].replace('-', '')))

    // Every session but the one that made the change has ended.
    assert.equal((await call(other, 'GET', '/api/auth/me')).status, 401)
    assert.equal((await call(user.token, 'GET', '/api/auth/me')).status, 401)
    const me = await call(on.json.data.token, 'GET', '/api/auth/me')
    assert.equal(me.status, 200)
    assert.equal(me.json.data.two_step_enabled, true)
    assert.ok(!/totp|recovery|secret/i.test(me.text), 'nothing two-step stores is in /me')
    // Already on: no second secret.
    assert.equal((await call(on.json.data.token, 'POST', '/api/auth/2fa/setup', { password: PASSWORD })).status, 409)
    const status = (await call(on.json.data.token, 'GET', '/api/auth/2fa')).json.data
    assert.equal(status.enabled, true)
    assert.equal(status.recovery_codes_left, 10)
  })

  await t.test('sign-in: a challenge instead of a session; replay, single use, parallel, recovery code', async () => {
    const user = await makeUser('tsb')
    const { enableCode, recovery } = await enrol(user)

    const first = await login(user)
    assert.equal(first.status, 200)
    assert.deepEqual(Object.keys(first.json.data).sort(), ['challenge', 'expires_in', 'two_step_required'])
    assert.equal(first.json.data.expires_in, 300)
    const { challenge } = first.json.data
    // The challenge is not a session.
    assert.equal((await call(challenge, 'GET', '/api/auth/me')).status, 401)
    // Only a hash of it is stored.
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, new_value: { contains: challenge } } }), 0)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, token_hash: challenge } }), 0)

    // Replay: the code that turned it on was used; the same step is refused.
    const replay = await call(null, 'POST', '/api/auth/2fa/verify', { challenge, code: enableCode })
    assert.equal(replay.status, 403)
    assert.equal(replay.json.code, 'TWO_STEP_INVALID')
    // Shapes that are never a challenge or a code.
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: 'x', code: '123456' })).status, 400)
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge })).status, 400)
    const unknown = await call(null, 'POST', '/api/auth/2fa/verify', { challenge: codes.newChallenge(), code: '123456' })
    assert.equal(unknown.status, 401)
    assert.equal(unknown.json.code, 'TWO_STEP_CHALLENGE_INVALID')

    // Five at once with one good code: exactly one session.
    const code = await freshCode(user.id)
    const answers = await Promise.all(Array.from({ length: 5 }, () => call(null, 'POST', '/api/auth/2fa/verify', { challenge, code })))
    assert.equal(answers.filter((answer) => answer.status === 200).length, 1, answers.map((a) => a.status).join(','))
    const session = answers.find((answer) => answer.status === 200).json.data
    assert.equal((await call(session.token, 'GET', '/api/auth/me')).status, 200)
    // The challenge is used up, even with a new code.
    await attempts.succeed(user.id, 'LOGIN')
    const reuse = await call(null, 'POST', '/api/auth/2fa/verify', { challenge, code: await freshCode(user.id) })
    assert.equal(reuse.status, 401)

    // A recovery code works once.
    await attempts.succeed(user.id, 'LOGIN')
    const second = (await login(user)).json.data.challenge
    const viaRecovery = await call(null, 'POST', '/api/auth/2fa/verify', { challenge: second, code: recovery[0].toUpperCase() })
    assert.equal(viaRecovery.status, 200, viaRecovery.text)
    assert.equal(viaRecovery.json.data.used_recovery_code, true)
    assert.equal(viaRecovery.json.data.recovery_codes_left, 9)
    const third = (await login(user)).json.data.challenge
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: third, code: recovery[0] })).status, 403)
    assert.equal((await row(user.id)).totp_recovery_hashes.length, 9)

    // An expired challenge.
    await attempts.succeed(user.id, 'LOGIN')
    await prisma.identityChange.updateMany({ where: { user_id: user.id, kind: 'TWO_STEP_CHALLENGE' }, data: { expires_at: new Date(Date.now() - 1000) } })
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: third, code: await freshCode(user.id) })).status, 401)
  })

  await t.test('lockout: five wrong codes, then a growing wait that a right code does not skip', async () => {
    const user = await makeUser('tsc')
    await enrol(user)
    const { challenge } = (await login(user)).json.data
    const good = await freshCode(user.id)
    const wrong = good === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i += 1) assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge, code: wrong })).status, 403)
    const locked = await call(null, 'POST', '/api/auth/2fa/verify', { challenge, code: good })
    assert.equal(locked.status, 429)
    assert.equal(locked.json.code, 'TOO_MANY_ATTEMPTS')
    assert.ok(locked.json.retry_after >= 1 && locked.json.retry_after <= 30)
    assert.equal(locked.headers.get('retry-after'), String(locked.json.retry_after))
    assert.ok(await attempts.waitSeconds(user.id, 'LOGIN') > 0)
    // The sign-in count does not lock the signed-in actions (a separate count), and the other way round.
    assert.equal(await attempts.waitSeconds(user.id, 'STEPUP'), 0)
    // The wait grows: 30 s after five, a minute after six, capped at fifteen minutes.
    assert.deepEqual([4, 5, 6, 7, 10, 30].map(codes.lockoutSeconds), [0, 30, 60, 120, 900, 900])
    // Once the wait is over the right code signs in and the count starts again.
    await prisma.identityChange.updateMany({ where: { user_id: user.id, kind: 'LOCK_LOGIN' }, data: { new_value: JSON.stringify({ n: 5, until: Date.now() - 1 }) } })
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge, code: good })).status, 200)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, kind: 'LOCK_LOGIN' } }), 0)

    // Parallel wrong passwords on a signed-in action are each counted before they are checked.
    const victim = await makeUser('tsd')
    const burst = await Promise.all(Array.from({ length: 8 }, () => call(victim.token, 'POST', '/api/auth/2fa/setup', { password: 'guess-guess' })))
    assert.equal(burst.filter((answer) => answer.status === 403).length, 5, burst.map((a) => a.status).join(','))
    assert.equal(burst.filter((answer) => answer.status === 429).length, 3)
    assert.equal((await call(victim.token, 'POST', '/api/auth/2fa/setup', { password: PASSWORD })).status, 429, 'the right password waits too')
  })

  await t.test('per network address: repeated wrong codes from one address are stopped', async () => {
    const ip = { 'x-forwarded-for': '10.250.0.77' }
    const statuses = []
    for (let i = 0; i < 17; i += 1) statuses.push((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: codes.newChallenge(), code: '123456' }, ip)).status)
    assert.equal(statuses.filter((status) => status === 401).length, 15)
    assert.equal(statuses.at(-1), 429)
  })

  await t.test('a password reset, Google and SMS sign-in all still owe the code; a challenge dies with the password', async () => {
    const user = await makeUser('tse')
    await enrol(user)
    const before = (await login(user)).json.data.challenge

    const resetToken = crypto.randomBytes(32).toString('hex')
    await prisma.user.update({ where: { id: user.id }, data: { reset_token: hashResetToken(resetToken), reset_expires: new Date(Date.now() + 60000) } })
    const newPassword = `New-${PASSWORD}`
    assert.equal((await call(null, 'POST', '/api/auth/reset-password', { token: resetToken, password: newPassword })).status, 200)
    const after = await call(null, 'POST', '/api/auth/login', { email: user.username, password: newPassword })
    assert.equal(after.status, 200)
    assert.equal(after.json.data.two_step_required, true)
    assert.equal(after.json.data.token, undefined)
    // The challenge from before the reset is worthless now.
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: before, code: await freshCode(user.id) })).status, 401)
    assert.equal((await call(null, 'POST', '/api/auth/2fa/verify', { challenge: after.json.data.challenge, code: await freshCode(user.id) })).status, 200)

    googleAnswer = google(user.email)
    const viaGoogle = await call(null, 'POST', '/api/auth/google', { credential: 'aaa.bbb.ccc' })
    googleAnswer = null
    assert.equal(viaGoogle.status, 200, viaGoogle.text)
    assert.equal(viaGoogle.json.data.two_step_required, true)
    assert.equal(viaGoogle.json.data.token, undefined)

    // The SMS code is one step; the service ends in the same gate.
    const viaGate = await twoStep.sessionOrChallenge(await row(user.id), { surface: null })
    assert.equal(viaGate.two_step_required, true)
    assert.equal(viaGate.token, undefined)
    assert.match(require('node:fs').readFileSync(require.resolve('../auth/auth.phone.service'), 'utf8'), /verifyLoginCode[\s\S]{0,900}sessionOrChallenge\(user, \{ surface \}\)/)
  })

  await t.test('a challenge is bound to the address it was asked on', async () => {
    const admin = await makeUser('tsf', { role: 'ADMIN' })
    await enrol(admin)
    const fresh = await row(admin.id)
    const onApp = await twoStep.sessionOrChallenge(fresh, { surface: 'app' })
    await assert.rejects(twoStep.completeChallenge({ challenge: onApp.challenge, code: await freshCode(admin.id) }, { surface: 'admin' }), { code: 'TWO_STEP_CHALLENGE_INVALID' })
    const session = await twoStep.completeChallenge({ challenge: onApp.challenge, code: await freshCode(admin.id) }, { surface: 'app' })
    assert.equal(require('../../utils/jwt').verifyToken(session.token).surface, 'app')
  })

  await t.test('turning it off and new recovery codes: password and a code; other sessions end', async () => {
    const user = await makeUser('tsg')
    const { token, recovery } = await enrol(user)
    const other = signToken(await row(user.id))

    assert.equal((await call(token, 'POST', '/api/auth/2fa/recovery-codes', { password: PASSWORD })).json.code, 'TWO_STEP_CODE_REQUIRED')
    const regen = await call(token, 'POST', '/api/auth/2fa/recovery-codes', { password: PASSWORD, code: await freshCode(user.id) })
    assert.equal(regen.status, 200, regen.text)
    assert.equal(regen.json.data.recovery_codes.length, 10)
    assert.equal(codes.findRecoveryCode(user.id, (await row(user.id)).totp_recovery_hashes, recovery[0]), -1, 'the earlier codes no longer work')
    assert.equal((await call(other, 'GET', '/api/auth/me')).status, 200, 'new recovery codes end no session')

    assert.equal((await call(token, 'POST', '/api/auth/2fa/disable', { password: PASSWORD })).status, 400)
    assert.equal((await call(token, 'POST', '/api/auth/2fa/disable', { password: 'wrong-wrong', code: await freshCode(user.id) })).status, 403)
    assert.equal((await call(token, 'POST', '/api/auth/2fa/disable', { password: PASSWORD, code: recovery[1] })).status, 403, 'an old recovery code')
    await attempts.succeed(user.id, 'STEPUP')
    const off = await call(token, 'POST', '/api/auth/2fa/disable', { password: PASSWORD, code: regen.json.data.recovery_codes[0] })
    assert.equal(off.status, 200, off.text)
    const stored = await row(user.id)
    assert.equal(stored.totp_secret_enc, null)
    assert.equal(stored.totp_enabled_at, null)
    assert.deepEqual(stored.totp_recovery_hashes, [])
    assert.equal((await call(other, 'GET', '/api/auth/me')).status, 401)
    assert.equal((await call(off.json.data.token, 'GET', '/api/auth/me')).status, 200)
    assert.ok((await login(user)).json.data.token, 'signing in needs only the password again')
    assert.equal((await call(off.json.data.token, 'POST', '/api/auth/2fa/disable', { password: PASSWORD, code: '123456' })).status, 409)
  })

  await t.test('an account with no password sets one first', async () => {
    const user = await makeUser('tsh', { password_hash: null })
    for (const [method, path, body] of [
      ['POST', '/api/auth/2fa/setup', { password: 'anything' }],
      ['POST', '/api/auth/email-change', { new_email: addr('nopw'), password: 'anything' }],
      ['POST', '/api/auth/export', { password: 'anything' }],
    ]) {
      const answer = await call(user.token, method, path, body)
      assert.equal(answer.status, 400, `${path} ${answer.text}`)
      assert.equal(answer.json.code, 'PASSWORD_NOT_SET')
    }
  })

  await t.test('admins: recommended; REQUIRE_ADMIN_2FA keeps one without it out of /api/admin only', async () => {
    const admin = await makeUser('tsi', { role: 'ADMIN' })
    assert.equal((await call(admin.token, 'GET', '/api/auth/2fa')).json.data.recommended, true)
    assert.equal((await call(admin.token, 'GET', '/api/admin/users?limit=1')).status, 200, 'off by default')

    process.env.REQUIRE_ADMIN_2FA = '1'
    try {
      const refused = await call(admin.token, 'GET', '/api/admin/users?limit=1')
      assert.equal(refused.status, 403)
      assert.equal(refused.json.code, 'ADMIN_TWO_STEP_REQUIRED')
      assert.equal((await call(admin.token, 'POST', '/api/admin/users', {})).status, 403)
      // The enrolment screen is reachable, and says so.
      const status = await call(admin.token, 'GET', '/api/auth/2fa')
      assert.equal(status.status, 200)
      assert.equal(status.json.data.required, true)
      assert.equal((await call(admin.token, 'GET', '/api/auth/me')).json.data.two_step_setup_required, true)
      assert.equal((await login(admin)).json.data.two_step_setup_required, true)
      // An ordinary user is not asked for anything.
      const user = await makeUser('tsj')
      assert.equal((await call(user.token, 'GET', '/api/profile')).status, 200)
      assert.equal((await login(user)).json.data.two_step_setup_required, undefined)

      const { token } = await enrol(admin)
      assert.equal((await call(token, 'GET', '/api/admin/users?limit=1')).status, 200)
      assert.equal((await call(token, 'GET', '/api/auth/me')).json.data.two_step_setup_required, false)
    } finally {
      process.env.REQUIRE_ADMIN_2FA = ''
    }
  })

  await t.test('admin "Reset Two-Step Sign-In": the acting admin proves it is them; the owner is signed out; nothing leaks', async () => {
    const admin = await makeUser('tsk', { role: 'ADMIN' })
    const owner = await makeUser('tsl')
    const stranger = await makeUser('tsm')
    const { token: ownerToken } = await enrol(owner)
    const path = `/api/admin/users/${owner.id}/two-step/reset`

    // What the admin panel reads about the account never holds what two-step sign-in stores.
    const detail = await call(admin.token, 'GET', `/api/admin/users/${owner.id}`)
    assert.equal(detail.status, 200)
    assert.equal(detail.json.data.sign_in.two_step, true)
    assert.ok(!/totp|recovery_hashes|email_key|token_version|password_hash/.test(detail.text), 'admin user detail leaks a stored secret')
    assert.ok(!/totp|email_key|password_hash/.test((await call(admin.token, 'GET', `/api/admin/users?search=${owner.username}`)).text))

    assert.equal((await call(null, 'POST', path, { password: PASSWORD })).status, 401)
    assert.equal((await call(stranger.token, 'POST', path, { password: PASSWORD })).status, 403)
    assert.equal((await call(ownerToken, 'POST', path, { password: PASSWORD })).status, 403)
    assert.equal((await call(admin.token, 'POST', path, {})).json.code, 'PASSWORD_REQUIRED')
    assert.equal((await call(admin.token, 'POST', path, { password: 'wrong-wrong' })).json.code, 'PASSWORD_INCORRECT')
    assert.ok((await row(owner.id)).totp_enabled_at, 'nothing changed yet')
    assert.equal((await call(admin.token, 'POST', `/api/admin/users/${crypto.randomUUID()}/two-step/reset`, { password: PASSWORD })).status, 404)

    // An acting admin with two-step sign-in also gives a code (header X-Two-Step-Code).
    // (Another admin: wrong answers are limited to five per admin in fifteen minutes.)
    const second = await makeUser('tsk', { role: 'ADMIN' })
    const { token: adminToken } = await enrol(second)
    Object.assign(admin, { id: second.id })
    const noCode = await call(adminToken, 'POST', path, { password: PASSWORD })
    assert.equal(noCode.status, 400)
    assert.equal(noCode.json.code, 'TWO_STEP_CODE_REQUIRED')
    assert.equal((await call(adminToken, 'POST', path, { password: PASSWORD }, { 'x-two-step-code': '000000' })).status, 403)
    const done = await call(adminToken, 'POST', path, { password: PASSWORD }, { 'x-two-step-code': await freshCode(admin.id) })
    assert.equal(done.status, 200, done.text)
    assert.equal(done.json.data.changed, true)
    const stored = await row(owner.id)
    assert.equal(stored.totp_enabled_at, null)
    assert.equal(stored.totp_secret_enc, null)
    assert.equal((await call(ownerToken, 'GET', '/api/auth/me')).status, 401, 'the owner is signed out everywhere')
    assert.ok((await login(owner)).json.data.token)
    // Again: nothing to do, and the role change keeps working for an admin with a code.
    const again = await call(adminToken, 'POST', path, { password: PASSWORD }, { 'x-two-step-code': await freshCode(admin.id) })
    assert.equal(again.json.data.changed, false)
    const role = await call(adminToken, 'PATCH', `/api/admin/users/${stranger.id}/role`, { role: 'USER', password: PASSWORD })
    assert.equal(role.json.code, 'TWO_STEP_CODE_REQUIRED')
    assert.equal((await call(adminToken, 'PATCH', `/api/admin/users/${stranger.id}/role`, { role: 'USER', password: PASSWORD }, { 'x-two-step-code': await freshCode(admin.id) })).status, 200)
  })

  await t.test('deleting an account with two-step sign-in asks for the code too', async () => {
    const user = await makeUser('tsn')
    const { token } = await enrol(user)
    assert.equal((await call(token, 'DELETE', '/api/auth/delete-account', { password: PASSWORD })).json.code, 'TWO_STEP_CODE_REQUIRED')
    assert.equal((await call(token, 'DELETE', '/api/auth/delete-account', { password: PASSWORD, code: '000000' })).status, 403)
    assert.equal((await call(token, 'DELETE', '/api/auth/delete-account', { password: PASSWORD, code: await freshCode(user.id) })).status, 200)
    assert.equal(await row(user.id), null)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id } }), 0)
  })

  /* ── Email address ───────────────────────────────────────────────────── */

  await t.test('email change: a link to the new address, confirmed by POST; sessions end; uniform answers', async () => {
    const user = await makeUser('ema', { firebase_uid: `fb-${tag}-a` })
    const taken = await makeUser('emb')
    const stranger = await makeUser('emc')
    const fresh = addr('new1')

    assert.equal((await call(null, 'POST', '/api/auth/email-change', { new_email: fresh, password: PASSWORD })).status, 401)
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change', { new_email: fresh })).status, 400)
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change', { new_email: 'not-an-address', password: PASSWORD })).status, 400)
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change', { new_email: user.email, password: PASSWORD })).json.code, 'SAME_EMAIL')
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change', { new_email: fresh, password: 'wrong-wrong' })).json.code, 'PASSWORD_INCORRECT')
    assert.equal((await call(user.token, 'GET', '/api/auth/email-change')).json.data.pending, null)

    // An address that already has an account: the same answer, and no link is sent.
    const toTaken = await call(user.token, 'POST', '/api/auth/email-change', { new_email: taken.email.toUpperCase(), password: PASSWORD })
    assert.equal(toTaken.status, 200)
    assert.equal(lastLink(taken.email), null)
    const toFresh = await call(user.token, 'POST', '/api/auth/email-change', { new_email: fresh, password: PASSWORD })
    assert.equal(toFresh.status, 200, toFresh.text)
    assert.equal(toFresh.json.message, toTaken.json.message)
    assert.deepEqual(Object.keys(toFresh.json.data.pending).sort(), Object.keys(toTaken.json.data.pending).sort())
    assert.equal(toFresh.json.data.pending.new_email, fresh)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, kind: 'EMAIL' } }), 1, 'one pending change per account')

    const link = lastLink(fresh)
    assert.ok(link, 'the link was written to the development log')
    assert.equal(link.pathname, '/confirm-email')
    const token = link.searchParams.get('token')
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)
    const pendingRow = await prisma.identityChange.findFirst({ where: { user_id: user.id, kind: 'EMAIL' } })
    assert.equal(pendingRow.token_hash, emailChange.hashToken(token))
    assert.notEqual(pendingRow.token_hash, token)

    // Settings shows it to its owner only.
    assert.equal((await call(user.token, 'GET', '/api/auth/email-change')).json.data.pending.new_email, fresh)
    assert.equal((await call(stranger.token, 'GET', '/api/auth/email-change')).json.data.pending, null)
    assert.equal((await call(stranger.token, 'DELETE', '/api/auth/email-change')).json.data.cancelled, false)
    assert.equal((await call(stranger.token, 'POST', '/api/auth/email-change/resend')).status, 404)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, kind: 'EMAIL' } }), 1)
    // A link was sent a moment ago.
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change/resend')).status, 429)

    // Nothing answers a GET; nothing changed by looking.
    assert.equal((await call(null, 'GET', `/api/auth/email-change/confirm?token=${token}`)).status, 404)
    const preview = await call(null, 'POST', '/api/auth/email-change/preview', { token })
    assert.equal(preview.status, 200)
    assert.deepEqual(Object.keys(preview.json.data).sort(), ['expires_at', 'new_email', 'username'])
    assert.equal((await row(user.id)).email, user.email)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token: token.slice(0, 42) + (token.endsWith('A') ? 'B' : 'A') })).status, 400)

    const confirmed = await call(null, 'POST', '/api/auth/email-change/confirm', { token })
    assert.equal(confirmed.status, 200, confirmed.text)
    assert.equal(confirmed.json.data.token, undefined, 'confirming signs nobody in')
    const after = await row(user.id)
    assert.equal(after.email, fresh)
    assert.equal(after.email_key, identity.emailIdentityKey(fresh))
    assert.equal(after.firebase_uid, null, 'the provider link belonged to the old mailbox')
    assert.equal(after.token_version, user.token_version + 1)
    assert.equal((await call(user.token, 'GET', '/api/auth/me')).status, 401)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token })).status, 400, 'a link works once')
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: fresh, password: PASSWORD })).status, 200)
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: user.email, password: PASSWORD })).status, 401)
    assert.equal((await row(taken.id)).email, taken.email)
  })

  await t.test('email change: cancel, resend, expiry, and an address taken while the link waited', async () => {
    const user = await makeUser('emd')
    const first = addr('new2')
    await call(user.token, 'POST', '/api/auth/email-change', { new_email: first, password: PASSWORD })
    const firstToken = lastLink(first).searchParams.get('token')
    // Resend (after the pause): the earlier link stops working.
    await prisma.identityChange.updateMany({ where: { user_id: user.id, kind: 'EMAIL' }, data: { expires_at: new Date(Date.now() + 23 * 3600 * 1000) } })
    assert.equal((await call(user.token, 'POST', '/api/auth/email-change/resend')).status, 200)
    const secondToken = lastLink(first).searchParams.get('token')
    assert.notEqual(secondToken, firstToken)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/preview', { token: firstToken })).status, 400)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/preview', { token: secondToken })).status, 200)
    // Cancel.
    assert.equal((await call(user.token, 'DELETE', '/api/auth/email-change')).json.data.cancelled, true)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token: secondToken })).json.code, 'LINK_INVALID')
    assert.equal((await row(user.id)).email, user.email)

    // Expired.
    await call(user.token, 'POST', '/api/auth/email-change', { new_email: first, password: PASSWORD })
    const third = lastLink(first).searchParams.get('token')
    await prisma.identityChange.updateMany({ where: { user_id: user.id, kind: 'EMAIL' }, data: { expires_at: new Date(Date.now() - 1000) } })
    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token: third })).json.code, 'LINK_EXPIRED')

    // Taken in the meantime (by another spelling of the same Gmail mailbox).
    const gmail = `ram.thapa.${tag}@gmail.com`
    await call(user.token, 'POST', '/api/auth/email-change', { new_email: gmail, password: PASSWORD })
    const fourth = lastLink(gmail).searchParams.get('token')
    await makeUser('eme', { email: `ramthapa${tag}+shop@googlemail.com`, email_key: null })
    const refused = await call(null, 'POST', '/api/auth/email-change/confirm', { token: fourth })
    assert.equal(refused.status, 409)
    assert.equal(refused.json.code, 'EMAIL_TAKEN')
    assert.equal((await row(user.id)).email, user.email)
    assert.equal(await prisma.identityChange.count({ where: { user_id: user.id, kind: 'EMAIL' } }), 0, 'the dead link is removed')
  })

  await t.test('email change race: several accounts confirm one mailbox at the same moment, one wins', async () => {
    const local = `race${tag}`
    const spellings = [`${local}@gmail.com`, `${local.slice(0, 2)}.${local.slice(2)}@gmail.com`, `${local}+a@gmail.com`, `${local}@googlemail.com`, `${local.slice(0, 4)}.${local.slice(4)}+b@gmail.com`]
    const users = []
    for (const spelling of spellings) {
      const user = await makeUser('emr')
      await call(user.token, 'POST', '/api/auth/email-change', { new_email: spelling, password: PASSWORD })
      users.push({ user, token: lastLink(spelling).searchParams.get('token') })
    }
    const answers = await Promise.all(users.map(({ token }) => call(null, 'POST', '/api/auth/email-change/confirm', { token })))
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 409, 409, 409, 409])
    const key = identity.emailIdentityKey(spellings[0])
    assert.equal(await prisma.user.count({ where: { email_key: key } }), 1)
    assert.equal((await identityStore.findUsersByEmail(spellings[2])).length, 1)
  })

  await t.test('Google sign-in around an email change: pending changes nothing; afterwards only the new mailbox opens the account', async () => {
    const oldAddress = addr('gold')
    const newAddress = addr('gnew')
    const owner = await makeUser('emg', { email: oldAddress })
    const signInWithGoogle = async (email) => {
      googleAnswer = google(email)
      const answer = await call(null, 'POST', '/api/auth/google', { credential: 'aaa.bbb.ccc' })
      googleAnswer = null
      return answer
    }
    assert.equal((await signInWithGoogle(oldAddress)).json.data.user.id, owner.id)

    await call(owner.token, 'POST', '/api/auth/email-change', { new_email: newAddress, password: PASSWORD })
    const token = lastLink(newAddress).searchParams.get('token')
    // Only pending: the old mailbox still opens the account. (A stranger who owns the Google
    // account of the new address is not let in: that sign-in would be a NEW account of its
    // own, which is not tried here because it would rightly take the mailbox.)
    assert.equal((await signInWithGoogle(oldAddress)).json.data.user.id, owner.id)
    assert.equal((await identityStore.findUsersByEmail(newAddress)).length, 0)

    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token })).status, 200)
    // The new mailbox (the one that confirmed the link) is the account now.
    assert.equal((await signInWithGoogle(newAddress.toUpperCase())).json.data.user.id, owner.id)
    // The Google account of the old address no longer reaches it: it would start a new account.
    const viaOld = await signInWithGoogle(oldAddress)
    assert.equal(viaOld.status, 200)
    assert.notEqual(viaOld.json.data.user.id, owner.id)
    made.push(viaOld.json.data.user.id)
    assert.equal((await call(viaOld.json.data.token, 'GET', '/api/auth/me')).json.data.username === owner.username, false)

    // A stranger's Google account for the address of a PENDING change gets its own account,
    // and the pending change can then never be confirmed onto it.
    const other = await makeUser('emh')
    const wanted = addr('gwant')
    await call(other.token, 'POST', '/api/auth/email-change', { new_email: wanted, password: PASSWORD })
    const otherToken = lastLink(wanted).searchParams.get('token')
    const strangerSignIn = await signInWithGoogle(wanted)
    assert.notEqual(strangerSignIn.json.data.user.id, other.id)
    made.push(strangerSignIn.json.data.user.id)
    assert.equal((await call(null, 'POST', '/api/auth/email-change/confirm', { token: otherToken })).status, 409)
    assert.equal((await row(other.id)).email, other.email)
  })

  /* ── Username ────────────────────────────────────────────────────────── */

  // The rest of the guard is in username.permanent.test.js (no database).
  await t.test('a username is permanent: no address changes it, for its owner or an admin', async () => {
    const user = await makeUser('una')
    const admin = await makeUser('unb', { role: 'ADMIN' })
    const wanted = name('renamed')
    for (const token of [user.token, admin.token]) {
      assert.equal((await call(token, 'POST', '/api/auth/username', { username: wanted, password: PASSWORD })).status, 404)
      assert.equal((await call(token, 'PATCH', '/api/auth/username/forwarding', { forward: true })).status, 404)
      assert.equal((await call(token, 'GET', '/api/auth/username')).status, 404)
    }
    // A profile save that carries one: the save goes through and the username is not touched.
    const saved = await call(user.token, 'PUT', '/api/profile', { full_name: 'Permanent Name', username: wanted })
    assert.equal(saved.status, 200, saved.text)
    // The admin panel's two ways to change an account take nothing else.
    assert.equal((await call(admin.token, 'PATCH', `/api/admin/users/${user.id}/status`, { is_active: true, username: wanted })).status, 400)
    assert.equal((await call(admin.token, 'PATCH', `/api/admin/users/${user.id}`, { username: wanted })).status, 404)
    const stored = await row(user.id)
    assert.equal(stored.username, user.username)
    assert.equal(stored.username_changed_at, null)
    assert.equal(await prisma.user.count({ where: { username: wanted } }), 0)
    assert.equal((await call(null, 'GET', `/api/auth/username-available?username=${wanted}`)).json.data.available, true)
  })

  /* ── Download my data ────────────────────────────────────────────────── */

  await t.test('export: the owner\'s data, no secrets, nobody else\'s; twice a day', async () => {
    const user = await makeUser('exa')
    const other = await makeUser('exb')
    const { token } = await enrol(user)
    const visitorToken = crypto.randomBytes(24).toString('hex')
    await prisma.contact.create({ data: { user_id: user.id, name: `Mine ${tag}`, email: 'collected@example.com', phone: '9811111111' } })
    await prisma.contact.create({ data: { user_id: other.id, name: `Theirs ${tag}`, email: 'not-yours@example.com' } })
    await prisma.accessRequest.create({ data: { user_id: user.id, name: 'Visitor', contact: '9822222222', token: visitorToken } })
    await prisma.identityChange.create({ data: { user_id: user.id, kind: 'EMAIL', new_value: addr('pending'), token_hash: 'f'.repeat(64), expires_at: new Date(Date.now() + 3600000) } })

    assert.equal((await call(null, 'POST', '/api/auth/export', { password: PASSWORD })).status, 401)
    assert.equal((await call(token, 'POST', '/api/auth/export', {})).status, 400)
    assert.equal((await call(token, 'POST', '/api/auth/export', { password: PASSWORD })).json.code, 'TWO_STEP_CODE_REQUIRED')
    assert.equal((await call(token, 'POST', '/api/auth/export', { password: 'wrong-wrong', code: '123456' })).status, 403)
    assert.equal((await call(token, 'GET', '/api/auth/export')).status, 404, 'never a GET')

    const answer = await call(token, 'POST', '/api/auth/export', { password: PASSWORD, code: await freshCode(user.id) })
    assert.equal(answer.status, 200, answer.text)
    assert.match(answer.headers.get('content-disposition'), /^attachment; filename="qrcard-data-\d{8}\.json"$/)
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(answer.headers.get('cache-control'), 'no-store')
    assert.match(answer.headers.get('content-type'), /^application\/json/)
    const file = answer.json
    assert.equal(file.format, exporter.EXPORT_FORMAT)
    assert.deepEqual(Object.keys(file), ['format', 'generated_at', 'summary', 'data'])
    assert.deepEqual(Object.keys(file.data), exporter.SECTIONS.map((section) => section.key))
    assert.equal(file.data.account.email, user.email)
    assert.equal(file.data.account.username, user.username)
    assert.equal(file.data.profile.full_name, 'Test exa')
    assert.deepEqual(file.data.contacts.map((contact) => contact.name), [`Mine ${tag}`])
    assert.equal(file.data.access_requests.length, 1)
    assert.deepEqual(file.data.identity_changes.map((change) => change.kind), ['EMAIL'])
    assert.equal(file.summary.sections.find((section) => section.name === 'contacts').entries, 1)

    const stored = await row(user.id)
    for (const secret of [stored.password_hash, stored.totp_secret_enc, ...stored.totp_recovery_hashes, visitorToken, 'f'.repeat(64), `Theirs ${tag}`, 'not-yours@example.com', other.id]) {
      assert.ok(!answer.text.includes(secret), 'a secret or someone else\'s data is in the export')
    }
    assert.ok(!/password_hash|totp_secret|recovery_hashes|token_hash|reset_token|token_version|email_key|"token"|visitor_key|ip_hash|LOCK_|TWO_STEP_CHALLENGE|DATA_EXPORT/.test(answer.text))
    // Only the keys that are listed, for every section.
    for (const section of exporter.SECTIONS) {
      const rows = section.single ? [file.data[section.key]].filter(Boolean) : file.data[section.key]
      for (const item of rows) for (const key of Object.keys(item)) assert.ok(section.fields.includes(key), `${section.key}.${key} is not on the list`)
    }

    // Twice a day.
    assert.equal((await call(token, 'POST', '/api/auth/export', { password: PASSWORD, code: await freshCode(user.id) })).status, 200)
    const third = await call(token, 'POST', '/api/auth/export', { password: PASSWORD, code: await freshCode(user.id) })
    assert.equal(third.status, 429)
    assert.equal(third.json.code, 'EXPORT_LIMIT')
    assert.ok(third.json.retry_after > 0)
    // Two at once on a fresh account cannot both slip under the limit of the day's last one.
    const racer = await makeUser('exc')
    await prisma.identityChange.create({ data: { user_id: racer.id, kind: exporter.EXPORT_KIND, new_value: 'export', token_hash: 'none', expires_at: new Date(Date.now() + 3600000) } })
    const pair = await Promise.all([1, 2, 3].map(() => call(racer.token, 'POST', '/api/auth/export', { password: PASSWORD })))
    assert.equal(pair.filter((item) => item.status === 200).length, 1, pair.map((item) => item.status).join(','))
  })

  /* ── Mailbox key and language ────────────────────────────────────────── */

  await t.test('mailbox key: written where an address is set, used to find the mailbox, older rows still found', async () => {
    const keyed = await makeUser('mka', { email: `Key.Holder.${tag}@gmail.com`.toLowerCase() })
    assert.equal(keyed.email_key, `keyholder${tag}@gmail.com`)
    assert.equal((await identityStore.findUserByEmail(`keyholder${tag}+x@googlemail.com`)).id, keyed.id)
    // A row from before the key (or made by a script that does not write it) is found by spelling.
    const unkeyed = await makeUser('mkb', { email: `old.row.${tag}@gmail.com`, email_key: null })
    assert.equal((await identityStore.findUserByEmail(`oldrow${tag}@gmail.com`)).id, unkeyed.id)
    const plain = await makeUser('mkc', { email_key: null })
    assert.equal((await identityStore.findUserByEmail(plain.email.toUpperCase())).id, plain.id)
    // A stale key never makes a wrong match: the address decides.
    const stale = await makeUser('mkd', { email_key: identity.emailIdentityKey(keyed.email) })
    assert.deepEqual((await identityStore.findUsersByEmail(keyed.email)).map((user) => user.id), [keyed.id])
    assert.equal((await identityStore.findUsersByEmail(stale.email)).length, 0, 'documented: a row whose key is wrong is not found until the backfill corrects it')

    // The backfill's plan: fills what is missing, corrects what is wrong, counts shared mailboxes.
    const { plan } = require('../../../prisma/backfill-email-key')
    const result = plan([
      { id: '1', email: 'A.B@gmail.com', email_key: null },
      { id: '2', email: 'ab+x@googlemail.com', email_key: 'ab@gmail.com' },
      { id: '3', email: 'c@example.com', email_key: 'wrong@example.com' },
      { id: '4', email: null, email_key: 'left@example.com' },
      { id: '5', email: 'not an address', email_key: null },
    ])
    assert.deepEqual(result.changes, [{ id: '1', email_key: 'ab@gmail.com' }, { id: '3', email_key: 'c@example.com' }, { id: '4', email_key: null }])
    assert.equal(result.current, 1)
    assert.equal(result.unusable, 1)
    assert.deepEqual(result.shared, [{ key: 'ab@gmail.com', accounts: 2 }])

    // Sign-up by Google writes the key.
    googleAnswer = google(`G.Signup.${tag}@gmail.com`)
    const viaGoogle = await call(null, 'POST', '/api/auth/google', { credential: 'aaa.bbb.ccc' })
    googleAnswer = null
    made.push(viaGoogle.json.data.user.id)
    assert.equal((await row(viaGoogle.json.data.user.id)).email_key, `gsignup${tag}@gmail.com`)
  })

  await t.test('language: stored for the signed-in account', async () => {
    const user = await makeUser('lna')
    assert.equal((await call(null, 'PUT', '/api/auth/language', { language: 'ne' })).status, 401)
    assert.equal((await call(user.token, 'PUT', '/api/auth/language', { language: 'fr' })).status, 400)
    assert.equal((await call(user.token, 'PUT', '/api/auth/language', { language: 'ne', other: 1 })).status, 400)
    assert.equal((await call(user.token, 'PUT', '/api/auth/language', { language: 'ne' })).status, 200)
    assert.equal((await row(user.id)).language, 'ne')
    assert.equal(require('../../utils/language').languageOf(await row(user.id)), 'ne')
    assert.equal((await call(user.token, 'GET', '/api/auth/me')).json.data.language, 'ne')
  })
})
