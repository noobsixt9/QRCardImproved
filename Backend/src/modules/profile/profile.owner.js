/*
 * "This browser belongs to the profile's owner": so the owner's own visits are not counted when
 * the public profile lives on another address than the app (split mode), where the public
 * page cannot see the owner's session.
 *
 *   1. The signed-in app asks for an OWNER MARKER (POST /api/profile/owner-marker): a signed
 *      value for that account, good for 5 minutes and for one use. The app's "View My
 *      Profile" link carries it: <site>/u/<username>?own=<marker>.
 *   2. The public page hands the marker in once (POST /api/profile/public/:username/owner-token)
 *      and gets an OWNER TOKEN, good for 180 days, which it keeps in that address's storage.
 *   3. It sends the owner token with the view, event and contact-exchange calls
 *      (header X-Profile-Owner). When the token is genuine and names the owner of THAT profile,
 *      the visit is the owner's and is not counted, exactly like a signed-in owner's.
 *
 * Neither value is a session and neither can become one: each is signed with its own key
 * (config/secrets.js deriveKey, purposes "owner-marker" and "profile-owner"), has its own
 * audience and type, and middleware/auth.js refuses both. An owner token grants nothing but
 * "do not count this visit": no data, no preview, no writes.
 *
 * Markers are single use. The ids already used are remembered in this process until they
 * expire; with several server instances a marker could be handed in once per instance within
 * its 5 minutes, which gives away nothing more than the same owner token.
 */
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const prisma = require('../../config/db')
const { findUserByUsername } = require('../../utils/identityStore')
const { deriveKey } = require('../../config/secrets')
const { optionalUserId } = require('../../utils/session')

const ISSUER = 'qrcard-api'
const ALGORITHM = 'HS256'
const MARKER = { purpose: 'owner-marker', audience: 'qrcard-owner-marker', type: 'owner-marker', lifetime: 5 * 60 }
const OWNER = { purpose: 'profile-owner', audience: 'qrcard-profile-owner', type: 'profile-owner', lifetime: 180 * 86400 }
const OWNER_HEADER = 'x-profile-owner'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const nowSeconds = () => Math.floor(Date.now() / 1000)

function sign(kind, userId, now) {
  if (typeof userId !== 'string' || !UUID.test(userId)) throw new Error('an account id is needed')
  return jwt.sign(
    { sub: userId, type: kind.type, jti: crypto.randomUUID(), iat: now, exp: now + kind.lifetime },
    deriveKey(kind.purpose),
    { algorithm: ALGORITHM, issuer: ISSUER, audience: kind.audience },
  )
}

/** The claims of a genuine, unexpired value of that kind, or null. Never throws. */
function read(kind, token, now) {
  if (typeof token !== 'string' || !token || token.length > 1024) return null
  try {
    const payload = jwt.verify(token, deriveKey(kind.purpose), { algorithms: [ALGORITHM], issuer: ISSUER, audience: kind.audience, clockTimestamp: now })
    if (payload.type !== kind.type) return null
    if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) return null
    if (typeof payload.jti !== 'string' || !Number.isInteger(payload.exp)) return null
    return { userId: payload.sub, jti: payload.jti, exp: payload.exp }
  } catch {
    return null
  }
}

const signOwnerMarker = (userId, { now = nowSeconds() } = {}) => sign(MARKER, userId, now)
const readOwnerMarker = (token, { now = nowSeconds() } = {}) => read(MARKER, token, now)
const signOwnerToken = (userId, { now = nowSeconds() } = {}) => sign(OWNER, userId, now)
/** The account id an owner token names, or null. */
const ownerTokenUserId = (token, { now = nowSeconds() } = {}) => read(OWNER, token, now)?.userId || null

// Marker ids already handed in → when they expire.
const used = new Map()

/** True the first time a marker id is seen (and remembers it); false on any later use. */
function useMarkerOnce(jti, exp, now = nowSeconds()) {
  for (const [id, until] of used) if (until < now) used.delete(id)
  if (used.has(jti)) return false
  used.set(jti, exp)
  return true
}

const refuse = (status, message, code) => Object.assign(new Error(message), { status, code })
// One answer for every way a marker can be wrong, so nothing is learned by trying.
const badMarker = () => refuse(400, 'This link has expired. Open your profile from the app again.', 'OWNER_MARKER_INVALID')

/** Step 1: a marker for the signed-in account. */
function issueOwnerMarker(userId) {
  return { marker: signOwnerMarker(userId), expires_in: MARKER.lifetime }
}

/**
 * Step 2: a marker handed in on the public page of `username`. It must be genuine, unexpired,
 * unused, and name the account that owns that profile (which must still exist and be active).
 */
async function redeemOwnerMarker(marker, username, { now = nowSeconds() } = {}) {
  const claims = readOwnerMarker(marker, { now })
  if (!claims) throw badMarker()
  // The owner's own additional card is their page too (cards/card.store.js).
  const { user } = await require('../cards/card.store').resolvePublicAddress(username, { select: { id: true, is_active: true } })
  if (!user || !user.is_active || user.id !== claims.userId) throw badMarker()
  if (!useMarkerOnce(claims.jti, claims.exp, now)) throw badMarker()
  return { owner_token: signOwnerToken(user.id, { now }), expires_in: OWNER.lifetime }
}

/**
 * Who is looking at a public profile, for "is this the owner?": the signed-in account when the
 * request carries a session (one address), otherwise the account an owner token names. The
 * caller compares it with the profile's owner, read from the database, so a token for one
 * account says nothing on another's profile and nothing once the account is gone.
 */
async function viewerIdOf(req) {
  const signedIn = await optionalUserId(req)
  if (signedIn) return signedIn
  return ownerTokenUserId(req?.headers?.[OWNER_HEADER])
}

module.exports = {
  MARKER_LIFETIME: MARKER.lifetime,
  OWNER_LIFETIME: OWNER.lifetime,
  OWNER_HEADER,
  signOwnerMarker,
  readOwnerMarker,
  signOwnerToken,
  ownerTokenUserId,
  useMarkerOnce,
  issueOwnerMarker,
  redeemOwnerMarker,
  viewerIdOf,
}
