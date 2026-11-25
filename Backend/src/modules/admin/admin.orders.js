/*
 * The admin order desk. Mounted under /api/admin/orders, ahead of the older order routes
 * in admin.routes.js (admin only: the parent router has already checked that).
 *
 *   GET  /                    one page of orders, searched and filtered by the database
 *   GET  /summary             counts by status and by action queue, over ALL orders
 *   GET  /export.csv          the accounting export of every order matching the filters
 *   POST /:id/send-to-vendor  send to a vendor, move to another one, or send again
 *   POST /:id/print-file      upload (or replace) the print-ready PDF of a team order
 *   POST /:id/mark-refunded   record a refund that was already sent by hand
 *
 * The rules themselves are in admin.orders.rules.js; the counts in admin.orders.stats.js.
 */
const express = require('express')
const prisma = require('../../config/db')
const validate = require('../../middleware/validate')
const { singleFile, artworkUpload, ARTWORK_MAX_MB } = require('../../middleware/upload')
const { parseUuid } = require('../../utils/uuid')
const { paginationMeta } = require('../../utils/pagination')
const { uploadFile, deleteFile } = require('../../utils/storageService')
const { generateCardSvg } = require('../../utils/cardSvg')
const { sendVendorOrderEmail, sendVendorWithdrawnEmail } = require('../../utils/mailService')
const { notify } = require('../notifications/notification.service')
const { orderStatusChanged, orderRefunded } = require('../notifications/notification.content')
const { paymentProofRejected } = require('./admin.notices')
const orderService = require('../orders/order.service')
const { buildReceipt } = require('../orders/order.receipt')
const { assignVendorSchema } = require('../vendor/vendor.schema')
const adminService = require('./admin.service')
const stats = require('./admin.orders.stats')
const rules = require('./admin.orders.rules')
const orderEvents = require('../orders/order.events')

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

const LIST_INCLUDE = {
  user: { select: { id: true, username: true, email: true, phone: true } },
  vendor: true,
  payments: orderService.PAYMENTS_INCLUDE,
}

/**
 * Orders as the admin sees them: presentOrder, plus the two refund details customers are
 * never shown (the admin's note, and the name of the admin who recorded it).
 */
async function presentForAdmin(orders) {
  const ids = [...new Set(orders.map((order) => order.refunded_by).filter(Boolean))]
  const admins = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } })
    : []
  const names = new Map(admins.map((user) => [user.id, user.username]))
  return orders.map((order) => ({
    ...withoutPreviews(orderService.presentOrder(order)),
    refund_note: order.refund_note || null,
    // The account may have been deleted since: the refund stays, the name is gone.
    refunded_by_name: order.refunded_by ? names.get(order.refunded_by) || null : null,
  }))
}

/**
 * The preview images of a custom design are tens of kilobytes a side. Rows never draw them,
 * so they are left out here and `has_preview` says whether the order has any. Only the
 * single-order answer (admin.order-detail.js) carries them.
 */
function withoutPreviews(order) {
  const config = order.design_config
  if (!config || typeof config !== 'object' || (!config.preview_front && !config.preview_back)) return order
  // eslint-disable-next-line no-unused-vars
  const { preview_front, preview_back, ...small } = config
  return { ...order, design_config: { ...small, has_preview: true } }
}

/* ── List, summary ───────────────────────────────────────────────────────── */

/** One page of orders, newest first. `query` has been through listQuerySchema. */
async function listOrders(query) {
  const { page, limit, ...filters } = query
  const where = rules.ordersWhere(filters)
  const [orders, total] = await Promise.all([
    prisma.printingOrder.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      // The id settles the order of rows made in the same instant, so pages never overlap.
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      include: LIST_INCLUDE,
    }),
    prisma.printingOrder.count({ where }),
  ])
  return { orders, meta: paginationMeta(total, page, limit) }
}

/** Counts over all orders: by status and by action queue. The dashboard shows the same ones. */
async function getSummary() {
  const [byStatus, queues] = await Promise.all([stats.statusCounts(), stats.queueCounts()])
  return { by_status: byStatus, queues }
}

/* ── Accounting CSV ──────────────────────────────────────────────────────── */

const EXPORT_BATCH = 500

/**
 * Every order matching the filters as CSV text, newest first, up to EXPORT_MAX_ROWS.
 * Resolves { csv, rows, total, truncated }. The file starts with a byte order mark so
 * Excel reads Nepali names as UTF-8.
 */
