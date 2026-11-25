/* The pure parts of the email sign-up link: the token, what is stored, time, and the request bodies. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-for-signup-links-0123456789abcdef'
const test = require('node:test')
const assert = require('node:assert/strict')
const link = require('./signup.link')
const schema = require('./auth.schema')
const { deriveKey } = require('../../config/secrets')
const { needsPlanChoice, sanitizeUser } = require('../../utils/user')
const { signupConfirmEmail } = require('../../utils/emailTemplates')
const { linksAreLogged } = require('./auth.signup.service')

const NOW = Date.parse('2026-11-23T10:00:00.000Z')
const rowFor = (token, sentSecondsAgo = 0) => ({ otp_hash: link.hashToken(token), otp_expires: new Date(NOW - sentSecondsAgo * 1000 + link.LINK_TTL_MS) })

test('the times are the ones promised', () => {
  assert.equal(link.LINK_TTL_HOURS, 24)
  assert.equal(link.LINK_TTL_MS, 24 * 60 * 60 * 1000)
  assert.equal(link.RESEND_COOLDOWN_SECONDS, 60)
})

test('a token is 32 random bytes in base64url, different each time', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i += 1) {
    const token = link.newToken()
    assert.match(token, /^[A-Za-z0-9_-]{43}$/)
    assert.equal(Buffer.from(token, 'base64url').length, 32)
    assert.ok(link.isTokenShaped(token))
    seen.add(token)
  }
  assert.equal(seen.size, 200)
  for (const bad of ['', 'abc', link.newToken() + 'A', link.newToken().slice(1), `${link.newToken().slice(0, 42)}+`, null, undefined, 123456, {}, ['a']]) {
    assert.equal(link.isTokenShaped(bad), false, String(bad))
  }
})

test('what is stored is a keyed hash under its own key, never the token', () => {
  const token = link.newToken()
  const stored = link.hashToken(token)
  assert.match(stored, /^[0-9a-f]{64}$/)
  assert.ok(!stored.includes(token))
  assert.equal(link.hashToken(token), stored, 'the same token gives the same hash')
  assert.notEqual(link.hashToken(link.newToken()), stored)
  // Its own key: not the session key, not the code keys, not a bare SHA-256.
  const crypto = require('node:crypto')
  const under = (label) => crypto.createHmac('sha256', deriveKey(label)).update(token).digest('hex')
  assert.equal(stored, under('signup-link'))
  for (const other of ['session', 'otp-code', 'verification-code', 'visitor-key']) assert.notEqual(stored, under(other), other)
  assert.notEqual(stored, crypto.createHash('sha256').update(token).digest('hex'))
})

test('a token opens only its own row; an SMS sign-up row and a code hash open for nothing', () => {
  const token = link.newToken()
  const row = rowFor(token)
  assert.equal(link.tokenMatches(row, token), true)
  assert.equal(link.tokenMatches(row, link.newToken()), false)
  assert.equal(link.tokenMatches(null, token), false)
  assert.equal(link.tokenMatches(row, ''), false)
  assert.equal(link.tokenMatches({ otp_hash: 'sms' }, token), false)
  assert.equal(link.tokenMatches({ otp_hash: '$2b$10$abcdefghijklmnopqrstuuJ4k2n1YQx8mQ0b7mJ0mJ0mJ0mJ0mJ0m' }, token), false)
  assert.equal(link.sameHash('', ''), false)
  assert.equal(link.sameHash(row.otp_hash, row.otp_hash.toUpperCase()), false, 'only the stored form compares')
})

test('a link lasts 24 hours to the millisecond', () => {
  const token = link.newToken()
  assert.equal(link.linkExpiry(NOW).getTime(), NOW + 24 * 3600 * 1000)
  assert.equal(link.isExpired(rowFor(token), NOW), false)
  assert.equal(link.isExpired(rowFor(token, 24 * 3600 - 1), NOW), false)
  assert.equal(link.isExpired(rowFor(token, 24 * 3600), NOW), true)
  assert.equal(link.isExpired(rowFor(token, 25 * 3600), NOW), true)
  assert.equal(link.isExpired({}, NOW), true)
  assert.equal(link.isExpired(null, NOW), true)
})

test('another link may be sent a minute after the last one', () => {
  const token = link.newToken()
  assert.equal(link.secondsUntilResend(rowFor(token, 0), NOW), 60)
  assert.equal(link.secondsUntilResend(rowFor(token, 1), NOW), 59)
  assert.equal(link.secondsUntilResend(rowFor(token, 59), NOW), 1)
  assert.equal(link.secondsUntilResend(rowFor(token, 60), NOW), 0)
  assert.equal(link.secondsUntilResend(rowFor(token, 26 * 3600), NOW), 0, 'an expired row can be sent again at once')
  assert.equal(link.secondsUntilResend(null, NOW), 0)
  // A row whose expiry is further away than a link lasts (an older kind of row) never waits longer than the pause.
  assert.equal(link.secondsUntilResend({ otp_expires: new Date(NOW + 10 * link.LINK_TTL_MS) }, NOW), 60)
})

test('the link opens the confirmation page of the app, with the token and at most a referral code', () => {
  const token = link.newToken()
  for (const base of ['https://app.qrcard.example', 'https://app.qrcard.example/']) {
    const url = new URL(link.buildLink(base, token))
    assert.equal(url.origin, 'https://app.qrcard.example')
    assert.equal(url.pathname, '/confirm-account')
    assert.deepEqual([...url.searchParams.keys()], ['token'])
    assert.equal(url.searchParams.get('token'), token)
  }
  assert.equal(new URL(link.buildLink('http://localhost:5173', token, 'abc123xy')).searchParams.get('ref'), 'ABC123XY')
  for (const bad of ['', 'no', 'has space1', 'a&token=x', '<script>', 'waytoolongreferralcode', null, 42]) {
    assert.deepEqual([...new URL(link.buildLink('http://localhost:5173', token, bad)).searchParams.keys()], ['token'], String(bad))
  }
})

test('the request bodies are strict: a token is a token, and nothing extra rides along', () => {
  const token = link.newToken()
  assert.equal(schema.confirmSignupLinkSchema.safeParse({ token }).success, true)
  assert.equal(schema.confirmSignupLinkSchema.safeParse({ token, ref: 'ABC12345' }).success, true)
  assert.equal(schema.previewSignupLinkSchema.safeParse({ token }).success, true)
  for (const body of [{}, { token: '' }, { token: '123456' }, { token: `${token}x` }, { token: [token] }, { token, email: 'a@b.co' }, { token, otp: '123456' }, { token, role: 'ADMIN' }]) {
    assert.equal(schema.confirmSignupLinkSchema.safeParse(body).success, false, JSON.stringify(body))
  }
  assert.equal(schema.previewSignupLinkSchema.safeParse({ token, ref: 'ABC12345' }).success, false)

  assert.equal(schema.resendSignupLinkSchema.safeParse({ email: 'Someone@Example.com' }).data.email, 'someone@example.com')
  assert.equal(schema.resendSignupLinkSchema.safeParse({ email: 'someone@example.com', username: 'x' }).success, false)
  assert.equal(schema.resendSignupLinkSchema.safeParse({ email: 'not-an-address' }).success, false)

  const register = { email: 'someone@example.com', username: 'someone_new', password: 'long-enough-1' }
  assert.equal(schema.registerSchema.safeParse(register).success, true)
  assert.equal(schema.registerSchema.safeParse({ ...register, ref: 'ABC12345', recaptchaToken: 't' }).success, true)
  assert.equal(schema.registerSchema.safeParse({ ...register, role: 'ADMIN' }).success, false)
  assert.equal(schema.registerSchema.safeParse({ ...register, password: 'short' }).success, false)
  assert.equal(schema.registerSchema.safeParse({ ...register, password: 'x'.repeat(201) }).success, false)

  assert.equal(schema.planPromptDoneSchema.safeParse({}).success, true)
  assert.equal(schema.planPromptDoneSchema.safeParse({ plan_prompted_at: null }).success, false)
})

test('the link is written to the log only outside production, and only when asked for', () => {
  assert.equal(linksAreLogged({ NODE_ENV: 'development', LOG_SIGNUP_LINKS: '1' }), true)
  assert.equal(linksAreLogged({ LOG_SIGNUP_LINKS: '1' }), true)
  assert.equal(linksAreLogged({ NODE_ENV: 'production', LOG_SIGNUP_LINKS: '1' }), false)
  assert.equal(linksAreLogged({ NODE_ENV: 'development' }), false)
  assert.equal(linksAreLogged({ NODE_ENV: 'development', LOG_SIGNUP_LINKS: 'true' }), false)
  assert.equal(linksAreLogged({}), false)
})

test('the plan chooser is owed to an account that has not answered it, never to an admin', () => {
  assert.equal(needsPlanChoice({ role: 'USER', plan_prompted_at: null }), true)
  assert.equal(needsPlanChoice({ role: 'USER', plan_prompted_at: new Date() }), false)
  assert.equal(needsPlanChoice({ role: 'ADMIN', plan_prompted_at: null }), false)
  assert.equal(needsPlanChoice({ role: 'USER' }), false, 'a row read without the column sends nobody there')
  assert.equal(needsPlanChoice(null), false)
  assert.equal(sanitizeUser({ id: '1', email: 'a@b.co', username: 'a', role: 'USER', plan_prompted_at: null }).needs_plan_choice, true)
  assert.equal(sanitizeUser({ id: '1', email: 'a@b.co', username: 'a', role: 'USER', plan_prompted_at: new Date() }).needs_plan_choice, false)
  assert.ok(!('plan_prompted_at' in sanitizeUser({ id: '1', role: 'USER', plan_prompted_at: null })))
})

test('the email: a Confirm Account button, the link as text, the expiry, and what to do if it was not you', () => {
  const url = link.buildLink('https://app.qrcard.example', link.newToken())
  const html = signupConfirmEmail({ url, username: 'ram_thapa', expiresHours: link.LINK_TTL_HOURS })
  const shown = url.replace(/&/g, '&amp;')
  assert.ok(html.includes('>Confirm Account</a>'))
  assert.equal(html.split(`href="${shown}"`).length - 1, 2, 'the button and the plain link')
  assert.ok(html.includes(`>${shown}</a>`), 'the link is readable as text')
  assert.ok(html.includes('expires in 24 hours'))
  assert.ok(html.includes('If you did not sign up for QRCard, ignore this email'))
  assert.ok(html.includes('ram_thapa'))
  assert.ok(!/\d{6}/.test(html.replace(/#[0-9a-f]{6}/gi, '').replace(shown, '').replace(shown, '').replace(shown, '')), 'no 6-digit code anywhere')
})
