/*
 * Sign-in tokens ("sessions"). Stateless JWTs, sent as `Authorization: Bearer <token>`.
 *
 * A token issued now carries:
 *   iss        qrcard-api        who issued it          (checked)
 *   aud        qrcard-app        who it is for          (checked)
 *   sub, id    the account id    (both, the same value; `id` is kept for older readers)
 *   type       "app"             a session, nothing else (checked)
 *   role       the account's role when it was issued. A token whose role is no longer the
 *              account's is refused (middleware/auth.js), so a promotion or demotion always
 *              needs a fresh sign-in.
 *   ver        the account's token_version when it was issued. Raising that number in the
 *              database ends every session of the account at once.
 *   auth_time  when the person really signed in (seconds). A session never outlives
 *              auth_time + the lifetime of its role, however the token was re-issued.
 *   jti        a random id for this one token (for logs and a future denylist)
 *   surface    "app" or "admin": which of the product's addresses the person signed in on.
 *              Only set in split mode (config/surfaces.js), from the Origin of the sign-in
 *              request. middleware/auth.js then keeps an app session out of /api/admin and an
 *              admin session out of the user area. A token without it (single-address mode, a
 *              sign-in with no Origin, anything issued before the split) is bound to no surface.
 *   iat, exp   issued at, expires at
 *
 * Signed with HS256 using a key DERIVED from JWT_SECRET for sessions only (config/secrets.js).
 * Verification accepts HS256 and nothing else: "alg: none", HS384/HS512 and RS256 are refused
 * before any signature is looked at.
 *
 * Lifetimes (decided by the account's role when the token is issued):
 *   USER   JWT_EXPIRES_IN        default 7d,  never more than 30d
 *   ADMIN  ADMIN_JWT_EXPIRES_IN  default 12h, never more than 24h
 *
 * Tokens from before this change (signed with JWT_SECRET itself, no iss/aud/ver) are still read
 * until they expire, as version 0 and under the same rules, unless LEGACY_TOKENS_UNTIL (a date)
 * has passed. Nothing issues that shape any more.
 */
const crypto = require('crypto')
const jwt = require('jsonwebtoken')
const { deriveKey } = require('../config/secrets')

const ISSUER = 'qrcard-api'
const AUDIENCE = 'qrcard-app'
const ALGORITHM = 'HS256'
const TOKEN_TYPE = 'app'
const TOKEN_SURFACES = Object.freeze(['app', 'admin'])
// Seconds of difference allowed between this server's clock and another instance's.
const CLOCK_TOLERANCE = 10

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DAY = 86400
const LIFETIMES = {
  USER: { env: 'JWT_EXPIRES_IN', fallback: 7 * DAY, max: 30 * DAY },
  ADMIN: { env: 'ADMIN_JWT_EXPIRES_IN', fallback: 12 * 3600, max: 24 * 3600 },
}
const UNITS = { s: 1, m: 60, h: 3600, d: DAY }

/** "7d", "12h", "30m", "900" (seconds) → seconds; anything else → null. */
function parseDuration(value) {
  const match = /^\s*(\d{1,9})\s*([smhd])?\s*$/i.exec(String(value ?? ''))
  if (!match) return null
  const seconds = Number(match[1]) * UNITS[(match[2] || 's').toLowerCase()]
  return seconds >= 60 ? seconds : null
}

/** How long a session of this role lasts, in seconds. */
function lifetimeSeconds(role, env = process.env) {
  const rule = LIFETIMES[role === 'ADMIN' ? 'ADMIN' : 'USER']
  const configured = parseDuration(env[rule.env])
  return Math.min(configured ?? rule.fallback, rule.max)
}

class TokenError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'TokenError'
    this.code = code // TOKEN_EXPIRED | TOKEN_INVALID
  }
}
const invalid = (why) => new TokenError('TOKEN_INVALID', why)

const nowSeconds = () => Math.floor(Date.now() / 1000)

/**
 * A new token for `user` ({ id, username, role, token_version }).
 *   now        seconds; for tests
 *   authTime   seconds; when the person signed in. Omit on a real sign-in (it is now). Pass the
 *              current session's value when re-issuing without a password ("sign out other
 *              devices"), so the new token cannot live longer than the one it replaces.
 *   surface    "app" | "admin" in split mode; omit (or null) for a token bound to no surface.
 *              An admin-surface token is only ever made for an ADMIN account.
 */
function signToken(user, { now = nowSeconds(), authTime = now, surface = null } = {}) {
  if (!user || typeof user.id !== 'string') throw new Error('signToken needs an account')
  const role = user.role === 'ADMIN' ? 'ADMIN' : 'USER'
  if (surface !== null && surface !== undefined && !TOKEN_SURFACES.includes(surface)) throw new Error('signToken: unknown surface')
  if (surface === 'admin' && role !== 'ADMIN') throw new Error('signToken: only an admin account signs in on the admin surface')
  const lifetime = lifetimeSeconds(role)
  const startedAt = Math.min(Number.isFinite(authTime) ? Math.floor(authTime) : now, now)
  return jwt.sign(
    {
      sub: user.id,
      id: user.id,
      username: user.username,
      role,
      type: TOKEN_TYPE,
      ...(surface ? { surface } : {}),
      ver: Number.isInteger(user.token_version) ? user.token_version : 0,
      auth_time: startedAt,
      jti: crypto.randomUUID(),
      iat: now,
      exp: startedAt + lifetime,
    },
    deriveKey('session'),
    { algorithm: ALGORITHM, issuer: ISSUER, audience: AUDIENCE },
  )
}

