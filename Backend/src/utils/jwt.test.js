/*
 * Run with: node --test src/utils/jwt.test.js
 *
 * What a sign-in token must be to be accepted (utils/jwt.js), and when an account still
 * accepts a genuine one (judgeSession in utils/session.js). No database: every case is a
 * token built here and a made-up account row.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || require('node:crypto').randomBytes(48).toString('base64url')
delete process.env.LEGACY_TOKENS_UNTIL
delete process.env.JWT_EXPIRES_IN
delete process.env.ADMIN_JWT_EXPIRES_IN

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const { deriveKey } = require('../config/secrets')
const { signToken, verifyToken, lifetimeSeconds, parseDuration, ISSUER, AUDIENCE } = require('./jwt')
const { judgeSession } = require('./session')

const SECRET = process.env.JWT_SECRET
const KEY = deriveKey('session')
const ID = '3f0c8a52-6f0e-4d0a-9b1e-2a7c5d9e4b11'
const user = (extra = {}) => ({ id: ID, username: 'asha', role: 'USER', token_version: 0, is_active: true, ...extra })
const NOW = Math.floor(Date.now() / 1000)
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

const refused = (token, code = 'TOKEN_INVALID', options) =>
  assert.throws(() => verifyToken(token, options), (err) => err.name === 'TokenError' && err.code === code, `expected ${code}`)

/** A token of today's shape with any claim replaced or removed (undefined removes). */
function craft(overrides = {}, { key = KEY, algorithm = 'HS256', header } = {}) {
  const claims = {
    sub: ID, id: ID, username: 'asha', role: 'USER', type: 'app', ver: 0, auth_time: NOW, jti: crypto.randomUUID(),
    iat: NOW, exp: NOW + 3600, iss: ISSUER, aud: AUDIENCE, ...overrides,
  }
  for (const name of Object.keys(claims)) if (claims[name] === undefined) delete claims[name]
  return jwt.sign(claims, key, { algorithm, ...(header ? { header } : {}) })
}

/* ── What is issued ──────────────────────────────────────────────────────────────────────── */

test('a new token carries every claim the checks rely on, and is signed with HS256', () => {
  const token = signToken(user({ token_version: 4 }))
  const { header, payload } = jwt.decode(token, { complete: true })
  assert.equal(header.alg, 'HS256')
  assert.equal(payload.iss, ISSUER)
  assert.equal(payload.aud, AUDIENCE)
  assert.equal(payload.sub, ID)
  assert.equal(payload.id, ID)
  assert.equal(payload.type, 'app')
  assert.equal(payload.role, 'USER')
  assert.equal(payload.ver, 4)
  assert.match(payload.jti, /^[0-9a-f-]{36}$/)
  assert.ok(Number.isInteger(payload.iat) && Number.isInteger(payload.exp) && Number.isInteger(payload.auth_time))
  // Nothing private rides along.
  assert.deepEqual(Object.keys(payload).sort(), ['aud', 'auth_time', 'exp', 'iat', 'id', 'iss', 'jti', 'role', 'sub', 'type', 'username', 'ver'])

  const claims = verifyToken(token)
  assert.deepEqual(
    { id: claims.id, role: claims.role, ver: claims.ver, legacy: claims.legacy, authTime: claims.authTime },
    { id: ID, role: 'USER', ver: 4, legacy: false, authTime: payload.auth_time },
  )
})

test('every sign-in gets a token of its own', () => {
  const first = signToken(user())
  const second = signToken(user())
  assert.notEqual(first, second)
  assert.notEqual(verifyToken(first).jti, verifyToken(second).jti)
})

test('it is signed with the session key, not with JWT_SECRET itself', () => {
  const token = signToken(user())
  assert.throws(() => jwt.verify(token, SECRET, { algorithms: ['HS256'] }))
  assert.doesNotThrow(() => jwt.verify(token, KEY, { algorithms: ['HS256'] }))
  // And a token of today's shape signed with the raw secret is not accepted.
  refused(craft({}, { key: SECRET }))
})

test('an admin session is shorter than a user session: 12 hours against 7 days', () => {
  const asUser = jwt.decode(signToken(user()))
  const asAdmin = jwt.decode(signToken(user({ role: 'ADMIN' })))
  assert.equal(asUser.exp - asUser.iat, 7 * 86400)
  assert.equal(asAdmin.exp - asAdmin.iat, 12 * 3600)
  assert.ok(asAdmin.exp - asAdmin.iat < asUser.exp - asUser.iat)
})

