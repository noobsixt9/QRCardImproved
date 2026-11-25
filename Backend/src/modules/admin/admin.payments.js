/*
 * Admin payment & settlement management (/api/admin/payments).
 *
 * Covers both layers of how money moves in QRCard:
 *   1. Order settlements (eSewa, Khalti, Bank Transfer / Fonepay slips, Cash on Delivery,
 *      Corporate PAN invoices, and Refunds)
 *   2. Online gateway attempts (the Payment table: eSewa & Khalti transactions, statuses,
 *      provider references, duplicate-payment flags, and live server-to-server rechecks).
 *
 * An online attempt pays for a print order OR for a plan purchase (payments/payment.target.js).
 * Every money figure here is PRINT ORDER revenue; what plan purchases brought in is reported
 * apart, as `plan_revenue`, and never added to them.
 */
const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const { paginationMeta } = require('../../utils/pagination')
const { moneySummary } = require('./admin.orders.stats')
const { PAYMENT_METHODS, QUEUES, searchText, idRange } = require('./admin.orders.rules')
const { adminRecheckAttempt } = require('../payments/payment.service')
const { ORDER, PLAN_PURCHASE, paymentTarget } = require('../payments/payment.target')
const { purchaseSummary } = require('../plans/plan.purchase.service')
const { validated, handle, fail } = require('./admin.http')

const router = express.Router()

const PROVIDERS = ['ESEWA', 'KHALTI']
const ATTEMPT_STATUSES = ['INITIATED', 'PAID', 'FAILED', 'CANCELLED', 'EXPIRED']
const FLAGS = ['duplicate', 'sandbox', 'live']
const TARGETS = ['order', 'plan']

async function getPaymentsSummary() {
  const sandboxPaid = { payments: { some: { status: 'PAID', test_mode: true } } }
  const [
    money,
    paidByMethod,
    unpaidByMethod,
    attemptsByStatus,
    duplicateCount,
    sandboxAttempts,
    proofsCount,
    refundsCount,
    corporatePanCount,
    planRevenue,
  ] = await Promise.all([
    moneySummary(),
    prisma.printingOrder.groupBy({
      by: ['payment_method'],
      where: {
        payment_status: 'PAID',
        status: { not: 'CANCELLED' },
        NOT: sandboxPaid,
      },
      _sum: { total_amount: true },
      _count: { _all: true },
    }),
    prisma.printingOrder.groupBy({
      by: ['payment_method'],
      where: {
        payment_status: 'UNPAID',
        status: { not: 'CANCELLED' },
      },
      _sum: { total_amount: true },
      _count: { _all: true },
    }),
    prisma.payment.groupBy({
      by: ['status'],
      _count: { _all: true },
      _sum: { amount: true },
    }),
    prisma.payment.count({
      where: {
        status: { not: 'PAID' },
        provider_response: { path: ['duplicate'], equals: true },
      },
    }),
    prisma.payment.count({ where: { test_mode: true } }),
    prisma.printingOrder.count({ where: QUEUES.proofs.where }),
    prisma.printingOrder.count({ where: QUEUES.refunds.where }),
    prisma.printingOrder.count({
      where: {
        status: { not: 'CANCELLED' },
        OR: [{ buyer_pan: { not: null } }, { buyer_company: { not: null } }],
      },
    }),
    purchaseSummary(),
  ])

  const paidMap = new Map(paidByMethod.map((r) => [r.payment_method, { amount: r._sum.total_amount || 0, orders: r._count._all }]))
  const unpaidMap = new Map(unpaidByMethod.map((r) => [r.payment_method, { amount: r._sum.total_amount || 0, orders: r._count._all }]))

  const by_method = Object.fromEntries(
    PAYMENT_METHODS.map((method) => [
      method,
      {
        paid_amount: paidMap.get(method)?.amount || 0,
        paid_orders: paidMap.get(method)?.orders || 0,
        unpaid_amount: unpaidMap.get(method)?.amount || 0,
        unpaid_orders: unpaidMap.get(method)?.orders || 0,
      },
    ]),
  )

  const attemptCounts = Object.fromEntries(ATTEMPT_STATUSES.map((s) => [s.toLowerCase(), 0]))
  let totalAttempts = 0
  for (const row of attemptsByStatus) {
    const key = row.status.toLowerCase()
    if (key in attemptCounts) attemptCounts[key] = row._count._all
    totalAttempts += row._count._all
  }

  return {
    money,
    by_method,
    // Plan purchases, apart from everything above: { paid, sandbox, pending, proofs }.
    plan_revenue: planRevenue,
    attempts: {
      ...attemptCounts,
      total: totalAttempts,
      duplicate: duplicateCount,
      sandbox: sandboxAttempts,
    },
    queues: {
      proofs: proofsCount,
      refunds: refundsCount,
      // The same orders as GET /admin/orders?queue=refunded and ?queue=cod_to_collect.
      refunded: money.refunded?.orders || 0,
      unpaid_cod: money.cod_to_collect?.orders || 0,
      corporate_pan: corporatePanCount,
      duplicate_attempts: duplicateCount,
      open_attempts: attemptCounts.initiated || 0,
    },
  }
}

