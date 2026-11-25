const prisma = require('../../config/db')
const orderService = require('../orders/order.service')
const { generateCardPDF } = require('../../utils/pdf')
const { sendOrderConfirmationEmail } = require('../../utils/mailService')
const { readFile } = require('../../utils/storageService')
const { notify } = require('../notifications/notification.service')
const { orderStatusChanged, orderShipped, paymentReceived } = require('../notifications/notification.content')
const { quoteForOrder } = require('../orders/order.pricing')
const { receiptPdf } = require('../orders/order.receipt')
const { rewardReferrerForOrder } = require('../rewards/rewards.service')
const orderStats = require('./admin.orders.stats')
const orderEvents = require('../orders/order.events')

async function getDashboard() {
  const [
    totalUsers,
    activeUsers,
    orders,
    needsAction,
    money,
    recentOrders,
    totalScans,
    totalContacts,
    totalTeams,
    activeCoupons,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { is_active: true } }),
    // The same counts the orders page shows (admin.orders.stats.js), over every order.
    orderStats.statusCounts(),
    orderStats.queueCounts(),
    orderStats.moneySummary(),
    // Only what the dashboard list shows. The design JSON (with its preview images) is left
    // out: it made this one request tens of kilobytes for five rows.
    prisma.printingOrder.findMany({
      take: 6,
      orderBy: { created_at: 'desc' },
      select: {
        id: true, quantity: true, total_amount: true, status: true, payment_status: true, payment_method: true,
        created_at: true, team_id: true,
        user: { select: { username: true, email: true, profile: { select: { full_name: true } } } },
      },
    }),
    prisma.scanEvent.count({ where: { event_type: 'SCAN' } }),
    prisma.contact.count(),
    prisma.team.count(),
    prisma.coupon.count({ where: { is_active: true } }),
  ])

  return {
    total_users: totalUsers,
    active_users: activeUsers,
    total_scans: totalScans,
    total_contacts: totalContacts,
    total_teams: totalTeams,
    active_coupons: activeCoupons,
    orders,
    needs_action: needsAction,
    money,
    recent_orders: recentOrders.map(({ team_id, ...order }) => ({ ...order, is_team_order: Boolean(team_id) })),
  }
}

// Listing, filtering, exporting and creating users, one user's detail and status/role changes live in admin.users.js.

/**
 * The PDF that goes to the printer for one order.
 *
 * An order placed from the card editor has its print-ready file stored (both sides,
 * bleed, crop marks): that file is returned as it is. Older and template orders have
 * none, so the legacy layout is drawn from the profile instead. A stored file that
 * has gone missing is never replaced by the legacy layout, which would print a
 * different card: `buffer` is null in that case.
 */
async function buildOrderPdf(order, profile) {
  if (order.print_file_url) {
    return { kind: 'print-ready', buffer: await readFile(order.print_file_url) }
  }
  // A team order has no file: its cards are made from the member list on the order. The
  // legacy layout would draw the owner's own card, which is not what was ordered.
  if (order.team_id) return { kind: 'team', buffer: null }
  const qr = await prisma.qRCode.findUnique({
    where: { user_id_type: { user_id: order.user_id, type: order.qr_type } },
  })
  const buffer = await generateCardPDF(profile || {}, qr?.qr_data_url, order.design_config || {})
  return { kind: 'legacy', buffer }
}

/** The printer's PDF for the admin download. */
async function getOrderPrintFile(orderId) {
  const order = await orderService.getOrderById(orderId)
  const { kind, buffer } = await buildOrderPdf(order, order.user?.profile)
  if (!buffer) {
    const err = new Error(kind === 'team'
      ? 'A team order has no print file. The artwork is prepared from the member list on the order.'
      : 'The stored print file for this order could not be found')
    err.status = 404
    throw err
  }
  const ref = order.id.slice(0, 8)
  return { kind, buffer, filename: kind === 'print-ready' ? `qrcard-print-${ref}.pdf` : `qrcard-legacy-layout-${ref}.pdf` }
}

async function updateOrderStatus(orderId, status, adminId = null) {
  const { order, previousStatus, userWithProfile } = await orderService.updateOrderStatus(
    orderId,
    status,
    adminId
  )

  // Tells the customer in the app. CONFIRMED is emailed just below, so that status is not
  // emailed a second time; the other statuses are emailed if the customer has that on.
  await notify(order.user_id, orderStatusChanged(order, status))

  // On CONFIRMED → send user a confirmation email with PDF card preview
  if (status === 'CONFIRMED' && previousStatus !== 'CONFIRMED') {
    const { buffer: pdfBuffer } = await buildOrderPdf(order, userWithProfile.profile)
    await sendOrderConfirmationEmail(order, userWithProfile, pdfBuffer).catch(console.error)
  }

  return order
}

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

