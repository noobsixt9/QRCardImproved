/*
 * The confirmation link of an email sign-up: the token in it, what is stored for it, and how
 * long it lasts. Pure functions (tested in signup.link.test.js); the database side is
 * auth.signup.service.js.
 *
 *   - The token is 32 random bytes, written base64url (43 characters). It only ever exists in
 *     the emailed link and in the body of the request the confirmation page makes.
 *   - What is stored (SignupVerification.otp_hash) is an HMAC-SHA256 of the token under a key
 *     of its own (config/secrets.js, label "signup-link"). Someone who can read the table
 *     cannot make a working link from it.
 *   - A link lasts LINK_TTL_HOURS. The row's `otp_expires` is the end of that time, so when a
 *     link was sent is `otp_expires - LINK_TTL`: that is what the resend pause is counted from.
 */
const crypto = require('crypto')
const { deriveKey } = require('../../config/secrets')

const LINK_TTL_HOURS = 24
const LINK_TTL_MS = LINK_TTL_HOURS * 60 * 60 * 1000
/** A new link for the same address is sent at most this often. */
const RESEND_COOLDOWN_SECONDS = 60
/** A pending sign-up whose link ran out this long ago is removed: it holds nothing for anyone. */
const PENDING_KEPT_AFTER_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000

const TOKEN_BYTES = 32
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/
/** A referral code as the app issues them (rewards): letters and digits only, so it is safe in a link. */
const REF_SHAPE = /^[A-Za-z0-9]{6,12}$/

/** The page of the app that the emailed link opens. */
const CONFIRM_PATH = '/confirm-account'

const newToken = () => crypto.randomBytes(TOKEN_BYTES).toString('base64url')

const isTokenShaped = (value) => typeof value === 'string' && TOKEN_SHAPE.test(value)

/** What is stored for a token. Hex, 64 characters. */
function hashToken(token) {
  return crypto.createHmac('sha256', deriveKey('signup-link')).update(String(token)).digest('hex')
}

/** Constant-time comparison of two stored hashes. False for anything that is not one. */
function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !/^[0-9a-f]{64}$/.test(a) || !/^[0-9a-f]{64}$/.test(b)) return false
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'))
}

/** Does this token open this pending row? Never true for an SMS sign-up's row ("sms"). */
const tokenMatches = (row, token) => Boolean(row) && isTokenShaped(token) && sameHash(row.otp_hash, hashToken(token))

const linkExpiry = (now = Date.now()) => new Date(Number(now) + LINK_TTL_MS)

const isExpired = (row, now = Date.now()) => !row?.otp_expires || new Date(row.otp_expires).getTime() <= Number(now)

/** Seconds until another link may be sent for this row; 0 when one may be sent now. */
function secondsUntilResend(row, now = Date.now()) {
  if (!row?.otp_expires) return 0
  const sentAt = new Date(row.otp_expires).getTime() - LINK_TTL_MS
  const wait = Math.ceil((sentAt + RESEND_COOLDOWN_SECONDS * 1000 - Number(now)) / 1000)
  return Math.min(Math.max(wait, 0), RESEND_COOLDOWN_SECONDS)
}

/**
 * The address that goes in the email. `base` is the app's own address (config/origins.js
 * surfaceBaseUrl). A referral code rides along in the open: it is not a secret, and it has to
 * survive the link being opened on another device.
 */
function buildLink(base, token, ref) {
  const url = new URL(CONFIRM_PATH, `${String(base).replace(/\/+$/, '')}/`)
  url.searchParams.set('token', token)
  if (typeof ref === 'string' && REF_SHAPE.test(ref)) url.searchParams.set('ref', ref.toUpperCase())
  return url.toString()
}

module.exports = {
  LINK_TTL_HOURS,
  LINK_TTL_MS,
  RESEND_COOLDOWN_SECONDS,
  PENDING_KEPT_AFTER_EXPIRY_MS,
  CONFIRM_PATH,
  newToken,
  isTokenShaped,
  hashToken,
  sameHash,
  tokenMatches,
  linkExpiry,
  isExpired,
  secondsUntilResend,
  buildLink,
}