test('lifetimes follow the environment, inside fixed ceilings', () => {
  assert.equal(parseDuration('7d'), 7 * 86400)
  assert.equal(parseDuration('12h'), 43200)
  assert.equal(parseDuration('30m'), 1800)
  assert.equal(parseDuration('900'), 900)
  for (const bad of ['', undefined, 'forever', '-1d', '1w', '5', '0h', '1e9d']) assert.equal(parseDuration(bad), null, String(bad))

  assert.equal(lifetimeSeconds('USER', {}), 7 * 86400)
  assert.equal(lifetimeSeconds('ADMIN', {}), 12 * 3600)
  assert.equal(lifetimeSeconds('USER', { JWT_EXPIRES_IN: '1d' }), 86400)
  assert.equal(lifetimeSeconds('ADMIN', { ADMIN_JWT_EXPIRES_IN: '2h' }), 7200)
  // Nobody can configure a year-long session, and a typo falls back to the default.
  assert.equal(lifetimeSeconds('USER', { JWT_EXPIRES_IN: '365d' }), 30 * 86400)
  assert.equal(lifetimeSeconds('ADMIN', { ADMIN_JWT_EXPIRES_IN: '30d' }), 24 * 3600)
  assert.equal(lifetimeSeconds('ADMIN', { ADMIN_JWT_EXPIRES_IN: 'never', JWT_EXPIRES_IN: '30d' }), 12 * 3600)
  assert.equal(lifetimeSeconds('SOMETHING_ELSE', {}), 7 * 86400)
})

test('a token re-issued for the same session expires when the first one would have', () => {
  const signedInAt = NOW - 5 * 3600
  const first = jwt.decode(signToken(user({ role: 'ADMIN' }), { now: signedInAt }))
  const replacement = jwt.decode(signToken(user({ role: 'ADMIN', token_version: 1 }), { authTime: first.auth_time }))
  assert.equal(replacement.exp, first.exp)
  assert.equal(replacement.auth_time, signedInAt)
  assert.ok(replacement.iat > first.iat)
  // A sign-in time in the future cannot be asked for.
  assert.equal(jwt.decode(signToken(user(), { authTime: NOW + 99999 })).auth_time <= NOW + 2, true)
})

/* ── Forgeries ───────────────────────────────────────────────────────────────────────────── */

test('"alg: none" is refused, with or without a signature part', () => {
  const claims = jwt.decode(signToken(user({ role: 'ADMIN' })))
  for (const alg of ['none', 'None', 'NONE', 'nOnE']) {
    refused(`${b64({ alg, typ: 'JWT' })}.${b64(claims)}.`)
    refused(`${b64({ alg, typ: 'JWT' })}.${b64(claims)}.${'A'.repeat(43)}`)
  }
  // The same for a token of the old shape.
  refused(`${b64({ alg: 'none', typ: 'JWT' })}.${b64({ id: ID, username: 'asha', role: 'ADMIN', type: 'app', iat: NOW, exp: NOW + 600 })}.`)
})

test('any algorithm but HS256 is refused, even with the right key', () => {
  for (const algorithm of ['HS512', 'HS384']) {
    refused(craft({}, { algorithm }))
    refused(craft({}, { algorithm, key: SECRET }))
    refused(jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'app' }, SECRET, { algorithm, expiresIn: '1h' }))
  }
  // An RS256 token (the classic key-confusion attempt) never reaches a signature check here.
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  refused(jwt.sign({ sub: ID, id: ID, role: 'ADMIN', type: 'app', ver: 0, iss: ISSUER, aud: AUDIENCE }, privateKey, { algorithm: 'RS256', expiresIn: '1h' }))
})

test('a wrong or missing issuer or audience is refused', () => {
  refused(craft({ iss: 'someone-else' }))
  refused(craft({ aud: 'another-app' }))
  refused(craft({ aud: [AUDIENCE, 'another-app'].slice(1) }))
  refused(craft({ iss: undefined }))
  refused(craft({ aud: undefined }))
  assert.doesNotThrow(() => verifyToken(craft()))
})

test('a token of any other type is never a session', () => {
  for (const type of ['reset', 'invite', 'verify', 'visitor', 'APP', '', undefined, null, 1]) refused(craft({ type }))
  // The same under the old shape.
  refused(jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'reset' }, SECRET, { expiresIn: '1h' }))
  refused(jwt.sign({ id: ID, username: 'asha', role: 'USER' }, SECRET, { expiresIn: '1h' }))
})