async function exportCsv(filters) {
  const where = rules.ordersWhere(filters)
  const total = await prisma.printingOrder.count({ where })
  const lines = [rules.csvLine(rules.CSV_COLUMNS)]
  let cursor = null
  let rows = 0

  while (rows < rules.EXPORT_MAX_ROWS) {
    const batch = await prisma.printingOrder.findMany({
      where,
      take: Math.min(EXPORT_BATCH, rules.EXPORT_MAX_ROWS - rows),
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      // Only what a row needs: the editable design can be megabytes and is left behind.
      select: {
        id: true, created_at: true, quantity: true, status: true, notes: true, profile_snapshot: true,
        total_amount: true, payment_method: true, payment_status: true, paid_at: true,
        delivery_zone: true, buyer_company: true, buyer_pan: true,
        coupon_code: true, coupon_discount: true, credit_used: true, team_id: true, team_members: true,
        refunded_at: true, refund_amount: true, refund_note: true,
        user: { select: { username: true, email: true, profile: { select: { full_name: true } } } },
        vendor: { select: { name: true } },
        payments: { select: { status: true, provider: true, provider_ref: true, reference: true, test_mode: true }, orderBy: { created_at: 'desc' } },
      },
    })
    if (batch.length === 0) break
    const products = await loadProducts(batch.map((order) => order.id))
    for (const row of batch) {
      const order = { ...row, design_config: products.get(row.id) || {} }
      lines.push(rules.csvLine(rules.csvRow(order, describe(order))))
    }
    rows += batch.length
    cursor = batch[batch.length - 1].id
    if (batch.length < EXPORT_BATCH) break
  }

  return { csv: `﻿${lines.join('\r\n')}\r\n`, rows, total, truncated: total > rows }
}

/**
 * What was bought on each order: only the product type and the paper are read out of the
 * stored design, so the export never loads the artwork itself.
 */
async function loadProducts(ids) {
  if (ids.length === 0) return new Map()
  const found = await prisma.$queryRaw`
    SELECT id::text AS id, design_config->>'product_type' AS product_type, design_config->>'paper_type' AS paper_type
    FROM "PrintingOrder" WHERE id::text = ANY(${ids})`
  return new Map(found.map((row) => [row.id, { product_type: row.product_type, paper_type: row.paper_type }]))
}

/** The buyer's name and the product line, in the receipt's own words. */
function describe(order) {
  const receipt = buildReceipt(order)
  return { name: receipt.buyer.name, product: receipt.line.description }
}

/* ── Vendors ─────────────────────────────────────────────────────────────── */

/**
 * Sends an order to a vendor. Three cases, decided by vendorMove in admin.orders.rules.js:
 *   assign    the order had no vendor: the job is emailed and the order becomes PROCESSING
 *   reassign  it had another vendor: the job is emailed to the new one. The previous vendor
 *             is told nothing unless `notifyPrevious` is true, in which case they get a short
 *             "do not print" notice
 *   resend    the same vendor: the job is emailed again (after its artwork was replaced)
 * Resolves { order, action, vendor_emailed, previous_vendor, previous_vendor_notified }.
 */
