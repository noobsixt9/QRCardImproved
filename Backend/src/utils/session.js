/*
 * Whether an account still accepts a token. utils/jwt.js says a token is genuine and
 * unexpired; this says the session it stands for has not been ended since.
 *
 * judgeSession() is the whole rule, as a pure function (tested in session.test.js):
 *   - the account exists                                   else 401 SESSION_INVALID
 *   - the account is active                                else 403 ACCOUNT_DEACTIVATED
 *   - the token's version is the account's token_version   else 401 SESSION_REVOKED
 *     (raised on a password change or reset, "sign out everywhere", and when an admin
 *      deactivates the account or changes its role)
 *   - the token's role is the account's role now           else 401 SESSION_ROLE_CHANGED
 *   - the sign-in is not older than the role allows now    else 401 SESSION_EXPIRED
 *     (so an admin is held to the admin lifetime whatever the token's own expiry says,
 *      and shortening a lifetime in the environment applies to tokens already issued)
 *
 * Every refusal carries a `code`. The site signs the person out and shows "Your session has
 * ended" on any of the 401 codes (Frontend/src/lib/session.js).
 */
const prisma = require('../config/db')
const { verifyToken, lifetimeSeconds, CLOCK_TOLERANCE } = require('./jwt')

// Read on every signed-in request: one row by primary key, no second query for the version.
// totp_enabled_at: only so middleware/auth.js can apply REQUIRE_ADMIN_2FA without a second read.
const SESSION_SELECT = { id: true, username: true, role: true, is_active: true, token_version: true, totp_enabled_at: true }

const ENDED_MESSAGE = 'Your session has ended. Please sign in again.'

const SESSION_CODES = Object.freeze({
  INVALID: 'SESSION_INVALID',
  EXPIRED: 'SESSION_EXPIRED',
  REVOKED: 'SESSION_REVOKED',
  ROLE_CHANGED: 'SESSION_ROLE_CHANGED',
  DEACTIVATED: 'ACCOUNT_DEACTIVATED',
  // Split mode: a good session used on the wrong address's API (middleware/auth.js). 403; the
  // site does not treat it as the session having ended.
  WRONG_SURFACE: 'SESSION_WRONG_SURFACE',
})

const refuse = (status, code, message) => ({ ok: false, status, code, message })

/** `claims` from verifyToken(); `account` a row read with SESSION_SELECT (or null). */
function judgeSession(claims, account, now = Math.floor(Date.now() / 1000)) {
  if (!claims || !account || account.id !== claims.id) return refuse(401, SESSION_CODES.INVALID, 'Invalid token')
  if (!account.is_active) return refuse(403, SESSION_CODES.DEACTIVATED, 'Account has been deactivated')
  if (claims.ver !== (account.token_version ?? 0)) return refuse(401, SESSION_CODES.REVOKED, ENDED_MESSAGE)
  if (claims.role !== account.role) return refuse(401, SESSION_CODES.ROLE_CHANGED, ENDED_MESSAGE)
  if (now - claims.authTime > lifetimeSeconds(account.role) + CLOCK_TOLERANCE) return refuse(401, SESSION_CODES.EXPIRED, ENDED_MESSAGE)
  return { ok: true }
}

/** What a refusal looks like on the wire. */
const refusalBody = (verdict) => ({ success: false, message: verdict.message, code: verdict.code })

/**
 * The account a bearer token signs in, or the refusal.
 *   { ok: true, user: { id, username, role }, claims }  |  { ok: false, status, code, message }
 * Throws only when the database cannot be read.
 */
async function resolveSession(token) {
  let claims
  try {
    claims = verifyToken(token)
  } catch (err) {
    return err?.code === 'TOKEN_EXPIRED'
      ? refuse(401, SESSION_CODES.EXPIRED, ENDED_MESSAGE)
      : refuse(401, SESSION_CODES.INVALID, 'Invalid token')
  }
  const account = await prisma.user.findUnique({ where: { id: claims.id }, select: SESSION_SELECT })
  const verdict = judgeSession(claims, account)
  if (!verdict.ok) return verdict
  return { ok: true, user: { id: account.id, username: account.username, role: account.role }, claims, twoStep: Boolean(account.totp_enabled_at) }
}

/**
 * For public routes that only look at a sign-in if there is one: the signed-in account's id,
 * or null. A missing, forged, expired or revoked token, or a deactivated account, is simply a
 * visitor; so is a moment when the database cannot be read.
 */
async function optionalUserId(req) {
  const header = req?.headers?.authorization
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return null
  try {
    const session = await resolveSession(header.slice(7))
    return session.ok ? session.user.id : null
  } catch {
    return null
  }
}

module.exports = { SESSION_SELECT, SESSION_CODES, ENDED_MESSAGE, judgeSession, refusalBody, resolveSession, optionalUserId }
