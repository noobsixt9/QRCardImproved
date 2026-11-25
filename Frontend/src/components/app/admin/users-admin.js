/* Helpers for the admin Users page and its detail panel. English only. Amounts are in paisa. */
import identityText from "../../../i18n/identity.en.js"
import { USERNAME_MAX, USERNAME_MIN, cleanEmailInput, refusalReason, usernameProblem } from "../../../lib/username-rules.js"

export const PROFILE_TYPES = { PERSONAL: "Personal", BUSINESS: "Business", STUDENT: "Student" }

export const ROLE_LABELS = { ADMIN: "Admin", USER: "User" }

export const initialsOf = (username) =>
  (username || "US").split("_").filter(Boolean).map((word) => word[0]).join("").slice(0, 2).toUpperCase() || "US"

export const displayName = (user) => user?.full_name || user?.profile?.full_name || user?.username || ""

export const longDate = (value) =>
  (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—")

export const monthYear = (value) =>
  (value ? new Date(value).toLocaleDateString("en-GB", { month: "long", year: "numeric" }) : "—")

/** "Password", "Google", "Password and Google", or "None Set" for an account that cannot sign in yet. */
export function signInLabel(signIn) {
  if (signIn?.password && signIn?.google) return "Password and Google"
  if (signIn?.google) return "Google Only"
  if (signIn?.password) return "Password"
  return "None Set"
}

/* ── Add User: the same rules as public sign-up (Backend auth.schema.js) ── */

export const EMPTY_NEW_USER = { username: "", email: "", password: "", role: "USER" }

export { USERNAME_MIN, USERNAME_MAX }
export const PASSWORD_MIN = 8

/** Field errors for the Add User form, or null when it can be sent. The server checks the same again. */
export function checkNewUser(form) {
  const errors = {}
  // The same rules as public sign-up (lib/username-rules.js); the server adds reserved and taken names.
  const reason = usernameProblem(form.username.trim())
  if (reason) errors.username = identityText[`username.${reason}`]
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmailInput(form.email))) errors.email = "Enter a valid email address."
  if (form.password.length < PASSWORD_MIN) errors.password = `Password must be at least ${PASSWORD_MIN} characters.`
  if (!["USER", "ADMIN"].includes(form.role)) errors.role = "Choose a role."
  return Object.keys(errors).length ? errors : null
}

/**
 * The sentence for a refusal from POST /admin/users, in the admin panel's English: the rule
 * that refused the username or the address when the server named one, else its own message.
 */
export function newUserErrorText(err) {
  const body = err?.body
  if (body?.code === "USERNAME_RESERVED" || body?.code === "USERNAME_INVALID") return err.message
  const username = refusalReason(body, "username")
  if (username) return identityText[`username.${username}`]
  const email = refusalReason(body, "email")
  if (email === "taken") return "An account with this email address already exists."
  if (email) return identityText[`email.${email}`]
  return err?.message || "The user could not be created."
}

/** The form field a refusal from POST /admin/users belongs to, or "" for one that belongs to none. */
export function newUserErrorField(err) {
  const field = err?.body?.errors?.[0]?.field
  if (["username", "email", "password", "role"].includes(field)) return field
  const code = err?.body?.code
  if (code === "EMAIL_TAKEN") return "email"
  if (code === "USERNAME_TAKEN" || code === "USERNAME_RESERVED" || code === "USERNAME_INVALID") return "username"
  return ""
}

/* ── Store credit ── */

export const CREDIT_REASONS = {
  REFERRAL_EARNED: "Referral Reward",
  ORDER_SPENT: "Used on an Order",
  ORDER_REFUNDED: "Returned From a Cancelled Order",
  PLAN_SPENT: "Used on a Plan Purchase",
  PLAN_REFUNDED: "Returned From a Plan Purchase",
  PLAN_CHANGE_CREDIT: "Unused Value of a Plan That Was Changed",
  ADMIN: "Adjustment",
}

/**
 * Rupees as typed ("500", "1,250.50") to whole paisa, or null when it is not an amount
 * of at most two decimals greater than zero.
 */
export function rupeesToPaisa(text) {
  const value = String(text ?? "").replace(/,/g, "").trim()
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(value)) return null
  const [whole, cents = ""] = value.split(".")
  const paisa = Number(whole) * 100 + Number(cents.padEnd(2, "0"))
  return paisa > 0 ? paisa : null
}

/* ── Verifications ── */

export const VERIFICATION_KINDS = { WORK: "Workplace", STUDENT: "Education" }

export const CHECKED_LABELS = {
  PAN: "PAN Certificate",
  REGISTRATION: "Company Registration Certificate",
  STUDENT_ID: "Student ID",
  OTHER: "Other Document",
}

/** Where the admin Orders page opens searched for one person's orders. One order's panel: orderDetailPath in admin-links.js. */
export { ordersSearchPath } from "./admin-links.js"
