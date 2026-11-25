/*
 * Who a Google sign-in credential says the person is.
 *
 * Google's tokeninfo answer is only proof of identity for THIS site when the token was issued
 * to this site's own Google client (`aud`). A token Google issued to any other website or app
 * is just as genuine, and carries the same email address: accepting it would let whoever runs
 * that other site sign in here as each of their visitors. So the audience is checked, and the
 * address must be one Google has verified.
 */
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com']

function refuse(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

/** The Google client IDs this server accepts sign-ins for (GOOGLE_CLIENT_ID, comma separated). */
function allowedAudiences(env = process.env) {
  return String(env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
}

/**
 * Checks a tokeninfo answer and returns { email, name, picture }, or throws:
 * 503 when no client ID is configured (nothing can be trusted then), 401 otherwise.
 */
function identityFromTokenInfo(info, audiences = allowedAudiences(), now = Date.now()) {
  if (!audiences.length) throw refuse(503, 'Google sign-in is not set up on this server', 'GOOGLE_NOT_CONFIGURED')
  const invalid = () => refuse(401, 'Invalid Google credential token', 'GOOGLE_TOKEN_INVALID')
  if (!info || typeof info !== 'object') throw invalid()
  if (typeof info.aud !== 'string' || !audiences.includes(info.aud)) throw invalid()
  if (!ISSUERS.includes(info.iss)) throw invalid()
  const expires = Number(info.exp)
  if (!Number.isFinite(expires) || expires * 1000 <= now) throw invalid()
  if (typeof info.email !== 'string' || !info.email.includes('@')) throw refuse(400, 'Google account must have an email address')
  if (info.email_verified !== true && info.email_verified !== 'true') {
    throw refuse(401, 'This Google account\'s email address is not verified', 'GOOGLE_EMAIL_UNVERIFIED')
  }
  return { email: info.email, name: typeof info.name === 'string' ? info.name : null, picture: typeof info.picture === 'string' ? info.picture : null }
}

/** A credential is a JWT: three base64url parts. Anything else is never sent on to Google. */
const looksLikeIdToken = (credential) => typeof credential === 'string' && credential.length <= 4096 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(credential)

module.exports = { identityFromTokenInfo, allowedAudiences, looksLikeIdToken }
