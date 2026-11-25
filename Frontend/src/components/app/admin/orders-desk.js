/* The admin Orders page: its action queues, its filters, and how they are kept in the page address. */
import { idFromParam } from "./admin-links.js"

/**
 * Orders waiting for an admin. `id` is the value of `?queue=` and of the API's `queue`
 * filter; the counts come from the server (GET /admin/orders/summary and the dashboard).
 */
export const ORDER_QUEUES = [
  { id: "proofs", label: "Payment Proofs to Check", short: "Proofs to Check", note: "Bank transfers with a slip uploaded, not yet marked paid" },
  { id: "refunds", label: "Refunds Needed", short: "Refunds Needed", note: "Cancelled after the customer paid, with no refund recorded yet" },
  { id: "to_confirm", label: "Orders to Confirm", short: "To Confirm", note: "Pending orders waiting for review" },
  { id: "ready_for_vendor", label: "Ready to Send to a Vendor", short: "Ready for Vendor", note: "Confirmed, with something to print and no vendor yet" },
  { id: "team_artwork", label: "Team Orders Waiting for Artwork", short: "Team Artwork", note: "Open team orders with no print-ready PDF uploaded" },
  // A filter, not something to do: `action: false` keeps it off the dashboard's Needs Action list.
  { id: "refunded", label: "Refunded Orders", short: "Refunded", note: "Cancelled orders with a refund recorded", action: false },
]

/** The queues that are work waiting for an admin. */
export const ACTION_QUEUES = ORDER_QUEUES.filter((queue) => queue.action !== false)

export const STATUS_OPTIONS = [
  { value: "all", label: "Any Status" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "delivered", label: "Delivered" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
]

export const PAYMENT_STATUS_OPTIONS = [
  { value: "all", label: "Paid or Unpaid" },
  { value: "paid", label: "Paid" },
  { value: "unpaid", label: "Unpaid" },
]

export const PAYMENT_METHOD_OPTIONS = [
  { value: "all", label: "Any Method" },
  { value: "cod", label: "Cash on Delivery" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "esewa", label: "eSewa" },
  { value: "khalti", label: "Khalti" },
]

export const PAGE_SIZE = 20

/** The most rows one CSV export holds (the server's own cap). */
export const EXPORT_MAX_ROWS = 5000

const pick = (options, value) => {
  const wanted = String(value || "").toLowerCase()
  return options.some((option) => option.value === wanted) ? wanted : "all"
}

/**
 * The filters named in the page address, e.g. /admin-orders?queue=proofs&page=2.
 * Anything not understood reads as "no filter", so a mistyped link still opens the page.
 */
export function filtersFromParams(params) {
  const queue = String(params.get("queue") || "").toLowerCase()
  const vendorId = String(params.get("vendor_id") || "").trim()
  const page = Number.parseInt(params.get("page") || "1", 10)
  return {
    q: (params.get("q") || "").slice(0, 100),
    status: pick(STATUS_OPTIONS, params.get("status")),
    payment: pick(PAYMENT_STATUS_OPTIONS, params.get("payment")),
    method: pick(PAYMENT_METHOD_OPTIONS, params.get("method")),
    vendorId: /^[0-9a-f-]{36}$/i.test(vendorId) ? vendorId : "all",
    queue: ORDER_QUEUES.some((item) => item.id === queue) ? queue : "",
    page: Number.isInteger(page) && page > 0 ? page : 1,
    // The order whose detail panel is open (?order=<id>). Not a filter: the list does not change with it.
    orderId: idFromParam(params.get("order")),
  }
}

/** The page address for a set of filters: only what differs from "show everything". */
export function paramsFromFilters(filters) {
  const params = {}
  if (filters.q) params.q = filters.q
  if (filters.status !== "all") params.status = filters.status
  if (filters.payment !== "all") params.payment = filters.payment
  if (filters.method !== "all") params.method = filters.method
  if (filters.vendorId && filters.vendorId !== "all") params.vendor_id = filters.vendorId
  if (filters.queue) params.queue = filters.queue
  if (filters.page > 1) params.page = String(filters.page)
  if (filters.orderId) params.order = filters.orderId
  return params
}

/** The same filters as the API takes them (without the page: the list adds it, the export has none). */
export function apiFilters(filters) {
  return {
    q: filters.q.trim() || undefined,
    status: filters.status === "all" ? undefined : filters.status,
    payment_status: filters.payment === "all" ? undefined : filters.payment,
    payment_method: filters.method === "all" ? undefined : filters.method,
    vendor_id: !filters.vendorId || filters.vendorId === "all" ? undefined : filters.vendorId,
    queue: filters.queue || undefined,
  }
}

export const hasFilters = (filters) => Boolean(filters.q.trim() || filters.queue || filters.status !== "all" || filters.payment !== "all" || filters.method !== "all" || (filters.vendorId && filters.vendorId !== "all"))

/** An order can be sent to a vendor, or moved to another one, only while it is confirmed or being printed. */
export const canSendToVendor = (order) => ["CONFIRMED", "PROCESSING"].includes(order?.status)

/** A team order has nothing to send until an admin uploads its print-ready PDF. */
export const needsArtwork = (order) => Boolean(order?.is_team_order) && !order?.has_print_file

/** A team order's artwork can be attached or replaced while the order is still open. */
export const canChangeArtwork = (order) => Boolean(order?.is_team_order) && ["PENDING", "CONFIRMED", "PROCESSING"].includes(order?.status)

/** A refund has been recorded for the order (by an admin, after sending it by hand). */
export const isRefunded = (order) => Boolean(order?.refunded_at)

/**
 * Money was collected for an order that was then cancelled, and no refund is recorded yet.
 * An order its discounts paid for took none.
 */
export const refundNeeded = (order) => order?.payment_status === "PAID" && order?.status === "CANCELLED" && order?.total_amount !== 0 && !isRefunded(order)

/** "Mark Refunded" needs an amount to refund against, so an order with no price on record cannot take one. */
export const canMarkRefunded = (order) => refundNeeded(order) && Number.isInteger(order?.total_amount) && order.total_amount > 0

/**
 * Checks the Mark Refunded form. `rupees` is what was typed; the refund may not be more
 * than `total` (paisa). Resolves { payload: { amount (paisa), note } } or { errors }.
 */
export function buildRefundPayload({ rupees, note }, total) {
  const errors = {}
  const text = String(rupees).trim().replace(/,/g, "")
  const amount = /^\d+(\.\d{1,2})?$/.test(text) ? Math.round(Number(text) * 100) : NaN
  if (!text) errors.amount = "Enter the amount that was refunded."
  else if (!Number.isInteger(amount)) errors.amount = "Enter an amount in rupees, such as 850 or 850.50."
  else if (amount <= 0) errors.amount = "The amount must be more than 0."
  else if (amount > total) errors.amount = "The refund cannot be more than what the customer paid."
  const line = note.trim()
  if (line.length < 5) errors.note = "Say how the refund was sent, in at least 5 characters."
  else if (line.length > 200) errors.note = "The note can be at most 200 characters."
  return Object.keys(errors).length ? { errors } : { payload: { amount, note: line } }
}

/** What a team order's print-ready PDF may be, for checkFile() in lib/file-check.js. The server checks again. */
export const ARTWORK_MAX_BYTES = 20 * 1024 * 1024

/** Saves a file the browser was just given. */
export function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/** "aarav_shrestha" → "AS", for the avatar beside a customer. */
export const initialsOf = (username) => (username || "US").split("_").map((word) => word[0]).join("").slice(0, 2).toUpperCase()
