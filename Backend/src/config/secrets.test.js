/*
 * Run with: node --test src/config/secrets.test.js
 * The startup check on JWT_SECRET, and the separation of the keys derived from it.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { checkJwtSecret, assertJwtSecret, deriveKey, MIN_SECRET_LENGTH } = require('./secrets')

const STRONG = crypto.randomBytes(48).toString('base64url')

test('a random secret of 32 characters or more is accepted', () => {
  assert.deepEqual(checkJwtSecret(STRONG), { ok: true, problems: [] })
  assert.equal(checkJwtSecret(crypto.randomBytes(24).toString('hex')).ok, true)
  assert.equal(MIN_SECRET_LENGTH, 32)
})

test('a missing, empty or non-string secret is refused', () => {
  for (const value of [undefined, null, '', 42, {}]) {
    const verdict = checkJwtSecret(value)
    assert.equal(verdict.ok, false)
    assert.match(verdict.problems[0], /not set/)
  }
})

test('a secret shorter than 32 characters is refused, whatever it is made of', () => {
  const short = crypto.randomBytes(32).toString('base64url').slice(0, 31)
  const verdict = checkJwtSecret(short)
  assert.equal(verdict.ok, false)
  assert.match(verdict.problems.join(' '), /at least 32/)
})

test('the value in .env.example and the usual placeholders are refused', () => {
  const example = fs.readFileSync(path.join(__dirname, '../../.env.example'), 'utf8')
  const published = /^JWT_SECRET=(.+)$/m.exec(example)[1].trim()
  assert.ok(published.length >= 32, 'the example value is long enough to pass a length-only check')
  assert.equal(checkJwtSecret(published).ok, false)
  for (const value of [
    'secret', 'changeme', 'CHANGE_ME_PLEASE', 'jwt-secret', 'dev_secret', 'test-secret', 'password',
    'your-256-bit-secret-your-256-bit-secret', 'change_this_to_a_long_random_string_now',
    'replace_me_with_a_real_secret_value_1234', 'my_super_long_application_jwt_secret_key',
    'Your_Super_Secret_Key_Minimum_32_Characters',
  ]) {
    assert.equal(checkJwtSecret(value).ok, false, value)
  }
})

test('a long secret with almost nothing in it is refused', () => {
  assert.equal(checkJwtSecret('a'.repeat(64)).ok, false)
  assert.equal(checkJwtSecret('abab'.repeat(16)).ok, false)
  assert.equal(checkJwtSecret(` ${STRONG}`).ok, false)
})

test('the problems never repeat the secret itself', () => {
  const weak = 'hunter2-hunter2'
  assert.ok(!checkJwtSecret(weak).problems.join(' ').includes(weak))
})

test('in production an unfit secret stops the server; elsewhere it warns', () => {
  for (const secret of [undefined, 'short', 'your_super_secret_key_minimum_32_characters']) {
    assert.throws(
      () => assertJwtSecret({ secret, env: 'production', warn: () => assert.fail('must throw, not warn') }),
      (err) => err.code === 'WEAK_JWT_SECRET' && /Refusing to start/.test(err.message) && !(secret && secret.length > 8 && err.message.includes(secret)),
    )
  }
  assert.equal(assertJwtSecret({ secret: STRONG, env: 'production', warn: () => assert.fail('nothing to warn about') }).ok, true)

  const warnings = []
  const warn = (text) => warnings.push(text)
  assert.equal(assertJwtSecret({ secret: 'short', env: 'development', warn }).ok, false)
  assert.equal(assertJwtSecret({ secret: 'short', env: 'development', warn }).ok, false)
  assert.equal(assertJwtSecret({ secret: undefined, env: undefined, warn }).ok, false)
  // Loudly, and once per process.
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /WEAK JWT_SECRET/)
})

test('keys for different purposes are unrelated, and none is the secret', () => {
  const purposes = ['session', 'visitor-key', 'verification-code', 'otp-code']
  const keys = purposes.map((purpose) => deriveKey(purpose, STRONG).toString('hex'))
  assert.equal(new Set(keys).size, purposes.length)
  for (const key of keys) {
    assert.equal(key.length, 64) // 32 bytes
    assert.ok(!key.includes(Buffer.from(STRONG).toString('hex').slice(0, 32)))
  }
  // The same purpose and secret always give the same key; another secret gives another.
  assert.equal(deriveKey('session', STRONG).toString('hex'), keys[0])
  assert.notEqual(deriveKey('session', `${STRONG}x`).toString('hex'), keys[0])
  // A label that merely starts the same is a different key.
  assert.notEqual(deriveKey('session2', STRONG).toString('hex'), keys[0])
})

test('there is no built-in fallback: with no secret, deriving a key throws', () => {
  for (const secret of ['', null]) {
    assert.throws(() => deriveKey('session', secret), (err) => err.code === 'MISSING_JWT_SECRET')
  }
  assert.throws(() => deriveKey('', STRONG))
})

test('something signed with one purpose\'s key does not verify under another', () => {
  const mac = (purpose, text) => crypto.createHmac('sha256', deriveKey(purpose, STRONG)).update(text).digest('hex')
  assert.notEqual(mac('session', 'same text'), mac('otp-code', 'same text'))
  assert.notEqual(mac('session', 'same text'), crypto.createHmac('sha256', STRONG).update('same text').digest('hex'))
})
