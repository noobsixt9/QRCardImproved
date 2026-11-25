/*
 * The rules of the admin order desk, with no database in them, so each can be tested on
 * plain objects (admin.orders.rules.test.js):
 *
 *   - the action queues: which orders are waiting for an admin, written once as a Prisma
 *     `where` (for counting and listing) and once as a predicate on a loaded order;
 *   - the filters and search of the orders list;
 *   - who may be sent an order, and when it may be moved to another vendor;
 *   - the money figures of the dashboard, from aggregate results;
 *   - the accounting CSV: its columns, its amounts and how a cell is made safe.
 *
 * Every amount is in paisa unless a name says rupees.
 */
const { z } = require('zod')
const { quoteForOrder } = require('../orders/order.pricing')

const ORDER_STATUSES = ['PENDING', 'CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED', 'CANCELLED']
const PAYMENT_STATUSES = ['UNPAID', 'PAID']
const PAYMENT_METHODS = ['COD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER']

/* ── Action queues ───────────────────────────────────────────────────────── */

// A cancelled order that was paid needs its money sent back, unless nothing was collected
// (an order its coupon and credit covered in full is stored as PAID with a total of 0).
const MONEY_WAS_TAKEN = { OR: [{ total_amount: null }, { total_amount: { gt: 0 } }] }

/*
 * id        the name used in the page address (?queue=proofs) and in the API
 * where     the Prisma filter
 * matches   the same rule for one loaded order (needs print_file_url, payment_proof_url)
 */
const QUEUES = {
  proofs: {
    label: 'Payment Proofs to Check',
    where: { payment_method: 'BANK_TRANSFER', payment_status: 'UNPAID', payment_proof_url: { not: null }, status: { not: 'CANCELLED' } },
    matches: (o) => o.payment_method === 'BANK_TRANSFER' && o.payment_status === 'UNPAID' && Boolean(o.payment_proof_url) && o.status !== 'CANCELLED',
  },
  refunds: {
    label: 'Refunds Needed',
    where: { status: 'CANCELLED', payment_status: 'PAID', refunded_at: null, ...MONEY_WAS_TAKEN },
    matches: (o) => o.status === 'CANCELLED' && o.payment_status === 'PAID' && o.total_amount !== 0 && !o.refunded_at,
  },
  to_confirm: {
    label: 'Orders to Confirm',
    where: { status: 'PENDING' },
    matches: (o) => o.status === 'PENDING',
  },
  // Confirmed, nobody is printing it yet, and there is something to send: a stored print
  // file, or (for an ordinary order without one) the layout that is drawn when it is sent.
  // A team order has nothing to send until its artwork is uploaded.
  ready_for_vendor: {
    label: 'Ready to Send to a Vendor',
    where: { status: 'CONFIRMED', vendor_id: null, OR: [{ print_file_url: { not: null } }, { team_id: null }] },
    matches: (o) => o.status === 'CONFIRMED' && !o.vendor_id && (Boolean(o.print_file_url) || !o.team_id),
  },
  team_artwork: {
    label: 'Team Orders Waiting for Artwork',
    where: { team_id: { not: null }, print_file_url: null, status: { in: ['PENDING', 'CONFIRMED', 'PROCESSING'] } },
    matches: (o) => Boolean(o.team_id) && !o.print_file_url && ['PENDING', 'CONFIRMED', 'PROCESSING'].includes(o.status),
  },
  // Not something to do: cash still owed on accepted cash-on-delivery orders. The same rule
  // as the "COD to collect" money figure (admin.orders.stats.js), so the count and the list agree.
  cod_to_collect: {
    label: 'Cash on Delivery to Collect',
    action: false,
    where: { payment_method: 'COD', payment_status: 'UNPAID', status: { in: ['CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED'] } },
    matches: (o) => o.payment_method === 'COD' && o.payment_status === 'UNPAID' && ['CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED'].includes(o.status),
  },
  // Not something to do: the refunds an admin has already recorded. A filter, not an action queue.
  refunded: {
    label: 'Refunded',
    action: false,
    where: { refunded_at: { not: null } },
    matches: (o) => Boolean(o.refunded_at),
  },
}
const QUEUE_IDS = Object.keys(QUEUES)

/* ── List filters ────────────────────────────────────────────────────────── */

const upper = (allowed) => z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value),
  z.enum(allowed, { errorMap: () => ({ message: `Must be one of: ${allowed.join(', ')}` }) }).optional(),
)
const blankToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value)

/**
 * Search text typed by an admin: one line of at most 100 characters. Control characters are
 * refused: Postgres cannot take a NUL byte in a text value, and the query would fail (a 500).
 */
const searchText = z.preprocess(
  blankToUndefined,
  // eslint-disable-next-line no-control-regex
  z.string().trim().max(100, 'Search text is too long').regex(/^[^\u0000-\u001f\u007f]*$/, 'Search text cannot contain control characters').optional(),
)

