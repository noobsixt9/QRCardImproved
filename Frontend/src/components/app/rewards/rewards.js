import { surfaceUrl } from "../../../config/surfaces.js"

/* The "Refer & Earn" card: small helpers. Amounts are in paisa. */

/** The invite link: <app address>/register?ref=CODE (sign-up lives on the app address). */
export function inviteLink(summary) {
  if (!summary?.code) return ""
  const path = summary.share_path || `/register?ref=${summary.code}`
  return surfaceUrl("app", path)
}

/** A WhatsApp address that opens with `message` already typed, for the user to pick who gets it. */
export const whatsappShareUrl = (message) => `https://wa.me/?text=${encodeURIComponent(message)}`

/** The text key (`rewards` namespace) and values for one row of the credit history. */
export function historyLabel(row) {
  const known = ["REFERRAL_EARNED", "ORDER_SPENT", "ORDER_REFUNDED", "ADMIN"]
  if (!known.includes(row?.reason)) return { key: "refer.reason.other" }
  if ((row.reason === "ORDER_SPENT" || row.reason === "ORDER_REFUNDED") && !row.order_ref) return { key: `refer.reason.${row.reason}.plain` }
  // An adjustment QRCard made by hand: credit added, or credit taken away.
  if (row.reason === "ADMIN" && row.amount < 0) return { key: "refer.reason.ADMIN.deducted" }
  return { key: `refer.reason.${row.reason}`, vars: { order: row.order_ref || "" } }
}

/** The note QRCard wrote on an adjustment it made by hand, or "" for any other row. */
export const adjustmentNote = (row) => (row?.reason === "ADMIN" && typeof row.note === "string" ? row.note.trim() : "")

export async function copyText(text) {
  await navigator.clipboard.writeText(String(text))
}
