/* The pure parts of the mobile-number sign-in: limits, stored form, request bodies, notices. */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-for-phone-codes-0123456789abcdef'
const test = require('node:test')
const assert = require('node:assert/strict')
const codes = require('./auth.phone.codes')
const schema = require('./auth.phone.schema')
const authSchema = require('./auth.schema')
const { phoneNotice } = require('./auth.phone.notices')
const { hashOtp } = require('./auth.service')

const NOW = Date.parse('2026-11-23T10:00:00.000Z')
const ago = (seconds) => new Date(NOW - seconds * 1000)
const MIN = 60
const HOUR = 3600

test('the limits are the ones promised', () => {
  assert.deepEqual({ ...codes.LIMITS }, { CODE_TTL_MS: 300000, MAX_WRONG_ATTEMPTS: 5, RESEND_COOLDOWN_MS: 60000, PER_HOUR: 5, PER_DAY: 10 })
})

test('a code is 6 digits, zero-padded, and different each time', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i += 1) {
    const code = codes.generateCode()
    assert.match(code, /^\d{6}$/)
    seen.add(code)
  }
  assert.ok(seen.size > 190)
})

test('resend cooldown: 60 seconds between messages to one number', () => {
  assert.deepEqual(codes.sendDecision([], NOW), { ok: true })
  assert.deepEqual(codes.sendDecision([ago(10)], NOW), { ok: false, reason: 'cooldown', retryAfter: 50 })
  assert.deepEqual(codes.sendDecision([ago(59)], NOW), { ok: false, reason: 'cooldown', retryAfter: 1 })
  assert.deepEqual(codes.sendDecision([ago(60)], NOW), { ok: true })
})

test('SMS pumping: 5 messages an hour to one number, then no more until the oldest is an hour old', () => {
  const four = [ago(50 * MIN), ago(40 * MIN), ago(30 * MIN), ago(20 * MIN)]
  assert.equal(codes.sendDecision(four, NOW).ok, true)
  const five = [...four, ago(10 * MIN)]
  assert.deepEqual(codes.sendDecision(five, NOW), { ok: false, reason: 'hour', retryAfter: 10 * MIN })
  // The order the rows come back in does not matter.
  assert.equal(codes.sendDecision([...five].reverse(), NOW).reason, 'hour')
  // Once the oldest of the five is over an hour old there is room again.
  assert.equal(codes.sendDecision([ago(61 * MIN), ...five.slice(1)], NOW).ok, true)
})

test('SMS pumping: 10 messages a day to one number', () => {
  const spread = Array.from({ length: 10 }, (_, i) => ago((i + 2) * HOUR))
  assert.deepEqual(codes.sendDecision(spread, NOW), { ok: false, reason: 'day', retryAfter: 13 * HOUR })
  assert.equal(codes.sendDecision(spread.slice(1), NOW).ok, true)
  // Rows older than a day, from the future, or unreadable are not counted.
  assert.equal(codes.sendDecision([...spread.slice(1), ago(25 * HOUR), new Date(NOW + 5000), 'nonsense'], NOW).ok, true)
})

test('what is stored is a keyed hash bound to the number, the purpose and the account, never the code', () => {
  const base = { phone: '+9779800000001', purpose: 'PHONE_LOGIN', code: '123456' }
  const hash = codes.hashCode(base)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.ok(!hash.includes('123456'))
  assert.equal(codes.hashCode(base), hash)
  assert.notEqual(codes.hashCode({ ...base, code: '123457' }), hash)
  assert.notEqual(codes.hashCode({ ...base, phone: '+9779800000002' }), hash)
  assert.notEqual(codes.hashCode({ ...base, purpose: 'PHONE_RESET' }), hash, 'a sign-in code cannot reset a password')
  assert.notEqual(codes.hashCode({ ...base, purpose: 'PHONE_LINK', bind: 'user-a' }), codes.hashCode({ ...base, purpose: 'PHONE_LINK', bind: 'user-b' }))
  // Its own key: not the one the emailed codes are hashed with.
  assert.notEqual(hash, hashOtp('+9779800000001', 'PHONE_LOGIN', '123456'))
})

test('a stored row is read as attempts and hash, or as nothing', () => {
  const hash = 'a'.repeat(64)
  assert.deepEqual(codes.readStored(`0:${hash}`), { attempts: 0, hash })
  assert.deepEqual(codes.readStored(`4:${hash}`), { attempts: 4, hash })
  for (const dead of ['used', 'void', '', null, hash, `x:${hash}`, '0:abc']) assert.equal(codes.readStored(dead), null)
})

