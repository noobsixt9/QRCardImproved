/*
 * Small pure rules shared by the account-security screens (two-step sign-in, changing the
 * email address or the username, downloading the account's data, a card that has moved).
 * Tested in account-security.test.js. The server decides everything; these only shape what
 * is typed and what is shown.
 */

const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"

/** What a typed value could be: "totp" (six digits), "recovery" (ten letters and digits), or null. */
export function codeKind(input) {
  if (typeof input !== "string" || input.length > 40) return null
  const text = input.replace(/[\s-]/g, "")
  if (/^\d{6}$/.test(text)) return "totp"
  const lower = text.toLowerCase()
  if (lower.length === 10 && [...lower].every((char) => RECOVERY_ALPHABET.includes(char))) return "recovery"
  return null
}

/** True when the value can be sent as a code. */
export const isCodeReady = (input) => codeKind(input) !== null

/** What is kept while typing in a six-digit box: digits only, six at most. */
export const digitsOnly = (input) => String(input ?? "").replace(/\D/g, "").slice(0, 6)

/** The setup key in groups of four, as authenticator apps show it. */
export function formatSecret(secret) {
  return String(secret ?? "").replace(/\s/g, "").toUpperCase().replace(/(.{4})(?=.)/g, "$1 ")
}

/** The text of the recovery-codes file (and of "Copy"). Plain text, one code a line. */
export function recoveryCodesText(codes, { account = "", date = new Date() } = {}) {
  const list = Array.isArray(codes) ? codes.filter((code) => typeof code === "string") : []
  const day = new Date(date).toISOString().slice(0, 10)
  return [
    "QRCard recovery codes",
    account ? `Account: ${String(account).replace(/[\r\n]/g, " ")}` : null,
    `Made on: ${day}`,
    "",
    "Each code works once, in place of the code from your authenticator app.",
    "Keep them somewhere safe and private.",
    "",
    ...list,
    "",
  ].filter((line) => line !== null).join("\n")
}

/** `qrcard-recovery-codes.txt` and `qrcard-data-20260131.json`: fixed shapes, nothing typed in them. */
export const RECOVERY_FILENAME = "qrcard-recovery-codes.txt"
export function exportFilename(date = new Date()) {
  return `qrcard-data-${new Date(date).toISOString().slice(0, 10).replace(/-/g, "")}.json`
}

/**
 * The key (in the `account` dictionary) for a refused request, or null when the server's own
 * message should be shown. `error` is what services/saasApi.js throws ({ status, body }).
 */
const ERROR_KEYS = {
  PASSWORD_INCORRECT: "error.passwordIncorrect",
  PASSWORD_REQUIRED: "error.passwordRequired",
  PASSWORD_NOT_SET: "error.passwordNotSet",
  TWO_STEP_CODE_REQUIRED: "error.codeRequired",
  TWO_STEP_INVALID: "error.codeInvalid",
  TWO_STEP_CHALLENGE_INVALID: "error.challengeInvalid",
  TWO_STEP_ALREADY_ON: "error.alreadyOn",
  TWO_STEP_NOT_ON: "error.notOn",
  TWO_STEP_NOT_STARTED: "error.notStarted",
  TOO_MANY_ATTEMPTS: "error.tooManyAttempts",
  RATE_LIMIT: "error.rateLimit",
  TOO_MANY_LINKS: "error.tooManyLinks",
  RESEND_COOLDOWN: "error.resendCooldown",
  SAME_EMAIL: "error.sameEmail",
  NO_PENDING_CHANGE: "error.noPending",
  EXPORT_LIMIT: "error.exportLimit",
  LINK_INVALID: "confirm.invalid.body",
  LINK_EXPIRED: "confirm.expired.body",
  EMAIL_TAKEN: "confirm.taken.body",
}
export function accountErrorKey(error) {
  const code = error?.body?.code
  if (code && ERROR_KEYS[code]) return ERROR_KEYS[code]
  if (error?.status === 429) return "error.rateLimit"
  if (error?.status === undefined) return "error.network"
  return null
}

/** Seconds the server asked to wait, as whole minutes for a sentence (at least 1). */
export function waitMinutes(error) {
  const seconds = Number(error?.body?.retry_after)
  return Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.ceil(seconds / 60)) : 1
}

/** The page address without the link's token (kept out of the address bar and the history). */
export function withoutToken(pathname, search, hash = "") {
  let params
  try { params = new URLSearchParams(search || "") } catch { return `${pathname}${hash}` }
  params.delete("token")
  const rest = params.toString()
  return `${pathname}${rest ? `?${rest}` : ""}${hash || ""}`
}

/** The token of an emailed link from a page address, or null unless it can be one. */
export function readLinkToken(search) {
  try {
    const token = new URLSearchParams(search || "").get("token") || ""
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null
  } catch { return null }
}
