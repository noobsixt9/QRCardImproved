/*
 * Where an account goes right after signing in, and the plan chooser a new account sees first.
 *
 * The server decides who still owes the plan chooser an answer: the signed-in user it returns
 * carries `needs_plan_choice` (Backend/src/utils/user.js) until the account chose Free, skipped
 * or started paying on /welcome. That holds on every device and for every way of signing in
 * (password, Google, mobile number), so nothing here guesses whether an account is "new".
 *
 *   landingAfterSignIn   the one rule the sign-in and sign-up pages follow
 *   takeNext / peekNext  the remembered destination ("afterLoginRedirect": a team invitation,
 *                        a card to save, a plan picked on the pricing page)
 *   afterPlanChoice      where /welcome sends the account on once it has answered
 *   forgetPlanChoice     the answer was saved: the session kept in this browser stops asking
 *   rememberSignupDetails / takeSignupDetails
 *                        the name and phone typed on the Register form, kept for the address
 *                        that signed up until that account first signs in on this browser
 */
export const WELCOME_PATH = "/welcome"
const PLANS_PATH = "/plans"
const NEXT_KEY = "afterLoginRedirect"
const DETAILS_KEY = "qrcard.signup.details"
// A confirmation link lasts 24 hours; a little longer than that and the details are of no use.
const DETAILS_MAX_AGE_MS = 2 * 24 * 60 * 60 * 1000

const safely = (run, fallback = null) => {
  try { return run() } catch { return fallback }
}

