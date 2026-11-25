const test = require('node:test')
const assert = require('node:assert/strict')
const totp = require('./totp')

const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii')

test('RFC 4226 appendix D: the ten HOTP values', () => {
  const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489']
  expected.forEach((code, counter) => assert.equal(totp.hotp(RFC_SECRET, counter), code, `counter ${counter}`))
})

test('RFC 6238 appendix B: the SHA-1 TOTP values (8 digits, 30 s)', () => {
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ]
  for (const [seconds, code] of vectors) {
    assert.equal(totp.totp(RFC_SECRET, seconds * 1000, { digits: 8 }), code, `T=${seconds}`)
    // The six-digit code an authenticator app shows is the last six of the same number.
    assert.equal(totp.totp(RFC_SECRET, seconds * 1000), code.slice(2), `T=${seconds}, six digits`)
  }
})

test('base32: RFC 4648 vectors, both ways, and what is refused', () => {
  const vectors = [['f', 'MY'], ['fo', 'MZXQ'], ['foo', 'MZXW6'], ['foob', 'MZXW6YQ'], ['fooba', 'MZXW6YTB'], ['foobar', 'MZXW6YTBOI']]
  for (const [plain, encoded] of vectors) {
    assert.equal(totp.base32Encode(Buffer.from(plain)), encoded)
    assert.equal(totp.base32Decode(encoded).toString(), plain)
  }
  assert.equal(totp.base32Decode('mzxw 6ytb-oi==').toString(), 'foobar')
  assert.equal(totp.base32Encode(RFC_SECRET), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  for (const bad of ['', 'MZXW1', 'abc!', null, 42]) assert.equal(totp.base32Decode(bad), null)
  const secret = totp.newSecret()
  assert.equal(secret.length, 20)
  assert.deepEqual(totp.base32Decode(totp.base32Encode(secret)), secret)
})

test('verifyTotp: the current step and one either side, nothing further', () => {
  const now = 1_700_000_000_000
  const at = (steps) => totp.totp(RFC_SECRET, now + steps * 30_000)
  for (const steps of [-1, 0, 1]) {
    const verdict = totp.verifyTotp(RFC_SECRET, at(steps), { now })
    assert.equal(verdict.ok, true, `step ${steps}`)
    assert.equal(verdict.step, totp.stepAt(now) + steps)
  }
  for (const steps of [-3, -2, 2, 3]) assert.equal(totp.verifyTotp(RFC_SECRET, at(steps), { now }).ok, false, `step ${steps}`)
})

test('verifyTotp: a code works once (a step at or before the last used one is refused)', () => {
  const now = 1_700_000_000_000
  const code = totp.totp(RFC_SECRET, now)
  const first = totp.verifyTotp(RFC_SECRET, code, { now, lastStep: null })
  assert.equal(first.ok, true)
  const again = totp.verifyTotp(RFC_SECRET, code, { now, lastStep: first.step })
  assert.deepEqual(again, { ok: false, replay: true })
  // The previous step's code after the current one was used: also refused.
  assert.equal(totp.verifyTotp(RFC_SECRET, totp.totp(RFC_SECRET, now - 30_000), { now, lastStep: first.step }).ok, false)
  // The next step's code is new.
  assert.equal(totp.verifyTotp(RFC_SECRET, totp.totp(RFC_SECRET, now + 30_000), { now: now + 30_000, lastStep: first.step }).ok, true)
})

test('verifyTotp: only six digits are a code; spaces are forgiven; another secret never matches', () => {
  const now = 1_700_000_000_000
  const code = totp.totp(RFC_SECRET, now)
  assert.equal(totp.verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, { now }).ok, true)
  for (const bad of ['', '12345', '1234567', 'abcdef', `${code}0`, null, undefined, 123456, { length: 6 }, '１２３４５６', '0'.repeat(40)]) {
    assert.equal(totp.verifyTotp(RFC_SECRET, bad, { now }).ok, false, JSON.stringify(bad))
  }
  assert.equal(totp.verifyTotp(Buffer.from('another-secret-value'), code, { now }).ok, false)
})

test('otpauthUri: what authenticator apps read', () => {
  const uri = totp.otpauthUri({ secret: RFC_SECRET, account: 'ram+x@example.com' })
  const url = new URL(uri)
  assert.equal(url.protocol, 'otpauth:')
  assert.equal(url.host, 'totp')
  assert.equal(decodeURIComponent(url.pathname), '/QRCard:ram+x@example.com')
  assert.equal(url.searchParams.get('secret'), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
  assert.equal(url.searchParams.get('issuer'), 'QRCard')
  assert.equal(url.searchParams.get('algorithm'), 'SHA1')
  assert.equal(url.searchParams.get('digits'), '6')
  assert.equal(url.searchParams.get('period'), '30')
})
