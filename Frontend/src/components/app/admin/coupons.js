import { formatPaisa } from "@/components/app/print/payment"

/* Coupon codes in the admin panel: wording and small rules. Amounts are in paisa; the form is typed in rupees. */

export const CODE_PATTERN = /^[A-Z0-9]{4,20}$/

/** A typed code as it will be stored: no spaces, upper case. */
export const tidyCouponCode = (value) => String(value || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 20)

/** Rupees as typed ("150", "99.50") to paisa, or null when blank or not a positive amount. */
export function rupeesToPaisa(value) {
  const text = String(value ?? "").trim()
  if (!text) return null
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN
  const paisa = Math.round(Number(text) * 100)
  return paisa > 0 ? paisa : NaN
}

/** A whole number as typed, or null when blank. NaN when it is not a whole number above zero. */
export function wholeNumber(value) {
  const text = String(value ?? "").trim()
  if (!text) return null
  return /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : NaN
}

/** A date-and-time field's value (local time) as an ISO instant, or null when blank. */
export function localToIso(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? NaN : date.toISOString()
}

/** "10% off, up to Rs. 500" or "Rs. 100 off". */
export function discountLabel(coupon) {
  if (coupon.kind === "FIXED") return `${formatPaisa(coupon.value)} Off`
  return `${coupon.value}% Off${coupon.max_discount ? `, up to ${formatPaisa(coupon.max_discount)}` : ""}`
}

/** How a code stands right now, for its badge. */
export function couponStatus(coupon, now = Date.now()) {
  if (!coupon.is_active) return { label: "Inactive", variant: "outline" }
  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= now) return { label: "Expired", variant: "destructive" }
  if (coupon.max_uses !== null && coupon.max_uses !== undefined && coupon.used_count >= coupon.max_uses) return { label: "Used Up", variant: "secondary" }
  if (coupon.starts_at && new Date(coupon.starts_at).getTime() > now) return { label: "Scheduled", variant: "secondary" }
  return { label: "Active", variant: "default" }
}

export function formatWhen(value) {
  if (!value) return ""
  return new Date(value).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

/** A code that no order has ever used can be deleted; any other can only be deactivated. */
export const canDeleteCoupon = (coupon) => coupon.used_count === 0 && !coupon.redemptions

export const EMPTY_COUPON_FORM = {
  code: "", kind: "PERCENT", value: "", maxDiscount: "", minAmount: "", maxUses: "", perUser: "1", startsAt: "", expiresAt: "", note: "",
}

/**
 * Checks the form and builds the request. Resolves { payload } or { errors } keyed by field.
 * The server checks everything again.
 */
export function buildCouponPayload(form) {
  const errors = {}
  const code = tidyCouponCode(form.code)
  if (!CODE_PATTERN.test(code)) errors.code = "Use 4 to 20 letters (A-Z) and digits (0-9)."

  let value
  if (form.kind === "PERCENT") {
    value = wholeNumber(form.value)
    if (value === null || Number.isNaN(value) || value > 100) errors.value = "Enter a whole percent from 1 to 100."
  } else {
    value = rupeesToPaisa(form.value)
    if (value === null || Number.isNaN(value)) errors.value = "Enter the amount in rupees, above zero."
  }

  const maxDiscount = form.kind === "PERCENT" ? rupeesToPaisa(form.maxDiscount) : null
  if (Number.isNaN(maxDiscount)) errors.maxDiscount = "Enter the amount in rupees, or leave it blank."
  const minAmount = rupeesToPaisa(form.minAmount)
  if (Number.isNaN(minAmount)) errors.minAmount = "Enter the amount in rupees, or leave it blank."
  const maxUses = wholeNumber(form.maxUses)
  if (Number.isNaN(maxUses)) errors.maxUses = "Enter a whole number, or leave it blank for no limit."
  const perUser = wholeNumber(form.perUser)
  if (perUser === null || Number.isNaN(perUser)) errors.perUser = "Enter a whole number, 1 or more."
  const startsAt = localToIso(form.startsAt)
  if (Number.isNaN(startsAt)) errors.startsAt = "Choose a valid date and time."
  const expiresAt = localToIso(form.expiresAt)
  if (Number.isNaN(expiresAt)) errors.expiresAt = "Choose a valid date and time."
  if (startsAt && expiresAt && !errors.startsAt && !errors.expiresAt && new Date(expiresAt) <= new Date(startsAt)) {
    errors.expiresAt = "The expiry must be after the start."
  }
  if (form.note.trim().length > 200) errors.note = "Keep the note under 200 characters."

  if (Object.keys(errors).length > 0) return { errors }
  return {
    payload: {
      code,
      kind: form.kind,
      value,
      max_discount: maxDiscount,
      min_amount: minAmount,
      max_uses: maxUses,
      per_user_limit: perUser,
      starts_at: startsAt,
      expires_at: expiresAt,
      note: form.note.trim() || null,
    },
  }
}