/** What the list, the summary and the export accept as filters (all optional). */
const filterShape = {
  q: searchText,
  status: upper(ORDER_STATUSES),
  payment_status: upper(PAYMENT_STATUSES),
  payment_method: upper(PAYMENT_METHODS),
  queue: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() || undefined : value),
    z.enum(QUEUE_IDS, { errorMap: () => ({ message: `Unknown queue. Use one of: ${QUEUE_IDS.join(', ')}` }) }).optional(),
  ),
  vendor_id: z.preprocess(blankToUndefined, z.string().uuid('Invalid vendor_id').optional()),
}
const filterSchema = z.object(filterShape)
const listQuerySchema = z.object({
  ...filterShape,
  page: z.coerce.number().int('page must be a whole number').min(1).max(100000).default(1),
  limit: z.coerce.number().int('limit must be a whole number').min(1).max(50).default(20),
})

/**
 * The first and last order id that start with what was typed ("#3F2A9C1B", "3f2a-9c"),
 * or null when the text is not the start of an id. Ids are UUIDs, so a prefix is a range.
 */
function idRange(text) {
  const hex = String(text || '').trim().replace(/^#/, '').replace(/-/g, '').toLowerCase()
  if (hex.length < 4 || hex.length > 32 || !/^[0-9a-f]+$/.test(hex)) return null
  const shape = (value) => `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`
  return { gte: shape(hex.padEnd(32, '0')), lte: shape(hex.padEnd(32, 'f')) }
}

/** The Prisma `where` for a set of validated filters. Every part must hold (AND). */
function ordersWhere(filters = {}) {
  const and = []
  if (filters.status) and.push({ status: filters.status })
  if (filters.payment_status) and.push({ payment_status: filters.payment_status })
  if (filters.payment_method) and.push({ payment_method: filters.payment_method })
  if (filters.vendor_id) and.push({ vendor_id: filters.vendor_id })
  if (filters.queue) and.push(QUEUES[filters.queue].where)
  if (filters.q) {
    const contains = { contains: filters.q, mode: 'insensitive' }
    const range = idRange(filters.q)
    and.push({
      OR: [
        ...(range ? [{ id: range }] : []),
        { user: { is: { username: contains } } },
        { user: { is: { email: contains } } },
        // An account made with a mobile number has no address: it is found by its number.
        { user: { is: { phone: contains } } },
        { buyer_company: contains },
        // The delivery name and phone are kept in the order's notes.
        { notes: contains },
        { coupon_code: contains },
        { vendor: { is: { name: contains } } },
      ],
    })
  }
  return and.length ? { AND: and } : {}
}

/* ── Vendors ─────────────────────────────────────────────────────────────── */

// A vendor is working on an order from the moment it is sent until it is delivered.
const VENDOR_STATUSES = ['CONFIRMED', 'PROCESSING']

/**
 * What sending `order` to `vendor` would be. Resolves
 *   { ok: true, action: 'assign' | 'reassign' | 'resend' }   or
 *   { ok: false, status, message }
 * `order` needs status, vendor_id, team_id and print_file_url; `vendor` needs id and is_active.
 */
function vendorMove(order, vendor) {
  if (!vendor || vendor.is_active !== true) return { ok: false, status: 404, message: 'Vendor not found or inactive' }
  if (!VENDOR_STATUSES.includes(order.status)) {
    const why = order.status === 'PENDING'
      ? 'Confirm the order before sending it to a vendor'
      : `An order that is ${order.status.toLowerCase()} can no longer be sent or moved to a vendor`
    return { ok: false, status: 422, message: why }
  }
  if (order.team_id && !order.print_file_url) {
    return { ok: false, status: 422, message: 'This team order has no artwork yet. Upload the print-ready PDF first, then send it to a vendor' }
  }
  if (!order.vendor_id) return { ok: true, action: 'assign' }
  return { ok: true, action: order.vendor_id === vendor.id ? 'resend' : 'reassign' }
}

/** Why a print-ready PDF cannot be attached to this order by an admin, or null. */
function artworkProblem(order) {
  if (!order.team_id) return { status: 422, message: 'Only a team order takes uploaded artwork. This order has its own print file' }
  if (!['PENDING', 'CONFIRMED', 'PROCESSING'].includes(order.status)) {
    return { status: 422, message: `This order is ${order.status.toLowerCase()}, so its artwork can no longer be changed` }
  }
  return null
}

/* ── Refunds ─────────────────────────────────────────────────────────────── */

/**
 * The body of "Mark Refunded". It records a refund the admin has ALREADY sent by hand
 * (eSewa, Khalti or bank): nothing here moves money.
 */
const refundSchema = z.object({
  amount: z.number({ required_error: 'Enter the amount that was refunded', invalid_type_error: 'The amount must be a number of paisa' })
    .int('The amount must be a whole number of paisa').positive('The amount must be more than 0').max(2_000_000_000, 'The amount is too large'),
  note: z.string({ required_error: 'Say how the refund was sent', invalid_type_error: 'The note must be text' })
    .trim().min(5, 'Say how the refund was sent, in at least 5 characters').max(200, 'The note can be at most 200 characters')
    // One line: the note is shown in tables and written to the CSV.
    // eslint-disable-next-line no-control-regex
    .regex(/^[^\u0000-\u001f\u007f]*$/, 'The note must be a single line of text'),
})

/**
 * Why a refund of `amount` paisa cannot be recorded on this order, or null. The state of
 * the order is a conflict (409); an amount above what was paid is a bad request (400).
 */
function refundProblem(order, amount) {
  if (order.refunded_at) return { status: 409, message: 'A refund is already recorded for this order' }
  if (order.status !== 'CANCELLED') return { status: 409, message: 'Only a cancelled order can be marked refunded. Cancel the order first' }
  if (order.payment_status !== 'PAID') return { status: 409, message: 'This order was never paid, so there is nothing to refund' }
  if (!Number.isInteger(order.total_amount) || order.total_amount <= 0) {
    return { status: 409, message: 'No payment amount is recorded for this order, so a refund cannot be recorded against it' }
  }
  if (amount > order.total_amount) return { status: 400, message: 'The refund cannot be more than what the customer paid for this order' }
  return null
}

/** The conditions of refundProblem as the `where` of the one update that records a refund. */
const refundGate = (orderId, amount) => ({
  id: orderId, status: 'CANCELLED', payment_status: 'PAID', refunded_at: null, total_amount: { gte: amount, gt: 0 },
})

const rejectProofSchema = z.object({
  note: z.string({ required_error: 'Say why a new transfer slip is needed', invalid_type_error: 'The note must be text' })
    .trim()
    .min(5, 'Say why a new transfer slip is needed, in at least 5 characters')
    .max(200, 'The note can be at most 200 characters')
    // eslint-disable-next-line no-control-regex
    .regex(/^[^\u0000-\u001f\u007f]*$/, 'The note must be a single line of text'),
})

function rejectProofProblem(order) {
  if (order.payment_method !== 'BANK_TRANSFER') return { status: 409, message: 'This order is not paid by bank transfer' }
  if (order.payment_status === 'PAID') return { status: 409, message: 'This order is already marked paid, so its transfer slip cannot be rejected' }
  if (order.status === 'CANCELLED') return { status: 409, message: 'This order was cancelled' }
  if (!order.payment_proof_url) return { status: 409, message: 'This order has no transfer slip to reject' }
  return null
}

/* ── Money ───────────────────────────────────────────────────────────────── */

const paisa = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

/**
 * The dashboard's money figures from the aggregate results. Each input is
 * { _sum: { ... }, _count: { _all } } as Prisma returns it; a sum over no rows is null
 * and reads as 0.
 */
function moneyFigures({ paid, paidRecent, sandbox, cod, codUnpriced, discounts, refunded }) {
  return {
    paid_revenue: { amount: paisa(paid?._sum?.total_amount), orders: paid?._count?._all || 0 },
    paid_revenue_30_days: { amount: paisa(paidRecent?._sum?.total_amount), orders: paidRecent?._count?._all || 0 },
    // Paid through a provider's sandbox: no real money moved, so it is kept out of revenue.
    sandbox_paid: { amount: paisa(sandbox?._sum?.total_amount), orders: sandbox?._count?._all || 0 },
    cod_to_collect: { amount: paisa(cod?._sum?.total_amount), orders: cod?._count?._all || 0, orders_without_price: codUnpriced || 0 },
    discounts_given: { amount: paisa(discounts?._sum?.coupon_discount) },
    credit_redeemed: { amount: paisa(discounts?._sum?.credit_used) },
    // Refunds recorded on cancelled orders. Those orders are not in paid_revenue at all.
    refunded: { amount: paisa(refunded?._sum?.refund_amount), orders: refunded?._count?._all || 0 },
  }
}

/* ── Accounting CSV ──────────────────────────────────────────────────────── */

const EXPORT_MAX_ROWS = 5000

const CSV_COLUMNS = [
  'Order ID', 'Date (Nepal Time)', 'Customer Name', 'Customer Email', 'Buyer Company', 'Buyer PAN',
  'Product', 'Quantity', 'Subtotal', 'Coupon Code', 'Coupon Discount', 'Credit Used', 'Delivery Fee',
  'Total', 'Payment Method', 'Payment Status', 'Paid At (Nepal Time)', 'Provider', 'Provider Reference',
  'Order Status', 'Vendor', 'Sandbox Payment', 'Refunded At (Nepal Time)', 'Refund Amount', 'Refund Note',
]

/**
 * One CSV cell. Text a spreadsheet would run as a formula (it starts with = + - @, a tab
 * or a carriage return) is made plain text with a leading apostrophe; quotes, commas and
 * line breaks are quoted.
 */
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const csvLine = (cells) => cells.map(csvCell).join(',')

/** Paisa as rupees with two decimals ("1200.00"); blank when there is no figure. */
function rupees(value) {
  if (!Number.isInteger(value)) return ''
  const sign = value < 0 ? '-' : ''
  const whole = Math.abs(value)
  return `${sign}${Math.floor(whole / 100)}.${String(whole % 100).padStart(2, '0')}`
}

/** A moment as Nepal time (UTC+5:45, no daylight saving): "2026-03-01 14:05". Blank for none. */
function nepalTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() + (5 * 60 + 45) * 60 * 1000)
  const two = (n) => String(n).padStart(2, '0')
  return `${local.getUTCFullYear()}-${two(local.getUTCMonth() + 1)}-${two(local.getUTCDate())} ${two(local.getUTCHours())}:${two(local.getUTCMinutes())}`
}