async function sendToVendor(orderId, vendorId, { notifyPrevious = false, adminId = null } = {}) {
  const order = await orderService.getOrderById(orderId)
  const vendor = await prisma.vendor.findFirst({ where: { id: vendorId, is_active: true } })
  const move = rules.vendorMove(order, vendor)
  if (!move.ok) throw fail(move.status, move.message)

  // Only if the order is still as it was read: two admins cannot both move it.
  // The hand-off and its history lines commit together (order.events.js).
  await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: { id: orderId, status: { in: rules.VENDOR_STATUSES }, vendor_id: order.vendor_id },
      data: { vendor_id: vendor.id, status: 'PROCESSING' },
    })
    if (gate.count !== 1) throw fail(409, 'This order changed while it was being sent. Refresh and check it again.')
    const actor = orderEvents.admin(adminId)
    const now = new Date()
    await orderEvents.recordOrderEvent(tx, {
      orderId,
      code: move.action === 'assign' ? 'VENDOR_ASSIGNED' : move.action === 'reassign' ? 'VENDOR_CHANGED' : 'VENDOR_RESENT',
      detail: {
        vendor_id: vendor.id,
        vendor_name: vendor.name,
        ...(move.action === 'reassign' ? { previous_vendor_id: order.vendor?.id || order.vendor_id, previous_vendor_name: order.vendor?.name || null, previous_vendor_told: notifyPrevious === true } : {}),
      },
      actor,
      at: now,
    })
    if (order.status !== 'PROCESSING') {
      await orderEvents.recordOrderEvent(tx, { orderId, code: 'STATUS_CHANGED', status: 'PROCESSING', detail: { from: order.status }, actor, at: new Date(now.getTime() + 1) })
    }
  })

  const updated = await prisma.printingOrder.findUnique({ where: { id: orderId }, include: LIST_INCLUDE })

  // Deduplicated per order and status, so a move or a second send says nothing new.
  await notify(updated.user_id, orderStatusChanged(updated, 'PROCESSING'))

  const profile = order.user.profile || {}
  // The print-ready file when the order has one. Otherwise the legacy layout as a PDF and
  // an editable SVG (the SVG is drawn from the profile, so it is left out next to a real file).
  const { kind, buffer: pdfBuffer } = await adminService.buildOrderPdf(order, profile)
  let svgBuffer = null
  if (kind === 'legacy') {
    const qr = await prisma.qRCode.findUnique({ where: { user_id_type: { user_id: order.user_id, type: order.qr_type } } })
    svgBuffer = Buffer.from(generateCardSvg(profile, qr?.qr_data_url, order.design_config || {}), 'utf-8')
  }
  const sent = await sendVendorOrderEmail(updated, order.user, vendor, pdfBuffer, svgBuffer).catch((err) => {
    console.error('Vendor email failed:', err)
    return { sent: false }
  })

  let previousNotified = false
  const previous = move.action === 'reassign' ? order.vendor : null
  if (previous && notifyPrevious) {
    const notice = await sendVendorWithdrawnEmail(updated, previous).catch((err) => {
      console.error('Vendor withdrawal email failed:', err)
      return { sent: false }
    })
    previousNotified = Boolean(notice?.sent)
  }

  return {
    order: updated,
    action: move.action,
    vendor_emailed: Boolean(sent?.sent),
    // A stored print file that has gone missing: the email went without an attachment.
    file_attached: Boolean(pdfBuffer),
    previous_vendor: previous ? { id: previous.id, name: previous.name } : null,
    previous_vendor_notified: previousNotified,
  }
}

/** The sentence the admin reads after sendToVendor. */
function vendorMessage(result) {
  const name = result.order.vendor?.name || 'the vendor'
  const mailed = result.vendor_emailed
    ? `The job was emailed to ${name}${result.file_attached ? '' : ', WITHOUT a file: the stored print file could not be found'}.`
    : `The email to ${name} could NOT be sent: send them the job yourself.`
  if (result.action === 'resend') return `Order sent to ${name} again. ${mailed}`
  if (result.action === 'assign') return `Order assigned to ${name} and set to Processing. ${mailed}`
  const before = result.previous_vendor?.name || 'the previous vendor'
  const told = result.previous_vendor_notified
    ? `${before} was emailed a notice not to print it.`
    : `${before} has NOT been told: let them know the job is no longer theirs.`
  return `Order moved to ${name}. ${mailed} ${told}`
}

/* ── Team order artwork ──────────────────────────────────────────────────── */

/**
 * Stores the print-ready PDF an admin prepared for a team order, replacing any earlier one.
 * `file` has already been through the upload guard (a real PDF with nothing active in it).
 * It is kept in the private print-files folder under an unguessable name, exactly like the
 * print file of an ordinary order, so every route that hands out a print file serves it.
 */
