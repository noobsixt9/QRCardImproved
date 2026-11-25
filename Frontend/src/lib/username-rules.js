/*
 * Usernames and email addresses as they are typed: a small mirror of the server's rules
 * (Backend/src/utils/identity.js), so a form can say what is wrong before anything is sent.
 * Pure. The server decides: it checks the same rules again, and the two things only it knows
 * (reserved names, and names already taken) come from GET /auth/username-available.
 * Backend/src/utils/identity.frontend.test.js runs this file against the server's own rules,
 * so the two cannot drift apart.
 */

export const USERNAME_MIN = 3
export const USERNAME_MAX = 20

/** What a username box holds after each keystroke: lower case, only a-z 0-9 _, at most 20. */
export function cleanUsernameInput(value) {
  return String(value ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, USERNAME_MAX)
}

/**
 * Why a value cannot be a new username, or null:
 * "empty" | "characters" | "too_short" | "too_long" | "underscores" | "digits".
 * (Never "reserved" or "taken": only the server knows those.)
 */
export function usernameProblem(value) {
  if (typeof value !== "string" || value === "") return "empty"
  if (!/^[A-Za-z0-9_]+$/.test(value)) return "characters"
  if (value.length < USERNAME_MIN) return "too_short"
  if (value.length > USERNAME_MAX) return "too_long"
  if (value.startsWith("_") || value.endsWith("_") || value.includes("__")) return "underscores"
  if (/^\d+$/.test(value)) return "digits"
  return null
}

/** An email address as it is sent: trimmed and lower case. The server stores it the same way. */
export function cleanEmailInput(value) {
  return String(value ?? "").trim().toLowerCase()
}

/**
 * The reason code a refusal from a sign-up route carries for `field` ("username" | "email"),
 * or "" when it has none: { errors: [{ field, reason }] } from validation, or a `code`.
 */
export function refusalReason(body, field) {
  const fromField = (body?.errors || []).find((entry) => entry?.field === field)?.reason
  if (fromField) return fromField
  if (field === "username" && ["USERNAME_TAKEN", "USERNAME_RESERVED"].includes(body?.code)) return "taken"
  if (field === "email" && body?.code === "EMAIL_TAKEN") return "taken"
  // Older answers carry only a sentence.
  const message = String(body?.message || "")
  if (field === "username" && /username already taken/i.test(message)) return "taken"
  if (field === "email" && /email already taken/i.test(message)) return "taken"
  return ""
}

export const USERNAME_REASONS = ["empty", "characters", "too_short", "too_long", "underscores", "digits", "reserved", "taken"]
export const EMAIL_REASONS = ["empty", "too_long", "non_ascii", "format", "local", "domain", "taken"]

/**
 * What a username box should say, from what is typed and the server's last answer
 * (`answer`: { username, available, reason } | { username, failed: true } | null).
 *   { state: "empty" }
 *   { state: "invalid", reason }       a rule this file knows; `quiet` while it may just be unfinished typing
 *   { state: "checking" }              waiting for the server's answer for exactly this value
 *   { state: "available" }
 *   { state: "unavailable", reason }   "taken" | "reserved" | another server reason
 *   { state: "unknown" }               the check could not be made; the form may still be sent
 */
export function usernameCheckState(username, answer) {
  const problem = usernameProblem(username)
  if (problem === "empty") return { state: "empty" }
  if (problem) return { state: "invalid", reason: problem, quiet: problem === "too_short" }
  if (!answer || answer.username !== username) return { state: "checking" }
  if (answer.failed) return { state: "unknown" }
  return answer.available ? { state: "available" } : { state: "unavailable", reason: answer.reason || "taken" }
}