const METHOD_LABELS = { COD: 'Cash on Delivery', ESEWA: 'eSewa', KHALTI: 'Khalti', BANK_TRANSFER: 'Bank Transfer / Fonepay' }
const PROVIDER_LABELS = { ESEWA: 'eSewa', KHALTI: 'Khalti' }
const titleCase = (value) => (value ? value.charAt(0) + value.slice(1).toLowerCase() : '')

/**
 * The amounts of one order for the books. The subtotal and the delivery fee come from the
 * same pricing function the receipt uses, and are only given when they add up to the total
 * that was stored: subtotal - coupon - credit + delivery = total. An order from before
 * prices were stored has no total, and its amounts are left blank rather than guessed.
 */
function orderAmounts(order) {
  const coupon = Number.isInteger(order.coupon_discount) && order.coupon_discount > 0 ? order.coupon_discount : 0
  const credit = Number.isInteger(order.credit_used) && order.credit_used > 0 ? order.credit_used : 0
  const discounted = coupon + credit > 0
  const total = Number.isInteger(order.total_amount) && (order.total_amount > 0 || (order.total_amount === 0 && discounted))
    ? order.total_amount
    : null
  if (total === null) return { subtotal: null, coupon, credit, delivery: null, total: null }
  let quote = null
  try { quote = quoteForOrder(order) } catch { /* a product or quantity that is no longer sold */ }
  const exact = Boolean(quote) && quote.total === total && quote.coupon_discount === coupon && quote.credit_used === credit
  return { subtotal: exact ? quote.subtotal : null, coupon, credit, delivery: exact ? quote.delivery : null, total }
}

