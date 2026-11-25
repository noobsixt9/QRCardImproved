/*
 * One-time codes for two-step sign-in. Pure (no database, no environment); covered by
 * totp.test.js with the published test vectors of RFC 4226 and RFC 6238.
 *
 *   HOTP  RFC 4226: HMAC-SHA-1 of an 8-byte counter, dynamically truncated to N digits.
 *   TOTP  RFC 6238: HOTP of floor(unix time / 30 s).
 *
 * SHA-1, 6 digits and 30 seconds are what every authenticator app assumes when a QR code
 * names nothing else, so those are the only values the product uses. (SHA-1 inside HMAC is
 * not affected by SHA-1's collision weakness.)
 *
 * The secret is 20 random bytes, shown to its owner as base32 (RFC 4648, no padding).
 */
const crypto = require('crypto')

const DIGITS = 6
const PERIOD_SECONDS = 30
const SECRET_BYTES = 20
/** Codes of the step before and after the current one are accepted (a slow clock, slow typing). */
const WINDOW_STEPS = 1

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

/** Bytes → base32 without padding. */
function base32Encode(bytes) {
  const buffer = Buffer.from(bytes)
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buffer) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31]
  return out
}

/** Base32 (any letter case, spaces, dashes and "=" padding ignored) → bytes; null when it is not base32. */
function base32Decode(text) {
  if (typeof text !== 'string') return null
  const clean = text.replace(/[\s-]/g, '').replace(/=+$/, '').toUpperCase()
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) return null
  let bits = 0
  let value = 0
  const out = []
  for (const char of clean) {
    value = (value << 5) | BASE32_ALPHABET.indexOf(char)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

const newSecret = () => crypto.randomBytes(SECRET_BYTES)

/** RFC 4226. `secret` is a Buffer; `counter` a non-negative integer. → a string of `digits` digits. */
function hotp(secret, counter, digits = DIGITS) {
  if (!Buffer.isBuffer(secret) || secret.length === 0) throw new Error('hotp needs a secret')
  if (!Number.isSafeInteger(counter) || counter < 0) throw new Error('hotp needs a counter')
  const message = Buffer.alloc(8)
  message.writeBigUInt64BE(BigInt(counter))
  const mac = crypto.createHmac('sha1', secret).update(message).digest()
  const offset = mac[mac.length - 1] & 0x0f
  const binary = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3]
  return String(binary % 10 ** digits).padStart(digits, '0')
}

/** The time step a moment (milliseconds) falls in. */
const stepAt = (nowMs = Date.now(), period = PERIOD_SECONDS) => Math.floor(Number(nowMs) / 1000 / period)

/** RFC 6238: the code for a moment. */
const totp = (secret, nowMs = Date.now(), { digits = DIGITS, period = PERIOD_SECONDS } = {}) => hotp(secret, stepAt(nowMs, period), digits)

/** A typed code in the one shape it is compared in: digits only ("123 456" is "123456"). Null when it is not a code. */
function cleanCode(input, digits = DIGITS) {
  if (typeof input !== 'string' || input.length > 32) return null
  const code = input.replace(/[\s-]/g, '')
  return new RegExp(`^\\d{${digits}}$`).test(code) ? code : null
}

const sameText = (a, b) => {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  return left.length === right.length && crypto.timingSafeEqual(left, right)
}

/**
 * Is `input` a current code for `secret`?
 *   lastStep   the step of the last code this account used (User.totp_last_step), or null.
 *              A code of that step or an earlier one is refused: a code works once.
 * → { ok: true, step } (store `step` as the new last step) or { ok: false }.
 * Every candidate step is always computed and compared, so the time taken says nothing.
 */
function verifyTotp(secret, input, { now = Date.now(), lastStep = null, window = WINDOW_STEPS } = {}) {
  const code = cleanCode(input)
  if (!code) return { ok: false }
  const current = stepAt(now)
  let matched = null
  for (let step = current - window; step <= current + window; step += 1) {
    if (step < 0) continue
    const same = sameText(hotp(secret, step), code)
    if (same && matched === null) matched = step
  }
  if (matched === null) return { ok: false }
  if (Number.isInteger(lastStep) && matched <= lastStep) return { ok: false, replay: true }
  return { ok: true, step: matched }
}

/**
 * What the enrolment QR code holds (the "Key URI format" authenticator apps read). It carries
 * the secret, so it is only ever built for the signed-in owner and never logged or stored.
 */
function otpauthUri({ secret, account, issuer = 'QRCard' }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(String(account || 'account'))}`
  const query = new URLSearchParams({ secret: base32Encode(secret), issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(PERIOD_SECONDS) })
  return `otpauth://totp/${label}?${query.toString()}`
}

module.exports = {
  DIGITS,
  PERIOD_SECONDS,
  SECRET_BYTES,
  WINDOW_STEPS,
  base32Encode,
  base32Decode,
  newSecret,
  hotp,
  totp,
  stepAt,
  cleanCode,
  verifyTotp,
  otpauthUri,
}
