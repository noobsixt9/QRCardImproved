const test = require('node:test')
const assert = require('node:assert/strict')

process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test-secret-for-two-step-codes-0123456789'
const codes = require('./twostep.codes')
const totp = require('../../utils/totp')
const notices = require('./account.notices')
const { deriveKey } = require('../../config/secrets')

const USER = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'

test('the secret is stored encrypted, bound to its account, and tampering is refused', () => {
  const secret = totp.newSecret()
  const stored = codes.encryptSecret(secret, USER)
  assert.match(stored, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/)
  assert.ok(!stored.includes(totp.base32Encode(secret)))
  assert.ok(!stored.includes(secret.toString('base64url')))
  assert.deepEqual(codes.decryptSecret(stored, USER), secret)
  assert.notEqual(codes.encryptSecret(secret, USER), stored, 'a fresh nonce every time')
  // Another account's row, an altered value, or nothing at all: no secret.
  assert.equal(codes.decryptSecret(stored, OTHER), null)
  const parts = stored.split('.')
  const flipped = Buffer.from(parts[2], 'base64url')
  flipped[0] ^= 1
  assert.equal(codes.decryptSecret([parts[0], parts[1], flipped.toString('base64url'), parts[3]].join('.'), USER), null)
  for (const bad of [null, '', 'v2.a.b.c', 'v1.a.b', 42]) assert.equal(codes.decryptSecret(bad, USER), null)
})

test('each purpose has a key of its own, none of them the session key', () => {
  const keys = ['session', 'totp-secret', 'totp-recovery', 'twostep-challenge', 'email-change', 'signup-link'].map((label) => deriveKey(label).toString('hex'))
  assert.equal(new Set(keys).size, keys.length)
})

test('recovery codes: ten, unambiguous, hashed per account, found whatever the spacing or case', () => {
  const list = codes.newRecoveryCodes()
  assert.equal(list.length, 10)
  assert.equal(new Set(list).size, 10)
  for (const code of list) assert.match(code, /^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$/)
  const stored = list.map((code) => codes.hashRecoveryCode(USER, code))
  for (const hash of stored) assert.match(hash, /^[0-9a-f]{64}$/)
  assert.equal(codes.findRecoveryCode(USER, stored, list[3]), 3)
  assert.equal(codes.findRecoveryCode(USER, stored, ` ${list[3].toUpperCase().replace('-', ' ')} `), 3)
  assert.equal(codes.findRecoveryCode(OTHER, stored, list[3]), -1, 'another account\'s code')
  assert.equal(codes.findRecoveryCode(USER, stored, codes.newRecoveryCode()), -1)
  for (const bad of ['', 'abcde', '123456', null, undefined, {}, 'abcde-fghi!', 'x'.repeat(41)]) assert.equal(codes.findRecoveryCode(USER, stored, bad), -1)
  assert.equal(codes.findRecoveryCode(USER, null, list[0]), -1)
})

test('codeKind: six digits is the app, ten letters and digits a recovery code, anything else nothing', () => {
  assert.equal(codes.codeKind('123456'), 'totp')
  assert.equal(codes.codeKind('123 456'), 'totp')
  assert.equal(codes.codeKind('abcde-fghjk'), 'recovery')
  for (const bad of ['', '12345', '1234567', 'abcdefghi', undefined, null, 123456]) assert.equal(codes.codeKind(bad), null)
})

test('a challenge is 32 random bytes; only its keyed hash is kept; it is not a JWT', () => {
  const challenge = codes.newChallenge()
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/)
  assert.ok(codes.isChallengeShaped(challenge))
  assert.ok(!challenge.includes('.'))
  assert.match(codes.hashChallenge(challenge), /^[0-9a-f]{64}$/)
  assert.notEqual(codes.hashChallenge(challenge), codes.hashChallenge(codes.newChallenge()))
  assert.throws(() => require('../../utils/jwt').verifyToken(challenge))
  for (const bad of ['', 'short', null, `${challenge}x`, 'a.b.c']) assert.equal(codes.isChallengeShaped(bad), false)
  assert.equal(codes.CHALLENGE_TTL_SECONDS, 300)
})

test('the wait after wrong answers grows and is capped', () => {
  assert.deepEqual([0, 1, 4, 5, 6, 7, 8, 9, 10, 11, 50].map(codes.lockoutSeconds), [0, 0, 0, 30, 60, 120, 240, 480, 900, 900, 900])
  for (const bad of [null, undefined, -1, 2.5, '7']) assert.equal(codes.lockoutSeconds(bad), 0)
})

test('notices: an address is masked, every event has a title and a body, and nothing secret is in them', () => {
  assert.equal(notices.maskEmail('ram.thapa@example.com'), 'r***@example.com')
  assert.equal(notices.maskEmail('nonsense'), '')
  for (const event of Object.keys(notices.EVENTS)) {
    const built = notices.notice(event, event.startsWith('email') ? { to: 'new.person@example.com' } : { to: 'newname', from: 'oldname', left: 3 })
    assert.ok(built.title && built.body, event)
    assert.equal(built.payload.type, 'ACCOUNT')
    assert.equal(built.payload.email, false)
    assert.ok(!built.payload.body.includes('new.person@'), `${event} shows a whole address`)
  }
  assert.equal(notices.notice('nothing'), null)
})