async function saveArtwork(orderId, file, adminId = null) {
  if (!file?.buffer?.length) throw fail(400, 'Choose the print-ready PDF to upload')
  if (file.mimetype !== 'application/pdf') throw fail(400, 'The file is not a PDF')

  const order = await prisma.printingOrder.findUnique({
    where: { id: orderId },
    select: { id: true, user_id: true, team_id: true, status: true, print_file_url: true },
  })
  if (!order) throw fail(404, 'Order not found')
  const problem = rules.artworkProblem(order)
  if (problem) throw fail(problem.status, problem.message)

  let stored
  try {
    stored = await uploadFile('print-files', order.user_id, { buffer: file.buffer, mimetype: 'application/pdf' }, { unguessable: true })
  } catch (cause) {
    console.error('Team order artwork could not be stored:', cause)
    throw fail(500, 'The file could not be saved. Please try again.')
  }

  // Only over the file that was there when the order was read, and only while the order
  // can still take artwork: a slower upload never overwrites a newer one unnoticed.
  const saved = await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: { id: orderId, team_id: { not: null }, print_file_url: order.print_file_url, status: { in: ['PENDING', 'CONFIRMED', 'PROCESSING'] } },
      data: { print_file_url: stored.url },
    })
    if (gate.count === 1) {
      await orderEvents.recordOrderEvent(tx, { orderId, code: 'ARTWORK_ATTACHED', detail: { replaced: Boolean(order.print_file_url) }, actor: orderEvents.admin(adminId) })
    }
    return gate
  })
  if (saved.count !== 1) {
    await deleteFile(stored.url).catch(() => {})
    throw fail(409, 'This order changed while the file was uploading. Refresh and try again.')
  }
  if (order.print_file_url) await deleteFile(order.print_file_url).catch(() => {})

  const updated = await prisma.printingOrder.findUnique({ where: { id: orderId }, include: LIST_INCLUDE })
  return { order: updated, replaced: Boolean(order.print_file_url) }
}

/* ── Refunds ─────────────────────────────────────────────────────────────── */

/**
 * Records that a cancelled, paid order was refunded: when, how much, how, and by which
 * admin. The refund itself was sent by hand beforehand; this moves no money. One guarded
 * update writes all four fields, so two admins cannot both record it. There is no undo.
 */
async function markRefunded(orderId, { amount, note }, adminId) {
  const order = await prisma.printingOrder.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, payment_status: true, total_amount: true, refunded_at: true },
  })
  if (!order) throw fail(404, 'Order not found')
  const problem = rules.refundProblem(order, amount)
  if (problem) throw fail(problem.status, problem.message)

  await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: rules.refundGate(orderId, amount),
      data: { refunded_at: new Date(), refunded_by: adminId, refund_amount: amount, refund_note: note },
    })
    if (gate.count !== 1) throw fail(409, 'This order changed while the refund was being recorded. Refresh and check it again.')
    // The amount is public; the admin's note about how it was sent is not (order.events.js).
    await orderEvents.recordOrderEvent(tx, { orderId, code: 'REFUND_RECORDED', detail: { amount, admin_note: note || null }, actor: orderEvents.admin(adminId) })
  })

  const updated = await prisma.printingOrder.findUnique({ where: { id: orderId }, include: LIST_INCLUDE })
  // In the app only, once for each order.
  await notify(updated.user_id, orderRefunded(updated))
  return updated
}

/**
 * Rejects an unreadable or wrong-amount bank transfer slip so the customer can upload a
 * new one. Removes the stored image and notifies the customer with the admin's note.
 */
async function rejectPaymentProof(orderId, { note }, adminId = null) {
  const order = await prisma.printingOrder.findUnique({
    where: { id: orderId },
    select: { id: true, user_id: true, status: true, payment_method: true, payment_status: true, payment_proof_url: true },
  })
  if (!order) throw fail(404, 'Order not found')
  const problem = rules.rejectProofProblem(order)
  if (problem) throw fail(problem.status, problem.message)

  await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: {
        id: orderId,
        payment_method: 'BANK_TRANSFER',
        payment_status: 'UNPAID',
        status: { not: 'CANCELLED' },
        payment_proof_url: order.payment_proof_url,
      },
      data: { payment_proof_url: null, payment_proof_at: null },
    })
    if (gate.count !== 1) throw fail(409, 'This order changed while the transfer slip was being rejected. Refresh and check it again.')
    // The note is what the customer is told in the app, so it is on their timeline too.
    await orderEvents.recordOrderEvent(tx, { orderId, code: 'PROOF_REJECTED', detail: { note: note || null }, actor: orderEvents.admin(adminId) })
  })

  if (order.payment_proof_url) await deleteFile(order.payment_proof_url).catch(() => {})
  const updated = await prisma.printingOrder.findUnique({ where: { id: orderId }, include: LIST_INCLUDE })
  await notify(order.user_id, paymentProofRejected({ orderId, note }))
  return updated
}

/* ── Routes ──────────────────────────────────────────────────────────────── */

const router = express.Router()

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    next(err)
  }
}

router.get('/', validate(rules.listQuerySchema, 'query'), handle(async (req, res) => {
  const { orders, meta } = await listOrders(req.query)
  res.status(200).json({ success: true, data: await presentForAdmin(orders), meta })
}))

