/*
 * What a payment pays for. A Payment row is for a print order OR for a plan purchase, never
 * both and never neither. This file is the one place that decides which: every path that
 * settles, lists or describes a payment asks here, so an order payment can never be treated
 * as a plan payment or the other way round.
 */

const ORDER = 'ORDER'
const PLAN_PURCHASE = 'PLAN_PURCHASE'

function broken(message) {
  const err = new Error(message)
  err.status = 500
  err.code = 'PAYMENT_TARGET'
  return err
}

/**
 * { kind: 'ORDER' | 'PLAN_PURCHASE', id } for a Payment row. Throws on a row that names both
 * or neither: such a row is never settled.
 */
function paymentTarget(payment) {
  const orderId = payment?.order_id || null
  const purchaseId = payment?.plan_purchase_id || null
  if (orderId && purchaseId) throw broken('This payment names both an order and a plan purchase')
  if (orderId) return { kind: ORDER, id: orderId }
  if (purchaseId) return { kind: PLAN_PURCHASE, id: purchaseId }
  throw broken('This payment names neither an order nor a plan purchase')
}

/**
 * The same decision for a request body ({ order_id } or { plan_purchase_id }).
 * Null when it names both or neither: the schemas refuse that before any query is made.
 */
function requestTarget(body) {
  const orderId = body?.order_id || null
  const purchaseId = body?.plan_purchase_id || null
  if (Boolean(orderId) === Boolean(purchaseId)) return null
  return orderId ? { kind: ORDER, id: orderId } : { kind: PLAN_PURCHASE, id: purchaseId }
}

/** The Payment columns that name a target: exactly one is set, the other is null. */
const targetColumns = (target) => (target.kind === ORDER
  ? { order_id: target.id, plan_purchase_id: null }
  : { order_id: null, plan_purchase_id: target.id })

/** The Prisma filter for "payments of this target". */
const targetWhere = (target) => (target.kind === ORDER ? { order_id: target.id } : { plan_purchase_id: target.id })

module.exports = { ORDER, PLAN_PURCHASE, paymentTarget, requestTarget, targetColumns, targetWhere }
