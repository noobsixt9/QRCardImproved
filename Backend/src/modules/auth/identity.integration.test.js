/*
 * Usernames and email addresses against the real app and database (RUN_DB_TESTS=1): one name
 * in every letter case, one account per mailbox in every spelling, and the same answer from
 * every door an account can come in by. No email is sent (the mail service is switched off)
 * and Google is a stub. Every account is a throwaway tagged for this run and removed after.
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
  process.env.GOOGLE_CLIENT_ID = 'identity-test-client'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

// Letters only, so no generated name is ever "digits only" or starts with a digit run.
const tag = Array.from(crypto.randomBytes(6), (byte) => 'abcdefghijklmnopqrstuvwxyz'[byte % 26]).join('')
const DOMAIN = `id-${tag}.test`

test('identity: usernames and email addresses', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const bcrypt = require('bcrypt')
  const authService = require('./auth.service')
  const identityStore = require('../../utils/identityStore')
  const { signToken } = require('../../utils/jwt')

  const mine = { OR: [{ username: { contains: tag, mode: 'insensitive' } }, { email: { contains: tag, mode: 'insensitive' } }] }
  const realFetch = global.fetch
  let googleAnswer = null
  // Google's tokeninfo answer is a stub; every other request goes out as usual.
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://oauth2.googleapis.com/tokeninfo')) {
      return { ok: Boolean(googleAnswer), json: async () => googleAnswer }
    }
    return realFetch(url, options)
  }

  let server
  let clients = 0
  t.after(async () => {
    global.fetch = realFetch
    await prisma.oTP.deleteMany({ where: { email: { contains: tag, mode: 'insensitive' } } })
    await prisma.signupVerification.deleteMany({ where: { OR: [{ email: { contains: tag, mode: 'insensitive' } }, { username: { contains: tag, mode: 'insensitive' } }] } })
    await prisma.team.deleteMany({ where: { owner: mine } })
    await prisma.user.deleteMany({ where: mine })
    const left = await prisma.user.count({ where: mine })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway accounts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(token, method, path, body) {
    clients += 1
    const headers = { 'x-forwarded-for': `10.9.${(clients >> 8) & 255}.${clients & 255}` }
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
    return { status: res.status, json, text }
  }

  const name = (label) => `${label}_${tag}`.slice(0, 20)
  const PASSWORD = `pw-${tag}-A1`
  const CODE = '246810'

  /** An account written straight to the table, as rows from before these rules were. */
  async function legacyAccount({ username, email, role = 'USER', password = PASSWORD }) {
    return prisma.user.create({
      data: { username, email, role, is_verified: true, password_hash: await bcrypt.hash(password, 4), profile: { create: { full_name: `Identity ${username}` } } },
    })
  }

  const signupLink = require('./signup.link')
  /** The token each pending sign-up was given here (the real one is only ever emailed). */
  const tokens = new Map()

  /** Asks for a confirmation link and makes its token a known one. */
  async function requestSignup(email, username) {
    const asked = await call(null, 'POST', '/api/auth/register/request-link', { email, username, password: PASSWORD })
    if (asked.status === 200) {
      const token = signupLink.newToken()
      tokens.set(asked.json.data.email, token)
      tokens.set(email, token)
      await prisma.signupVerification.update({ where: { email: asked.json.data.email }, data: { otp_hash: signupLink.hashToken(token) } })
    }
    return asked
  }
  /** Presses "Confirm Account", then signs in: what a person does. → the confirm answer, with `data` as a sign-in gives it. */
  async function verifySignup(email) {
    const done = await call(null, 'POST', '/api/auth/register/confirm', { token: tokens.get(email) })
    if (done.status !== 201) return done
    assert.deepEqual(Object.keys(done.json.data), ['email'], 'confirming gives no session')
    const signedIn = await call(null, 'POST', '/api/auth/login', { email: done.json.data.email, password: PASSWORD })
    assert.equal(signedIn.status, 200, `sign in after confirming: ${signedIn.status}`)
    return { status: 201, json: { data: signedIn.json.data } }
  }
  async function signUp(email, username) {
    const asked = await requestSignup(email, username)
    assert.equal(asked.status, 200, `request ${email}: ${asked.status} ${asked.json?.message} ${JSON.stringify(asked.json?.errors || '')}`)
    const done = await verifySignup(email)
    assert.equal(done.status, 201, `verify ${email}: ${done.status} ${done.json?.message}`)
    return done.json.data
  }
  const login = (typed, password = PASSWORD) => call(null, 'POST', '/api/auth/login', { email: typed, password })
  const available = (username) => call(null, 'GET', `/api/auth/username-available?username=${encodeURIComponent(username)}`)
  const reasonOf = (res, field) => (res.json?.errors || []).find((e) => e.field === field)?.reason

  await t.test('sign-up stores the name and the address in lower case, and reports them so', async () => {
    const made = await signUp(`First.${tag}@ID-${tag.toUpperCase()}.Test`, name('First').replace('first', 'First'))
    assert.equal(made.user.username, name('first'))
    assert.equal(made.user.email, `first.${tag}@${DOMAIN}`)
    const row = await prisma.user.findUnique({ where: { id: made.user.id } })
    assert.equal(row.username, name('first'))
    assert.equal(row.email, `first.${tag}@${DOMAIN}`)
  })

  await t.test('a username in another letter case is the same username: refused', async () => {
    for (const typed of [name('first'), name('FIRST'), name('First'), name('fIrSt')]) {
      const res = await requestSignup(`other.${tag}@${DOMAIN}`, typed)
      assert.equal(res.status, 409, typed)
      assert.equal(res.json.message, 'Username already taken')
    }
    // By mobile number too: the same check.
    const byPhone = await call(null, 'POST', '/api/auth/register/phone/request-otp', { phone: '9619800001', username: name('FIRST') })
    assert.ok([409, 503].includes(byPhone.status), `phone sign-up: ${byPhone.status}`)
    if (byPhone.status === 409) assert.equal(byPhone.json.code, 'USERNAME_TAKEN')
  })

  await t.test('`Admin` cannot be registered, whatever its case or disguise; the seeded `admin` is untouched', async () => {
    for (const typed of ['Admin', 'ADMIN', 'admin', 'adm1n', 'Adm1n_', 'admin_ram', 'qrcard_official', 'Support', 'supp0rt', 'api', 'dashboard']) {
      const res = await requestSignup(`adm.${tag}@${DOMAIN}`, typed)
      assert.equal(res.status, 400, `${typed}: ${res.status}`)
      assert.ok(['reserved', 'underscores'].includes(reasonOf(res, 'username')), `${typed}: ${JSON.stringify(res.json.errors)}`)
    }
    for (const typed of ['ａｄｍｉｎ', 'аdmin', 'ad‍min', '‮nimda', 'ram thapa']) {
      const res = await requestSignup(`adm.${tag}@${DOMAIN}`, typed)
      assert.equal(res.status, 400, typed)
      assert.equal(reasonOf(res, 'username'), 'characters', typed)
    }
    const digits = await requestSignup(`adm.${tag}@${DOMAIN}`, '9800000000')
    assert.equal(reasonOf(digits, 'username'), 'digits')
    assert.equal(await prisma.signupVerification.count({ where: { email: `adm.${tag}@${DOMAIN}` } }), 0, 'nothing was stored for a refused name')
  })

  await t.test('an address in another letter case is the same account: refused', async () => {
    for (const typed of [`first.${tag}@${DOMAIN}`, `FIRST.${tag}@${DOMAIN}`, `First.${tag.toUpperCase()}@${DOMAIN.toUpperCase()}`, ` first.${tag}@${DOMAIN}. `]) {
      const res = await requestSignup(typed, name('second'))
      assert.equal(res.status, 409, typed)
      assert.equal(res.json.message, 'Email already taken')
    }
    assert.equal(await prisma.user.count({ where: { email: { equals: `first.${tag}@${DOMAIN}`, mode: 'insensitive' } } }), 1)
  })

  await t.test('addresses that are refused outright never reach the table', async () => {
    const cases = {
      [`"quoted.${tag}"@${DOMAIN}`]: 'format',
      [`Name <n.${tag}@${DOMAIN}>`]: 'format',
      [`n.${tag}@${DOMAIN}\r\nBcc: x@y.com`]: 'format',
      [`.n.${tag}@${DOMAIN}`]: 'local',
      [`n..${tag}@${DOMAIN}`]: 'local',
      [`n.${tag}@localhost`]: 'domain',
      [`n.${tag}@192.168.1.1`]: 'domain',
      [`n.${tag}@пример.рф`]: 'non_ascii',
      [`ñ.${tag}@${DOMAIN}`]: 'non_ascii',
      [`n.${tag}@xn--pple-43d.com`]: 'non_ascii',
    }
    for (const [typed, reason] of Object.entries(cases)) {
      const res = await requestSignup(typed, name('never'))
      assert.equal(res.status, 400, typed)
      assert.equal(reasonOf(res, 'email'), reason, typed)
    }
    assert.equal(await prisma.signupVerification.count({ where: { username: name('never') } }), 0)
  })

  await t.test('Gmail: dots, "+tags" and googlemail.com are one mailbox, so one account', async () => {
    const made = await signUp(`idt${tag}@gmail.com`, name('gm'))
    assert.equal(made.user.email, `idt${tag}@gmail.com`)
    const spellings = [`i.d.t.${tag}@gmail.com`, `idt${tag}+shop@gmail.com`, `IDT${tag.toUpperCase()}@GMAIL.com`, `idt${tag}@googlemail.com`, `I.dt${tag}+a+b@GoogleMail.com`]
    for (const typed of spellings) {
      const res = await requestSignup(typed, name('gmx'))
      assert.equal(res.status, 409, typed)
      assert.equal(res.json.message, 'Email already taken')
      // And each of them signs in to that one account.
      const signedIn = await login(typed)
      assert.equal(signedIn.status, 200, `login ${typed}: ${signedIn.json?.message}`)
      assert.equal(signedIn.json.data.user.id, made.user.id)
    }
    // Another provider's dots and tags are its own business: a different mailbox.
    const other = await requestSignup(`first+tag.${tag}@${DOMAIN}`, name('plus'))
    assert.equal(other.status, 200, other.json?.message)
  })

  await t.test('signing in: the address or the username in any letter case; a wrong password is the one generic answer', async () => {
    const id = (await prisma.user.findUnique({ where: { username: name('first') } })).id
    for (const typed of [`first.${tag}@${DOMAIN}`, `FIRST.${tag.toUpperCase()}@${DOMAIN.toUpperCase()}`, name('first'), name('FIRST'), ` ${name('First')} `]) {
      const res = await login(typed)
      assert.equal(res.status, 200, `${typed}: ${res.status} ${res.json?.message}`)
      assert.equal(res.json.data.user.id, id)
      assert.equal(res.json.data.user.username, name('first'))
    }
    for (const typed of [name('first'), `first.${tag}@${DOMAIN}`, name('nobody'), `nobody.${tag}@${DOMAIN}`]) {
      const res = await login(typed, 'not-the-password')
      assert.equal(res.status, 401, typed)
      assert.equal(res.json.message, 'Invalid email/username or password')
    }
    // Not an address, a number or a username: refused before any lookup.
    for (const typed of ['ａｄｍｉｎ', 'ram thapa', '014123456', 'a@b']) assert.equal((await login(typed)).status, 400, typed)
  })

  await t.test('a username never answers for someone else\'s number: digits are a number or nothing', async () => {
    const phone = '+9779619800002'
    const digits = await prisma.user.create({ data: { username: '9619800002', email: `digits.${tag}@${DOMAIN}`, is_verified: true, password_hash: await bcrypt.hash(PASSWORD, 4), profile: { create: {} } } })
    const owner = await prisma.user.create({ data: { username: name('numowner'), phone, phone_verified_at: new Date(), is_verified: true, password_hash: await bcrypt.hash(`${PASSWORD}-other`, 4), profile: { create: {} } } })
    try {
      // Typing the number reaches the account that number belongs to, never the one named like it.
      const asName = await login('9619800002', PASSWORD)
      assert.equal(asName.status, 401, 'the account whose USERNAME is those digits is not offered')
      const asNumber = await login('9619800002', `${PASSWORD}-other`)
      assert.equal(asNumber.status, 200)
      assert.equal(asNumber.json.data.user.id, owner.id)
      // It still signs in with its address, and nobody can newly take such a name.
      assert.equal((await login(`digits.${tag}@${DOMAIN}`)).json.data.user.id, digits.id)
      assert.equal((await available('9619800003')).json.data.reason, 'digits')
    } finally {
      await prisma.user.deleteMany({ where: { id: { in: [digits.id, owner.id] } } })
    }
  })

  await t.test('GET /api/auth/username-available: the answer sign-up itself would give', async () => {
    const free = await available(name('Free'))
    assert.deepEqual(free.json.data, { available: true, username: name('free') })
    for (const typed of [name('first'), name('FIRST')]) {
      const taken = await available(typed)
      assert.equal(taken.status, 200)
      assert.deepEqual(taken.json.data, { available: false, reason: 'taken', message: 'Username already taken' })
    }
    const expected = { Admin: 'reserved', adm1n: 'reserved', qrcard_help: 'reserved', dashboard: 'reserved', ab: 'too_short', ['a'.repeat(21)]: 'too_long', 'ram thapa': 'characters', 'аdmin': 'characters', _ram: 'underscores', 12345: 'digits', '': 'empty' }
    for (const [typed, reason] of Object.entries(expected)) {
      const res = await available(typed)
      assert.equal(res.status, 200, typed)
      assert.equal(res.json.data.available, false, typed)
      assert.equal(res.json.data.reason, reason, typed)
    }
    assert.equal((await call(null, 'GET', '/api/auth/username-available')).json.data.reason, 'empty')
    // It says nothing about addresses: an email typed as a "username" is just the wrong characters.
    const asEmail = await available(`first.${tag}@${DOMAIN}`)
    assert.deepEqual(Object.keys(asEmail.json.data).sort(), ['available', 'message', 'reason'])
    assert.equal(asEmail.json.data.reason, 'characters')
    assert.doesNotMatch(JSON.stringify(free.json) + JSON.stringify(asEmail.json), /@/)
    assert.equal((await available('x'.repeat(101))).status, 400, 'an absurdly long value is refused outright')
  })

  await t.test('public pages: any letter case is one profile, and the answer names the canonical address', async () => {
    for (const typed of [name('first'), name('FIRST'), name('First')]) {
      const res = await call(null, 'GET', `/api/profile/public/${typed}`)
      assert.equal(res.status, 200, typed)
      assert.equal(res.json.data.username, name('first'))
      assert.equal((await call(null, 'POST', `/api/profile/public/${typed}/view`, { src: 'link', vid: 'v'.repeat(16) })).status, 200, `view ${typed}`)
      const preview = await call(null, 'GET', `/api/preview/u/${typed}`)
      assert.equal(preview.status, 200)
      assert.match(preview.text, new RegExp(`/u/${name('first')}"`), 'the preview names the lower-case address')
      assert.doesNotMatch(preview.text, new RegExp(`/u/${name('FIRST')}"`))
    }
    // Every public write route of a profile finds the same owner.
    const upper = name('FIRST')
    const contact = await call(null, 'POST', `/api/contacts/public/${upper}`, { name: 'Visitor', email: `Visitor.${tag}@Example.com` })
    assert.ok([200, 201].includes(contact.status), `contact: ${contact.status} ${contact.json?.message}`)
    assert.notEqual((await call(null, 'POST', `/api/feedback/public/${upper}`, {})).status, 404, 'feedback finds the profile')
    assert.notEqual((await call(null, 'POST', `/api/appointments/public/${upper}`, {})).status, 404, 'appointments find the profile')
    assert.notEqual((await call(null, 'POST', `/api/inquiries/public/${upper}`, {})).status, 404, 'inquiries find the profile')
    assert.notEqual((await call(null, 'POST', `/api/profile/public/${upper}/access-request`, { name: 'V', contact: '9800000000' })).status, 404, 'access requests find the profile')
    assert.equal((await call(null, 'GET', `/api/queues/public/${upper}`)).status, 200)

    // Not the shape of a username: 404, the same as an unknown one.
    for (const typed of ['ａｄｍｉｎ', 'аdmin', 'ab', 'x'.repeat(21), 'ram%20thapa', `${name('first')}%00`, `${name('first')}%E2%80%8D`]) {
      assert.equal((await call(null, 'GET', `/api/profile/public/${typed}`)).status, 404, typed)
    }
    assert.equal((await call(null, 'GET', `/api/profile/public/${name('nobody')}`)).status, 404)
  })

  await t.test('accounts from before the rules: a mixed-case name keeps its page, its printed QR address and its sign-in', async () => {
    const legacy = await legacyAccount({ username: name('LegacyOne'), email: `Legacy.One.${tag}@${DOMAIN}` })
    const stored = name('LegacyOne')
    for (const typed of [stored, stored.toLowerCase(), stored.toUpperCase()]) {
      const page = await call(null, 'GET', `/api/profile/public/${typed}`)
      assert.equal(page.status, 200, `/u/${typed}`)
      assert.equal(page.json.data.username, stored)
      const signedIn = await login(typed)
      assert.equal(signedIn.status, 200, `login ${typed}`)
      assert.equal(signedIn.json.data.user.id, legacy.id)
    }
    for (const typed of [`Legacy.One.${tag}@${DOMAIN}`, `legacy.one.${tag}@${DOMAIN}`]) {
      assert.equal((await login(typed)).json.data?.user.id, legacy.id, typed)
    }
    // Nobody can register the same name or address in another letter case.
    assert.equal((await available(stored.toLowerCase())).json.data.reason, 'taken')
    assert.equal((await requestSignup(`new.${tag}@${DOMAIN}`, stored.toLowerCase())).status, 409)
    assert.equal((await requestSignup(`legacy.one.${tag}@${DOMAIN}`, name('newname'))).status, 409)

    // Two old accounts that differ only by case each keep their own exact address.
    const lower = await legacyAccount({ username: stored.toLowerCase(), email: `legacy.two.${tag}@${DOMAIN}` })
    assert.equal((await call(null, 'GET', `/api/profile/public/${stored}`)).json.data.username, stored)
    assert.equal((await call(null, 'GET', `/api/profile/public/${stored.toLowerCase()}`)).json.data.username, stored.toLowerCase())
    assert.equal((await login(stored)).json.data.user.id, legacy.id)
    assert.equal((await login(stored.toLowerCase())).json.data.user.id, lower.id)
    await prisma.user.deleteMany({ where: { id: { in: [legacy.id, lower.id] } } })
  })

  await t.test('at the same moment: many sign-ups for one mailbox in different spellings make exactly one account', async () => {
    const local = `par${tag}`
    const spellings = [
      `${local}@gmail.com`, `${local.slice(0, 2)}.${local.slice(2)}@gmail.com`, `${local}+a@gmail.com`, `${local.toUpperCase()}@gmail.com`,
      `${local}@googlemail.com`, `${local.slice(0, 4)}.${local.slice(4)}+b@googlemail.com`,
    ]
    const asked = []
    for (const [i, typed] of spellings.entries()) {
      const res = await requestSignup(typed, name(`par${'abcdefgh'[i]}`))
      assert.equal(res.status, 200, `${typed}: ${res.json?.message}`)
      asked.push(res.json.data.email)
    }
    assert.equal(new Set(asked).size, spellings.length - 1, 'each spelling but the upper-case twin is its own pending row')
    const results = await Promise.all([...new Set(asked)].map((email) => verifySignup(email)))
    const statuses = results.map((r) => r.status).sort()
    assert.deepEqual(statuses, [201, ...Array(results.length - 1).fill(409)], `statuses: ${statuses}`)
    // There is no code to guess any more: the old route is gone, and a made-up token opens nothing.
    assert.equal((await call(null, 'POST', '/api/auth/register/verify-otp', { email: asked[0], otp: '000000' })).status, 404)
    assert.equal((await call(null, 'POST', '/api/auth/register/confirm', { token: signupLink.newToken() })).status, 400)
    const rows = await prisma.user.findMany({ where: { OR: [{ email: { endsWith: '@gmail.com' } }, { email: { endsWith: '@googlemail.com' } }], username: { startsWith: 'par', contains: tag } } })
    assert.equal(rows.length, 1, 'exactly one account for the mailbox')
  })

  await t.test('at the same moment: many sign-ups for one username make exactly one account, and nobody gets an error page', async () => {
    const emails = Array.from({ length: 6 }, (_, i) => `race${i}.${tag}@${DOMAIN}`)
    for (const email of emails) assert.equal((await requestSignup(email, name('racer'))).status, 200)
    const statuses = (await Promise.all(emails.map((email) => verifySignup(email)))).map((r) => r.status).sort()
    assert.deepEqual(statuses, [201, 409, 409, 409, 409, 409])
    assert.equal(await prisma.user.count({ where: { username: name('racer') } }), 1)
  })

  await t.test('forgot password: a code goes to the account\'s own address only, and a reset changes ONE account', async () => {
    const account = await prisma.user.findUnique({ where: { username: name('gm') } })
    // Asked for with another spelling of the same Gmail inbox.
    const typed = `i.dt${tag}+reset@googlemail.com`
    assert.equal((await call(null, 'POST', '/api/auth/forgot-password', { email: typed })).status, 200)
    const rows = await prisma.oTP.findMany({ where: { email: { contains: tag }, purpose: 'PASSWORD_RESET' } })
    assert.deepEqual(rows.map((r) => r.email), [account.email], 'kept under the address on the account, not the one typed')

    // Two rows from before the rules that share one address: a reset must not change both.
    const twinA = await legacyAccount({ username: name('twina'), email: `Twin.${tag}@${DOMAIN}`, password: 'old-password-a' })
    const twinB = await legacyAccount({ username: name('twinb'), email: `twin.${tag}@${DOMAIN}`, password: 'old-password-b' })
    const address = `twin.${tag}@${DOMAIN}`
    await prisma.oTP.create({ data: { email: address, purpose: 'PASSWORD_RESET', code: authService.hashOtp(address, 'PASSWORD_RESET', CODE), expires_at: new Date(Date.now() + 600000) } })
    const { reset_token } = await authService.verifyOTP({ email: `TWIN.${tag}@${DOMAIN}`, code: CODE, purpose: 'PASSWORD_RESET' })
    await authService.resetPassword(reset_token, 'a-brand-new-password')
    const [afterA, afterB] = await Promise.all([twinA, twinB].map((u) => prisma.user.findUnique({ where: { id: u.id } })))
    const changed = [afterA, afterB].filter((u, i) => u.password_hash !== [twinA, twinB][i].password_hash)
    assert.equal(changed.length, 1, 'exactly one of the two accounts was changed')
    assert.equal(changed[0].id, twinA.id, 'the older of the two')
    await prisma.user.deleteMany({ where: { id: { in: [twinA.id, twinB.id] } } })
  })

  await t.test('Google sign-in: the address Google returns is matched by mailbox and stored in lower case', async () => {
    const info = (email, extra = {}) => ({ aud: 'identity-test-client', iss: 'accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email, email_verified: 'true', name: 'Admin Support', ...extra })
    const google = () => call(null, 'POST', '/api/auth/google', { credential: 'aaa.bbb.ccc' })

    googleAnswer = info(`Goo.${tag.toUpperCase()}+News@GoogleMail.com`)
    const first = await google()
    assert.equal(first.status, 200, first.json?.message)
    const created = await prisma.user.findUnique({ where: { id: first.json.data.user.id } })
    assert.equal(created.email, `goo.${tag}+news@googlemail.com`)
    assert.match(created.username, /^[a-z0-9]+(_[a-z0-9]+)*$/)
    assert.equal((await identityStore.usernameAvailability(created.username)).reason, 'taken')
    assert.doesNotMatch(created.username, /admin|support/, 'a name made from "Admin Support" is not a reserved one')
    await prisma.user.update({ where: { id: created.id }, data: { username: name('goo') } })

    // Every later sign-in with another spelling is that account.
    for (const email of [`goo${tag}@gmail.com`, `GOO.${tag}@Gmail.com`, `g.o.o.${tag}+x@googlemail.com`]) {
      googleAnswer = info(email)
      const again = await google()
      assert.equal(again.status, 200)
      assert.equal(again.json.data.user.id, created.id, email)
    }
    // An account that signed up by typing its address is found by Google's spelling of it.
    googleAnswer = info(`FIRST.${tag}@${DOMAIN.toUpperCase()}`)
    assert.equal((await google()).json.data.user.username, name('first'))

    // Ten first sign-ins at once for a new mailbox: one account.
    googleAnswer = info(`Many.${tag}@Gmail.com`, { name: `Many ${tag}` })
    const many = await Promise.all(Array.from({ length: 10 }, () => google()))
    assert.deepEqual([...new Set(many.map((r) => r.status))], [200])
    assert.equal(new Set(many.map((r) => r.json.data.user.id)).size, 1)
    assert.equal(await prisma.user.count({ where: { email: `many.${tag}@gmail.com` } }), 1)

    // An address this version does not take is refused, not stored.
    googleAnswer = info(`ñ.${tag}@gmail.com`)
    assert.equal((await google()).status, 400)
    googleAnswer = null
  })

  await t.test('Firebase sync: the provider\'s spelling is canonicalised, and a second sign-in joins the same account', async () => {
    const made = await authService.syncUser({ uid: `uid-a-${tag}`, email: `Sync.${tag}@${DOMAIN.toUpperCase()}`, email_verified: true, name: 'Sync' }, { username: name('sync') })
    assert.equal(made.is_new, true)
    assert.equal(made.user.email, `sync.${tag}@${DOMAIN}`)
    await prisma.user.update({ where: { id: made.user.id }, data: { firebase_uid: null } })
    const joined = await authService.syncUser({ uid: `uid-b-${tag}`, email: `SYNC.${tag}@${DOMAIN}`, email_verified: true }, { username: name('syncb') })
    assert.equal(joined.linked, true)
    assert.equal(joined.user.id, made.user.id)
    await assert.rejects(authService.syncUser({ uid: `uid-c-${tag}`, email: `sync.${tag}@${DOMAIN}`, email_verified: false }, { username: name('syncc') }), { code: 'EMAIL_UNVERIFIED' })
    await assert.rejects(authService.syncUser({ uid: `uid-d-${tag}`, email: `fresh.${tag}@${DOMAIN}`, email_verified: true }, { username: name('SYNC') }), { status: 409 })
    assert.equal(await prisma.user.count({ where: { email: `fresh.${tag}@${DOMAIN}` } }), 0)
  })

  await t.test('generated usernames are valid, lower-case, never reserved and never someone\'s', async () => {
    const identity = require('../../utils/identity')
    for (const from of ['Admin', 'Support', 'QRCard Official', 'सीता', '12345', 'A', '', `First ${tag}`, 'Ram  Bahadur--Thapa!!', 'x'.repeat(60)]) {
      const made = await authService.generateUniqueUsername(from)
      assert.equal(identity.usernameProblem(made), null, `${from} → ${made}`)
      assert.equal((await identityStore.usernameAvailability(made)).available, true, `${from} → ${made}`)
    }
    assert.equal(await authService.generateUniqueUsername('Ram Bahadur'), 'ram_bahadur')
    const second = await authService.generateUniqueUsername(name('First'))
    assert.notEqual(second, name('first'))
    assert.match(second, new RegExp(`^first_${tag.slice(0, 3)}`))
  })

  await t.test('admin-created accounts follow the same rules', async () => {
    const admin = await legacyAccount({ username: name('boss'), email: `boss.${tag}@${DOMAIN}`, role: 'ADMIN' })
    const create = (body) => call(signToken(admin), 'POST', '/api/admin/users', { password: PASSWORD, role: 'USER', ...body })

    const made = await create({ email: `Made.${tag}@${DOMAIN.toUpperCase()}`, username: name('Made') })
    assert.equal(made.status, 201, made.json?.message)
    assert.equal(made.json.data.username, name('made'))
    assert.equal(made.json.data.email, `made.${tag}@${DOMAIN}`)

    assert.equal((await create({ email: `MADE.${tag}@${DOMAIN}`, username: name('made2') })).json.code, 'EMAIL_TAKEN')
    assert.equal((await create({ email: `i.d.t${tag}+x@googlemail.com`, username: name('made3') })).json.code, 'EMAIL_TAKEN')
    assert.equal((await create({ email: `made4.${tag}@${DOMAIN}`, username: name('MADE') })).json.code, 'USERNAME_TAKEN')
    // An underscore is a letter here, not "any character": a_b does not collide with axb.
    assert.equal((await create({ email: `made5.${tag}@${DOMAIN}`, username: name('madex').replace('_', 'x') })).status, 201)
    assert.equal((await create({ email: `made6.${tag}@${DOMAIN}`, username: name('madex') })).status, 201)
    for (const username of ['Root', 'admin', 'Administrator', 'support_team', 'qrcard_admin', 'adm1n']) {
      const res = await create({ email: `made7.${tag}@${DOMAIN}`, username })
      assert.equal(res.status, 400, username)
      assert.match(res.json.message, /not available/)
    }
    const both = await Promise.all([1, 2, 3, 4].map(() => create({ email: `Twice.${tag}@${DOMAIN}`, username: name(`tw${crypto.randomBytes(2).toString('hex')}x`) })))
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409, 409, 409])
  })

  await t.test('teams: an invitation to A@x.com is one to a@x.com, and a card address is a name nobody else can take', async () => {
    const owner = await legacyAccount({ username: name('towner'), email: `towner.${tag}@${DOMAIN}` })
    const token = signToken(owner)
    const team = await call(token, 'POST', '/api/teams', { name: `Identity ${tag}` })
    assert.equal(team.status, 201, team.json?.message)
    const teamId = team.json.data.id

    const invited = await call(token, 'POST', `/api/teams/${teamId}/members`, { name: `Inv ${tag}`, email: `Invitee.${tag}@${DOMAIN.toUpperCase()}` })
    assert.equal(invited.status, 201, invited.json?.message)
    const member = await prisma.teamMember.findFirst({ where: { team_id: teamId, email: `invitee.${tag}@${DOMAIN}` } })
    assert.ok(member, 'stored in lower case')
    assert.equal(member.card_slug, `inv_${tag}`)
    // The same person again, typed differently: not a second invitation.
    const again = await call(token, 'POST', `/api/teams/${teamId}/members`, { name: `Inv ${tag}`, email: `INVITEE.${tag}@${DOMAIN}` })
    assert.notEqual(again.status, 201)
    assert.equal(await prisma.teamMember.count({ where: { team_id: teamId, email: { contains: 'invitee', mode: 'insensitive' } } }), 1)

    // The card address answers in any letter case, and cannot be registered as a username in any.
    for (const typed of [`inv_${tag}`, `INV_${tag.toUpperCase()}`, `Inv_${tag}`]) {
      const card = await call(null, 'GET', `/api/profile/public/${typed}`)
      assert.equal(card.status, 200, typed)
      assert.equal(card.json.data.username, `inv_${tag}`)
      assert.equal((await available(typed)).json.data.reason, 'taken', typed)
      assert.equal((await requestSignup(`thief.${tag}@${DOMAIN}`, typed)).status, 409, typed)
    }

    // The invited address's account, signed up in another letter case, is recognised as the invitee.
    const invitee = await signUp(`INVITEE.${tag}@${DOMAIN}`, name('invitee'))
    const raw = crypto.randomBytes(32).toString('hex')
    const { hashInviteToken } = require('../teams/team.public')
    await prisma.teamMember.update({ where: { id: member.id }, data: { invite_token_hash: hashInviteToken(raw) } })
    const seen = await call(invitee.token, 'GET', `/api/teams/invites/${raw}`)
    assert.equal(seen.status, 200, seen.json?.message)
    assert.equal(seen.json.data.viewer.email_matches, true)

    // A member whose name is a reserved word gets a plain address, never /u/admin.
    for (const [i, reservedName] of ['Admin', 'Support Team', 'QRCard Official', '2024'].entries()) {
      const res = await call(token, 'POST', `/api/teams/${teamId}/members`, { name: reservedName, email: `res${i}.${tag}@${DOMAIN}` })
      assert.equal(res.status, 201, `${reservedName}: ${res.json?.message}`)
      const row = await prisma.teamMember.findFirst({ where: { team_id: teamId, email: `res${i}.${tag}@${DOMAIN}` } })
      assert.match(row.card_slug, /^card(_[a-z0-9]+)?$/, `${reservedName} → ${row.card_slug}`)
    }
    await prisma.team.deleteMany({ where: { id: teamId } })
  })
})
