/*
 * Unit tests (no database) for the fixes made with the access audit: Google sign-in audience,
 * file ownership, the id guard, and the bodies that had no schema.
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const { identityFromTokenInfo, allowedAudiences, looksLikeIdToken } = require('../modules/auth/google.identity')
const { isOwnUpload, isStoredUpload } = require('../modules/profile/profile.media')
const uuidParam = require('../middleware/uuidParam')
const { changePasswordSchema, googleCheckSchema } = require('../modules/auth/auth.schema')
const { orderStatusSchema } = require('../modules/orders/order.schema')

const CLIENT = '1234-abc.apps.googleusercontent.com'
const NOW = Date.UTC(2026, 10, 23)
const info = (over = {}) => ({ aud: CLIENT, iss: 'https://accounts.google.com', exp: String(Math.floor(NOW / 1000) + 600), email: 'person@example.com', email_verified: 'true', name: 'A Person', picture: 'https://lh3.googleusercontent.com/a/x', ...over })
const refused = (fn, status, code) => assert.throws(fn, (err) => {
  assert.equal(err.status, status, err.message)
  if (code) assert.equal(err.code, code)
  return true
})

test('Google sign-in: a token issued to this site, for a verified address, is who it says', () => {
  assert.deepEqual(identityFromTokenInfo(info(), [CLIENT], NOW), { email: 'person@example.com', name: 'A Person', picture: 'https://lh3.googleusercontent.com/a/x' })
  assert.equal(identityFromTokenInfo(info({ email_verified: true, iss: 'accounts.google.com' }), [CLIENT], NOW).email, 'person@example.com')
  assert.deepEqual(allowedAudiences({ GOOGLE_CLIENT_ID: ` ${CLIENT} , second.apps.googleusercontent.com,` }), [CLIENT, 'second.apps.googleusercontent.com'])
  assert.deepEqual(allowedAudiences({}), [])
})

test('Google sign-in: a genuine Google token issued to ANOTHER site is refused', () => {
  // The case this closes: the same person, the same email, a real Google signature, another client.
  refused(() => identityFromTokenInfo(info({ aud: 'someone-elses-app.apps.googleusercontent.com' }), [CLIENT], NOW), 401, 'GOOGLE_TOKEN_INVALID')
  refused(() => identityFromTokenInfo(info({ aud: undefined }), [CLIENT], NOW), 401)
  refused(() => identityFromTokenInfo(info({ aud: [CLIENT] }), [CLIENT], NOW), 401)
  // An access token's info names the client as `azp`, not `aud` for this site.
  refused(() => identityFromTokenInfo({ azp: CLIENT, aud: 'other', email: 'person@example.com', email_verified: 'true', exp: String(NOW / 1000 + 600) }, [CLIENT], NOW), 401)
})

test('Google sign-in: unverified address, wrong issuer, expired, empty, or no client configured', () => {
  refused(() => identityFromTokenInfo(info({ email_verified: 'false' }), [CLIENT], NOW), 401, 'GOOGLE_EMAIL_UNVERIFIED')
  refused(() => identityFromTokenInfo(info({ email_verified: undefined }), [CLIENT], NOW), 401, 'GOOGLE_EMAIL_UNVERIFIED')
  refused(() => identityFromTokenInfo(info({ iss: 'https://evil.example' }), [CLIENT], NOW), 401)
  refused(() => identityFromTokenInfo(info({ exp: String(Math.floor(NOW / 1000) - 1) }), [CLIENT], NOW), 401)
  refused(() => identityFromTokenInfo(info({ email: undefined }), [CLIENT], NOW), 400)
  refused(() => identityFromTokenInfo(null, [CLIENT], NOW), 401)
  refused(() => identityFromTokenInfo('x', [CLIENT], NOW), 401)
  // With no client ID nothing can be trusted, so nothing is accepted.
  refused(() => identityFromTokenInfo(info(), [], NOW), 503, 'GOOGLE_NOT_CONFIGURED')
})

test('only something shaped like an ID token is sent to Google', () => {
  assert.equal(looksLikeIdToken('aaa.bbb-_.ccc'), true)
  for (const bad of [undefined, null, '', 'abc', 'a.b', 'a.b.c.d', 'a.b.c&access_token=x', 'a.b.c d', { a: 1 }, `${'a'.repeat(5000)}.b.c`]) {
    assert.equal(looksLikeIdToken(bad), false, String(bad).slice(0, 30))
  }
})

test('a stored file belongs to the account whose id starts its name, in its own folder', () => {
  const base = process.env.APP_BASE_URL
  process.env.APP_BASE_URL = 'https://api.example.com'
  try {
    const me = '11111111-2222-4333-8444-555555555555'
    const other = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    const mine = `https://api.example.com/uploads/avatars/${me}-1700000000000-0123456789ab.png`
    assert.equal(isOwnUpload(mine, 'avatars', me), true)
    assert.equal(isOwnUpload(mine, 'avatars', me.toUpperCase()), true)
    assert.equal(isOwnUpload(mine, 'avatars', other), false)
    assert.equal(isOwnUpload(mine, 'cv', me), false)
    assert.equal(isOwnUpload(`https://api.example.com/uploads/cv/${me}-1700000000000-0123456789ab.pdf`, 'cv', me), true)
    // Not this server's address, extra path parts, a private file, a made-up name.
    assert.equal(isOwnUpload(mine.replace('api.example.com', 'evil.example'), 'avatars', me), false)
    assert.equal(isOwnUpload(`https://evil.example/?x=${mine}`, 'avatars', me), false)
    assert.equal(isOwnUpload(`https://api.example.com/uploads/avatars/x/${me}-1700000000000-0123456789ab.png`, 'avatars', me), false)
    assert.equal(isOwnUpload(`https://api.example.com/uploads/avatars/../cv/${me}-1700000000000-0123456789ab.png`, 'avatars', me), false)
    assert.equal(isOwnUpload(`https://api.example.com/uploads/payment-proofs/${'ab'.repeat(24)}.png`, 'payment-proofs', me), false)
    assert.equal(isOwnUpload(`https://api.example.com/uploads/avatars/team-${me}-1700000000000-0123456789ab.png`, 'avatars', me), false)
    for (const bad of [null, undefined, 5, '', {}, 'x'.repeat(600)]) assert.equal(isOwnUpload(bad, 'avatars', me), false)
    assert.equal(isOwnUpload(mine, 'avatars', ''), false)
    assert.equal(isStoredUpload(mine), true)
    assert.equal(isStoredUpload('https://lh3.googleusercontent.com/a/x'), false)
  } finally {
    if (base === undefined) delete process.env.APP_BASE_URL
    else process.env.APP_BASE_URL = base
  }
})

test('an id that is not a UUID is answered 404 before any handler', () => {
  const run = (value) => {
    let status = null
    let body = null
    let passed = false
    const res = { status(code) { status = code; return this }, json(sent) { body = sent; return this } }
    uuidParam('Link not found')({}, res, () => { passed = true }, value)
    return passed ? 'next' : [status, body.message]
  }
  assert.equal(run('3f2c1e9a-7b4d-4c1a-9e2f-0a1b2c3d4e5f'), 'next')
  assert.equal(run('3F2C1E9A-7B4D-4C1A-9E2F-0A1B2C3D4E5F'), 'next')
  for (const bad of ['nope', '', '3f2c1e9a-7b4d-4c1a-9e2f-0a1b2c3d4e5', "3f2c1e9a-7b4d-4c1a-9e2f-0a1b2c3d4e5f' OR 1=1", '../x', undefined]) {
    assert.deepEqual(run(bad), [404, 'Link not found'])
  }
})

test('change-password takes two strings, in either spelling, and nothing else', () => {
  const ok = (body) => changePasswordSchema.safeParse(body)
  assert.deepEqual(ok({ current_password: 'old-one', new_password: 'new-one-88' }).data, { current_password: 'old-one', new_password: 'new-one-88' })
  assert.deepEqual(ok({ currentPassword: 'old-one', newPassword: 'new-one-88', user_id: 'someone', role: 'ADMIN' }).data, { current_password: 'old-one', new_password: 'new-one-88' })
  for (const bad of [{}, { current_password: 'old-one' }, { new_password: 'new-one-88' }, { current_password: 'old-one', new_password: 'short' }, { current_password: { $gt: '' }, new_password: 'new-one-88' }, { current_password: 'old-one', new_password: 12345678 }, { current_password: 'old-one', new_password: 'x'.repeat(201) }]) {
    assert.equal(ok(bad).success, false, JSON.stringify(bad).slice(0, 60))
  }
})

test('google-check takes one email address', () => {
  assert.deepEqual(googleCheckSchema.parse({ email: '  Person@Example.com ', extra: 1 }), { email: 'person@example.com' })
  for (const bad of [{}, { email: 'x' }, { email: { contains: '@' } }, { email: ['a@b.co'] }, { email: `${'a'.repeat(260)}@b.co` }]) {
    assert.equal(googleCheckSchema.safeParse(bad).success, false)
  }
})

test('an admin moves an order to a real status and sends nothing else', () => {
  assert.deepEqual(orderStatusSchema.parse({ status: 'CONFIRMED' }), { status: 'CONFIRMED' })
  for (const bad of [{}, { status: 'PAID' }, { status: 'confirmed' }, { status: ['CONFIRMED'] }, { status: null }, { status: 'CONFIRMED', payment_status: 'PAID' }, { status: 'CONFIRMED', user_id: 'x' }]) {
    assert.equal(orderStatusSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
})
