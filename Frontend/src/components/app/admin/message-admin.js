/*
 * The admin panel's Messages page: plain functions over what GET /admin/site-messages sends
 * (tested in message-admin.test.js). English only, like the rest of the admin panel.
 */
import { adminPath } from "../../../config/surface-routes.js"

export const TOPIC_LABELS = {
  GENERAL: "General",
  SALES: "Sales",
  TEAMS: "Teams",
  SUPPORT: "Support",
  PRINTING: "Printing",
  PARTNERSHIP: "Partnership",
}
export const TOPICS = Object.keys(TOPIC_LABELS)
export const topicLabel = (topic) => TOPIC_LABELS[topic] || "General"

export const STATUS_LABELS = { NEW: "New", REPLIED: "Replied", CLOSED: "Closed" }
export const statusLabel = (status) => STATUS_LABELS[status] || "New"

/** The status filter: `value` is what the list is asked for, `count` the key of its number in `counts`. */
export const STATUS_FILTERS = [
  { value: "", label: "All", count: "all" },
  { value: "NEW", label: "New", count: "new" },
  { value: "REPLIED", label: "Replied", count: "replied" },
  { value: "CLOSED", label: "Closed", count: "closed" },
]

/** What an admin can do to a message in each status. Nothing changes a status but these. */
export function statusActions(status) {
  switch (status) {
    case "REPLIED": return [{ to: "CLOSED", label: "Close" }, { to: "NEW", label: "Reopen" }]
    case "CLOSED": return [{ to: "NEW", label: "Reopen" }]
    default: return [{ to: "REPLIED", label: "Mark Replied" }, { to: "CLOSED", label: "Close" }]
  }
}

export const REPLY_SUBJECT = "Re: your message to QRCard"

const EMAIL = /^[^\s@<>(),;:"\\?&#%]+@[^\s@<>(),;:"\\?&#%]+\.[^\s@<>(),;:"\\?&#%]+$/
const PHONE = /^\+[1-9]\d{7,14}$/

/**
 * The ways to answer a sender, from the contact as stored and the server's reading of it
 * (`kind`: { kind: "email" | "phone" | "other", nepali_mobile }). Each is "" when it does not apply.
 *   mail       mailto: with the subject filled in and no body
 *   tel        tel: for a phone number
 *   whatsapp   a wa.me link, for a Nepali mobile number only
 * A contact that is not exactly an address or a stored number gets no link at all: it is
 * shown as text.
 */
export function contactLinks(contact, kind) {
  const text = String(contact ?? "").trim()
  const none = { mail: "", tel: "", whatsapp: "" }
  if (kind?.kind === "email" && EMAIL.test(text)) {
    return { ...none, mail: `mailto:${text}?subject=${encodeURIComponent(REPLY_SUBJECT)}` }
  }
  if (kind?.kind === "phone" && PHONE.test(text)) {
    return { ...none, tel: `tel:${text}`, whatsapp: kind.nepali_mobile && /^\+9779[678]\d{8}$/.test(text) ? `https://wa.me/${text.slice(1)}` : "" }
  }
  return none
}

/** "23 Nov 2026, 14:05", or "" for no date. */
export function formatWhen(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

/** Who last changed a message: the admin's username, their email, or a plain fallback. */
export const handlerName = (person) => person?.username || person?.email || "An admin whose account no longer exists"

/** The Messages page with one message's panel open. */
export const messagePath = (id) => adminPath("messages", `?message=${encodeURIComponent(id)}`)

/** The list's query for the address-bar filters: only what is set. */
export function listQuery({ status, topic, q, page }) {
  const query = {}
  if (STATUS_LABELS[status]) query.status = status
  if (TOPIC_LABELS[topic]) query.topic = topic
  if (q) query.q = q
  if (page > 1) query.page = page
  return query
}

export const NOTE_MAX = 1000