function legacyAccepted(now) {
  const until = String(process.env.LEGACY_TOKENS_UNTIL || '').trim()
  if (!until) return true
  const cutoff = Date.parse(until)
  // A value that is not a date switches old tokens off: the safe reading of a typo.
  return Number.isFinite(cutoff) && now * 1000 < cutoff
}

const isCount = (value) => Number.isInteger(value) && value >= 0

/**
 * Checks a token and returns its claims in one shape:
 *   { id, username, role, ver, jti, iat, exp, authTime, legacy, surface }
 * Throws TokenError (code TOKEN_EXPIRED or TOKEN_INVALID) for anything else. This says the
 * token is genuine and unexpired; whether the ACCOUNT still accepts it (version, role, active)
 * is decided by utils/session.js.
 */
function verifyToken(token, { now = nowSeconds() } = {}) {
  if (typeof token !== 'string' || token.length > 4096) throw invalid('not a token')
  const decoded = jwt.decode(token, { complete: true })
  if (!decoded || typeof decoded.payload !== 'object' || decoded.payload === null) throw invalid('not a token')
  // Before any key is used: one algorithm, no exceptions.
  if (decoded.header?.alg !== ALGORITHM) throw invalid('unexpected algorithm')

  const isCurrentShape = decoded.payload.iss !== undefined || decoded.payload.aud !== undefined || decoded.payload.ver !== undefined
  let payload
  try {
    payload = isCurrentShape
      ? jwt.verify(token, deriveKey('session'), {
          algorithms: [ALGORITHM],
          issuer: ISSUER,
          audience: AUDIENCE,
          clockTolerance: CLOCK_TOLERANCE,
          clockTimestamp: now,
        })
      : jwt.verify(token, process.env.JWT_SECRET, { algorithms: [ALGORITHM], clockTolerance: CLOCK_TOLERANCE, clockTimestamp: now })
  } catch (err) {
    if (err?.name === 'TokenExpiredError') throw new TokenError('TOKEN_EXPIRED', 'token expired')
    throw invalid(err?.message || 'signature check failed')
  }

  // A value signed by this server for some other purpose is never a session.
  if (payload.type !== TOKEN_TYPE) throw invalid('not a session token')
  if (typeof payload.id !== 'string' || !UUID.test(payload.id)) throw invalid('no account id')
  if (!isCount(payload.iat) || !isCount(payload.exp)) throw invalid('no issue or expiry time')
  if (payload.iat > now + CLOCK_TOLERANCE) throw invalid('issued in the future')
  if (payload.role !== 'USER' && payload.role !== 'ADMIN') throw invalid('no role')

  if (!isCurrentShape) {
    if (!legacyAccepted(now)) throw new TokenError('TOKEN_EXPIRED', 'tokens from before the session update are no longer accepted')
    // The old shape had none of these; a token that mixes shapes is not one this server made.
    if (payload.sub !== undefined || payload.jti !== undefined || payload.auth_time !== undefined) throw invalid('mixed token shape')
    if (payload.surface !== undefined) throw invalid('mixed token shape')
    return { id: payload.id, username: payload.username, role: payload.role, ver: 0, jti: null, iat: payload.iat, exp: payload.exp, authTime: payload.iat, legacy: true, surface: null }
  }

  if (payload.sub !== payload.id) throw invalid('subject mismatch')
  if (!isCount(payload.ver)) throw invalid('no version')
  if (typeof payload.jti !== 'string' || payload.jti.length < 16) throw invalid('no token id')
  if (!isCount(payload.auth_time) || payload.auth_time > payload.iat + CLOCK_TOLERANCE) throw invalid('no sign-in time')
  // A surface this server does not issue, or an admin surface on a token that is not an admin's.
  if (payload.surface !== undefined && !TOKEN_SURFACES.includes(payload.surface)) throw invalid('unknown surface')
  if (payload.surface === 'admin' && payload.role !== 'ADMIN') throw invalid('surface does not fit the role')
  return {
    id: payload.id,
    username: payload.username,
    role: payload.role,
    ver: payload.ver,
    jti: payload.jti,
    iat: payload.iat,
    exp: payload.exp,
    authTime: payload.auth_time,
    legacy: false,
    surface: payload.surface ?? null,
  }
}

module.exports = { signToken, verifyToken, lifetimeSeconds, parseDuration, TokenError, ISSUER, AUDIENCE, ALGORITHM, CLOCK_TOLERANCE, TOKEN_SURFACES }
