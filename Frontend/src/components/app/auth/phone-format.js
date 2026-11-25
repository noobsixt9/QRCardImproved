/*
 * Mobile numbers on the pages: what is typed after the fixed +977, what is sent to the
 * server, and how a stored number is shown. Pure, no imports (tested with plain node).
 * The server normalises and validates again (Backend/src/utils/phone.js); this only saves
 * a round trip and words the problem next to the field.
 */

export const NEPAL_PREFIX = "+977"

/**
 * What the number field holds: at most ten digits. A pasted full number loses its country
 * code or leading zero ("+977 98…", "97798…", "098…" all become "98…").
 */
export function nationalDigits(typed) {
  let digits = String(typed ?? "").replace(/\D/g, "")
  if (digits.startsWith("00977")) digits = digits.slice(5)
  else if (digits.startsWith("977") && digits.length > 10) digits = digits.slice(3)
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1)
  return digits.slice(0, 10)
}

/** Ten digits starting 96, 97 or 98: the same rule as the server. */
export const isNepaliMobile = (national) => /^9[678]\d{8}$/.test(String(national ?? ""))

/** null when the number can be sent, or the key (in the `phone` namespace) of what is wrong with it. */
export function numberProblem(national) {
  const digits = String(national ?? "")
  if (!digits) return "number.empty"
  if (isNepaliMobile(digits)) return null
  // Area codes: 01 for Kathmandu, 061 for Pokhara and so on.
  if (/^0/.test(digits) || (digits.length <= 8 && !/^9[678]/.test(digits))) return "number.landline"
  return "number.invalid"
}

/** The form the server stores and expects: +9779XXXXXXXXX. */
export const toE164 = (national) => `${NEPAL_PREFIX}${national}`

const STORED = /^\+977(9[678]\d{8})$/

/** "+9779812345678" → "+977 9812345678". Anything else comes back unchanged (or "" for nothing). */
export function formatPhone(stored) {
  const match = STORED.exec(String(stored ?? ""))
  return match ? `${NEPAL_PREFIX} ${match[1]}` : String(stored ?? "")
}

/** "+9779812345678" → "+977 98•••••678": the middle is hidden. "" for anything that is not a stored number. */
export function maskPhone(stored) {
  const match = STORED.exec(String(stored ?? ""))
  if (!match) return ""
  return `${NEPAL_PREFIX} ${match[1].slice(0, 2)}${"•".repeat(5)}${match[1].slice(-3)}`
}

/**
 * The one line that says how to reach an account, where the app used to show its email:
 * the email address, else the mobile number it signs in with, else "".
 * Accepts `phone` (the session, /auth/me) or `account_phone` (admin lists).
 */
export function accountContact(user) {
  if (!user) return ""
  if (user.email) return String(user.email)
  return formatPhone(user.account_phone || user.phone || "")
}

const ERROR_KEYS = {
  CODE_INVALID: "error.codeInvalid",
  CODE_LOCKED: "error.codeLocked",
  CODE_RATE_LIMIT: "error.codeRate",
  SMS_RATE_LIMIT: "error.rate",
  SMS_UNAVAILABLE: "error.smsUnavailable",
  SMS_FAILED: "error.smsFailed",
  PHONE_TAKEN: "error.phoneTaken",
  USERNAME_TAKEN: "signup.usernameTaken",
  SAME_NUMBER: "error.sameNumber",
  LAST_SIGN_IN_METHOD: "error.lastMethod",
  ACCOUNT_DEACTIVATED: "error.deactivated",
}
const LIMIT_KEYS = { cooldown: "error.cooldown", hour: "error.limitHour", day: "error.limitDay" }

/**
 * A refused request as { key, vars, retryAfter } for the `phone` namespace, or
 * { message } when the server said something this page has no words of its own for.
 * `error` is what services/saasApi.js throws: { status, message, body }.
 */
export function describeError(error) {
  const body = error?.body || {}
  const retryAfter = Number.isFinite(Number(body.retry_after)) && Number(body.retry_after) > 0 ? Math.ceil(Number(body.retry_after)) : 0
  if (body.code === "SMS_LIMIT") {
    // The per-number limits: a short wait is the resend cooldown, a long one the hourly or daily cap.
    const kind = retryAfter <= 60 ? "cooldown" : retryAfter <= 3600 ? "hour" : "day"
    return { key: LIMIT_KEYS[kind], vars: { seconds: retryAfter }, retryAfter }
  }
  if (ERROR_KEYS[body.code]) return { key: ERROR_KEYS[body.code], vars: {}, retryAfter }
  if (error?.status === 429) return { key: "error.rate", vars: {}, retryAfter }
  const message = body.errors?.[0]?.message || body.message || error?.message
  return message ? { message: String(message), retryAfter } : { key: "error.generic", vars: {}, retryAfter }
}
