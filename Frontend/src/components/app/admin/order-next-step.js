/*
 * What an admin should do next with one order, and everything else that can be done to it.
 *
 * This mirrors the server and invents nothing:
 *   - the action queues of Backend/src/modules/admin/admin.orders.rules.js (QUEUES): an order
 *     in "proofs", "refunds", "to_confirm", "ready_for_vendor" or "team_artwork" gets that
 *     queue's own action here;
 *   - the status moves of Backend/src/modules/orders/order.service.js (VALID_TRANSITIONS);
 *   - who may be marked paid, sent to a vendor, given artwork, tracking or a refund.
 * order-next-step.test.js checks it against those files themselves.
 *
 * No imports, so it can be tested with plain `node --test`. An order may be in the shape
 * the API returns (has_print_file, has_payment_proof, is_team_order, vendor) or in the
 * database's own (print_file_url, payment_proof_url, team_id, vendor_id).
 */

/** The same table as VALID_TRANSITIONS on the server. */
export const STATUS_TRANSITIONS = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["DELIVERED"],
  DELIVERED: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
}

/** The actions that only change the status, and the status each one sets. */
export const STATUS_ACTIONS = {
  confirm: "CONFIRMED",
  start_processing: "PROCESSING",
  mark_delivered: "DELIVERED",
  complete: "COMPLETED",
  cancel: "CANCELLED",
}

const OPEN = ["PENDING", "CONFIRMED", "PROCESSING"]
const WITH_VENDOR = ["CONFIRMED", "PROCESSING"]

const hasFile = (order) => Boolean(order.has_print_file ?? order.print_file_url)
const hasProof = (order) => Boolean(order.has_payment_proof ?? order.payment_proof_url)
const isTeam = (order) => Boolean(order.is_team_order ?? order.team_id)
const hasVendor = (order) => Boolean(order.vendor || order.vendor_id)

/**
 * The statuses this order may be moved to. The single-order answer says so itself
 * (`allowed_statuses`); a row from the list is read from the table above.
 */
export function allowedStatuses(order) {
  if (Array.isArray(order?.allowed_statuses)) return order.allowed_statuses
  return STATUS_TRANSITIONS[order?.status] || []
}

/** Cash on delivery and bank transfer only, unpaid and not cancelled (admin.service.js markOrderPaid). */
const canMarkPaid = (order) =>
  (order.payment_method === "COD" || order.payment_method === "BANK_TRANSFER") && order.payment_status === "UNPAID" && order.status !== "CANCELLED"

/** The "proofs" queue: a bank transfer slip is waiting to be checked. */
const proofWaiting = (order) =>
  order.payment_method === "BANK_TRANSFER" && order.payment_status === "UNPAID" && hasProof(order) && order.status !== "CANCELLED"

/** The "refunds" queue: cancelled after money was taken, with no refund recorded. */
const refundWaiting = (order) =>
  order.status === "CANCELLED" && order.payment_status === "PAID" && order.total_amount !== 0 && !order.refunded_at

/** A refund is recorded against a stored amount, so an order without one cannot take it (refundProblem). */
const canRecordRefund = (order) => refundWaiting(order) && Number.isInteger(order.total_amount) && order.total_amount > 0

/** A team order has nothing to print until an admin uploads its PDF. */
const artworkMissing = (order) => isTeam(order) && !hasFile(order)

/** The "team_artwork" rule's statuses, and artworkProblem's: artwork can change while the order is open. */
const canChangeArtwork = (order) => isTeam(order) && OPEN.includes(order.status)

/** vendorMove: confirmed or being printed, and something to send. */
const canSendToVendor = (order) => WITH_VENDOR.includes(order.status) && !artworkMissing(order)

const step = (id, label, reason) => ({ id, label, reason })

/**
 * The ONE most relevant action for the order as it stands: { id, label, reason }.
 * `id` is "none" when nothing is waiting for an admin.
 */
export function orderNextStep(order) {
  if (!order || !order.status) return step("none", "Nothing to Do", "")

  if (order.status === "CANCELLED") {
    if (canRecordRefund(order)) {
      return step("refund", "Record Refund", "Send the money back first, then record it.")
    }
    if (refundWaiting(order)) {
      return step("none", "Nothing to Do", "No amount on record, so no refund can be recorded.")
    }
    return step("none", "Nothing to Do", order.refunded_at ? "Cancelled · refund recorded" : "Cancelled")
  }

  // Money first: a slip that is waiting holds the order up whatever its status.
  if (proofWaiting(order)) {
    return step("check_proof", "Check Payment Proof", "Check the slip against the bank statement.")
  }

  if (order.status === "PENDING") {
    return step("confirm", "Confirm Order", "")
  }

  if (order.status === "CONFIRMED" || order.status === "PROCESSING") {
    if (artworkMissing(order)) {
      return step("upload_artwork", "Upload Artwork", "")
    }
    if (!hasVendor(order)) {
      return step("send_to_vendor", "Send to a Vendor", "")
    }
    if (order.status === "CONFIRMED") {
      return step("start_processing", "Mark Processing", "")
    }
    if (!order.tracking_number) {
      return step("add_tracking", "Add Tracking", "")
    }
    return step("mark_delivered", "Mark Delivered", "")
  }

  const cashDue = order.payment_method === "COD" && order.payment_status === "UNPAID"

  if (order.status === "DELIVERED") {
    if (cashDue) return step("mark_paid", "Mark Paid", "Cash not recorded yet.")
    return step("complete", "Mark Completed", "")
  }

  if (order.status === "COMPLETED" && cashDue) {
    return step("mark_paid", "Mark Paid", "Cash on delivery still unpaid.")
  }

  return step("none", "Nothing to Do", "")
}

/**
 * Every action that can be taken on the order now, in the order they are listed:
 * [{ id, label, destructive? }]. Only what the server would accept is offered.
 */
export function orderActions(order) {
  if (!order || !order.status) return []
  const actions = []
  const add = (id, label, extra) => actions.push({ id, label, ...extra })
  const next = allowedStatuses(order)

  if (next.includes("CONFIRMED")) add("confirm", "Confirm Order")
  if (hasProof(order)) add("check_proof", proofWaiting(order) ? "Check Payment Proof" : "View Payment Proof")
  if (canMarkPaid(order)) add("mark_paid", "Mark Paid")
  if (canChangeArtwork(order)) add("upload_artwork", hasFile(order) ? "Replace Artwork" : "Upload Artwork")
  if (canSendToVendor(order)) add("send_to_vendor", hasVendor(order) ? "Reassign or Resend to Vendor" : "Send to a Vendor")
  if (next.includes("PROCESSING")) add("start_processing", "Mark Processing")
  if (order.status !== "CANCELLED") add("add_tracking", order.tracking_number ? "Edit Tracking" : "Add Tracking")
  if (next.includes("DELIVERED")) add("mark_delivered", "Mark Delivered")
  if (next.includes("COMPLETED")) add("complete", "Mark Completed")
  if (canRecordRefund(order)) add("refund", "Record Refund")
  if (order.refunded_at) add("refund_details", "Refund Details")
  if (next.includes("CANCELLED")) add("cancel", "Cancel Order", { destructive: true })
  return actions
}

/** Everything but the next step, for "More Actions". */
export function moreActions(order) {
  const next = orderNextStep(order)
  return orderActions(order).filter((action) => action.id !== next.id)
}