/**
 * One order as a row of CSV_COLUMNS. `order` carries `user` (with `profile`), `vendor` and
 * `payments`; `describe` gives { name, product } (the receipt's own wording).
 */
function csvRow(order, describe) {
  const amounts = orderAmounts(order)
  const paidAttempt = (order.payments || []).find((payment) => payment.status === 'PAID') || null
  const paid = order.payment_status === 'PAID'
  return [
    order.id,
    nepalTime(order.created_at),
    describe.name || '',
    order.user?.email || '',
    order.buyer_company || '',
    order.buyer_pan || '',
    describe.product || '',
    order.quantity,
    rupees(amounts.subtotal),
    order.coupon_code || '',
    rupees(amounts.coupon),
    rupees(amounts.credit),
    rupees(amounts.delivery),
    rupees(amounts.total),
    METHOD_LABELS[order.payment_method] || order.payment_method || '',
    paid ? 'Paid' : 'Unpaid',
    paid ? nepalTime(order.paid_at) : '',
    paid && paidAttempt ? PROVIDER_LABELS[paidAttempt.provider] || paidAttempt.provider : '',
    paid && paidAttempt ? paidAttempt.provider_ref || paidAttempt.reference || '' : '',
    titleCase(order.status),
    order.vendor?.name || '',
    paid && paidAttempt?.test_mode ? 'Yes' : '',
    order.refunded_at ? nepalTime(order.refunded_at) : '',
    order.refunded_at ? rupees(order.refund_amount) : '',
    order.refunded_at ? order.refund_note || '' : '',
  ]
}

module.exports = {
  ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_METHODS,
  QUEUES, QUEUE_IDS, searchText, filterSchema, listQuerySchema, idRange, ordersWhere,
  VENDOR_STATUSES, vendorMove, artworkProblem,
  refundSchema, refundProblem, refundGate,
  rejectProofSchema, rejectProofProblem,
  moneyFigures,
  EXPORT_MAX_ROWS, CSV_COLUMNS, csvCell, csvLine, rupees, nepalTime, orderAmounts, csvRow,
}
