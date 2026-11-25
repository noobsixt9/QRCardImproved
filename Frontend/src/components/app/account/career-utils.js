/* Shapes, limits and checks for the Open to Work section. Mirrors Backend profile.career.js. */

export const MAX_ROLES = 5
export const ROLE_MAX = 40
export const NOTE_MAX = 120
export const CV_MODES = ["public", "request", "hidden"]

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})

/** The section's value from a profile row (live, or live with the draft on top). */
export function readCareer(profile) {
  const career = obj(obj(profile).career)
  const cv = obj(obj(profile).privacy).cv
  return {
    open: career.open_to_work === true,
    roles: (Array.isArray(career.roles) ? career.roles : [])
      .filter((role) => typeof role === "string" && role.trim())
      .map((role) => role.trim())
      .slice(0, MAX_ROLES),
    note: typeof career.note === "string" ? career.note : "",
    cv: CV_MODES.includes(cv) ? cv : "public",
  }
}

/**
 * What is sent as `career`. Null when the section is off and empty, which is how a profile
 * that never used it is stored, so switching nothing on leaves nothing to publish.
 */
export function cleanCareer(value) {
  const note = value.note.trim().slice(0, NOTE_MAX)
  if (!value.open && value.roles.length === 0 && !note) return null
  return { open_to_work: value.open, roles: value.roles, note }
}

/** Adds a role to the list. Returns { roles, error } where `error` is a `career` text key or "". */
export function addRole(roles, raw) {
  const role = String(raw || "").trim().replace(/\s+/g, " ")
  if (!role) return { roles, error: "" }
  if (role.length > ROLE_MAX) return { roles, error: "editor.roleTooLong" }
  if (roles.length >= MAX_ROLES) return { roles, error: "editor.rolesFull" }
  if (roles.some((r) => r.toLowerCase() === role.toLowerCase())) return { roles, error: "editor.roleDuplicate" }
  return { roles: [...roles, role], error: "" }
}

export const sameCareer = (a, b) => JSON.stringify(a) === JSON.stringify(b)
