import { surfaceUrl } from "../../../config/surfaces.js"

/** Brand colours offered when creating a team and in Brand Lock. */
export const BRAND_COLORS = ["#2e8b65", "#4f46e5", "#0ea5e9", "#d97706", "#e11d48", "#18181b"]

/** The planned plans. Only Starter exists today; the others are shown as "Coming Soon". Seats are not enforced. */
export const PLANS = [
  { id: "STARTER", seats: 10 },
  { id: "GROWTH", seats: 50 },
  { id: "ENTERPRISE", seats: 500 },
]

export const BULK_LIMIT = 100

/** Statuses of a member whose account has joined the team. */
export const JOINED = ["ACTIVE", "DEACTIVATED"]

export const initialsOf = (name = "") =>
  String(name).trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0].toUpperCase()).join("") || "TM"

/** The address an invited person opens to answer their invitation: a public page of the site. */
export const inviteUrl = (token) => surfaceUrl("site", `/team-invite/${token}`)

/** A member's public card address (always on the site address). */
export const cardUrl = (username) => surfaceUrl("site", `/u/${encodeURIComponent(username)}`)

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })

/** "21 Nov 2026", or "" for a missing or unreadable date. */
export function formatDay(iso) {
  const date = iso ? new Date(iso) : null
  return date && !Number.isNaN(date.getTime()) ? dayFormat.format(date) : ""
}

/** The label key of a member's status, where an invitation past its date reads "Invite Expired". */
export const statusKey = (member) => `status.${member.status === "INVITED" && member.invite_expired ? "EXPIRED" : member.status}`

/**
 * Lines of "Name, Email, Job Title" as members to invite. Lines without a name and an email
 * are left out. Two more columns are read when they are there, for staff and student IDs: a
 * staff or student number, and the last valid day as YYYY-MM-DD. A number or a day that is
 * not in that shape is left out (the member is still invited): a number can only start with
 * a letter or a digit, so a pasted spreadsheet formula never becomes one.
 */
export function parseMemberList(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.split(",").map((part) => part.trim()))
    .map(([name = "", email = "", job_title = "", member_no = "", valid_until = ""]) => ({
      name,
      email,
      job_title,
      role: "MEMBER",
      ...(/^[A-Za-z0-9][A-Za-z0-9 ./_-]{0,39}$/.test(member_no) ? { member_no } : {}),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(valid_until) ? { valid_until } : {}),
    }))
    .filter((member) => member.name && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(member.email))
}

/** Copies text. Resolves true when it worked. */
export async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value)
    return true
  } catch {
    return false
  }
}
