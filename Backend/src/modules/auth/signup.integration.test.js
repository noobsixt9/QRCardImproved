/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/auth/signup.integration.test.js
 *
 * Signing up with an email address, through the real app and database: the Register form asks
 * for a confirmation link, the link's token (POSTed by the confirmation page) makes the
 * account, and nothing signs anyone in. Then the first sign-in and the plan chooser flag.
 *
 * No email is sent (the mail service is switched off). The link is read the way a developer
 * reads it locally: LOG_SIGNUP_LINKS=1 makes the server write it to its log, and this test
 * listens to that log. Google is a stub. Every account is a throwaway, removed at the end.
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
  process.env.GOOGLE_CLIENT_ID = 'signup-test-client'
  process.env.LOG_SIGNUP_LINKS = '1'
  process.env.NODE_ENV = 'test'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = Array.from(crypto.randomBytes(6), (byte) => 'abcdefghijklmnopqrstuvwxyz'[byte % 26]).join('')
const DOMAIN = `su-${tag}.test`

test('email sign-up: a confirmation link, no session, then the first sign-in', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const bcrypt = require('bcrypt')
  const link = require('./signup.link')
  const { hashOtp } = require('./auth.service')

  const mine = { OR: [{ username: { contains: tag, mode: 'insensitive' } }, { email: { contains: tag, mode: 'insensitive' } }] }

  // The server's own log line is where a link can be read outside production.
  const logged = []
  const realLog = console.log
  console.log = (...args) => {
    if (typeof args[0] === 'string' && args[0].startsWith('[signup-link] ')) { logged.push(args[0]); return }
    realLog(...args)
  }
  const realFetch = global.fetch
  let googleAnswer = null
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/tokeninfo')) return { ok: Boolean(googleAnswer), json: async () => googleAnswer }
    return realFetch(url, options)
  }

  let server
  let clients = 0
  t.after(async () => {
    console.log = realLog
    global.fetch = realFetch
    await prisma.oTP.deleteMany({ where: { email: { contains: tag, mode: 'insensitive' } } })
    await prisma.signupVerification.deleteMany({ where: mine })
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
    const headers = { 'x-forwarded-for': `10.7.${(clients >> 8) & 255}.${clients & 255}`, ...extraHeaders }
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
  const PASSWORD = `pw-${tag}-A1`

  /** The link the server "emailed" to this address most recently, and the token in it. */
  function lastLink(email) {
    const line = [...logged].reverse().find((entry) => entry.startsWith(`[signup-link] ${email} `))
    assert.ok(line, `no link was issued for ${email}`)
    const url = new URL(line.split(' ')[2])
    return { url, token: url.searchParams.get('token') }
  }
  const register = (email, username, extra = {}) => call(null, 'POST', '/api/auth/register/request-link', { email, username, password: PASSWORD, ...extra })
  const confirm = (token, extra = {}) => call(null, 'POST', '/api/auth/register/confirm', { token, ...extra })
  const preview = (token) => call(null, 'POST', '/api/auth/register/link-preview', { token })
  const resend = (email) => call(null, 'POST', '/api/auth/register/resend-link', { email })
  const login = (typed, password = PASSWORD) => call(null, 'POST', '/api/auth/login', { email: typed, password })
  const pendingOf = (email) => prisma.signupVerification.findUnique({ where: { email } })
  const accountsOf = (email) => prisma.user.count({ where: { email } })
  /** As if the link had been sent this many seconds ago. */
  const age = (email, seconds) => prisma.signupVerification.update({ where: { email }, data: { otp_expires: new Date(Date.now() - seconds * 1000 + link.LINK_TTL_MS) } })

  await t.test('asking for a link stores a hash and answers with no token, link or code', async () => {
    const email = addr('first')
    const asked = await register(`First.${tag}@${DOMAIN.toUpperCase()}`, name('First'))
    assert.equal(asked.status, 200, asked.json?.message)
    assert.deepEqual(Object.keys(asked.json.data).sort(), ['email', 'email_sent', 'expires_at', 'resend_after'])
    assert.equal(asked.json.data.email, email)
    assert.equal(asked.json.data.email_sent, false, 'the mail service is off in this test')
    assert.equal(asked.json.data.resend_after, 60)
    const hours = (Date.parse(asked.json.data.expires_at) - Date.now()) / 3600000
    assert.ok(hours > 23.9 && hours <= 24, `the link lasts 24 hours (${hours})`)

    const { url, token } = lastLink(email)
    assert.equal(url.pathname, '/confirm-account')
    assert.deepEqual([...url.searchParams.keys()], ['token'])
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)
    assert.ok(!asked.text.includes(token), 'the token is not in the answer')

    const row = await pendingOf(email)
    assert.equal(row.otp_hash, link.hashToken(token))
    assert.ok(!JSON.stringify(row).includes(token), 'the token is not in the table')
    assert.equal(row.username, name('first'))
    assert.equal(await accountsOf(email), 0, 'nothing is created until the link is confirmed')
    // A pending sign-up is not an account: nobody can sign in with it.
    assert.equal((await login(email)).status, 401)
  })

  await t.test('opening the link does nothing: no route answers a GET, with or without the token', async () => {
    const email = addr('first')
    const { token } = lastLink(email)
    for (const path of [
      `/api/auth/register/confirm?token=${token}`, '/api/auth/register/confirm', `/api/auth/register/confirm/${token}`,
      `/api/auth/register/link-preview?token=${token}`, `/api/auth/register/request-link?token=${token}`, `/api/auth/register/resend-link?email=${email}`,
      `/confirm-account?token=${token}`, `/api/auth/confirm-account?token=${token}`,
    ]) {
      const res = await call(null, 'GET', path)
      assert.equal(res.status, 404, `GET ${path}: ${res.status}`)
    }
    // Nor does a token in the address of a POST with an empty body.
    assert.equal((await call(null, 'POST', `/api/auth/register/confirm?token=${token}`, {})).status, 400)
    assert.equal(await accountsOf(email), 0)
    assert.ok(await pendingOf(email), 'the link is still good after all that')
  })

  await t.test('the page can ask what the link will create, as often as it likes', async () => {
    const email = addr('first')
    const { token } = lastLink(email)
    for (let i = 0; i < 2; i += 1) {
      const seen = await preview(token)
      assert.equal(seen.status, 200)
      assert.deepEqual(Object.keys(seen.json.data).sort(), ['email', 'expires_at', 'username'])
      assert.equal(seen.json.data.email, email)
      assert.equal(seen.json.data.username, name('first'))
      assert.equal(seen.headers.get('cache-control'), 'no-store')
    }
    assert.equal(await accountsOf(email), 0, 'looking does not confirm')
  })

  await t.test('a wrong, malformed or extra-laden token is refused and creates nothing', async () => {
    const email = addr('first')
    const { token } = lastLink(email)
    const before = await prisma.user.count()
    const wrong = await confirm(link.newToken())
    assert.equal(wrong.status, 400)
    assert.equal(wrong.json.code, 'LINK_INVALID')
    assert.equal((await preview(link.newToken())).json.code, 'LINK_INVALID')
    for (const body of [{}, { token: '' }, { token: '123456' }, { token: `${token}A` }, { token: token.slice(0, 42) }, { token: [token] }, { token: { $ne: '' } }, { otp: '123456', email }, { token: 'sms' }]) {
      assert.equal((await call(null, 'POST', '/api/auth/register/confirm', body)).status, 400, JSON.stringify(body))
    }
    // Strict: a real token with anything else in the body is refused too, and stays unused.
    for (const extra of [{ email }, { role: 'ADMIN' }, { username: 'other' }, { password: 'another-password-1' }]) {
      assert.equal((await confirm(token, extra)).status, 400, JSON.stringify(extra))
    }
    assert.equal(await prisma.user.count(), before)
    assert.ok(await pendingOf(email))
  })

  await t.test('pressing Confirm creates one account and signs nobody in; the link then is used up', async () => {
    const email = addr('first')
    const { token } = lastLink(email)
    const done = await confirm(token)
    assert.equal(done.status, 201, done.json?.message)
    assert.deepEqual(done.json.data, { email })
    assert.equal(done.json.message, 'Your account is confirmed. Log in to continue.')
    assert.ok(!/token|eyJ/i.test(JSON.stringify(done.json.data)), 'no session in the answer')
    assert.equal(done.headers.get('set-cookie'), null)
    assert.equal(done.headers.get('authorization'), null)

    const row = await prisma.user.findFirst({ where: { email } })
    assert.equal(row.username, name('first'))
    assert.equal(row.role, 'USER')
    assert.equal(row.is_verified, true)
    assert.equal(row.is_active, true)
    assert.equal(row.plan_prompted_at, null)
    assert.equal(row.token_version, 0)
    assert.ok(await bcrypt.compare(PASSWORD, row.password_hash))
    assert.ok(await prisma.profile.findFirst({ where: { user_id: row.id } }), 'the profile exists')
    assert.equal(await pendingOf(email), null, 'the pending row went with it')

    const again = await confirm(token)
    assert.equal(again.status, 400)
    assert.equal(again.json.code, 'LINK_INVALID')
    assert.equal((await preview(token)).json.code, 'LINK_INVALID')
    assert.equal(await accountsOf(email), 1)

    // Registering the address again is refused: it has an account now.
    assert.equal((await register(email, name('firstb'))).status, 409)
  })

  await t.test('first sign-in: the plan chooser is owed until it is answered, on every sign-in', async () => {
    const email = addr('first')
    const first = await login(email)
    assert.equal(first.status, 200)
    assert.equal(first.json.data.user.needs_plan_choice, true)
    const session = first.json.data.token
    assert.equal((await call(session, 'GET', '/api/auth/me')).json.data.needs_plan_choice, true)
    // Signing in again before answering leads there again; by username too.
    assert.equal((await login(name('first'))).json.data.user.needs_plan_choice, true)

    assert.equal((await call(null, 'POST', '/api/auth/plan-prompt-done', {})).status, 401)
    assert.equal((await call(session, 'POST', '/api/auth/plan-prompt-done', { plan_prompted_at: null })).status, 400, 'strict body')
    const done = await call(session, 'POST', '/api/auth/plan-prompt-done', {})
    assert.equal(done.status, 200)
    assert.deepEqual(done.json.data, { needs_plan_choice: false })
    const at = (await prisma.user.findFirst({ where: { email } })).plan_prompted_at
    assert.ok(at instanceof Date)

    assert.equal((await call(session, 'GET', '/api/auth/me')).json.data.needs_plan_choice, false)
    assert.equal((await login(email)).json.data.user.needs_plan_choice, false)
    // Saying it twice changes nothing.
    assert.equal((await call(session, 'POST', '/api/auth/plan-prompt-done', {})).status, 200)
    assert.equal((await prisma.user.findFirst({ where: { email } })).plan_prompted_at.getTime(), at.getTime())
  })

  await t.test('an administrator is never sent to the plan chooser; an account an admin made is, once', async () => {
    const admin = await prisma.user.create({ data: { username: name('boss'), email: addr('boss'), role: 'ADMIN', is_verified: true, password_hash: await bcrypt.hash(PASSWORD, 4), profile: { create: {} } } })
    assert.equal(admin.plan_prompted_at, null)
    const asAdmin = await login(addr('boss'))
    assert.equal(asAdmin.json.data.user.needs_plan_choice, false)
    assert.equal((await call(asAdmin.json.data.token, 'GET', '/api/auth/me')).json.data.needs_plan_choice, false)

    const made = await call(asAdmin.json.data.token, 'POST', '/api/admin/users', { email: addr('made'), username: name('made'), password: PASSWORD, role: 'USER' })
    assert.ok([200, 201].includes(made.status), `admin creates a user: ${made.status} ${made.json?.message}`)
    assert.equal((await login(addr('made'))).json.data.user.needs_plan_choice, true)
  })

  await t.test('Google sign-up stays signed in and is owed the plan chooser by the same flag', async () => {
    googleAnswer = { aud: 'signup-test-client', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: `goo.${tag}@${DOMAIN}`, email_verified: 'true', name: 'Signup Test' }
    const google = () => call(null, 'POST', '/api/auth/google', { credential: 'aaa.bbb.ccc' })
    const first = await google()
    assert.equal(first.status, 200, first.json?.message)
    assert.ok(first.json.data.token, 'a Google sign-up is signed in at once, as before')
    assert.equal(first.json.data.user.needs_plan_choice, true)
    assert.equal((await google()).json.data.user.needs_plan_choice, true)
    await call(first.json.data.token, 'POST', '/api/auth/plan-prompt-done', {})
    assert.equal((await google()).json.data.user.needs_plan_choice, false)
    googleAnswer = null
  })

  await t.test('an expired link is refused, says so, and a new one can be asked for', async () => {
    const email = addr('late')
    assert.equal((await register(email, name('late'))).status, 200)
    const { token } = lastLink(email)
    await age(email, 24 * 3600 + 5)
    const tried = await confirm(token)
    assert.equal(tried.status, 400)
    assert.equal(tried.json.code, 'LINK_EXPIRED')
    assert.equal((await preview(token)).json.code, 'LINK_EXPIRED')
    assert.equal(await accountsOf(email), 0)

    // "Send a new link": the same request, a fresh token, and the expired one stays dead.
    const sent = await resend(email)
    assert.equal(sent.status, 200)
    await new Promise((resolve) => setTimeout(resolve, 150))
    const fresh = lastLink(email).token
    assert.notEqual(fresh, token)
    assert.equal((await confirm(token)).json.code, 'LINK_INVALID')
    assert.equal((await confirm(fresh)).status, 201)
    assert.equal(await accountsOf(email), 1)
    assert.equal((await login(email)).status, 200, 'the password chosen on the form still signs in')
  })

  await t.test('asking again answers the same whether or not anything is waiting, and pauses a minute', async () => {
    const email = addr('again')
    assert.equal((await register(email, name('again'))).status, 200)
    const original = lastLink(email).token
    const issued = logged.length

    const waiting = await resend(email)
    const nobody = await resend(addr('nobody'))
    const member = await resend(addr('first'))
    for (const res of [waiting, nobody, member]) {
      assert.equal(res.status, 200)
      assert.deepEqual(res.json, waiting.json, 'one answer for every address')
    }
    assert.deepEqual(waiting.json.data, { resend_after: 60 })
    await new Promise((resolve) => setTimeout(resolve, 150))
    // Within the minute nothing was sent, so the link in the inbox still works.
    assert.equal(logged.length, issued)
    assert.equal((await pendingOf(email)).otp_hash, link.hashToken(original))
    assert.equal(await pendingOf(addr('nobody')), null, 'asking creates nothing')

    // After the minute: a new link, and the one before it is dead.
    await age(email, 61)
    assert.deepEqual((await resend(email)).json, waiting.json)
    await new Promise((resolve) => setTimeout(resolve, 150))
    const fresh = lastLink(email).token
    assert.notEqual(fresh, original)
    assert.equal((await confirm(original)).json.code, 'LINK_INVALID')
    assert.equal(await accountsOf(email), 0)
    assert.equal((await preview(fresh)).status, 200)

    for (const body of [{}, { email: 'not-an-address' }, { email, username: 'x' }, { email, password: 'changed-password-1' }]) {
      assert.equal((await call(null, 'POST', '/api/auth/register/resend-link', body)).status, 400, JSON.stringify(body))
    }
  })

  await t.test('registering the address again replaces the request: the old link dies, the latest name and password win', async () => {
    const email = addr('twice')
    assert.equal((await register(email, name('twicea'))).status, 200)
    const old = lastLink(email).token
    const second = await call(null, 'POST', '/api/auth/register/request-link', { email, username: name('twiceb'), password: `second-${PASSWORD}` })
    assert.equal(second.status, 200)
    const latest = lastLink(email).token
    assert.notEqual(latest, old)
    assert.equal(await prisma.signupVerification.count({ where: { email } }), 1, 'one pending row per address')

    assert.equal((await confirm(old)).json.code, 'LINK_INVALID')
    assert.equal(await accountsOf(email), 0)
    // The page shows which name the link is about to create.
    assert.equal((await preview(latest)).json.data.username, name('twiceb'))
    assert.equal((await confirm(latest)).status, 201)
    const row = await prisma.user.findFirst({ where: { email } })
    assert.equal(row.username, name('twiceb'))
    assert.equal((await login(email)).status, 401, 'the first request\'s password is not the account\'s')
    assert.equal((await login(email, `second-${PASSWORD}`)).status, 200)
  })

  await t.test('a pending sign-up reserves nothing: a name or mailbox taken meanwhile is refused with a clear message', async () => {
    // Two people ask for the same username; the first to confirm has it.
    assert.equal((await register(addr('slow'), name('wanted'))).status, 200)
    const slow = lastLink(addr('slow')).token
    assert.equal((await register(addr('quick'), name('wanted'))).status, 200, 'a pending request does not block the name')
    assert.equal((await confirm(lastLink(addr('quick')).token)).status, 201)
    const lost = await confirm(slow)
    assert.equal(lost.status, 409)
    assert.equal(lost.json.code, 'USERNAME_TAKEN')
    assert.match(lost.json.message, new RegExp(`"${name('wanted')}" was taken`))
    assert.equal(await accountsOf(addr('slow')), 0)
    assert.equal(await pendingOf(addr('slow')), null, 'a request that can never be confirmed is dropped')
    assert.equal((await confirm(slow)).json.code, 'LINK_INVALID')
    // The address is free to register again with another name.
    assert.equal((await register(addr('slow'), name('slowb'))).status, 200)

    // The mailbox got an account by another door (Google) while the link was waiting.
    assert.equal((await register(addr('door'), name('door'))).status, 200)
    const door = lastLink(addr('door')).token
    await prisma.user.create({ data: { username: name('doorg'), email: addr('door'), is_verified: true, profile: { create: {} } } })
    const taken = await confirm(door)
    assert.equal(taken.status, 409)
    assert.equal(taken.json.code, 'EMAIL_TAKEN')
    assert.equal(await accountsOf(addr('door')), 1)
  })

  await t.test('at the same moment: many presses of one link make exactly one account', async () => {
    const email = addr('press')
    assert.equal((await register(email, name('press'))).status, 200)
    const { token } = lastLink(email)
    const results = await Promise.all(Array.from({ length: 8 }, () => confirm(token)))
    const statuses = results.map((res) => res.status).sort()
    assert.deepEqual(statuses, [201, 400, 400, 400, 400, 400, 400, 400], `statuses: ${statuses}`)
    for (const res of results.filter((r) => r.status === 400)) assert.equal(res.json.code, 'LINK_INVALID')
    assert.equal(await accountsOf(email), 1)
    assert.equal(await prisma.user.count({ where: { username: name('press') } }), 1)
  })

  await t.test('a referral code rides in the link and counts once the account is made', async () => {
    const inviter = await prisma.user.findFirst({ where: { email: addr('first') } })
    const code = require('../rewards/rewards.rules').newCode()
    await prisma.user.update({ where: { id: inviter.id }, data: { referral_code: code } })
    const email = addr('guest')
    assert.equal((await register(email, name('guest'), { ref: code.toLowerCase() })).status, 200)
    const { url, token } = lastLink(email)
    assert.equal(url.searchParams.get('ref'), code)
    assert.equal((await confirm(token, { ref: url.searchParams.get('ref') })).status, 201)
    assert.equal((await prisma.user.findFirst({ where: { email } })).referred_by_id, inviter.id)
    // A code that is not one never reaches the link, and never refuses the sign-up.
    assert.equal((await register(addr('guestb'), name('guestb'), { ref: 'x&token=evil' })).status, 200)
    assert.deepEqual([...lastLink(addr('guestb')).url.searchParams.keys()], ['token'])
  })

  await t.test('the old 6-digit path cannot create an account', async () => {
    const email = addr('code')
    const before = await prisma.user.count()
    // The routes are gone.
    assert.equal((await call(null, 'POST', '/api/auth/register/request-otp', { email, username: name('code'), password: PASSWORD })).status, 404)
    assert.equal((await call(null, 'POST', '/api/auth/register/verify-otp', { email, otp: '123456' })).status, 404)

    // A pending row whose stored value is a hash of a 6-digit code (as rows from before this
    // change were) opens for no code and no token.
    assert.equal((await register(email, name('code'))).status, 200)
    await prisma.signupVerification.update({ where: { email }, data: { otp_hash: await bcrypt.hash('123456', 4) } })
    for (const body of [{ token: '123456' }, { email, otp: '123456' }, { token: await bcrypt.hash('123456', 4) }]) {
      assert.equal((await call(null, 'POST', '/api/auth/register/confirm', body)).status, 400, JSON.stringify(body))
    }
    // The general code check still exists (password reset uses it). A correct REGISTRATION
    // code there proves nothing that makes an account.
    await prisma.oTP.create({ data: { email, code: hashOtp(email, 'REGISTRATION', '654321'), purpose: 'REGISTRATION', expires_at: new Date(Date.now() + 600000) } })
    const checked = await call(null, 'POST', '/api/auth/verify-otp', { email, code: '654321', purpose: 'REGISTRATION', recaptchaToken: 'x' })
    assert.equal(checked.status, 200)
    assert.deepEqual(checked.json.data, { verified: true })
    assert.equal(await accountsOf(email), 0)
    assert.equal(await prisma.user.count(), before)
    assert.equal((await login(email)).status, 401)
  })

  await t.test('links for one mailbox are limited wherever the requests come from; other addresses are not held up', async () => {
    const local = `lim${tag}`
    const spellings = [`${local}@gmail.com`, `${local.slice(0, 2)}.${local.slice(2)}@gmail.com`, `${local}+a@gmail.com`, `${local}@googlemail.com`, `${local}+b@gmail.com`, `${local.slice(0, 3)}.${local.slice(3)}@gmail.com`, `${local}+c@gmail.com`, `${local}+d@gmail.com`]
    const statuses = []
    for (const [i, typed] of spellings.entries()) statuses.push((await register(typed, name(`lim${'abcdefgh'[i]}`))).status)
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 200, 429, 429], `statuses: ${statuses}`)
    assert.equal((await register(addr('free'), name('free'))).status, 200)
    // A refused form (a taken username) uses nothing up.
    for (let i = 0; i < 8; i += 1) assert.equal((await register(addr('refused'), name('first'))).status, 409)
    assert.equal((await register(addr('refused'), name('refused'))).status, 200)
  })

  await t.test('old pending sign-ups are cleared away, SMS ones are left alone', async () => {
    const stale = addr('stale')
    await prisma.signupVerification.create({ data: { email: stale, username: name('stale'), password_hash: 'x', otp_hash: link.hashToken(link.newToken()), otp_expires: new Date(Date.now() - 8 * 24 * 3600 * 1000) } })
    const recent = addr('recent')
    await prisma.signupVerification.create({ data: { email: recent, username: name('recent'), password_hash: 'x', otp_hash: link.hashToken(link.newToken()), otp_expires: new Date(Date.now() - 2 * 24 * 3600 * 1000) } })
    const sms = await prisma.signupVerification.create({ data: { phone: '+9779600000000', username: name('smsrow'), password_hash: '', otp_hash: 'sms', otp_expires: new Date(Date.now() - 30 * 24 * 3600 * 1000) } })
    assert.equal((await register(addr('sweep'), name('sweep'))).status, 200)
    assert.equal(await pendingOf(stale), null)
    assert.ok(await pendingOf(recent), 'a link that ran out two days ago can still be asked for again')
    assert.ok(await prisma.signupVerification.findUnique({ where: { id: sms.id } }))
    await prisma.signupVerification.delete({ where: { id: sms.id } })
  })
})
