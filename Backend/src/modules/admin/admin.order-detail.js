/*
 * One order, as the admin's order panel shows it: GET /api/admin/orders/:id.
 *
 * Everything the panel reads comes in this one answer: the order, who placed it and where
 * it goes, every payment attempt, the price breakdown, the refund, the team summary and the
 * moments that were recorded. It is the only admin answer that carries the preview images of
 * the card (the list leaves them out), and it never carries the megabytes of editable
 * design, a storage address, a provider's raw answer or anything else of the account.
 *
 * presentOrderDetail has no database in it, so it is tested on plain objects
 * (admin.order-detail.test.js).
 */
const prisma = require('../../config/db')
const orderService = require('../orders/order.service')
const { buildReceipt } = require('../orders/order.receipt')
const { presentPayment } = require('../payments/payment.service')
const rules = require('./admin.orders.rules')

const text = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null)

/**
 * The dates the order row itself keeps: when it was placed, when a transfer slip was uploaded,
 * when it was paid and when a refund was recorded. The full history (every status, the vendor,
 * notes) is a separate answer: GET /api/admin/orders/:id/events (orders/order.events.js).
 */
function recordedMoments(order) {
  return [
    { event: 'PLACED', at: order.created_at },
    { event: 'PROOF_UPLOADED', at: order.payment_proof_url ? order.payment_proof_at : null },
    { event: 'PAID', at: order.payment_status === 'PAID' ? order.paid_at : null },
    { event: 'REFUNDED', at: order.refunded_at },
  ].filter((moment) => moment.at)
}

/**
 * `order` is the row from orderService.getOrderById (with `user.profile`, `vendor` and
 * `payments`). `refundedByName` and `teamName` are looked up by the caller.
 */
function presentOrderDetail(order, { refundedByName = null, teamName = null } = {}) {
  // presentOrder already drops the editable design, the two storage addresses, the raw
  // payment rows and the refund's private fields.
  // eslint-disable-next-line no-unused-vars
  const { user, profile_snapshot, ...base } = orderService.presentOrder(order)
  const notes = orderService.parseNotes(order.notes)
  const receipt = buildReceipt(order)
  const amounts = rules.orderAmounts(order)
  const members = Array.isArray(order.team_members) ? order.team_members : []

  return {
    ...base,
    // The account, and nothing of its profile beyond the name.
    user: user ? { id: user.id, username: user.username, email: user.email, phone: user.phone || null } : null,
    customer: user
      ? { id: user.id, username: user.username, email: user.email, phone: user.phone || null, full_name: text(user.profile?.full_name) }
      : null,
    // Who receives the cards, as typed at the checkout. Null when the notes follow no known shape.
    delivery: {
      name: text(notes?.name) || text(receipt.buyer.name),
      phone: text(notes?.phone),
      address: text(notes?.address),
      customer_notes: notes ? text(notes.notes) : text(order.notes),
    },
    product: receipt.line.description,
    // From the pricing function the receipt uses. A figure that cannot be shown to add up
    // to the stored total is null, never a guess.
    price: {
      subtotal: amounts.subtotal,
      coupon_discount: amounts.coupon,
      credit_used: amounts.credit,
      delivery: amounts.delivery,
      total: amounts.total,
    },
    payments: (order.payments || []).map((payment) => ({
      ...presentPayment(payment),
      // Money the provider took a second time: it has to be sent back by hand.
      duplicate: payment.status !== 'PAID' && payment.provider_response?.duplicate === true,
    })),
    refund: order.refunded_at
      ? { refunded_at: order.refunded_at, amount: order.refund_amount, note: order.refund_note || null, by_name: refundedByName }
      : null,
    // The same two fields the list gives, for the refund dialog.
    refund_note: order.refund_note || null,
    refunded_by_name: refundedByName,
    team: order.team_id
      ? {
        id: order.team_id,
        name: teamName,
        member_count: members.length,
        card_count: members.reduce((sum, member) => sum + (Number(member?.quantity) || 0), 0),
        has_artwork: Boolean(order.print_file_url),
      }
      : null,
    recorded: recordedMoments(order),
    // The statuses the server will accept next (orders/order.service.js).
    allowed_statuses: rules.ORDER_STATUSES.filter((status) => orderService.canTransition(order.status, status)),
  }
}

/** Loads one order and presents it. Throws a 404 for an id that is not an order. */
async function getOrderDetail(orderId) {
  const order = await orderService.getOrderById(orderId)
  const [admin, team] = await Promise.all([
    // The account may have been deleted since: the refund stays, the name is gone.
    order.refunded_by ? prisma.user.findUnique({ where: { id: order.refunded_by }, select: { username: true } }) : null,
    order.team_id ? prisma.team.findUnique({ where: { id: order.team_id }, select: { name: true } }) : null,
  ])
  return presentOrderDetail(order, { refundedByName: admin?.username || null, teamName: team?.name || null })
}

module.exports = { presentOrderDetail, getOrderDetail, recordedMoments }
