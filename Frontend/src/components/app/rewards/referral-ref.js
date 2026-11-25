/*
 * The referral code from an invite link (/register?ref=CODE), kept in this browser from
 * the moment the link is opened until the account is created, so it survives the email
 * code step and a sign-up with Google. The server decides whether the code counts.
 */
const KEY = "qrcard.ref"
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
const SHAPE = /^[A-Za-z0-9]{6,12}$/

/** Remembers a code that came in the address. Anything that cannot be a code is ignored. */
export function rememberReferral(value) {
  const code = String(value || "").trim().toUpperCase()
  if (!SHAPE.test(code)) return
  try { localStorage.setItem(KEY, JSON.stringify({ code, at: Date.now() })) } catch { /* storage unavailable: the code is simply not carried */ }
}

/** The remembered code, or undefined when there is none or it is over 30 days old. */
export function readReferral() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "null")
    if (!saved || !SHAPE.test(saved.code || "") || Date.now() - Number(saved.at) > MAX_AGE_MS) return undefined
    return saved.code
  } catch {
    return undefined
  }
}

/** Forgets the code once an account exists: a referrer is only ever set at sign-up. */
export function clearReferral() {
  try { localStorage.removeItem(KEY) } catch { /* nothing to clear */ }
}
