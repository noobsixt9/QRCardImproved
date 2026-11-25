/*
 * What the server said when it refused a sign-in, sign-up or password reset, as a key of the
 * `auth` namespace so the page can say it in the reader's language.
 *
 * A refusal with a machine-readable `code` is mapped by its code. The older answers of the
 * sign-in routes carry only a fixed English sentence: those are matched by the EXACT sentence
 * (never by a pattern). Anything not listed has no key, and the page then shows the server's
 * own message as it is: nothing is ever guessed.
 *
 * The username and email rules are not here: they come with a `reason`
 * (lib/username-rules.js → the `identity` namespace).
 */

// Codes of the sign-in routes. They send none of their own today (the username and email
// rules arrive as a `reason`, handled elsewhere): when the server gains one, name it here and
// it wins over the sentence.
const BY_CODE = {}

const BY_SENTENCE = {
  "Invalid email/username or password": "server.invalidLogin",
  "Account has been deactivated": "server.deactivated",
  "Invalid OTP code": "server.invalidCode",
  "OTP has expired. Please request a new one.": "server.codeExpired",
  "No pending verification found for this email": "server.noPending",
  "Invalid or expired reset token": "server.resetExpired",
  "reCAPTCHA verification failed": "server.captcha",
  "reCAPTCHA verification is required": "server.captcha",
  "reCAPTCHA verification unavailable": "server.captchaUnavailable",
  "Invalid Google credential token": "server.google",
  "Google account must have an email address": "server.googleNoEmail",
  "Too many attempts. Please wait 15 minutes and try again.": "server.tooMany",
  "Too many authentication attempts, please try again later": "server.tooMany",
  "Too many codes requested. Please wait 15 minutes and try again.": "server.tooManyCodes",
  "Too many wrong codes for this email address. Please wait 15 minutes and request a new code.": "server.tooManyWrongCodes",
}

const own = (map, key) => (typeof key === "string" && Object.hasOwn(map, key) ? map[key] : "")

/** The `auth` key for a refusal body ({ code?, message?, errors? }), or "" when it has none. */
export function authErrorKey(body) {
  const first = Array.isArray(body?.errors) ? body.errors[0]?.message : undefined
  return own(BY_CODE, body?.code) || own(BY_SENTENCE, typeof first === "string" ? first.trim() : first) || own(BY_SENTENCE, typeof body?.message === "string" ? body.message.trim() : body?.message)
}

/**
 * What to show for a refusal: the translated sentence when the answer is one we know, else
 * the server's own message (validation message first), else `fallback`.
 * `t` is the `auth` namespace's translate function.
 */
export function authErrorText(body, t, fallback = "") {
  const key = authErrorKey(body)
  if (key) return t(key)
  const first = Array.isArray(body?.errors) ? body.errors[0]?.message : undefined
  const message = typeof first === "string" && first ? first : typeof body?.message === "string" ? body.message : ""
  return message || fallback
}