test('request bodies: the number is normalised, landlines and foreign numbers are refused, unknown fields too', () => {
  const ok = schema.phoneSignupRequestSchema.parse({ phone: '98 0000 0001', username: 'sita_01' })
  assert.deepEqual(ok, { phone: '+9779800000001', username: 'sita_01' })
  assert.equal(schema.phoneSignupRequestSchema.parse({ phone: '9800000001', username: 'sita_01', password: '' }).password, undefined, 'an empty password is no password')
  assert.equal(schema.phoneSignupRequestSchema.parse({ phone: '9800000001', username: 'sita_01', password: 'longenough' }).password, 'longenough')

  const message = (body, s = schema.phoneSignupRequestSchema) => s.safeParse(body).error?.errors[0]?.message
  assert.equal(message({ phone: '9800000001', username: 'sita_01', password: 'short' }), 'Password must be at least 8 characters')
  assert.match(message({ phone: '014123456', username: 'sita_01' }), /Landline/)
  assert.match(message({ phone: '+919800000001', username: 'sita_01' }), /Only Nepali/)
  assert.equal(message({ phone: '9800000001', username: 'no spaces' }), 'Username can only contain letters, numbers, and underscores')
  assert.equal(message({ phone: '9800000001', username: 'ab' }), 'Username must be at least 3 characters')
  assert.equal(schema.phoneSignupRequestSchema.safeParse({ phone: '9800000001', username: 'sita_01', role: 'ADMIN' }).success, false)
  assert.equal(schema.phoneLoginRequestSchema.safeParse({}).success, false)
  assert.equal(schema.phoneLoginVerifySchema.safeParse({ phone: '9800000001', otp: '12345' }).success, false)
  assert.equal(schema.phoneLoginVerifySchema.safeParse({ phone: '9800000001', otp: '12345a' }).success, false)
  assert.deepEqual(schema.phoneLoginVerifySchema.parse({ phone: '+977-9800000001', otp: '123456' }), { phone: '+9779800000001', otp: '123456' })
  assert.equal(schema.phoneLinkVerifySchema.safeParse({ phone: '9800000001', otp: '123456', user_id: 'x' }).success, false)
  // A referral code is never a reason to refuse.
  assert.equal(schema.phoneSignupVerifySchema.parse({ phone: '9800000001', otp: '123456', ref: { evil: true } }).ref, undefined)
})

test('the older routes: sign in with a number, forgot password and its code take an email OR a number', () => {
  assert.equal(authSchema.loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success, true)
  assert.equal(authSchema.loginSchema.safeParse({ email: '9800000001', password: 'x' }).success, true)
  // A username signs in too (utils/identity.js classifyLoginIdentifier); digits that are not a mobile number never do.
  assert.equal(authSchema.loginSchema.safeParse({ email: 'sita', password: 'x' }).success, true)
  assert.equal(authSchema.loginSchema.safeParse({ email: 'si ta', password: 'x' }).success, false)
  assert.equal(authSchema.loginSchema.safeParse({ email: '014123456', password: 'x' }).success, false)

  assert.deepEqual(authSchema.forgotPasswordSchema.parse({ email: 'a@b.co' }), { email: 'a@b.co' })
  assert.deepEqual(authSchema.forgotPasswordSchema.parse({ phone: '9800000001' }), { phone: '+9779800000001' })
  assert.equal(authSchema.forgotPasswordSchema.safeParse({}).success, false, 'never neither: an empty filter would match every account')
  assert.equal(authSchema.forgotPasswordSchema.safeParse({ email: 'a@b.co', phone: '9800000001' }).success, false)

  const verify = (body) => authSchema.verifyOtpSchema.safeParse({ code: '123456', purpose: 'PASSWORD_RESET', recaptchaToken: 'x', ...body })
  assert.equal(verify({ email: 'a@b.co' }).success, true)
  assert.equal(verify({ phone: '9800000001' }).data.phone, '+9779800000001')
  assert.equal(verify({}).success, false)
  assert.equal(verify({ email: 'a@b.co', phone: '9800000001' }).success, false)
  assert.equal(verify({ phone: '9800000001', purpose: 'REGISTRATION' }).success, false)
  assert.equal(verify({ phone: '9800000001', code: '12345x' }).success, false)
})

test('notices: masked numbers, a warning on a change or removal, never emailed through the switches', () => {
  const at = new Date('2026-11-23T10:00:00.000Z')
  const added = phoneNotice('added', { phone: '+9779812345678', at })
  assert.equal(added.type, 'ACCOUNT')
  assert.equal(added.title, 'Mobile Number Added')
  assert.equal(added.email, false)
  assert.match(added.body, /\+977 98•••••678/)
  assert.ok(!/If this was not you/.test(added.body))

  const changed = phoneNotice('changed', { phone: '+9779812345678', previous: '+9779700000999', at })
  assert.match(changed.body, /from \+977 97•••••999 to \+977 98•••••678/)
  assert.match(changed.body, /If this was not you/)
  const removed = phoneNotice('removed', { previous: '+9779700000999', at })
  assert.match(removed.body, /\+977 97•••••999 was removed/)
  assert.match(removed.body, /If this was not you/)
  for (const notice of [added, changed, removed]) {
    assert.ok(!notice.body.includes('12345') && !notice.body.includes('00009'), 'never the full number')
    assert.ok(notice.dedupeKey.startsWith('phone:'))
  }
  assert.equal(phoneNotice('nonsense'), null)
})