test('an expired token is refused as expired; a few seconds of clock difference are tolerated', () => {
  refused(craft({ iat: NOW - 7200, auth_time: NOW - 7200, exp: NOW - 3600 }), 'TOKEN_EXPIRED')
  refused(craft({ exp: NOW - 11 }), 'TOKEN_EXPIRED')
  assert.doesNotThrow(() => verifyToken(craft({ exp: NOW - 5 })))
  // The tolerance is seconds, not minutes.
  refused(craft({ exp: NOW - 60 }), 'TOKEN_EXPIRED')
  refused(craft({ iat: NOW + 300, auth_time: NOW + 300, exp: NOW + 900 }))
  // A real token, read after its time.
  const token = signToken(user({ role: 'ADMIN' }), { now: NOW - 13 * 3600 })
  refused(token, 'TOKEN_EXPIRED')
  assert.doesNotThrow(() => verifyToken(token, { now: NOW - 2 * 3600 }))
})

test('a tampered payload or signature is refused', () => {
  const token = signToken(user())
  const [head, body, signature] = token.split('.')
  const claims = JSON.parse(Buffer.from(body, 'base64url').toString())

  refused(`${head}.${b64({ ...claims, role: 'ADMIN' })}.${signature}`)
  refused(`${head}.${b64({ ...claims, ver: 5 })}.${signature}`)
  refused(`${head}.${b64({ ...claims, exp: claims.exp + 86400 })}.${signature}`)
  refused(`${head}.${b64({ ...claims, id: '9d1e2f3a-0000-4000-8000-000000000001', sub: '9d1e2f3a-0000-4000-8000-000000000001' })}.${signature}`)
  const flipped = signature.slice(0, -2) + (signature.endsWith('AA') ? 'BB' : 'AA')
  refused(`${head}.${body}.${flipped}`)
  refused(`${head}.${body}.`)
  refused(`${head}.${body}`)
  refused(craft({}, { key: deriveKey('otp-code') }))
  refused(craft({}, { key: `${SECRET}x` }))
})

test('a token without the claims a session needs is refused', () => {
  refused(craft({ id: undefined }))
  refused(craft({ id: 'not-an-id', sub: 'not-an-id' }))
  refused(craft({ id: { not: null } }))
  refused(craft({ sub: undefined }))
  refused(craft({ sub: '9d1e2f3a-0000-4000-8000-000000000001' }))
  refused(craft({ ver: undefined, iss: ISSUER }))
  refused(craft({ ver: '0' }))
  refused(craft({ ver: -1 }))
  refused(craft({ ver: 1.5 }))
  refused(craft({ jti: undefined }))
  refused(craft({ jti: 'x' }))
  refused(craft({ auth_time: undefined }))
  refused(craft({ auth_time: NOW + 3600 }))
  refused(craft({ exp: undefined }))
  refused(craft({ role: undefined }))
  refused(craft({ role: 'SUPERADMIN' }))
  for (const junk of ['', 'not.a.token', 'a.b', null, undefined, 42, {}, 'x'.repeat(5000)]) refused(junk)
})

/* ── Tokens from before the session update ───────────────────────────────────────────────── */

const legacy = (claims = {}, options = { expiresIn: '7d' }) =>
  jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'app', ...claims }, SECRET, options)

test('a token from before the update is read as version 0', () => {
  const claims = verifyToken(legacy())
  assert.equal(claims.legacy, true)
  assert.equal(claims.ver, 0)
  assert.equal(claims.id, ID)
  assert.equal(claims.authTime, claims.iat)
  assert.equal(claims.jti, null)
})

test('the old shape gets no leniency: expiry, type, algorithm and key still apply', () => {
  refused(legacy({}, { expiresIn: -30 }), 'TOKEN_EXPIRED')
  refused(legacy({}, {})) // never expires: not something this server ever issued
  refused(legacy({ type: 'reset' }))
  refused(legacy({ id: 'nope' }))
  refused(legacy({ role: undefined }))
  refused(jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'app' }, `${SECRET}x`, { expiresIn: '7d' }))
  refused(jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'app' }, KEY, { expiresIn: '7d' }))
  // Half old, half new is neither.
  refused(legacy({ jti: crypto.randomUUID() }))
  refused(legacy({ sub: ID }))
  refused(legacy({ auth_time: NOW }))
  // Anything that claims a version must be a full token of today's shape, signed with the session key.
  refused(legacy({ ver: 0 }))
  refused(legacy({ ver: 3 }))
})

