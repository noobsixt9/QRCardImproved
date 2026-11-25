/*
 * The confirmation link of an email sign-up, as the pages read it (pure, tested in
 * confirm-link.test.js). The server's side is Backend/src/modules/auth/signup.link.js.
 *
 * The link is /confirm-account?token=<43 base64url characters>[&ref=<referral code>]. The
 * page takes the token out of the address at once (so it is not left in the address bar, the
 * history or a Referer header) and sends it only in the body of a POST, when the person
 * presses "Confirm Account".
 */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/
const REF_SHAPE = /^[A-Za-z0-9]{6,12}$/

/** The pause between two links for one address, when the server does not say. */
export const RESEND_SECONDS = 60

/** A pause the server gave, kept within sensible bounds. */
export function resendSeconds(value) {
  const seconds = Math.ceil(Number(value))
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : RESEND_SECONDS
}

/** { token, ref } from a page address's query string. `token` is null unless it can be one. */
export function readConfirmParams(search) {
  let params
  try { params = new URLSearchParams(search || "") } catch { return { token: null, ref: null } }
  const token = params.get("token") || ""
  const ref = (params.get("ref") || "").trim().toUpperCase()
  return { token: TOKEN_SHAPE.test(token) ? token : null, ref: REF_SHAPE.test(ref) ? ref : null }
}

/** The same address without the token and the referral code; everything else is kept. */
export function withoutConfirmParams(pathname, search, hash = "") {
  let params
  try { params = new URLSearchParams(search || "") } catch { return `${pathname}${hash}` }
  params.delete("token")
  params.delete("ref")
  const rest = params.toString()
  return `${pathname}${rest ? `?${rest}` : ""}${hash || ""}`
}

/**
 * What a refused answer means for the confirmation page:
 * "expired" | "invalid" | "usernameTaken" | "emailTaken" | "limited" | "failed".
 * `error` is what services/saasApi.js throws ({ status, body }); a network failure has no status.
 */
export function confirmProblem(error) {
  const status = error?.status
  const code = error?.body?.code
  if (code === "LINK_EXPIRED") return "expired"
  if (code === "USERNAME_TAKEN") return "usernameTaken"
  if (code === "EMAIL_TAKEN") return "emailTaken"
  if (status === 429) return "limited"
  if (code === "LINK_INVALID" || status === 400) return "invalid"
  return "failed"
}
