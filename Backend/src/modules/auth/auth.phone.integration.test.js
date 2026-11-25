/*
 * Mobile-number sign-up and sign-in against the real app and database (RUN_DB_TESTS=1).
 * No message is ever sent: the SMS transport is replaced by one that keeps what it was given.
 * Every number is a throwaway in a range kept for this file, and everything is removed after.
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
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
// +977 96 199 XXXXX: a block of 100,000 numbers nobody else in the suite uses.
const PREFIX = '+97796199'
let serial = crypto.randomInt(0, 90000)
const newPhone = () => { serial += 1; return `${PREFIX}${String(serial).padStart(5, '0')}` }

test('mobile number: sign up, sign in, reset, and the number on an account', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const bcrypt = require('bcrypt')
  const jwt = require('jsonwebtoken')
  const sms = require('../../utils/smsService')
  const codes = require('./auth.phone.codes')
  const phoneService = require('./auth.phone.service')
  const { signToken } = require('../../utils/jwt')

  const made = []
  const sent = []
  const realSend = sms.sendSms
  sms.sendSms = async ({ to, text }) => { sent.push({ to, text }); return { sent: true, logged: true, transport: 'test' } }
  const lastCode = (phone) => {
    const message = [...sent].reverse().find((m) => m.to === phone)
    return message ? /^(\d{6}) /.exec(message.text)[1] : null
  }
  const wrongFor = (code) => (code === '000000' ? '000001' : '000000')

  let server
  let clients = 0
  t.after(async () => {
    sms.sendSms = realSend
    await prisma.oTP.deleteMany({ where: { phone: { startsWith: PREFIX } } })
    await prisma.signupVerification.deleteMany({ where: { phone: { startsWith: PREFIX } } })
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: made } }, { phone: { startsWith: PREFIX } }, { username: { endsWith: `_${tag}` } }] } })
    const left = await prisma.user.count({ where: { OR: [{ phone: { startsWith: PREFIX } }, { username: { endsWith: `_${tag}` } }] } })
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
    const res = await fetch(base + path, { method, headers, body: payload })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }

  const name = (label) => `ph${label}_${tag}`.slice(0, 20)
  const ageRows = (phone, ms) => prisma.oTP.updateMany({ where: { phone }, data: { created_at: new Date(Date.now() - ms) } })

  /** A finished phone-only account, made through the two public routes. */
  async function signUp(label, { password } = {}) {
    const phone = newPhone()
    const asked = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone, username: name(label), ...(password ? { password } : {}) })
    assert.equal(asked.status, 200, `request: ${asked.status} ${asked.json?.message}`)
    const done = await call(null, 'POST', '/api/auth/register/phone/verify-otp', { phone, otp: lastCode(phone) })
    assert.equal(done.status, 201, `verify: ${done.status} ${done.json?.message}`)
    made.push(done.json.data.user.id)
    return { phone, id: done.json.data.user.id, username: name(label), token: done.json.data.token, password }
  }

  async function emailAccount(label, { role = 'USER', password = `pw-${tag}-${label}` } = {}) {
    const username = name(label)
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role, is_verified: true, password_hash: await bcrypt.hash(password, 4), profile: { create: { full_name: `Phone ${label}` } } },
    })
    made.push(user.id)
    return { id: user.id, username, email: user.email, password, token: signToken(user) }
  }

  await t.test('sign up: the code is hashed, wrong codes are refused, the right one makes a phone-only account and a normal session', async () => {
    const phone = newPhone()
    const typed = `0${phone.slice(4, 6)} ${phone.slice(6, 10)}-${phone.slice(10)}` // 096 1990-0001: normalised on the way in
    const asked = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone: typed, username: name('su') })
    assert.equal(asked.status, 200, asked.json?.message)
    assert.deepEqual(Object.keys(asked.json.data).sort(), ['dev_note', 'expires_at', 'phone', 'resend_after'])
    assert.equal(asked.json.data.phone, phone)
    assert.equal(asked.json.data.resend_after, 60)
    const ttl = Date.parse(asked.json.data.expires_at) - Date.now()
    assert.ok(ttl > 4.8 * 60000 && ttl <= 5 * 60000, 'five minutes')

    // One message, to that number, with the code and the product name and no link.
    const messages = sent.filter((m) => m.to === phone)
    assert.equal(messages.length, 1)
    const code = lastCode(phone)
    assert.match(messages[0].text, /QRCard/)
    assert.ok(!/https?:|www\./.test(messages[0].text))
    // The answer never carries the code, and the database holds only its hash.
    assert.ok(!asked.text.includes(code))
    const stored = await prisma.oTP.findMany({ where: { phone } })
    assert.equal(stored.length, 1)
    assert.match(stored[0].code, /^0:[0-9a-f]{64}$/)
    assert.equal(stored[0].email, null)
    const pending = await prisma.signupVerification.findFirst({ where: { phone } })
    assert.equal(pending.email, null)
    assert.ok(!JSON.stringify([stored, pending]).includes(code))

    // A wrong code: refused, counted, and no account.
    const wrong = await call(null, 'POST', '/api/auth/register/phone/verify-otp', { phone, otp: wrongFor(code) })
    assert.equal(wrong.status, 400)
    assert.equal(wrong.json.code, 'CODE_INVALID')
    assert.equal((await prisma.oTP.findFirst({ where: { phone } })).code.split(':')[0], '1')
    assert.equal(await prisma.user.count({ where: { phone } }), 0)

    const done = await call(null, 'POST', '/api/auth/register/phone/verify-otp', { phone, otp: code })
    assert.equal(done.status, 201, done.json?.message)
    assert.equal(done.headers.get('cache-control'), 'no-store')
    made.push(done.json.data.user.id)
    assert.deepEqual(Object.keys(done.json.data.user).sort(), ['email', 'id', 'needs_plan_choice', 'phone', 'role', 'username'])
    assert.equal(done.json.data.user.needs_plan_choice, true, 'a new account is owed the plan chooser')
    assert.equal(done.json.data.user.email, null)
    assert.equal(done.json.data.user.phone, phone)

    const user = await prisma.user.findUnique({ where: { id: done.json.data.user.id } })
    assert.equal(user.email, null)
    assert.equal(user.phone, phone)
    assert.ok(user.phone_verified_at instanceof Date)
    assert.equal(user.password_hash, null, 'no password was asked for, so there is none')
    assert.equal(user.role, 'USER')
    assert.equal(user.is_verified, true)
    assert.ok(await prisma.profile.findUnique({ where: { user_id: user.id } }), 'the profile exists')
    assert.equal(await prisma.signupVerification.count({ where: { phone } }), 0)

    // The session works everywhere a session does, and /me tells the settings page what it needs.
    const me = await call(done.json.data.token, 'GET', '/api/auth/me')
    assert.equal(me.status, 200)
    assert.equal(me.json.data.email, null)
    assert.equal(me.json.data.phone, phone)
    assert.equal(me.json.data.has_password, false)
    assert.equal((await call(done.json.data.token, 'GET', '/api/contacts')).status, 200)

    // Single use: the same code again is refused, and so is signing the number up twice.
    assert.equal((await call(null, 'POST', '/api/auth/register/phone/verify-otp', { phone, otp: code })).status, 400)
    const again = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone, username: name('su2') })
    assert.equal(again.status, 409)
    assert.equal(again.json.code, 'PHONE_TAKEN')
    const taken = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone: newPhone(), username: name('su') })
    assert.equal(taken.status, 409)
    assert.equal(taken.json.code, 'USERNAME_TAKEN')
  })

  await t.test('sign up refuses: landline, foreign number, short password, a team card address, the admin surface', async () => {
    const body = (extra) => ({ phone: newPhone(), username: name('rf'), ...extra })
    const landline = await call(null, 'POST', '/api/auth/register/phone/request-otp', body({ phone: '01-4123456' }))
    assert.equal(landline.status, 400)
    assert.match(landline.json.message, /Landline/)
    const foreign = await call(null, 'POST', '/api/auth/register/phone/request-otp', body({ phone: '+919812345678' }))
    assert.equal(foreign.status, 400)
    assert.match(foreign.json.message, /Only Nepali/)
    assert.equal((await call(null, 'POST', '/api/auth/register/phone/request-otp', body({ password: 'short' }))).status, 400)
    assert.equal((await call(null, 'POST', '/api/auth/register/phone/request-otp', body({ role: 'ADMIN' }))).status, 400)
    assert.equal(sent.filter((m) => m.to === '+97714123456').length, 0)

    // A card address a team gave one of its members is not free as a username.
    const owner = await emailAccount('rfo')
    const team = await prisma.team.create({ data: { name: `Phone Team ${tag}`, slug: `phone-team-${tag}`, owner_id: owner.id } })
    const heldSlug = name('held')
    await prisma.teamMember.create({ data: { team_id: team.id, user_id: owner.id, name: 'Owner', email: owner.email, role: 'OWNER', status: 'ACTIVE', card_slug: heldSlug, joined_at: new Date() } })
    const held = await call(null, 'POST', '/api/auth/register/phone/request-otp', body({ username: heldSlug }))
    assert.equal(held.status, 409)
    assert.equal(held.json.code, 'USERNAME_TAKEN')
    await prisma.team.delete({ where: { id: team.id } })

    // The admin address never creates an account (service level: the surface comes from the Origin).
    const phone = newPhone()
    await phoneService.requestSignupCode({ phone, username: name('rfa') })
    await assert.rejects(phoneService.verifySignupCode({ phone, otp: lastCode(phone) }, { surface: 'admin' }), (err) => err.status === 400)
    assert.equal(await prisma.user.count({ where: { phone } }), 0)
  })

  await t.test('sign up with a password, and a referral code handled as for an email sign-up', async () => {
    const inviter = await emailAccount('inv')
    await prisma.user.update({ where: { id: inviter.id }, data: { referral_code: `PH${tag}`.toUpperCase().slice(0, 10) } })
    const code = (await prisma.user.findUnique({ where: { id: inviter.id } })).referral_code

    const phone = newPhone()
    const password = `secret-${tag}`
    assert.equal((await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone, username: name('pw'), password })).status, 200)
    const done = await call(null, 'POST', '/api/auth/register/phone/verify-otp', { phone, otp: lastCode(phone), ref: code })
    assert.equal(done.status, 201, done.json?.message)
    made.push(done.json.data.user.id)
    const user = await prisma.user.findUnique({ where: { id: done.json.data.user.id } })
    assert.ok(await bcrypt.compare(password, user.password_hash))
    const { normaliseCode } = require('../rewards/rewards.rules')
    assert.equal(user.referred_by_id, normaliseCode(code) ? inviter.id : null)

    // With a password the number works in place of the email on the ordinary sign-in route.
    const national = phone.slice(4)
    const byPassword = await call(null, 'POST', '/api/auth/login', { email: national, password })
    assert.equal(byPassword.status, 200, byPassword.json?.message)
    assert.equal(byPassword.json.data.user.id, user.id)
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: `+977 ${national}`, password })).status, 200)
    const bad = await call(null, 'POST', '/api/auth/login', { email: national, password: 'not-the-password' })
    assert.equal(bad.status, 401)
    assert.equal(bad.json.message, 'Invalid email/username or password')
    // A number with no account, and a phone-only account with no password: the same refusal.
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: newPhone(), password })).status, 401)
    const noPassword = await signUp('np')
    assert.equal((await call(null, 'POST', '/api/auth/login', { email: noPassword.phone, password: '' + password })).status, 401)
  })

  await t.test('sign in by code: the session is the one an email sign-in gives', async () => {
    const account = await signUp('in', { password: `secret-${tag}` })
    await ageRows(account.phone, 2 * 60000)
    const asked = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: account.phone })
    assert.equal(asked.status, 200, asked.json?.message)
    const code = lastCode(account.phone)
    assert.ok(!asked.text.includes(code))
    const done = await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: code })
    assert.equal(done.status, 200, done.json?.message)
    assert.equal(done.headers.get('cache-control'), 'no-store')
    assert.equal(done.json.data.user.id, account.id)

    const byCode = jwt.decode(done.json.data.token)
    const byPassword = jwt.decode((await call(null, 'POST', '/api/auth/login', { email: account.phone, password: account.password })).json.data.token)
    assert.deepEqual(Object.keys(byCode).sort(), Object.keys(byPassword).sort(), 'the same claims')
    for (const claim of ['sub', 'id', 'username', 'role', 'type', 'ver', 'iss', 'aud']) assert.deepEqual(byCode[claim], byPassword[claim], claim)
    assert.equal(byCode.exp - byCode.iat, byPassword.exp - byPassword.iat, 'the same lifetime')
    assert.equal(byCode.ver, 0)
    assert.notEqual(byCode.jti, byPassword.jti)
    assert.equal((await call(done.json.data.token, 'GET', '/api/auth/me')).status, 200)

    // "Sign out everywhere" ends a code session like any other.
    assert.equal((await call(done.json.data.token, 'POST', '/api/auth/logout-all', { include_this_device: true })).status, 200)
    assert.equal((await call(done.json.data.token, 'GET', '/api/auth/me')).status, 401)
    // Used once.
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: code })).status, 400)
  })

  await t.test('enumeration: a number with an account and one without get the same answers, and only one gets a message', async () => {
    const account = await signUp('en')
    await ageRows(account.phone, 2 * 60000)
    const unknown = newPhone()
    const before = sent.length

    const known = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: account.phone })
    const stranger = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: unknown })
    const shape = (res) => ({ status: res.status, message: res.json.message, keys: Object.keys(res.json.data).sort(), resend_after: res.json.data.resend_after, dev_note: res.json.data.dev_note })
    assert.deepEqual(shape(stranger), shape(known))
    assert.equal(sent.length, before + 1)
    assert.equal(sent[sent.length - 1].to, account.phone)

    // The stranger's row looks like any other in the table, and behaves like one.
    const decoy = await prisma.oTP.findFirst({ where: { phone: unknown } })
    assert.match(decoy.code, /^0:[0-9a-f]{64}$/)
    const wrongKnown = await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: wrongFor(lastCode(account.phone)) })
    const wrongStranger = await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: unknown, otp: '123456' })
    assert.deepEqual([wrongStranger.status, wrongStranger.json], [wrongKnown.status, wrongKnown.json])

    // Asking again too soon: the same 429 for both, with the wait.
    const soonKnown = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: account.phone })
    const soonStranger = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: unknown })
    assert.equal(soonKnown.status, 429)
    assert.equal(soonKnown.json.code, 'SMS_LIMIT')
    assert.ok(soonKnown.json.retry_after > 50 && soonKnown.json.retry_after <= 60)
    assert.equal(soonKnown.headers.get('retry-after'), String(soonKnown.json.retry_after))
    assert.deepEqual([soonStranger.status, soonStranger.json.code, soonStranger.json.message], [soonKnown.status, soonKnown.json.code, soonKnown.json.message])
    assert.equal(sent.length, before + 1, 'a refused request sends nothing')

    // "Forgot password" by number answers the same way too.
    await ageRows(account.phone, 2 * 60000)
    await ageRows(unknown, 2 * 60000)
    const forgotKnown = await call(null, 'POST', '/api/auth/forgot-password', { phone: account.phone })
    const forgotStranger = await call(null, 'POST', '/api/auth/forgot-password', { phone: unknown })
    assert.deepEqual(shape(forgotStranger), shape(forgotKnown))
    assert.equal(forgotKnown.status, 200)
    assert.equal(sent.length, before + 2)
  })

  await t.test('code lifecycle: expiry, five wrong attempts, replacement by a newer code', async () => {
    const account = await signUp('lc')
    const { phone } = account
    await prisma.oTP.deleteMany({ where: { phone } })

    // Expired: a code issued six minutes ago.
    const old = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN' }, { now: new Date(Date.now() - 6 * 60000) })
    await assert.rejects(phoneService.verifyLoginCode({ phone, otp: old.code }), (err) => err.status === 400 && err.code === 'CODE_INVALID')
    // One issued 4 minutes 50 seconds ago still works.
    await prisma.oTP.deleteMany({ where: { phone } })
    const fresh = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN' }, { now: new Date(Date.now() - 290000) })
    assert.ok((await phoneService.verifyLoginCode({ phone, otp: fresh.code })).token)

    // Five wrong attempts kill the code: the right one is refused afterwards.
    await prisma.oTP.deleteMany({ where: { phone } })
    const guarded = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN' })
    const errors = []
    for (let i = 0; i < 5; i += 1) {
      await phoneService.verifyLoginCode({ phone, otp: wrongFor(guarded.code) }).catch((err) => errors.push(err.code))
    }
    assert.deepEqual(errors, ['CODE_INVALID', 'CODE_INVALID', 'CODE_INVALID', 'CODE_INVALID', 'CODE_LOCKED'])
    await assert.rejects(phoneService.verifyLoginCode({ phone, otp: guarded.code }), (err) => err.status === 400 && err.code === 'CODE_LOCKED')
    assert.equal((await prisma.oTP.findUnique({ where: { id: guarded.id } })).code.split(':')[0], '5')

    // A newer code replaces the older one; a code for one purpose is useless for another.
    await prisma.oTP.deleteMany({ where: { phone } })
    const first = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN' }, { now: new Date(Date.now() - 120000) })
    const second = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN' })
    if (first.code !== second.code) {
      await assert.rejects(phoneService.verifyLoginCode({ phone, otp: first.code }), (err) => err.code === 'CODE_INVALID')
    }
    await assert.rejects(codes.consumeCode({ phone, purpose: 'PHONE_RESET', code: second.code }), (err) => err.code === 'CODE_INVALID')
    assert.ok((await phoneService.verifyLoginCode({ phone, otp: second.code })).token)
    assert.equal((await prisma.oTP.findUnique({ where: { id: second.id } })).code, 'used')
    assert.equal((await prisma.oTP.findUnique({ where: { id: first.id } })).code, 'void')
  })

  await t.test('SMS pumping: cooldown, 5 an hour and 10 a day per number, counted in the database across purposes', async () => {
    const phone = newPhone()
    const at = (minutesAgo) => ({ now: new Date(Date.now() - minutesAgo * 60000) })
    const reason = (promise) => promise.then(() => 'sent', (err) => `${err.status}:${err.limit}`)

    // Five in the last hour, for different purposes (decoys count like real ones).
    await codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true }, at(50))
    await codes.issueCode({ phone, purpose: 'PHONE_SIGNUP' }, at(40))
    await codes.issueCode({ phone, purpose: 'PHONE_RESET', decoy: true }, at(30))
    await codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true }, at(20))
    await codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true }, at(10))
    assert.equal(await reason(codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true })), '429:hour')
    assert.equal(await prisma.oTP.count({ where: { phone } }), 5, 'a refused request stores nothing')

    // Over HTTP, from a network address that has asked for nothing before: still refused.
    const before = sent.length
    const http = await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone })
    assert.equal(http.status, 429)
    assert.equal(http.json.code, 'SMS_LIMIT')
    assert.match(http.json.message, /Too many codes were sent to this number/)
    assert.ok(http.json.retry_after > 0)
    const signup = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone, username: name('pump') })
    assert.equal(signup.status, 429)
    assert.equal(await prisma.signupVerification.count({ where: { phone } }), 0, 'no pending sign-up is kept')
    assert.equal(sent.length, before)

    // The count is rows in the database: a "restart" (a fresh look at the table) changes nothing.
    const { sendDecision } = codes
    const rows = await prisma.oTP.findMany({ where: { phone }, select: { created_at: true } })
    assert.equal(sendDecision(rows.map((r) => r.created_at)).reason, 'hour')

    // Ten in a day.
    await prisma.oTP.deleteMany({ where: { phone } })
    for (let i = 0; i < 10; i += 1) await codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true }, at(90 + i * 60))
    assert.equal(await reason(codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true })), '429:day')
    // Rows older than a day are dropped the next time the number is asked about.
    await prisma.oTP.updateMany({ where: { phone }, data: { created_at: new Date(Date.now() - 25 * 3600000) } })
    assert.equal(await reason(codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: true })), 'sent')
    assert.equal(await prisma.oTP.count({ where: { phone } }), 1)

    // Two requests at the same moment: one message, not two.
    const racer = newPhone()
    const results = await Promise.all([1, 2, 3].map(() => reason(codes.issueCode({ phone: racer, purpose: 'PHONE_LOGIN', decoy: true }))))
    assert.deepEqual(results.sort(), ['429:cooldown', '429:cooldown', 'sent'])
  })

  await t.test('per network address: the sixth request for a code in ten minutes is refused whatever the numbers are', async () => {
    const from = { 'x-forwarded-for': '10.250.0.77' }
    const statuses = []
    const before = sent.length
    for (let i = 0; i < 6; i += 1) {
      clients += 1
      const res = await fetch(`${base}/api/auth/login/phone/request-otp`, { method: 'POST', headers: { 'content-type': 'application/json', ...from }, body: JSON.stringify({ phone: newPhone() }) })
      statuses.push(res.status)
    }
    assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429])
    assert.equal(sent.length, before, 'none of those numbers has an account')
  })

  await t.test('production without an SMS provider: 503, and nothing is stored', async () => {
    const account = await signUp('pr')
    await prisma.oTP.deleteMany({ where: { phone: account.phone } })
    const fresh = newPhone()
    const before = sent.length
    const env = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      const refused = (err) => err.status === 503 && err.code === 'SMS_UNAVAILABLE' && err.message === 'SMS is not set up'
      await assert.rejects(phoneService.requestSignupCode({ phone: fresh, username: name('prn') }), refused)
      await assert.rejects(phoneService.requestLoginCode({ phone: account.phone }), refused)
      await assert.rejects(phoneService.requestLoginCode({ phone: fresh }), refused, 'the same for a number with no account')
      await assert.rejects(phoneService.requestResetCode({ phone: account.phone }), refused)
      await assert.rejects(phoneService.requestLinkCode(account.id, { phone: fresh }), refused)
    } finally {
      process.env.NODE_ENV = env
    }
    assert.equal(await prisma.oTP.count({ where: { phone: { in: [fresh, account.phone] } } }), 0)
    assert.equal(await prisma.signupVerification.count({ where: { phone: fresh } }), 0)
    assert.equal(sent.length, before)
  })

  await t.test('a message that fails to leave takes its code and its pending sign-up with it', async () => {
    const phone = newPhone()
    const working = sms.sendSms
    sms.sendSms = async () => { const err = new Error('The text message could not be sent. Please try again.'); err.status = 502; err.code = 'SMS_FAILED'; throw err }
    try {
      const res = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone, username: name('fl') })
      assert.equal(res.status, 502)
      assert.equal(res.json.code, 'SMS_FAILED')
    } finally {
      sms.sendSms = working
    }
    assert.equal(await prisma.oTP.count({ where: { phone } }), 0)
    assert.equal(await prisma.signupVerification.count({ where: { phone } }), 0)
  })

  await t.test('deactivated accounts and the admin surface', async () => {
    const account = await signUp('de')
    await prisma.user.update({ where: { id: account.id }, data: { is_active: false } })
    await ageRows(account.phone, 2 * 60000)
    // The request is answered as for anyone; only the proved code is told the account is off.
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: account.phone })).status, 200)
    const wrong = await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: wrongFor(lastCode(account.phone)) })
    assert.equal(wrong.status, 400)
    const right = await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: lastCode(account.phone) })
    assert.equal(right.status, 403)
    assert.equal(right.json.message, 'Account has been deactivated')
    assert.equal(right.json.data, undefined)
    // The token it got at sign-up is refused as well.
    assert.equal((await call(account.token, 'GET', '/api/auth/me')).status, 403)

    // On the admin address an ordinary account gets a decoy (no message) and can never finish.
    const user = await signUp('adu')
    await prisma.oTP.deleteMany({ where: { phone: user.phone } })
    const before = sent.length
    const asked = await phoneService.requestLoginCode({ phone: user.phone }, { surface: 'admin' })
    assert.deepEqual(Object.keys(asked).sort(), ['dev_note', 'expires_at', 'phone', 'resend_after'])
    assert.equal(sent.length, before, 'nothing was sent')
    // Even with a real code for that number (asked for on the app address), the admin address refuses.
    await prisma.oTP.deleteMany({ where: { phone: user.phone } })
    await phoneService.requestLoginCode({ phone: user.phone }, { surface: 'app' })
    await assert.rejects(phoneService.verifyLoginCode({ phone: user.phone, otp: lastCode(user.phone) }, { surface: 'admin' }), (err) => err.status === 400 && err.code === 'CODE_INVALID')

    // An ADMIN with a number signs in there, and the session is an admin-surface one.
    const boss = await emailAccount('adb', { role: 'ADMIN' })
    const bossPhone = newPhone()
    await prisma.user.update({ where: { id: boss.id }, data: { phone: bossPhone, phone_verified_at: new Date() } })
    await phoneService.requestLoginCode({ phone: bossPhone }, { surface: 'admin' })
    const session = await phoneService.verifyLoginCode({ phone: bossPhone, otp: lastCode(bossPhone) }, { surface: 'admin' })
    const claims = jwt.decode(session.token)
    assert.equal(claims.role, 'ADMIN')
    assert.equal(claims.surface, 'admin')
    // And on the app address the same admin gets an app session.
    await prisma.oTP.deleteMany({ where: { phone: bossPhone } })
    await phoneService.requestLoginCode({ phone: bossPhone }, { surface: 'app' })
    assert.equal(jwt.decode((await phoneService.verifyLoginCode({ phone: bossPhone, otp: lastCode(bossPhone) }, { surface: 'app' })).token).surface, 'app')
  })

  await t.test('password reset by SMS: the code gives a reset token, the new password works and old sessions end', async () => {
    const account = await signUp('rs')
    await ageRows(account.phone, 2 * 60000)
    const asked = await call(null, 'POST', '/api/auth/forgot-password', { phone: account.phone.slice(4) })
    assert.equal(asked.status, 200, asked.json?.message)
    const code = lastCode(account.phone)
    assert.ok(!asked.text.includes(code))

    const wrong = await call(null, 'POST', '/api/auth/verify-otp', { phone: account.phone, code: wrongFor(code), purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })
    assert.equal(wrong.status, 400)
    // A sign-in code route does not take a reset code.
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: account.phone, otp: code })).status, 400)

    const verified = await call(null, 'POST', '/api/auth/verify-otp', { phone: account.phone, code, purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })
    assert.equal(verified.status, 200, verified.json?.message)
    const resetToken = verified.json.data.reset_token
    assert.match(resetToken, /^[0-9a-f]{64}$/)
    assert.notEqual((await prisma.user.findUnique({ where: { id: account.id } })).reset_token, resetToken, 'only its hash is stored')
    assert.equal((await call(null, 'POST', '/api/auth/verify-otp', { phone: account.phone, code, purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })).status, 400, 'single use')

    const password = `fresh-${tag}-pw`
    assert.equal((await call(null, 'POST', '/api/auth/reset-password', { token: resetToken, password })).status, 200)
    assert.equal((await call(account.token, 'GET', '/api/auth/me')).status, 401, 'the session from before the reset has ended')
    const signedIn = await call(null, 'POST', '/api/auth/login', { email: account.phone, password })
    assert.equal(signedIn.status, 200)
    assert.equal((await call(signedIn.json.data.token, 'GET', '/api/auth/me')).json.data.has_password, true)

    // The email reset of another account is untouched by any of this, and an empty body is refused.
    assert.equal((await call(null, 'POST', '/api/auth/forgot-password', {})).status, 400)
    assert.equal((await call(null, 'POST', '/api/auth/verify-otp', { code: '123456', purpose: 'PASSWORD_RESET', recaptchaToken: 'x' })).status, 400)
  })

  await t.test('the number on a signed-in account: add, change, remove, with a notice each time', async () => {
    const account = await emailAccount('lk')
    const notices = () => prisma.notification.findMany({ where: { user_id: account.id, type: 'ACCOUNT' }, orderBy: { created_at: 'asc' } })
    const settle = () => new Promise((resolve) => setTimeout(resolve, 150))

    // Signed out, or with a bad body: refused before anything is sent.
    assert.equal((await call(null, 'POST', '/api/auth/phone/request-otp', { phone: newPhone() })).status, 401)
    assert.equal((await call(null, 'POST', '/api/auth/phone/verify-otp', { phone: newPhone(), otp: '123456' })).status, 401)
    assert.equal((await call(null, 'DELETE', '/api/auth/phone')).status, 401)
    assert.equal((await call(account.token, 'POST', '/api/auth/phone/request-otp', { phone: '014123456' })).status, 400)
    assert.equal((await call(account.token, 'DELETE', '/api/auth/phone')).status, 400, 'there is no number yet')

    // Add.
    const first = newPhone()
    const asked = await call(account.token, 'POST', '/api/auth/phone/request-otp', { phone: first })
    assert.equal(asked.status, 200, asked.json?.message)
    const code = lastCode(first)
    assert.ok(!asked.text.includes(code))
    // The code is bound to the account that asked: nobody else can use it for that number.
    const other = await emailAccount('lk2')
    assert.equal((await call(other.token, 'POST', '/api/auth/phone/verify-otp', { phone: first, otp: code })).status, 400)
    assert.equal((await prisma.user.findUnique({ where: { id: other.id } })).phone, null)
    const added = await call(account.token, 'POST', '/api/auth/phone/verify-otp', { phone: first, otp: code })
    assert.equal(added.status, 200, added.json?.message)
    assert.equal(added.json.data.change, 'added')
    assert.equal(added.json.data.phone, first)
    const afterAdd = await prisma.user.findUnique({ where: { id: account.id } })
    assert.equal(afterAdd.phone, first)
    assert.equal(afterAdd.token_version, 0, 'adding a way to sign in ends no session')
    assert.equal((await call(account.token, 'GET', '/api/auth/me')).json.data.phone, first)
    // It now signs the account in.
    await ageRows(first, 2 * 60000)
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: first })).status, 200)
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/verify-otp', { phone: first, otp: lastCode(first) })).json.data.user.id, account.id)

    // The same number again, and a number another account has: refused.
    const same = await call(account.token, 'POST', '/api/auth/phone/request-otp', { phone: first })
    assert.equal(same.status, 400)
    assert.equal(same.json.code, 'SAME_NUMBER')
    const taken = await call(other.token, 'POST', '/api/auth/phone/request-otp', { phone: first })
    assert.equal(taken.status, 409)
    assert.equal(taken.json.code, 'PHONE_TAKEN')

    // Change.
    const second = newPhone()
    assert.equal((await call(account.token, 'POST', '/api/auth/phone/request-otp', { phone: second })).status, 200)
    const changed = await call(account.token, 'POST', '/api/auth/phone/verify-otp', { phone: second, otp: lastCode(second) })
    assert.equal(changed.status, 200, changed.json?.message)
    assert.equal(changed.json.data.change, 'changed')
    assert.equal((await prisma.user.findUnique({ where: { id: account.id } })).phone, second)
    // The old number no longer signs anyone in.
    await ageRows(first, 2 * 60000)
    const beforeOld = sent.length
    assert.equal((await call(null, 'POST', '/api/auth/login/phone/request-otp', { phone: first })).status, 200)
    assert.equal(sent.length, beforeOld, 'no message to the number that was replaced')

    // Remove (this account has an email address, so it can still sign in).
    const removed = await call(account.token, 'DELETE', '/api/auth/phone')
    assert.equal(removed.status, 200, removed.json?.message)
    const afterRemove = await prisma.user.findUnique({ where: { id: account.id } })
    assert.equal(afterRemove.phone, null)
    assert.equal(afterRemove.phone_verified_at, null)

    await settle()
    const list = await notices()
    assert.deepEqual(list.map((n) => n.title), ['Mobile Number Added', 'Mobile Number Changed', 'Mobile Number Removed'])
    assert.match(list[1].body, /If this was not you/)
    assert.ok(!JSON.stringify(list).includes(second.slice(6, 11)), 'numbers are masked in notices')
    // They show in the owner's bell.
    const bell = await call(account.token, 'GET', '/api/notifications')
    assert.equal(bell.status, 200)
    assert.ok(bell.text.includes('Mobile Number Removed'))

    // A phone-only account cannot remove its only way in, but can change it.
    const only = await signUp('lk3')
    const refused = await call(only.token, 'DELETE', '/api/auth/phone')
    assert.equal(refused.status, 409)
    assert.equal(refused.json.code, 'LAST_SIGN_IN_METHOD')
    assert.equal((await prisma.user.findUnique({ where: { id: only.id } })).phone, only.phone)
    const next = newPhone()
    assert.equal((await call(only.token, 'POST', '/api/auth/phone/request-otp', { phone: next })).status, 200)
    assert.equal((await call(only.token, 'POST', '/api/auth/phone/verify-otp', { phone: next, otp: lastCode(next) })).status, 200)
    await settle()
    const told = await prisma.notification.findMany({ where: { user_id: only.id, type: 'ACCOUNT' } })
    assert.deepEqual(told.map((n) => n.title), ['Mobile Number Changed'], 'told in the app; there is no address to email')
  })

  await t.test('deleting an account with neither a password nor an email asks for the username', async () => {
    const account = await signUp('dl')
    const none = await call(account.token, 'DELETE', '/api/auth/delete-account', {})
    assert.equal(none.status, 400)
    assert.equal(none.json.code, 'USERNAME_REQUIRED')
    assert.ok(!/Google/.test(none.json.message))
    assert.equal((await call(account.token, 'DELETE', '/api/auth/delete-account', { username: 'someone_else' })).status, 400)
    assert.equal((await call(account.token, 'DELETE', '/api/auth/delete-account', { username: account.username })).status, 200)
    assert.equal(await prisma.user.count({ where: { id: account.id } }), 0)
    // The number is free again.
    assert.equal((await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone: account.phone, username: name('dl2') })).status, 429, 'still inside the resend cooldown of that number')

    // Changing a password that does not exist points to "Forgot Password", not to Google.
    const noPassword = await signUp('dl3')
    const change = await call(noPassword.token, 'POST', '/api/auth/change-password', { current_password: 'whatever1', new_password: 'whatever2' })
    assert.equal(change.status, 400)
    assert.match(change.json.message, /Forgot Password/)
  })

  await t.test('an account with no email: orders, notifications, admin list, search and export, team invitations', async () => {
    const account = await signUp('ne')
    const admin = await emailAccount('nea', { role: 'ADMIN' })
    await prisma.profile.update({ where: { user_id: account.id }, data: { full_name: 'Phone Only Person', phone: '9800000000' } })

    // Places a print order.
    const quote = { design_config: { template: 'classic' }, qr_type: 'ONLINE', quantity: 100, delivery_zone: 'KATHMANDU_VALLEY', notes: 'Name: Phone Only\nPhone: 9800000000\nAddress: Kathmandu' }
    const qr = await call(account.token, 'POST', '/api/qr/online', {})
    assert.ok(qr.status === 200 || qr.status === 201, `QR: ${qr.status} ${qr.text.slice(0, 200)}`)
    const placed = await call(account.token, 'POST', '/api/orders', quote)
    assert.equal(placed.status, 201, `${placed.status} ${placed.text.slice(0, 300)}`)
    const orderId = placed.json.data.id || placed.json.data.order?.id
    assert.ok(orderId, 'the order was made')
    assert.equal((await call(account.token, 'GET', `/api/orders/${orderId}`)).status, 200)
    assert.equal((await call(account.token, 'GET', '/api/orders')).status, 200)

    // The admin confirms it: the confirmation email is skipped (no address), the notice in the app is made.
    const { sendOrderConfirmationEmail } = require('../../utils/mailService')
    assert.deepEqual(await sendOrderConfirmationEmail({ id: orderId }, { email: null, username: account.username }, null), { sent: false, reason: 'no_email' })
    const confirmed = await call(admin.token, 'PATCH', `/api/admin/orders/${orderId}/status`, { status: 'CONFIRMED' })
    assert.equal(confirmed.status, 200, `${confirmed.status} ${confirmed.text.slice(0, 300)}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
    const bell = await call(account.token, 'GET', '/api/notifications')
    assert.equal(bell.status, 200)
    assert.ok(await prisma.notification.count({ where: { user_id: account.id, type: 'ORDER' } }) >= 1, 'the order notice is in the app')
    assert.ok(bell.text.includes(orderId) || bell.text.includes('Order'), 'and the bell lists it')
    // The emailer has nobody to write to, and says so instead of failing.
    const { deliver } = require('../notifications/notification.email')
    const row = await prisma.notification.findFirst({ where: { user_id: account.id } })
    const mailed = await deliver(row, {})
    assert.equal(mailed.sent, false)

    // The vendor's job sheet and the customer's receipt are built without an address.
    const templates = require('../../utils/emailTemplates')
    const order = await prisma.printingOrder.findUnique({ where: { id: orderId } })
    const customer = { username: account.username, email: null, phone: account.phone, profile: { full_name: 'Phone Only Person' } }
    assert.match(templates.vendorOrderEmail(order, customer, { name: 'Press' }), /Not given/)
    assert.ok(templates.vendorOrderEmail(order, customer, { name: 'Press' }).includes(account.phone))
    assert.ok(templates.orderReceiptEmail(order, customer).length > 100)

    // Admin: the list, searching by the number, the detail page, the orders list and the export.
    const digits = account.phone.slice(-7)
    const listed = await call(admin.token, 'GET', `/api/admin/users?q=${digits}`)
    assert.equal(listed.status, 200, listed.text.slice(0, 300))
    const rows = listed.json.data.users || listed.json.data
    const mine = rows.find((u) => u.id === account.id)
    assert.ok(mine, 'found by searching for its number')
    assert.equal(mine.email, null)
    assert.equal(mine.account_phone, account.phone)
    assert.equal((await call(admin.token, 'GET', `/api/admin/users/${account.id}`)).status, 200)
    const exported = await call(admin.token, 'GET', `/api/admin/users/export.csv?q=${digits}`)
    assert.equal(exported.status, 200)
    assert.ok(exported.text.split('\r\n')[0].endsWith('Sign-In Mobile'))
    assert.ok(exported.text.includes(account.phone))
    const orders = await call(admin.token, 'GET', `/api/admin/orders?q=${digits}`)
    assert.equal(orders.status, 200, orders.text.slice(0, 300))
    assert.ok(orders.text.includes(orderId), 'the order is found by the customer\'s number')
    assert.equal((await call(admin.token, 'GET', `/api/admin/orders/${orderId}`)).status, 200)

    // A team invitation is sent to an email address; a phone-only account can still open and accept the link.
    const owner = await emailAccount('neo')
    const team = await prisma.team.create({ data: { name: `Invite Team ${tag}`, slug: `invite-team-${tag}`, owner_id: owner.id } })
    const { newInvite } = require('../teams/team.public')
    const invite = newInvite()
    await prisma.teamMember.create({ data: { team_id: team.id, name: 'Phone Only Person', email: `invited_${tag}@qrcard.test`, status: 'INVITED', invite_token_hash: invite.invite_token_hash, invite_expires: invite.invite_expires, invited_at: invite.invited_at } })
    const seen = await call(account.token, 'GET', `/api/teams/invites/${invite.token}`)
    assert.equal(seen.status, 200, seen.text.slice(0, 300))
    assert.equal(seen.json.data.viewer.email_matches, false)
    const unconfirmed = await call(account.token, 'POST', `/api/teams/invites/${invite.token}/accept`, {})
    assert.equal(unconfirmed.status, 409)
    assert.equal(unconfirmed.json.code, 'EMAIL_MISMATCH')
    const accepted = await call(account.token, 'POST', `/api/teams/invites/${invite.token}/accept`, { confirm_different_email: true })
    assert.equal(accepted.status, 200, accepted.text.slice(0, 300))
    assert.equal((await prisma.teamMember.findFirst({ where: { team_id: team.id, user_id: account.id } })).status, 'ACTIVE')
    await prisma.team.delete({ where: { id: team.id } })

    // A phone-only account can start its own team: its member row gets an address that can never receive mail.
    const solo = await signUp('nes')
    const made = await call(solo.token, 'POST', '/api/teams', { name: `Solo Team ${tag}` })
    assert.equal(made.status, 201, made.text.slice(0, 300))
    const ownerRow = await prisma.teamMember.findFirst({ where: { user_id: solo.id } })
    assert.ok(ownerRow.email.endsWith('@no-email.invalid'))
    await prisma.team.deleteMany({ where: { owner_id: solo.id } })
  })
})