test('old tokens can be switched off with a date', (t) => {
  t.after(() => { delete process.env.LEGACY_TOKENS_UNTIL })
  const old = legacy()
  process.env.LEGACY_TOKENS_UNTIL = new Date(Date.now() + 86400000).toISOString()
  assert.equal(verifyToken(old).legacy, true)
  process.env.LEGACY_TOKENS_UNTIL = '2020-01-01'
  refused(old, 'TOKEN_EXPIRED')
  // A typo closes the door instead of leaving it open.
  process.env.LEGACY_TOKENS_UNTIL = 'next week'
  refused(old, 'TOKEN_EXPIRED')
  // Today's tokens are not affected.
  assert.equal(verifyToken(signToken(user())).legacy, false)
})

/* ── Whether the account still accepts it ────────────────────────────────────────────────── */

const claimsFor = (account, options) => verifyToken(signToken(account, options), options?.now ? { now: options.now } : undefined)

test('a current token for an active account is accepted', () => {
  assert.deepEqual(judgeSession(claimsFor(user()), user()), { ok: true })
  assert.deepEqual(judgeSession(claimsFor(user({ role: 'ADMIN', token_version: 7 })), user({ role: 'ADMIN', token_version: 7 })), { ok: true })
})

test('a token with a stale version is refused: the account ended its sessions since', () => {
  const claims = claimsFor(user({ token_version: 2 }))
  for (const now of [3, 4, 1, 0]) {
    const verdict = judgeSession(claims, user({ token_version: now }))
    assert.deepEqual({ ok: verdict.ok, status: verdict.status, code: verdict.code }, { ok: false, status: 401, code: 'SESSION_REVOKED' })
  }
  assert.equal(judgeSession(claims, user({ token_version: 2 })).ok, true)
})

test('a token whose role is not the account\'s role now is refused, both ways', () => {
  const wasAdmin = judgeSession(claimsFor(user({ role: 'ADMIN' })), user({ role: 'USER' }))
  assert.deepEqual({ status: wasAdmin.status, code: wasAdmin.code }, { status: 401, code: 'SESSION_ROLE_CHANGED' })
  const wasUser = judgeSession(claimsFor(user({ role: 'USER' })), user({ role: 'ADMIN' }))
  assert.deepEqual({ status: wasUser.status, code: wasUser.code }, { status: 401, code: 'SESSION_ROLE_CHANGED' })
})

test('a deactivated account is refused with 403, a missing or different one with 401', () => {
  const claims = claimsFor(user())
  const off = judgeSession(claims, user({ is_active: false }))
  assert.deepEqual({ status: off.status, code: off.code, message: off.message }, { status: 403, code: 'ACCOUNT_DEACTIVATED', message: 'Account has been deactivated' })
  assert.equal(judgeSession(claims, null).status, 401)
  assert.equal(judgeSession(claims, user({ id: '9d1e2f3a-0000-4000-8000-000000000001' })).code, 'SESSION_INVALID')
  assert.equal(judgeSession(null, user()).status, 401)
})

test('an old-shape token works only while the account is still at version 0 and in its role', () => {
  const claims = verifyToken(legacy())
  assert.equal(judgeSession(claims, user()).ok, true)
  assert.equal(judgeSession(claims, user({ token_version: 1 })).code, 'SESSION_REVOKED')
  assert.equal(judgeSession(claims, user({ role: 'ADMIN' })).code, 'SESSION_ROLE_CHANGED')
  assert.equal(judgeSession(claims, user({ is_active: false })).status, 403)
})

test('an admin is held to the admin lifetime whatever the token\'s own expiry says', () => {
  // An old-shape admin token: issued for 7 days, as everything was.
  const issuedAt = NOW - 13 * 3600
  const old = jwt.sign({ id: ID, username: 'asha', role: 'ADMIN', type: 'app', iat: issuedAt, exp: issuedAt + 7 * 86400 }, SECRET)
  const claims = verifyToken(old)
  assert.equal(judgeSession(claims, user({ role: 'ADMIN' })).code, 'SESSION_EXPIRED')
  // The same token eleven hours in was still fine; a user's is fine for its seven days.
  assert.equal(judgeSession(claims, user({ role: 'ADMIN' }), issuedAt + 11 * 3600).ok, true)
  const userClaims = verifyToken(jwt.sign({ id: ID, username: 'asha', role: 'USER', type: 'app', iat: NOW - 6 * 86400, exp: NOW + 86400 }, SECRET))
  assert.equal(judgeSession(userClaims, user()).ok, true)
  // A crafted long expiry on today's shape buys nothing either.
  const stretched = verifyToken(craft({ role: 'ADMIN', iat: NOW - 13 * 3600, auth_time: NOW - 13 * 3600, exp: NOW + 30 * 86400 }))
  assert.equal(judgeSession(stretched, user({ role: 'ADMIN' })).code, 'SESSION_EXPIRED')
})