const ADMIN_ORDER_INCLUDE = {
  user: { select: { id: true, username: true, email: true, phone: true } },
  vendor: true,
  payments: orderService.PAYMENTS_INCLUDE,
}

/**
 * Sets (or, with blank values, clears) the courier and tracking number of an order.
 * The customer is told once for each tracking number: saving the same one again, or
 * only changing the courier's name, sends nothing.
 */
async function setOrderTracking(orderId, { courier_name: courierName, tracking_number: trackingNumber }, adminId = null) {
  const order = await orderService.getOrderById(orderId)
  if (order.status === 'CANCELLED') throw fail(422, 'This order was cancelled, so it cannot be given tracking details')

  const next = { courier_name: courierName || null, tracking_number: trackingNumber || null }
  const same = (order.courier_name || null) === next.courier_name && (order.tracking_number || null) === next.tracking_number
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.printingOrder.update({ where: { id: orderId }, data: next, include: ADMIN_ORDER_INCLUDE })
    // Saving the same details again adds no line to the order's history.
    if (!same) {
      await orderEvents.recordOrderEvent(tx, {
        orderId,
        code: next.tracking_number || next.courier_name ? 'TRACKING_ADDED' : 'TRACKING_CLEARED',
        detail: { ...next, previous_courier_name: order.courier_name || null, previous_tracking_number: order.tracking_number || null },
        actor: orderEvents.admin(adminId),
      })
    }
    return row
  })
  if (updated.tracking_number) await notify(updated.user_id, orderShipped(updated))
  return updated
}

/**
 * Marks a cash-on-delivery or bank transfer order paid by hand: the admin has the cash
 * or has checked the transfer. eSewa and Khalti orders are never marked here: those are
 * settled only by the provider's own confirmation (payments/payment.service.js).
 * Safe to repeat: only the request that flips the order from UNPAID changes anything.
 */
async function markOrderPaid(orderId, adminId = null) {
  const order = await orderService.getOrderById(orderId)
  if (order.payment_status === 'PAID') throw fail(409, 'This order is already paid')
  if (order.status === 'CANCELLED') throw fail(422, 'This order was cancelled and cannot be marked paid')
  if (order.payment_method !== 'COD' && order.payment_method !== 'BANK_TRANSFER') {
    throw fail(422, 'eSewa and Khalti payments are confirmed by the provider and cannot be marked paid by hand')
  }

  // An order from before prices were stored is given its price now, so the receipt has one.
  let amount = order.total_amount
  if (!Number.isInteger(amount) || amount <= 0) {
    try { amount = quoteForOrder(order).total } catch { amount = null }
  }

  await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: { id: orderId, payment_status: 'UNPAID', status: { not: 'CANCELLED' }, payment_method: order.payment_method },
      data: { payment_status: 'PAID', paid_at: new Date(), ...(amount && amount !== order.total_amount ? { total_amount: amount } : {}) },
    })
    if (gate.count !== 1) throw fail(409, 'This order changed while it was being marked paid. Refresh and check it again.')
    await orderEvents.recordOrderEvent(tx, {
      orderId,
      code: 'PAYMENT_RECEIVED',
      detail: { provider: order.payment_method, amount: amount || null, by_hand: true },
      actor: orderEvents.admin(adminId),
    })
  })

  // Deduplicated per order, like an online payment.
  if (amount) await notify(order.user_id, paymentReceived({ provider: order.payment_method, amount, order_id: order.id }))
  // A first paid order earns whoever invited the buyer their referral credit (once).
  await rewardReferrerForOrder(order.id)
  return prisma.printingOrder.findUnique({ where: { id: orderId }, include: ADMIN_ORDER_INCLUDE })
}

/** The payment receipt PDF of any order. */
async function getOrderReceipt(orderId) {
  return receiptPdf(await orderService.getOrderById(orderId))
}

module.exports = {
  setOrderTracking,
  markOrderPaid,
  getOrderReceipt,
  getDashboard,
  updateOrderStatus,
  buildOrderPdf,
  getOrderPrintFile,
}
