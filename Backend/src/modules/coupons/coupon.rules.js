/*
 * The rules of a coupon code. Everything here is pure (no database, no clock unless passed
 * in) and is covered by coupon.test.js. What a valid coupon takes off an order is worked
 * out in orders/order.pricing.js (couponAmount), not here.
 *
 * Why a code does not apply is always one of the short codes below. The site has its own
 * wording for each, in English and Nepali (the `print` text namespace, "coupon.error.*").
 */
const CODE_PATTERN = /^[A-Z0-9]{4,20}$/
const KINDS = ['PERCENT', 'FIXED']

const PROBLEMS = {
  COUPON_UNKNOWN: 'This coupon code is not recognised',
  COUPON_INACTIVE: 'This coupon is no longer active',
  COUPON_NOT_STARTED: 'This coupon cannot be used yet',
  COUPON_EXPIRED: 'This coupon has expired',
  COUPON_USED_UP: 'This coupon has been used the maximum number of times',
  COUPON_ALREADY_USED: 'You have already used this coupon',
  COUPON_MIN_AMOUNT: 'The order is too small for this coupon',
}

/** A typed code as it is stored: trimmed and upper case. "" when it cannot be a code at all. */
function normaliseCode(value) {
  const code = String(value ?? '').trim().toUpperCase()
  return CODE_PATTERN.test(code) ? code : ''
}

/**
 * Why `coupon` cannot be used on an order whose cards cost `subtotal` (paisa, before
 * delivery), or null when it can. `userUses` is how many times this buyer has used it.
 * Checked in this order, so the answer is the most useful one.
 */
function couponProblem(coupon, { subtotal, userUses = 0, now = new Date() } = {}) {
  if (!coupon) return 'COUPON_UNKNOWN'
  if (!coupon.is_active) return 'COUPON_INACTIVE'
  const time = new Date(now).getTime()
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > time) return 'COUPON_NOT_STARTED'
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= time) return 'COUPON_EXPIRED'
  if (coupon.max_uses !== null && coupon.max_uses !== undefined && coupon.used_count >= coupon.max_uses) return 'COUPON_USED_UP'
  if (userUses >= (coupon.per_user_limit ?? 1)) return 'COUPON_ALREADY_USED'
  if (coupon.min_amount && subtotal < coupon.min_amount) return 'COUPON_MIN_AMOUNT'
  return null
}

/** The refusal for a coupon problem: a 409 that carries the short code. */
function couponError(code, coupon = null) {
  const err = new Error(PROBLEMS[code] || PROBLEMS.COUPON_UNKNOWN)
  err.status = 409
  err.code = code
  if (code === 'COUPON_MIN_AMOUNT' && coupon?.min_amount) err.details = { min_amount: coupon.min_amount }
  return err
}

module.exports = { CODE_PATTERN, KINDS, PROBLEMS, normaliseCode, couponProblem, couponError }