const attemptsQuerySchema = z.object({
  q: searchText,
  provider: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : undefined),
    z.enum(PROVIDERS).optional(),
  ),
  status: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : undefined),
    z.enum(ATTEMPT_STATUSES).optional(),
  ),
  flag: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : undefined),
    z.enum(FLAGS).optional(),
  ),
  // What the attempt pays for: a print order or a plan purchase.
  target: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim().toLowerCase() : undefined),
    z.enum(TARGETS).optional(),
  ),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})

function buildAttemptsWhere(filters = {}) {
  const and = []
  if (filters.provider) and.push({ provider: filters.provider })
  if (filters.status) and.push({ status: filters.status })
  if (filters.flag === 'duplicate') {
    and.push({ status: { not: 'PAID' }, provider_response: { path: ['duplicate'], equals: true } })
  } else if (filters.flag === 'sandbox') {
    and.push({ test_mode: true })
  } else if (filters.flag === 'live') {
    and.push({ test_mode: false })
  }
  if (filters.target === 'order') and.push({ order_id: { not: null } })
  else if (filters.target === 'plan') and.push({ plan_purchase_id: { not: null } })
  if (filters.q) {
    const contains = { contains: filters.q, mode: 'insensitive' }
    const range = idRange(filters.q)
    and.push({
      OR: [
        { reference: contains },
        { provider_ref: contains },
        ...(range ? [{ order_id: range }, { plan_purchase_id: range }] : []),
        { user: { is: { username: contains } } },
        { user: { is: { email: contains } } },
        { user: { is: { phone: contains } } },
      ],
    })
  }
  return and.length ? { AND: and } : {}
}

/** 'ORDER' or 'PLAN_PURCHASE'; null for a row that names both or neither (it is shown, never settled). */
function targetKind(row) {
  try { return paymentTarget(row).kind } catch { return null }
}

function presentAttempt(row) {
  const resp = row.provider_response && typeof row.provider_response === 'object' ? row.provider_response : {}
  const target = targetKind(row)
  return {
    id: row.id,
    target,
    order_id: target === ORDER ? row.order_id : null,
    plan_purchase_id: target === PLAN_PURCHASE ? row.plan_purchase_id : null,
    provider: row.provider,
    amount: row.amount,
    status: row.status,
    reference: row.reference,
    provider_ref: row.provider_ref || null,
    test_mode: Boolean(row.test_mode),
    duplicate: row.status !== 'PAID' && resp.duplicate === true,
    closed_by: typeof resp.closed_by === 'string' ? resp.closed_by : null,
    provider_status: typeof resp.status === 'string' ? resp.status : null,
    checked_at: typeof resp.checked_at === 'string' ? resp.checked_at : null,
    paid_at: row.paid_at,
    created_at: row.created_at,
    user: row.user ? { id: row.user.id, username: row.user.username, email: row.user.email, phone: row.user.phone || null } : null,
    plan_purchase: target === PLAN_PURCHASE && row.plan_purchase
      ? {
        id: row.plan_purchase.id,
        status: row.plan_purchase.status,
        plan_name: row.plan_purchase.plan_name,
        months: row.plan_purchase.months,
        amount: row.plan_purchase.amount,
        payment_method: row.plan_purchase.payment_method,
      }
      : null,
    order: target === ORDER && row.order
      ? {
        id: row.order.id,
        status: row.order.status,
        payment_status: row.order.payment_status,
        payment_method: row.order.payment_method,
        total_amount: row.order.total_amount,
        quantity: row.order.quantity,
      }
      : null,
  }
}

async function listAttempts(query) {
  const { page, limit, ...filters } = query
  const where = buildAttemptsWhere(filters)
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      include: {
        user: { select: { id: true, username: true, email: true, phone: true } },
        order: { select: { id: true, status: true, payment_status: true, payment_method: true, total_amount: true, quantity: true } },
        plan_purchase: { select: { id: true, status: true, plan_name: true, months: true, amount: true, payment_method: true } },
      },
    }),
    prisma.payment.count({ where }),
  ])
  return { items: rows.map(presentAttempt), meta: paginationMeta(total, page, limit) }
}

router.get('/summary', handle(async (_req, res) => {
  res.status(200).json({ success: true, data: await getPaymentsSummary() })
}))

router.get('/attempts', validated(attemptsQuerySchema, 'query'), handle(async (req, res) => {
  const { items, meta } = await listAttempts(req.query)
  res.status(200).json({ success: true, data: items, meta })
}))

router.post('/attempts/:reference/recheck', handle(async (req, res) => {
  const ref = String(req.params.reference || '').trim()
  // Our own references are "QRC-…": letters, digits and dashes. Anything else is not one
  // (and a NUL byte would make the lookup itself fail).
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(ref)) throw fail(400, 'This is not a valid payment reference', 'REFERENCE')
  const result = await adminRecheckAttempt(ref, req.user.id)
  res.status(200).json({
    success: true,
    message: result.message || `Payment ${ref} checked with provider.`,
    data: result,
  })
}))

module.exports = router
module.exports.getPaymentsSummary = getPaymentsSummary
module.exports.listAttempts = listAttempts
