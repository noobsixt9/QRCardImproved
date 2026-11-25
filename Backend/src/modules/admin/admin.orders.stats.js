/*
 * The counts and sums of the admin order desk, each worked out by the database over ALL
 * orders (never from a page of loaded rows). The dashboard and the orders page both read
 * these, so their numbers cannot disagree.
 */
const prisma = require('../../config/db')
const { ORDER_STATUSES, QUEUES, QUEUE_IDS, moneyFigures } = require('./admin.orders.rules')

const DAY = 24 * 60 * 60 * 1000

/** Orders by status: { pending, confirmed, ..., cancelled, total }. `where` narrows it. */
async function statusCounts(where = {}) {
  // Every status in one query, so no order can fall outside the total.
  const rows = await prisma.printingOrder.groupBy({ by: ['status'], where, _count: { _all: true } })
  const counts = Object.fromEntries(ORDER_STATUSES.map((status) => [status.toLowerCase(), 0]))
  for (const row of rows) counts[row.status.toLowerCase()] = row._count._all
  counts.total = rows.reduce((sum, row) => sum + row._count._all, 0)
  return counts
}

/** How many orders wait in each action queue: { proofs, refunds, to_confirm, ready_for_vendor, team_artwork }. */
async function queueCounts() {
  const counts = await Promise.all(QUEUE_IDS.map((id) => prisma.printingOrder.count({ where: QUEUES[id].where })))
  return Object.fromEntries(QUEUE_IDS.map((id, index) => [id, counts[index]]))
}

/**
 * The money figures (see moneyFigures in admin.orders.rules.js for the shape).
 *
 * "Paid" means the order is marked PAID and was not cancelled. A cancelled paid order is
 * money to send back, so it is counted in the refunds queue and not here. An order paid
 * through a provider's sandbox moved no real money and is reported apart.
 */
async function moneySummary(now = new Date()) {
  const sandboxPaid = { payments: { some: { status: 'PAID', test_mode: true } } }
  const paid = { payment_status: 'PAID', status: { not: 'CANCELLED' } }
  const real = { ...paid, NOT: sandboxPaid }
  const sum = (where, fields = { total_amount: true }) => prisma.printingOrder.aggregate({ where, _sum: fields, _count: { _all: true } })
  // Cash still owed: the order was accepted (it is past PENDING) and has not been paid.
  const cod = QUEUES.cod_to_collect.where

  const [paidAll, paidRecent, sandbox, codOwed, codUnpriced, discounts, refunded] = await Promise.all([
    sum(real),
    sum({ ...real, paid_at: { gte: new Date(now.getTime() - 30 * DAY) } }),
    sum({ ...paid, ...sandboxPaid }),
    sum(cod),
    prisma.printingOrder.count({ where: { ...cod, total_amount: null } }),
    sum({ status: { not: 'CANCELLED' } }, { coupon_discount: true, credit_used: true }),
    sum({ refunded_at: { not: null } }, { refund_amount: true }),
  ])
  return moneyFigures({ paid: paidAll, paidRecent, sandbox, cod: codOwed, codUnpriced, discounts, refunded })
}

module.exports = { statusCounts, queueCounts, moneySummary }
