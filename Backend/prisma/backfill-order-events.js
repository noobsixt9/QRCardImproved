/**
 * Gives the orders placed before order history existed (round 10, OrderEvent) a minimal
 * timeline, rebuilt from the dates the order row already holds.
 *
 * Usage: node prisma/backfill-order-events.js            DRY RUN: only reports what it would write
 *        node prisma/backfill-order-events.js --apply    writes the lines
 *
 * With NODE_ENV=production it refuses to run unless --i-understand-production is given.
 *
 * What it writes, for each order that has NO history line at all:
 *   Order placed                 at created_at, by the customer
 *   Transfer slip uploaded       at payment_proof_at, when a slip is stored
 *   Payment received             at paid_at, when the order is paid
 *   Refund recorded              at refunded_at
 *   and, at the order's last update (the true moment was never stored), when they apply:
 *   the status it has now, the vendor it is with (a private line), its tracking details.
 *
 * Every line is marked `reconstructed` (detail.reconstructed = true) and the ones whose time
 * is only the order's last update also carry detail.time_approximate = true. The app shows
 * the mark, so nobody mistakes a rebuilt line for one written when it happened. The steps
 * between "placed" and the present status (who confirmed it, when) were never recorded and
 * are NOT invented.
 *
 * It never changes an order and never touches an order that already has a line, so it is
 * safe to run again: a second run finds nothing to do.
 */
require('dotenv').config()
const prisma = require('../src/config/db')
const { buildEvent } = require('../src/modules/orders/order.events')

const args = new Set(process.argv.slice(2))
const apply = args.has('--apply')
const KNOWN = ['--apply', '--i-understand-production']
const BATCH = 200

/** The rebuilt lines of one order row, oldest first (no database). */
function reconstruct(order) {
  const lines = []
  const add = (at, event, approximate = false) => {
    if (!at) return
    lines.push(buildEvent({
      orderId: order.id,
      at: new Date(at),
      ...event,
      detail: { ...(event.detail || {}), reconstructed: true, ...(approximate ? { time_approximate: true } : {}) },
    }))
  }
  const customer = { type: 'CUSTOMER', id: order.user_id }
  add(order.created_at, { code: 'ORDER_PLACED', status: 'PENDING', actor: customer })
  if (order.payment_proof_url) add(order.payment_proof_at, { code: 'PROOF_UPLOADED', detail: { replaced: false }, actor: customer })
  if (order.payment_status === 'PAID') {
    add(order.paid_at, { code: 'PAYMENT_RECEIVED', detail: { provider: order.payment_method, amount: Number.isInteger(order.total_amount) ? order.total_amount : null } })
  }
  // Never before the order itself, whatever the clock said.
  const last = new Date(Math.max(new Date(order.updated_at || order.created_at).getTime(), new Date(order.created_at).getTime() + 1))
  if (order.vendor_id) add(last, { code: 'VENDOR_ASSIGNED', detail: { vendor_id: order.vendor_id, vendor_name: order.vendor?.name || null } }, true)
  if (order.status && order.status !== 'PENDING') {
    add(new Date(last.getTime() + 1), order.status === 'CANCELLED'
      ? { code: 'ORDER_CANCELLED', status: 'CANCELLED' }
      : { code: 'STATUS_CHANGED', status: order.status }, true)
  }
  if (order.tracking_number || order.courier_name) {
    add(new Date(last.getTime() + 2), { code: 'TRACKING_ADDED', detail: { courier_name: order.courier_name || null, tracking_number: order.tracking_number || null } }, true)
  }
  if (order.refunded_at) {
    add(order.refunded_at, { code: 'REFUND_RECORDED', detail: { amount: order.refund_amount, admin_note: order.refund_note || null }, actor: { type: 'ADMIN', id: order.refunded_by || null } })
  }
  return lines.sort((a, b) => a.created_at - b.created_at)
}

async function main() {
  const unknown = [...args].filter((arg) => !KNOWN.includes(arg))
  if (unknown.length) throw new Error(`Unknown option: ${unknown.join(', ')}`)
  if (process.env.NODE_ENV === 'production' && !args.has('--i-understand-production')) {
    throw new Error('NODE_ENV is production. Take a backup, then add --i-understand-production to run this there.')
  }

  const counts = { orders: 0, already: 0, rebuilt: 0, lines: 0, byCode: {} }
  let cursor = null
  for (;;) {
    const batch = await prisma.printingOrder.findMany({
      take: BATCH,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { id: 'asc' },
      select: {
        id: true, user_id: true, status: true, created_at: true, updated_at: true, payment_status: true, payment_method: true, paid_at: true, total_amount: true,
        payment_proof_url: true, payment_proof_at: true, vendor_id: true, courier_name: true, tracking_number: true,
        refunded_at: true, refunded_by: true, refund_amount: true, refund_note: true, vendor: { select: { name: true } },
      },
    })
    if (batch.length === 0) break
    cursor = batch[batch.length - 1].id
    const have = await prisma.orderEvent.groupBy({ by: ['order_id'], where: { order_id: { in: batch.map((order) => order.id) } } })
    const withHistory = new Set(have.map((row) => row.order_id))
    for (const order of batch) {
      counts.orders += 1
      if (withHistory.has(order.id)) { counts.already += 1; continue }
      const lines = reconstruct(order)
      counts.rebuilt += 1
      counts.lines += lines.length
      for (const line of lines) counts.byCode[line.detail.code] = (counts.byCode[line.detail.code] || 0) + 1
      if (apply) {
        // Written only if the order still has no line: a change made meanwhile wins.
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "PrintingOrder" WHERE id = ${order.id}::uuid FOR UPDATE`
          if (await tx.orderEvent.count({ where: { order_id: order.id } })) return
          await tx.orderEvent.createMany({ data: lines })
        })
      }
    }
    if (batch.length < BATCH) break
  }

  console.log(apply ? 'Order history backfill: APPLIED' : 'Order history backfill: DRY RUN (nothing written; add --apply to write)')
  console.log(`  orders looked at:            ${counts.orders}`)
  console.log(`  already have a history:      ${counts.already}`)
  console.log(`  ${apply ? 'given a rebuilt history:    ' : 'would get a rebuilt history:'} ${counts.rebuilt}`)
  console.log(`  ${apply ? 'lines written:              ' : 'lines that would be written:'} ${counts.lines}`)
  for (const [code, count] of Object.entries(counts.byCode).sort()) console.log(`    ${code.padEnd(20)} ${count}`)
}

if (require.main === module) {
  main().catch((err) => { console.error(err.message || err); process.exitCode = 1 }).finally(() => prisma.$disconnect())
}

module.exports = { reconstruct }
