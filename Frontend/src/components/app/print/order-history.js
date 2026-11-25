/*
 * An order's history as its owner reads it: plain functions over what GET /orders/:id/events
 * sends (tested in order-history.test.js). The server sends a `code` for each line, never a
 * sentence, so the same history reads in English or Nepali; text comes from the `timeline`
 * namespace through `t`.
 */
import { formatBsDate } from "../../../lib/bs-date.js"

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const STATUSES = ["PENDING", "CONFIRMED", "PROCESSING", "DELIVERED", "COMPLETED"]
const METHODS = ["COD", "ESEWA", "KHALTI", "BANK_TRANSFER"]
const FAIL_REASONS = ["CANCELLED", "EXPIRED", "FAILED"]
/** The codes this page has words for. Anything else is shown as a plain "Order updated". */
export const KNOWN_CODES = [
  "ORDER_PLACED", "PAYMENT_NOT_NEEDED", "PAYMENT_STARTED", "PAYMENT_RECEIVED", "PAYMENT_FAILED", "PROOF_UPLOADED", "PROOF_REJECTED",
  "STATUS_CHANGED", "ORDER_CANCELLED", "REFUND_RECORDED", "TRACKING_ADDED", "NOTE",
]

const two = (n) => String(n).padStart(2, "0")
// The same text as formatPaisa in ./payment.js ("Rs. 1,500.50"); that file cannot be loaded outside the app.
function formatPaisa(paisa) {
  const rupees = Number(paisa) / 100
  const whole = Number.isInteger(rupees)
  return `Rs. ${rupees.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}
const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : "")

/**
 * When a line happened, in the reader's own clock. English: "23 Nov 2026, 14:05". Nepali: the
 * Bikram Sambat date, "मंसिर 7, 2083, 14:05" (the AD date when it is outside the BS table).
 * Digits stay Latin. "" for a bad value.
 */
export function eventWhen(value, lang = "en") {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`
  const ad = `${date.getDate()} ${MONTHS_EN[date.getMonth()]} ${date.getFullYear()}`
  if (lang !== "ne") return `${ad}, ${time}`
  const bs = formatBsDate(`${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`, "ne", { year: true })
  return `${bs || ad}, ${time}`
}

/** How a line is drawn: "good" (paid, delivered), "bad" (cancelled, failed, rejected), "note", or "plain". */
export function lineTone(event) {
  const code = event?.code
  if (code === "ORDER_CANCELLED" || code === "PAYMENT_FAILED" || code === "PROOF_REJECTED") return "bad"
  if (code === "PAYMENT_RECEIVED" || code === "PAYMENT_NOT_NEEDED" || code === "REFUND_RECORDED") return "good"
  if (code === "STATUS_CHANGED" && (event.status === "DELIVERED" || event.status === "COMPLETED")) return "good"
  if (code === "NOTE") return "note"
  return "plain"
}

/**
 * One line, in words: { title, detail, note, by }.
 *   title   what happened
 *   detail  a smaller sentence with the facts the server allows (amount, method, courier), or ""
 *   note    what QRCard wrote to the customer (shown as plain text), or ""
 *   by      "You" or "QRCard": never a person at QRCard
 */
export function historyLine(event, t) {
  const data = event?.data && typeof event.data === "object" ? event.data : {}
  const code = KNOWN_CODES.includes(event?.code) ? event.code : "STATUS_CHANGED"
  const method = METHODS.includes(data.provider) ? t(`method.${data.provider}`) : ""
  const amount = Number.isInteger(data.amount) && data.amount > 0 ? formatPaisa(data.amount) : ""
  let title = t(`line.${code}`)
  let detail = ""

  if (code === "STATUS_CHANGED" && STATUSES.includes(event?.status)) title = t(`line.STATUS.${event.status}`)
  if (code === "PROOF_UPLOADED" && data.replaced === true) title = t("line.PROOF_REPLACED")
  if (code === "PAYMENT_NOT_NEEDED") detail = t("detail.PAYMENT_NOT_NEEDED")
  if (code === "PAYMENT_STARTED" && method) detail = t("detail.method", { method })
  if (code === "PAYMENT_RECEIVED") detail = amount && method ? t("detail.paidWith", { amount, method }) : amount || (method ? t("detail.method", { method }) : "")
  if (code === "PAYMENT_FAILED") detail = t(`detail.failed.${FAIL_REASONS.includes(data.reason) ? data.reason : "FAILED"}`)
  if (code === "REFUND_RECORDED" && amount) detail = t("detail.refund", { amount })
  if (code === "TRACKING_ADDED") {
    const courier = text(data.courier_name)
    const number = text(data.tracking_number)
    detail = courier && number ? t("detail.tracking", { courier, number }) : courier ? t("detail.trackingCourier", { courier }) : number ? t("detail.trackingNumber", { number }) : ""
  }
  const note = text(event?.note)
  // The rejection's own reason, when QRCard wrote one, replaces the general advice.
  if (code === "PROOF_REJECTED" && !note) detail = t("detail.PROOF_REJECTED")

  return { title, detail, note, by: event?.by === "YOU" ? t("by.you") : t("by.qrcard") }
}

/** The lines oldest first (newest last), whatever order they arrived in; bad rows are dropped. */
export function sortedHistory(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => event && typeof event === "object" && event.id && !Number.isNaN(new Date(event.at).getTime()))
    .map((event, index) => ({ event, index }))
    .sort((a, b) => new Date(a.event.at) - new Date(b.event.at) || a.index - b.index)
    .map(({ event }) => event)
}

/** What makes the history worth loading again: the order changed. */
export const historyKey = (order) => (order?.id ? [order.id, order.status, order.payment_status, order.has_payment_proof ? 1 : 0, order.tracking_number || "", order.refunded_at || "", order.updated_at || ""].join("|") : "")