/** A path inside this app, or null: never another site, never the sign-in pages themselves. */
export function safeNext(next) {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null
  const path = next.split(/[?#]/)[0]
  return ["/login", "/register", "/check-email", "/confirm-account", WELCOME_PATH].includes(path) ? null : next
}

const isAdmin = (user) => String(user?.role || "").toUpperCase() === "ADMIN"

/** Does this signed-in user still owe the plan chooser an answer? Never an administrator. */
export const needsPlanChoice = (user) => Boolean(user) && user.needs_plan_choice === true && !isAdmin(user)

/**
 * Where a sign-in lands.
 *   user        the user the server returned
 *   next        the remembered destination, if any
 *   home        the account's ordinary landing page (the dashboard; the admin dashboard for an admin)
 *   adminSurface  true on the admin address: nobody is ever sent to the plan chooser from there
 * Returns { to, keepNext, planChosen }.
 * An account that owes the plan chooser goes there first; `next` is kept for afterwards
 * (keepNext: true tells the caller to leave it remembered). The one exception is an account
 * already on its way to pay for a plan it picked on the pricing page (`next` is Plans &
 * Billing): it goes straight there, and that counts as its answer (planChosen: true tells the
 * caller to save that).
 */
export function landingAfterSignIn({ user, next, home = "/dashboard", adminSurface = false }) {
  const destination = safeNext(next)
  if (adminSurface || !needsPlanChoice(user)) return { to: destination || home, keepNext: false, planChosen: false }
  if (destination && destination.split(/[?#]/)[0] === PLANS_PATH) return { to: destination, keepNext: false, planChosen: true }
  return { to: WELCOME_PATH, keepNext: Boolean(destination), planChosen: false }
}

/** Where the plan chooser sends the account on: the remembered destination, else the dashboard. */
export const afterPlanChoice = (next) => safeNext(next) || "/dashboard"

export const peekNext = () => safely(() => localStorage.getItem(NEXT_KEY))

/** Remembers a destination for after the plan chooser. Only a path inside this app is kept. */
export function rememberNext(next) {
  const path = safeNext(next)
  if (path) safely(() => localStorage.setItem(NEXT_KEY, path))
}

/** The remembered destination, forgotten as it is read. */
export function takeNext() {
  const next = peekNext()
  safely(() => localStorage.removeItem(NEXT_KEY))
  return next
}

/** The plan chooser was answered: the user kept in this browser no longer asks for it. */
export function forgetPlanChoice() {
  safely(() => {
    const user = JSON.parse(localStorage.getItem("user") || "null")
    if (!user || user.needs_plan_choice !== true) return
    localStorage.setItem("user", JSON.stringify({ ...user, needs_plan_choice: false }))
  })
}

const sameAddress = (a, b) => typeof a === "string" && typeof b === "string" && a.trim().toLowerCase() === b.trim().toLowerCase() && a.trim() !== ""

/** What `takeSignupDetails` would hand over for this stored value. Pure. */
export function signupDetailsFor(stored, email, now = Date.now()) {
  if (!stored || typeof stored !== "object" || !sameAddress(stored.email, email)) return null
  if (!(Number(stored.at) > 0) || now - Number(stored.at) > DETAILS_MAX_AGE_MS) return null
  const details = {
    ...(typeof stored.fullName === "string" && stored.fullName.trim() ? { full_name: stored.fullName.trim().slice(0, 100) } : {}),
    ...(typeof stored.phone === "string" && stored.phone.trim() ? { phone: stored.phone.trim().slice(0, 20) } : {}),
  }
  return Object.keys(details).length ? details : null
}

/** Kept in this browser only, for this address only. */
export function rememberSignupDetails({ email, fullName, phone }) {
  safely(() => localStorage.setItem(DETAILS_KEY, JSON.stringify({ email, fullName, phone, at: Date.now() })))
}

/**
 * The profile fields to save for the account that just signed in, or null. Handed over once,
 * and only to the address that typed them: anyone else signing in here gets nothing, and the
 * details wait (for two days at most) for their owner.
 */
export function takeSignupDetails(email) {
  const stored = safely(() => JSON.parse(localStorage.getItem(DETAILS_KEY) || "null"))
  if (!stored) return null
  const details = signupDetailsFor(stored, email)
  const stale = !(Number(stored.at) > 0) || Date.now() - Number(stored.at) > DETAILS_MAX_AGE_MS
  if (details || stale || sameAddress(stored.email, email)) safely(() => localStorage.removeItem(DETAILS_KEY))
  return details
}

/**
 * The name typed on the Register form for this address, if it is still remembered in this
 * browser; "" otherwise (a link confirmed on another device remembers nothing). Only reads —
 * it must not consume the details, which takeSignupDetails still hands to the profile at sign-in.
 */
export function peekSignupName(email) {
  const stored = safely(() => JSON.parse(localStorage.getItem(DETAILS_KEY) || "null"))
  return signupDetailsFor(stored, email)?.full_name || ""
}

// The address the "Check Your Email" screen names. Kept for this tab only, so a reload of that
// screen still knows it; it is not a secret.
const SIGNUP_EMAIL_KEY = "qrcard.signup.email"
export const rememberSignupEmail = (email) => { safely(() => sessionStorage.setItem(SIGNUP_EMAIL_KEY, String(email || ""))) }
export const readSignupEmail = () => safely(() => sessionStorage.getItem(SIGNUP_EMAIL_KEY), "") || ""
export const forgetSignupEmail = () => { safely(() => { sessionStorage.removeItem(SIGNUP_EMAIL_KEY); sessionStorage.removeItem(SIGNUP_CARD_KEY) }) }

// What the sample card showed on the Register page (name, username, phone), so the "Check Your
// Email" screen keeps showing the same card. This tab only; nothing here is a secret.
const SIGNUP_CARD_KEY = "qrcard.signup.card"
export const rememberSignupCard = (card) => { safely(() => sessionStorage.setItem(SIGNUP_CARD_KEY, JSON.stringify(card || {}))) }
export function readSignupCard() {
  const card = safely(() => JSON.parse(sessionStorage.getItem(SIGNUP_CARD_KEY) || "null"))
  const text = (value) => (typeof value === "string" ? value.slice(0, 120) : "")
  return { name: text(card?.name), username: text(card?.username), phone: text(card?.phone) }
}
