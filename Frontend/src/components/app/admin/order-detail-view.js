/*
 * How one order is read for its detail panel on the admin Orders page: dates in Nepal
 * time, the progress line, the delivery details, the options that were ordered and the
 * price breakdown. No React and no network here, so it is tested with plain `node --test`.
 */
import { ORDER_STATUS } from "./print-status.js"
import { parseOrderNotes } from "../print/order-status.js"

const NEPAL = "Asia/Kathmandu"

/** "1 Mar 2026, 2:05 pm" in Nepal time, whatever the admin's own clock says. "—" for none. */
export function nepalDateTime(value) {
  if (!value) return "—"
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: NEPAL,
  }).format(date)
}

const STEPS = ["PENDING", "CONFIRMED", "PROCESSING", "DELIVERED", "COMPLETED"]

/**
 * The five steps of an order with where this one stands: each is "done", "current" or
 * "todo". A cancelled order (or a status this page does not know) has every step "todo":
 * the order keeps no record of how far it got.
 */
export function progressSteps(status) {
  const at = STEPS.includes(status) ? ORDER_STATUS[status].step : 0
  return STEPS.map((step) => {
    const n = ORDER_STATUS[step].step
    return { status: step, label: ORDER_STATUS[step].label, state: n < at ? "done" : n === at ? "current" : "todo" }
  })
}

const clean = (value) => (typeof value === "string" && value.trim() ? value.trim() : "")

/**
 * Who receives the cards: { name, phone, address, notes }. The single-order answer gives
 * them (`delivery`); a row from the list is read out of its packed notes instead.
 */
export function deliveryOf(order) {
  if (order?.delivery && typeof order.delivery === "object") {
    const given = order.delivery
    return { name: clean(given.name), phone: clean(given.phone), address: clean(given.address), notes: clean(given.customer_notes) }
  }
  const parsed = parseOrderNotes(order?.notes)
  if (parsed) return { name: clean(parsed.name), phone: clean(parsed.phone), address: clean(parsed.address), notes: clean(parsed.extra) }
  return { name: "", phone: "", address: "", notes: clean(order?.notes) }
}

/** A phone number as a tel: address, or "" when it holds no digits to dial. */
export function telHref(phone) {
  const digits = String(phone || "").replace(/[^\d+]/g, "")
  return /\d{5,}/.test(digits) ? `tel:${digits}` : ""
}

const PRODUCTS = { PAPER_PACK: "Printed Paper Visiting Cards", NFC_PVC: "NFC + QR Smart Card, Matte PVC", NFC_BAMBOO: "NFC + QR Smart Card, Eco Bamboo", NFC_METAL: "NFC + QR Smart Card, Brushed Metal" }
const CORNERS = { square: "Square", sharp: "Square", soft: "Rounded", rounded: "Rounded", round: "Extra Round" }
const QR_TYPES = { ONLINE: "Online", OFFLINE: "Offline" }

/**
 * What was ordered, as label and value pairs. Only what the order recorded: an option it
 * does not have is left out rather than shown with a default.
 */
export function itemRows(order) {
  const config = order?.design_config && typeof order.design_config === "object" ? order.design_config : {}
  const rows = [
    { label: "Product", value: clean(order?.product) || PRODUCTS[config.product_type] || PRODUCTS.PAPER_PACK },
    { label: "Quantity", value: Number.isInteger(order?.quantity) ? `${order.quantity.toLocaleString("en-US")} ${order.quantity === 1 ? "Card" : "Cards"}` : "—" },
  ]
  if (clean(config.paper_type)) rows.push({ label: "Paper", value: clean(config.paper_type) })
  const corner = CORNERS[config.corner] || CORNERS[config.corner_style]
  if (corner) rows.push({ label: "Corners", value: corner })
  if (!order?.is_team_order) {
    rows.push({ label: "Design", value: config.custom ? "Custom Design" : `Template: ${clean(config.template) || "minimal"}` })
  }
  const qr = clean(config.card_qr_type) || clean(order?.qr_type)
  if (qr) rows.push({ label: "QR Type", value: QR_TYPES[qr] || qr })
  return rows
}

const paisa = (value) => (Number.isInteger(value) ? value : null)
const off = (value) => (Number.isInteger(value) && value > 0 ? value : 0)

/**
 * The price of an order, line by line, from the server's own breakdown (`price`, the
 * pricing function the receipt uses). Resolves
 *   { lines: [{ label, amount, minus? }], total, recorded, split }
 * `recorded` is false for an order with no stored price: its lines are blank, never
 * guessed. `split` is false when the stored total cannot be divided into cards and
 * delivery by today's prices: the two are then shown as one line.
 */
export function priceBreakdown(order) {
  const price = order?.price && typeof order.price === "object" ? order.price : null
  const coupon = off(price ? price.coupon_discount : order?.coupon_discount)
  const credit = off(price ? price.credit_used : order?.credit_used)
  // Without the server's breakdown (a row from the list), a stored 0 is real only on an order its discounts paid for.
  const stored = paisa(order?.total_amount)
  const total = price ? paisa(price.total) : stored !== null && (stored > 0 || coupon + credit > 0) ? stored : null
  const subtotal = price ? paisa(price.subtotal) : null
  const delivery = price ? paisa(price.delivery) : null
  const split = total !== null && subtotal !== null && delivery !== null

  const lines = []
  if (split) lines.push({ label: "Cards", amount: subtotal })
  else lines.push({ label: "Cards and Delivery", amount: total === null ? null : total + coupon + credit })
  if (coupon) lines.push({ label: order?.coupon_code ? `Coupon ${order.coupon_code}` : "Coupon", amount: coupon, minus: true })
  if (credit) lines.push({ label: "Store Credit", amount: credit, minus: true })
  if (split) lines.push({ label: "Delivery", amount: delivery })
  return { lines, total, recorded: total !== null, split }
}

/** How a payment attempt ended, for its badge. */
export const ATTEMPT_STATUS = {
  INITIATED: { label: "Not Finished", variant: "secondary" },
  PAID: { label: "Paid", variant: "default" },
  FAILED: { label: "Failed", variant: "destructive" },
  CANCELLED: { label: "Cancelled", variant: "outline" },
  EXPIRED: { label: "Expired", variant: "outline" },
}

/** The moments an order records, in the words the panel uses. */
export const RECORDED_LABELS = {
  PLACED: "Order Placed",
  PROOF_UPLOADED: "Transfer Slip Uploaded",
  PAID: "Paid",
  REFUNDED: "Refund Recorded",
}

/**
 * The recorded moments of an order, oldest first: [{ label, at }]. An order keeps no
 * history of its status changes, so nothing is listed for them.
 */
export function recordedRows(order) {
  const given = Array.isArray(order?.recorded)
    ? order.recorded
    : [
      { event: "PLACED", at: order?.created_at },
      { event: "PAID", at: order?.payment_status === "PAID" ? order?.paid_at : null },
      { event: "REFUNDED", at: order?.refunded_at },
    ]
  return given
    .filter((moment) => moment?.at && RECORDED_LABELS[moment.event])
    .map((moment) => ({ label: RECORDED_LABELS[moment.event], at: moment.at }))
    .sort((a, b) => new Date(a.at) - new Date(b.at))
}
