/*
 * The admin panel's Audit Log page: plain functions over what GET /admin/audit-log sends
 * (tested in audit-admin.test.js). English only, like the rest of the admin panel.
 */
import { adminPath } from "../../../config/surface-routes.js"
import { orderDetailPath, userDetailPath, vendorDetailPath } from "./admin-links.js"

export const PAGE_SIZE = 25
export const EXPORT_MAX_ROWS = 10000
export const ALL = "ALL"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

const SMALL = new Set(["a", "an", "the", "to", "of", "by", "in", "on", "at", "for"])
const KEPT = { CSV: "CSV", ID: "ID", QR: "QR", PDF: "PDF", IP: "IP" }

/** "USER_ROLE_CHANGED" → "User Role Changed". An unknown code still reads as words. */
export function actionLabel(action) {
  const words = String(action || "").split("_").filter(Boolean)
  if (words.length === 0) return "Unknown Action"
  return words
    .map((word, index) => KEPT[word] || (index > 0 && SMALL.has(word.toLowerCase()) ? word.toLowerCase() : word.charAt(0) + word.slice(1).toLowerCase()))
    .join(" ")
}

export const targetLabel = (type) => (type ? actionLabel(type) : "")

/** How loud a line is: "alert" for refused or failed things, "strong" for power and money, else "plain". */
export function actionTone(action) {
  const name = String(action || "")
  if (/FAILED|LOCKED|UNLISTED/.test(name)) return "alert"
  if (/ROLE|REFUND|CREDIT|DELETED|DEACTIVATED|STATUS_CHANGED|MARKED_PAID|EXPORTED|PLAN_ASSIGNED|SIGN_IN$/.test(name)) return "strong"
  return "plain"
}

/** "23 Nov 2026, 14:05:09", or "" for no date. Seconds matter in a log. */
export function formatWhen(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

/** Who did it: the admin's address, or what stands in for one. */
export function actorName(entry) {
  if (entry?.actor_email) return entry.actor_email
  if (entry?.actor_id) return "Deleted admin"
  return "Nobody signed in"
}

/** The filters as the page holds them. */
export const EMPTY_FILTERS = { actor: "", action: "", target_type: "", from: "", to: "", q: "" }

/** The list's query: only what is set, and only values the server will accept. */
export function listQuery(filters = {}, page = 1) {
  const query = {}
  const text = (value, max) => String(value ?? "").trim().slice(0, max)
  const actor = text(filters.actor, 254)
  if (actor) query.actor = actor
  if (/^[A-Za-z0-9_]{1,60}$/.test(filters.action || "")) query.action = filters.action
  if (/^[A-Za-z0-9_]{1,30}$/.test(filters.target_type || "")) query.target_type = filters.target_type
  if (DAY.test(filters.from || "")) query.from = filters.from
  if (DAY.test(filters.to || "")) query.to = filters.to
  // A range typed backwards is put the right way round rather than refused.
  if (query.from && query.to && query.from > query.to) [query.from, query.to] = [query.to, query.from]
  const q = text(filters.q, 100)
  if (q) query.q = q
  if (Number.isInteger(page) && page > 1) query.page = page
  query.limit = PAGE_SIZE
  return query
}

/** The same filters for the CSV export: no page, no page size. */
export function exportQuery(filters = {}) {
  // eslint-disable-next-line no-unused-vars
  const { page, limit, ...rest } = listQuery(filters, 1)
  return rest
}

export const isFiltered = (filters = {}) => Object.keys(exportQuery(filters)).length > 0

/** The admin page that shows a line's target, or "" when there is none to open. */
export function targetPath(entry) {
  const id = String(entry?.target_id || "")
  if (!UUID.test(id)) return ""
  if (entry.target_type === "USER") return userDetailPath(id)
  if (entry.target_type === "ORDER") return orderDetailPath(id)
  if (entry.target_type === "VENDOR") return vendorDetailPath(id)
  return ""
}

/** The Audit Log page with one line's panel open. */
export const auditEntryPath = (id) => adminPath("audit-log", `?entry=${encodeURIComponent(id)}`)

const KEY_LABELS = { is_active: "Active", is_public: "Shown to Customer", target_type: "Target Type" }
const keyLabel = (key) => KEY_LABELS[key] || actionLabel(String(key).replace(/[^A-Za-z0-9]+/g, "_").toUpperCase())

/** A stored value as text a person can read. Never HTML: the page renders it as plain text. */
export function valueText(value) {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  if (typeof value === "number") return String(value)
  if (typeof value === "string") return value
  try { return JSON.stringify(value) } catch { return "—" }
}

const isPlain = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value)

/**
 * A line's detail, arranged for the panel:
 *   changes   [{ key, label, before, after }] when the detail has `before` and `after`
 *   facts     [{ key, label, value }] for everything else (nested objects flattened one level)
 */
export function detailView(detail) {
  if (!isPlain(detail)) return { changes: [], facts: [] }
  const { before, after, ...rest } = detail
  const changes = []
  if (isPlain(before) || isPlain(after)) {
    const keys = [...new Set([...Object.keys(isPlain(before) ? before : {}), ...Object.keys(isPlain(after) ? after : {})])]
    for (const key of keys) changes.push({ key, label: keyLabel(key), before: valueText(before?.[key]), after: valueText(after?.[key]) })
  }
  const facts = []
  const add = (key, label, value) => facts.push({ key, label, value: valueText(value) })
  if (before !== undefined && !isPlain(before)) add("before", "Before", before)
  if (after !== undefined && !isPlain(after)) add("after", "After", after)
  for (const [key, value] of Object.entries(rest)) {
    if (isPlain(value)) {
      const inner = Object.entries(value)
      if (inner.length === 0) continue
      for (const [innerKey, innerValue] of inner) add(`${key}.${innerKey}`, `${keyLabel(key)}: ${keyLabel(innerKey)}`, innerValue)
    } else add(key, keyLabel(key), value)
  }
  return { changes, facts }
}