router.get('/summary', handle(async (_req, res) => {
  res.status(200).json({ success: true, data: await getSummary() })
}))

router.get('/export.csv', validate(rules.filterSchema, 'query'), handle(async (req, res) => {
  const { csv, rows, total, truncated } = await exportCsv(req.query)
  const body = Buffer.from(csv, 'utf-8')
  const stamp = rules.nepalTime(new Date()).slice(0, 10)
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Length': body.length,
    'Content-Disposition': `attachment; filename="qrcard-orders-${stamp}.csv"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Export-Rows': String(rows),
    'X-Export-Total': String(total),
    'X-Export-Truncated': truncated ? '1' : '0',
    'Access-Control-Expose-Headers': 'X-Export-Rows, X-Export-Total, X-Export-Truncated, Content-Disposition',
  })
  req.audit?.set({ summary: `Orders exported to CSV: ${rows} of ${total} rows`, detail: { filter: req.query, rows, total, truncated } })
  res.end(body)
}))

router.post('/:id/send-to-vendor', validate(assignVendorSchema), handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const result = await sendToVendor(orderId, req.body.vendor_id, { notifyPrevious: req.body.notify_previous_vendor === true, adminId: req.user.id })
  req.audit?.set({
    summary: `Order ${orderId.slice(0, 8)}: ${result.action === 'assign' ? 'sent to' : result.action === 'reassign' ? 'moved to' : 'sent again to'} vendor ${result.order.vendor?.name || ''}`,
    detail: { action: result.action, vendor_id: req.body.vendor_id, vendor_name: result.order.vendor?.name || null, previous_vendor: result.previous_vendor, previous_vendor_notified: result.previous_vendor_notified, vendor_emailed: result.vendor_emailed },
  })
  res.status(200).json({
    success: true,
    message: vendorMessage(result),
    data: orderService.presentOrder(result.order),
    meta: {
      action: result.action,
      vendor_emailed: result.vendor_emailed,
      file_attached: result.file_attached,
      previous_vendor: result.previous_vendor,
      previous_vendor_notified: result.previous_vendor_notified,
    },
  })
}))

router.post('/:id/print-file', (req, _res, next) => {
  // The id is checked before a 20 MB body is read.
  try { parseUuid(req.params.id, 'order id'); next() } catch (err) { next(err) }
}, singleFile(artworkUpload, 'file', ARTWORK_MAX_MB), handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const { order, replaced } = await saveArtwork(orderId, req.file, req.user.id)
  req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: print-ready artwork ${replaced ? 'replaced' : 'attached'}`, detail: { replaced, bytes: req.file?.size ?? null } })
  const withVendor = order.vendor_id && rules.VENDOR_STATUSES.includes(order.status)
  res.status(200).json({
    success: true,
    message: `${replaced ? 'Artwork replaced' : 'Artwork attached'}.${withVendor ? ` ${order.vendor?.name || 'The vendor'} still has ${replaced ? 'the earlier file' : 'no file'}: send the order to them again.` : ''}`,
    data: orderService.presentOrder(order),
  })
}))

router.post('/:id/mark-refunded', validate(rules.refundSchema), handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const order = await markRefunded(orderId, req.body, req.user.id)
  req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: refund of Rs. ${(req.body.amount / 100).toLocaleString('en-IN')} recorded`, detail: { amount: req.body.amount, note: req.body.note || null, order_total: order.total_amount, customer_id: order.user_id } })
  const [data] = await presentForAdmin([order])
  res.status(200).json({ success: true, message: 'Refund recorded. The customer has been told in the app.', data })
}))

router.post('/:id/reject-proof', validate(rules.rejectProofSchema), handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const order = await rejectPaymentProof(orderId, req.body, req.user.id)
  req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: transfer slip rejected`, detail: { note: req.body.note || null, customer_id: order.user_id } })
  const [data] = await presentForAdmin([order])
  res.status(200).json({ success: true, message: 'Transfer slip rejected. The customer has been asked to upload a new one.', data })
}))

module.exports = router
module.exports.markRefunded = markRefunded
module.exports.rejectPaymentProof = rejectPaymentProof
module.exports.listOrders = listOrders
module.exports.getSummary = getSummary
module.exports.exportCsv = exportCsv
module.exports.sendToVendor = sendToVendor
module.exports.saveArtwork = saveArtwork
module.exports.vendorMessage = vendorMessage
module.exports.withoutPreviews = withoutPreviews
