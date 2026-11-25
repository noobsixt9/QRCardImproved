/*
 * Run with: node --test src/modules/profile/profile.owner.test.js
 * The owner marker and owner token (split mode): what each is, and what neither can ever be.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || require('node:crypto').randomBytes(48).toString('base64url')

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const jwt = require('jsonwebtoken')
const { deriveKey } = require('../../config/secrets')
const { signToken, verifyToken } = require('../../utils/jwt')
const owner = require('./profile.owner')

const A = '3f0c8a52-6f0e-4d0a-9b1e-2a7c5d9e4b11'
const B = '9b1e2a7c-5d9e-4b11-8a52-6f0e4d0a3f0c'
const NOW = Math.floor(Date.now() / 1000)
const tamper = (token) => {
  const [head, body, signature] = token.split('.')
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
  return `${head}.${Buffer.from(JSON.stringify({ ...payload, sub: B })).toString('base64url')}.${signature}`
}

test('a marker names one account, for five minutes', () => {
  const marker = owner.signOwnerMarker(A, { now: NOW })
  const claims = owner.readOwnerMarker(marker, { now: NOW })
  assert.equal(claims.userId, A)
  assert.equal(claims.exp, NOW + 300)
  assert.equal(owner.MARKER_LIFETIME, 300)
  assert.ok(marker.length < 600, 'short enough for an address')
  // Still good just before the five minutes are up, gone after.
  assert.equal(owner.readOwnerMarker(marker, { now: NOW + 299 }).userId, A)
  assert.equal(owner.readOwnerMarker(marker, { now: NOW + 301 }), null)
  const payload = jwt.decode(marker)
  assert.deepEqual(Object.keys(payload).sort(), ['aud', 'exp', 'iat', 'iss', 'jti', 'sub', 'type'])
  assert.throws(() => owner.signOwnerMarker('not-an-id'), /account id/)
})

test('an owner token names one account, for 180 days', () => {
  const token = owner.signOwnerToken(A, { now: NOW })
  assert.equal(owner.ownerTokenUserId(token, { now: NOW }), A)
  assert.equal(owner.OWNER_LIFETIME, 180 * 86400)
  assert.equal(owner.ownerTokenUserId(token, { now: NOW + 179 * 86400 }), A)
  assert.equal(owner.ownerTokenUserId(token, { now: NOW + 181 * 86400 }), null)
  // It says which account; the caller compares that with the profile's owner.
  assert.notEqual(owner.ownerTokenUserId(token, { now: NOW }), B)
})

test('tampered, foreign and malformed values are nothing', () => {
  const marker = owner.signOwnerMarker(A, { now: NOW })
  const token = owner.signOwnerToken(A, { now: NOW })
  assert.equal(owner.readOwnerMarker(tamper(marker), { now: NOW }), null)
  assert.equal(owner.ownerTokenUserId(tamper(token), { now: NOW }), null)
  assert.equal(owner.readOwnerMarker(`${marker.slice(0, -3)}abc`, { now: NOW }), null)
  for (const value of [undefined, null, '', 'x', 'a.b.c', 42, {}, 'x'.repeat(5000)]) {
    assert.equal(owner.readOwnerMarker(value, { now: NOW }), null)
    assert.equal(owner.ownerTokenUserId(value, { now: NOW }), null)
  }
  // "alg: none" and another algorithm are refused.
  const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${marker.split('.')[1]}.`
  assert.equal(owner.readOwnerMarker(unsigned, { now: NOW }), null)
  const hs512 = jwt.sign({ sub: A, type: 'profile-owner', jti: crypto.randomUUID() }, deriveKey('profile-owner'), { algorithm: 'HS512', issuer: 'qrcard-api', audience: 'qrcard-profile-owner', expiresIn: 60 })
  assert.equal(owner.ownerTokenUserId(hs512), null)
})

test('each value is its own kind: a marker is not an owner token, and the other way round', () => {
  const marker = owner.signOwnerMarker(A, { now: NOW })
  const token = owner.signOwnerToken(A, { now: NOW })
  assert.equal(owner.ownerTokenUserId(marker, { now: NOW }), null)
  assert.equal(owner.readOwnerMarker(token, { now: NOW }), null)
  // Right key, wrong type or audience: still nothing.
  const wrongType = jwt.sign({ sub: A, type: 'owner-marker', jti: crypto.randomUUID() }, deriveKey('profile-owner'), { algorithm: 'HS256', issuer: 'qrcard-api', audience: 'qrcard-profile-owner', expiresIn: 60 })
  assert.equal(owner.ownerTokenUserId(wrongType), null)
  const wrongAudience = jwt.sign({ sub: A, type: 'profile-owner', jti: crypto.randomUUID() }, deriveKey('profile-owner'), { algorithm: 'HS256', issuer: 'qrcard-api', audience: 'qrcard-app', expiresIn: 60 })
  assert.equal(owner.ownerTokenUserId(wrongAudience), null)
})

test('neither value is ever a session, and a session is never either of them', () => {
  const marker = owner.signOwnerMarker(A, { now: NOW })
  const token = owner.signOwnerToken(A, { now: NOW })
  for (const value of [marker, token]) assert.throws(() => verifyToken(value), (err) => err.code === 'TOKEN_INVALID')
  // Even signed with the session key and audience, the type keeps it out.
  const dressedUp = jwt.sign({ sub: A, id: A, role: 'USER', ver: 0, auth_time: NOW, type: 'profile-owner', jti: crypto.randomUUID() }, deriveKey('session'), { algorithm: 'HS256', issuer: 'qrcard-api', audience: 'qrcard-app', expiresIn: 60 })
  assert.throws(() => verifyToken(dressedUp), (err) => err.code === 'TOKEN_INVALID')
  const session = signToken({ id: A, username: 'asha', role: 'USER', token_version: 0 })
  assert.equal(owner.ownerTokenUserId(session), null)
  assert.equal(owner.readOwnerMarker(session), null)
  // The keys are separate: knowing one says nothing about another.
  assert.notDeepEqual(deriveKey('owner-marker'), deriveKey('profile-owner'))
  assert.notDeepEqual(deriveKey('owner-marker'), deriveKey('session'))
  assert.notDeepEqual(deriveKey('profile-owner'), deriveKey('session'))
})

test('a marker id is good once', () => {
  const jti = crypto.randomUUID()
  assert.equal(owner.useMarkerOnce(jti, NOW + 300, NOW), true)
  assert.equal(owner.useMarkerOnce(jti, NOW + 300, NOW + 1), false)
  assert.equal(owner.useMarkerOnce(jti, NOW + 300, NOW + 299), false)
  // Another id is unaffected; an expired id is forgotten (its marker no longer verifies anyway).
  assert.equal(owner.useMarkerOnce(crypto.randomUUID(), NOW + 300, NOW), true)
  assert.equal(owner.useMarkerOnce(jti, NOW + 300, NOW + 400), true)
})
