/*
 * Paying online, for a print order or for a plan purchase.
 *
 * A payment has exactly one target (payment.target.js decides which). The rules every path
 * here keeps, whatever the target:
 *   - the amount is the target's own: an order's total or a purchase's stored amount, worked
 *     out on the server and never taken from the request;
 *   - a payment is found by OUR reference and only for the signed-in owner;
 *   - nothing the browser brings back is believed: an attempt becomes PAID only after the
 *     provider itself confirms it, server to server, for the same reference and amount;
 *   - settling is idempotent, and a target is marked paid by at most one attempt. A paid
 *     plan purchase is activated in plans/plan.purchase.activate.js, in one transaction.
 */
const crypto = require('crypto')
const prisma = require('../../config/db')
const { providerConfig, listProviders } = require('../../config/payments')
const { quoteForOrder } = require('../orders/order.pricing')
const esewa = require('./esewa')
const khalti = require('./khalti')
const { notify } = require('../notifications/notification.service')
const { paymentReceived } = require('../notifications/notification.content')
const { ORDER, PLAN_PURCHASE, paymentTarget, requestTarget, targetColumns, targetWhere } = require('./payment.target')
const purchaseRules = require('../plans/plan.purchase.rules')
const { activatePurchase } = require('../plans/plan.purchase.activate')
const orderEvents = require('../orders/order.events')

// An eSewa attempt that eSewa has no record of is given up after an hour; one eSewa still
// calls pending, after a day. Closing an attempt here never loses a payment: if the
// provider later reports it complete, it is still settled (see settle and recheckOpenPayments).
const UNKNOWN_STALE_MS = 60 * 60 * 1000
const PENDING_STALE_MS = 24 * 60 * 60 * 1000
// Attempts we closed ourselves are asked about again for this long.
const RECHECK_CLOSED_MS = 24 * 60 * 60 * 1000
// At most this many attempts of one order are checked in one go.
const MAX_OPEN_CHECKS = 4

const ORDER_FIELDS = { id: true, user_id: true, status: true, quantity: true, design_config: true, total_amount: true, payment_method: true, payment_status: true, paid_at: true, delivery_zone: true, coupon_code: true, coupon_discount: true, credit_used: true }

// Required when used: the admin module is only needed once something is paid.
const adminAlerts = () => require('../admin/admin.alerts')

function fail(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

const notFound = () => fail(404, 'Payment not found')

/** A payment attempt as the API returns it: never the provider's raw answer. */
function presentPayment(payment) {
  if (!payment) return null
  return {
    reference: payment.reference,
    provider: payment.provider,
    status: payment.status,
    amount: payment.amount,
    provider_ref: payment.provider_ref,
    test_mode: payment.test_mode,
    paid_at: payment.paid_at,
    created_at: payment.created_at,
  }
}

/** The attempt that describes an order best: the paid one, or else the newest. */
function summarisePayments(payments) {
  if (!Array.isArray(payments) || payments.length === 0) return null
  const newestFirst = [...payments].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const chosen = newestFirst.find((payment) => payment.status === 'PAID') || newestFirst[0]
  return {
    ...presentPayment(chosen),
    attempts: payments.length,
    // An attempt, not necessarily the newest, that the provider has not settled yet.
    open: payments.some((payment) => payment.status === 'INITIATED'),
    // A second attempt the provider also took money for. It needs a refund by hand.
    duplicate: payments.some((payment) => payment.status !== 'PAID' && payment.provider_response?.duplicate === true),
  }
}

/**
 * The paisa a provider is asked for: the order's own stored total, which is already what
 * is left after its coupon and credit. Only an order from before prices were stored (no
 * total at all) is priced now, from the same pricing function, discounts included.
 * Resolves { amount, priced } or throws: nothing is ever charged for an order that has
 * nothing left to pay.
 */
function amountToCharge(order) {
  if (Number.isInteger(order.total_amount) && order.total_amount > 0) return { amount: order.total_amount, priced: false }
  if (order.total_amount === 0) throw fail(409, 'This order has nothing left to pay', 'NOTHING_TO_PAY')
  let amount
  try {
    amount = quoteForOrder(order).total
  } catch {
    throw fail(409, 'This order has no price on record and cannot be paid online')
  }
  if (!Number.isInteger(amount) || amount <= 0) throw fail(409, 'This order has nothing left to pay', 'NOTHING_TO_PAY')
  return { amount, priced: true }
}

function newReference() {
  // Letters, digits and hyphens only: eSewa accepts nothing else in transaction_uuid.
  return `QRC-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(9).toString('hex').toUpperCase()}`
}

async function findOwnOrder(userId, orderId) {
  const order = await prisma.printingOrder.findFirst({ where: { id: orderId, user_id: userId }, select: ORDER_FIELDS })
  if (!order) throw fail(404, 'Order not found')
  return order
}

async function findOwnPurchase(userId, purchaseId) {
  const purchase = await prisma.planPurchase.findFirst({ where: { id: purchaseId, user_id: userId } })
  if (!purchase) throw fail(404, 'Plan purchase not found')
  return purchase
}

/**
 * The paisa a provider is asked for a plan purchase: the amount stored on it when it was
 * started, and only when that still adds up to its own unit price and months.
 */
function purchaseAmountToCharge(purchase) {
  const amount = purchaseRules.purchaseAmount(purchase)
  if (amount === null) throw fail(409, 'This purchase has no usable price on record and cannot be paid online')
  return amount
}

async function findOwnPayment(userId, reference, provider) {
  const payment = await prisma.payment.findFirst({
    where: { reference, user_id: userId, ...(provider ? { provider } : {}) },
  })
  // The same answer whether it does not exist or belongs to someone else.
  if (!payment) throw notFound()
  return payment
}

/** A plan purchase as the payment pages show it. */
function presentPurchaseOutcome(purchase) {
  return {
    id: purchase.id,
    status: purchase.status,
    plan_name: purchase.plan_name,
    months: purchase.months,
    amount: purchase.amount,
    payment_method: purchase.payment_method,
    paid_at: purchase.paid_at,
    starts_at: purchase.starts_at,
    ends_at: purchase.ends_at,
    // Set for a TEAM plan purchase: the page then leads back to the Teams page.
    team_id: purchase.team_id || null,
    seats: purchase.seats ?? null,
    kind: purchase.kind || 'NEW',
  }
}

/**
 * The outcome of a verification or re-check, as the pages show it. `target` says what was
 * being paid for; the answer carries `order` or `purchase` accordingly, never both.
 */
async function outcomeFor(paymentId, target, message) {
  const payment = paymentId ? await prisma.payment.findUnique({ where: { id: paymentId } }) : null
  const open = !payment || payment.status === 'INITIATED'
  const common = { ...(message ? { message } : {}), target: target.kind, payment: presentPayment(payment) }

  if (target.kind === PLAN_PURCHASE) {
    const purchase = await prisma.planPurchase.findUnique({ where: { id: target.id } })
    let outcome = 'FAILED'
    if (purchase.status === 'PAID') outcome = 'PAID'
    else if (open) outcome = 'PENDING'
    return { outcome, ...common, purchase: presentPurchaseOutcome(purchase) }
  }

  const order = await prisma.printingOrder.findUnique({ where: { id: target.id }, select: ORDER_FIELDS })
  let outcome = 'FAILED'
  if (order.payment_status === 'PAID') outcome = 'PAID'
  else if (open) outcome = 'PENDING'
  return {
    outcome,
    ...common,
    order: {
      id: order.id,
      status: order.status,
      total_amount: order.total_amount,
      payment_method: order.payment_method,
      payment_status: order.payment_status,
      paid_at: order.paid_at,
    },
  }
}

/* ── Asking the provider ─────────────────────────────────────────────────── */

function usableConfig(payment) {
  const config = providerConfig(payment.provider)
  if (!config?.available) throw fail(503, `${config?.label || 'This payment method'} is not set up yet`, 'PROVIDER_UNAVAILABLE')
  // A sandbox attempt must never be settled against live records, or the reverse.
  if (config.testMode !== payment.test_mode) {
    throw fail(409, 'This payment was started in a different payment mode and can no longer be checked', 'PAYMENT_MODE_CHANGED')
  }
  return config
}

const khaltiPidx = (payment) => (typeof payment.provider_response?.pidx === 'string' ? payment.provider_response.pidx : null)

/**
 * The provider's own word on one attempt: { state, providerRef, summary }.
 * `state` is PAID only when the provider reports the payment complete for this very
 * reference and exactly the amount we asked for.
 */
async function checkWithProvider(payment) {
  const config = usableConfig(payment)
  const checkedAt = new Date().toISOString()

  if (payment.provider === 'ESEWA') {
    const answer = await esewa.fetchStatus({ reference: payment.reference, amount: payment.amount }, config)
    const summary = { source: 'esewa_status', status: answer.status, ref_id: answer.providerRef, total_amount: answer.amount, checked_at: checkedAt }
    const matches = answer.productCode === config.productCode && answer.reference === payment.reference && answer.amount === payment.amount
    if (answer.state === 'PAID' && !matches) {
      console.error(`[payments] eSewa reports ${payment.reference} complete but for different details. Not marked paid.`)
      return { state: 'PENDING', mismatch: true, providerRef: null, summary }
    }
    return { state: answer.state, providerRef: answer.providerRef, summary }
  }

  const pidx = khaltiPidx(payment)
  // Khalti never accepted this attempt, so there is nothing to look up.
  if (!pidx) return { state: 'FAILED', providerRef: null, summary: { source: 'khalti_lookup', status: 'Not started', checked_at: checkedAt } }
  const answer = await khalti.lookup(pidx, config)
  const summary = { source: 'khalti_lookup', pidx, status: answer.status, transaction_id: answer.providerRef, total_amount: answer.amount, checked_at: checkedAt }
  const matches = answer.pidx === pidx && answer.amount === payment.amount
  if (answer.state === 'PAID' && !matches) {
    console.error(`[payments] Khalti reports ${payment.reference} complete but for different details. Not marked paid.`)
    return { state: 'PENDING', mismatch: true, providerRef: null, summary }
  }
  return { state: answer.state, providerRef: answer.providerRef || pidx, summary }
}

/* ── Settling ────────────────────────────────────────────────────────────── */

/**
 * Marks an attempt and what it paid for paid, together, once. Safe to call again and from
 * several requests at once: the target's own row is the gate, and only the request that
 * flips it changes anything.
 */
async function markPaid(payment, check, { actorId = null } = {}) {
  const target = paymentTarget(payment)
  // A plan purchase: the purchase, the attempt and the account's plan change in one transaction.
  // A purchase that was cancelled or expired meanwhile is still honoured: the money was taken for it.
  if (target.kind === PLAN_PURCHASE) {
    return activatePurchase(target.id, { from: ['PENDING', 'CANCELLED', 'EXPIRED'], payment, check, actorId })
  }
  return markOrderPaid(payment, check, { actorId })
}

/** `actorId`: the admin who asked for a recheck, when one did; they are not told about their own action. */
async function markOrderPaid(payment, check, { actorId = null } = {}) {
  const now = new Date()
  const result = await prisma.$transaction(async (tx) => {
    const gate = await tx.printingOrder.updateMany({
      where: { id: payment.order_id, payment_status: 'UNPAID' },
      data: { payment_status: 'PAID', paid_at: now, payment_method: payment.provider },
    })
    if (gate.count === 1) {
      await tx.payment.updateMany({
        where: { id: payment.id, status: { not: 'PAID' } },
        data: { status: 'PAID', paid_at: now, provider_ref: check.providerRef, provider_response: check.summary },
      })
      // The order's history gets its line with the payment itself (orders/order.events.js).
      await orderEvents.recordOrderEvent(tx, { orderId: payment.order_id, code: 'PAYMENT_RECEIVED', detail: { provider: payment.provider, amount: payment.amount, reference: payment.reference }, at: now })
      return 'PAID_NOW'
    }
    const current = await tx.payment.findUnique({ where: { id: payment.id }, select: { status: true } })
    if (current?.status === 'PAID') return 'ALREADY_PAID'
    // The order was paid by another attempt and the provider took money for this one too.
    await tx.payment.update({
      where: { id: payment.id },
      data: { provider_ref: check.providerRef, provider_response: { ...check.summary, duplicate: true } },
    })
    return 'DUPLICATE'
  })
  // Only the request that flipped the order to paid says so, after the transaction has
  // committed. The dedupe key (one per order) covers anything that slips past that.
  if (result === 'PAID_NOW') await notify(payment.user_id, paymentReceived(payment))
  // The admins' bell (admin/admin.alerts.js): not waited for.
  if (result === 'PAID_NOW') adminAlerts().events.orderPaid(payment, { actorId })
  // The buyer's first paid order earns whoever invited them their referral credit. Safe to
  // repeat: it gives the reward once however often a payment is verified. Required here,
  // not at the top, because the rewards module is only needed once something is paid.
  if (result === 'PAID_NOW' || result === 'ALREADY_PAID') {
    await require('../rewards/rewards.service').rewardReferrerForOrder(payment.order_id)
  }
  if (result === 'DUPLICATE') {
    console.error(`[payments] Duplicate payment: ${payment.reference} was completed for an order that is already paid. It needs a refund.`)
    adminAlerts().events.duplicatePayment(payment, { actorId })
  }
  return result
}

/** Applies what the provider said to one attempt. */
async function settle(payment, check, { abandoned = false, actorId = null } = {}) {
  if (check.state === 'PAID') return markPaid(payment, check, { actorId })
  if (payment.status !== 'INITIATED') return 'UNCHANGED'

  let next = null
  let closedBy = null
  if (check.state === 'CANCELLED' || check.state === 'EXPIRED' || check.state === 'FAILED') next = check.state
  else if (check.state === 'NOT_FOUND' || check.state === 'PENDING') {
    // The provider has not finished with it: the customer may still be on its page,
    // unless they came back through the failure address or the attempt is old.
    const age = Date.now() - new Date(payment.created_at).getTime()
    if (abandoned) [next, closedBy] = ['CANCELLED', 'customer_return']
    else if (age > (check.state === 'NOT_FOUND' ? UNKNOWN_STALE_MS : PENDING_STALE_MS)) [next, closedBy] = ['EXPIRED', 'stale']
  }
  if (!next) return 'UNCHANGED'

  await prisma.$transaction(async (tx) => {
    const closed = await tx.payment.updateMany({
      where: { id: payment.id, status: 'INITIATED' },
      data: { status: next, provider_response: closedBy ? { ...check.summary, closed_by: closedBy } : check.summary },
    })
    // Only the request that closed the attempt writes the order's history line.
    if (closed.count === 1 && payment.order_id) {
      await orderEvents.recordOrderEvent(tx, { orderId: payment.order_id, code: 'PAYMENT_FAILED', detail: { provider: payment.provider, reason: next, reference: payment.reference } })
    }
  })
  return next
}

/**
 * Checks the attempts of one order or plan purchase that could still turn out paid: the open
 * ones, and recent ones we closed ourselves while the provider had not finished with them.
 * Provider outages are skipped.
 */
async function recheckOpenPayments(target) {
  const recent = await prisma.payment.findMany({
    where: { ...targetWhere(target), status: { in: ['INITIATED', 'CANCELLED', 'EXPIRED'] } },
    orderBy: { created_at: 'desc' },
    take: 12,
  })
  const closedByUs = (payment) => payment.status !== 'INITIATED'
    && Boolean(payment.provider_response?.closed_by)
    && Date.now() - new Date(payment.created_at).getTime() < RECHECK_CLOSED_MS
  const open = recent.filter((payment) => payment.status === 'INITIATED' || closedByUs(payment)).slice(0, MAX_OPEN_CHECKS)
  let unreachable = false
  for (const payment of open) {
    try {
      const result = await settle(payment, await checkWithProvider(payment))
      if (result === 'PAID_NOW' || result === 'ALREADY_PAID') break
    } catch (err) {
      if (err.status !== 502 && err.status !== 503 && err.status !== 409) throw err
      unreachable = true
    }
  }
  return { latest: open.find((payment) => payment.status === 'INITIATED') || null, unreachable }
}

/* ── What the routes call ────────────────────────────────────────────────── */

/** What an order lets a payment be started for: { amount, name }. Refuses anything that is not an unpaid online order. */
async function orderToPay(userId, orderId, provider) {
  // Whose order it is comes first, so an order that is not the caller's is a plain 404 whatever else is true.
  let order = await findOwnOrder(userId, orderId)
  const refuse = (current) => {
    if (current.status === 'CANCELLED') throw fail(409, 'This order was cancelled and cannot be paid')
    if (current.payment_status === 'PAID') throw fail(409, 'This order is already paid', 'ALREADY_PAID')
    if (current.payment_method === 'COD') throw fail(409, 'This order is paid in cash on delivery')
    if (current.payment_method === 'BANK_TRANSFER') throw fail(409, 'This order is paid by bank transfer. Upload your transfer slip from the Orders page.')
  }
  refuse(order)

  // An earlier attempt may have gone through after the customer closed the tab.
  await recheckOpenPayments({ kind: ORDER, id: order.id })
  order = await findOwnOrder(userId, orderId)
  refuse(order)

  const { amount, priced } = amountToCharge(order)
  if (priced) await prisma.printingOrder.update({ where: { id: order.id }, data: { total_amount: amount } })
  return {
    amount,
    name: `QRCard Print Order ${order.id.slice(0, 8).toUpperCase()}`,
    chosen: async () => {
      if (order.payment_method !== provider) await prisma.printingOrder.update({ where: { id: order.id }, data: { payment_method: provider } })
    },
  }
}

/** The same for a plan purchase: only one that is still pending and was started for an online method. */
async function purchaseToPay(userId, purchaseId, provider) {
  let purchase = await findOwnPurchase(userId, purchaseId)
  const refuse = (current) => {
    if (current.status === 'PAID') throw fail(409, 'This plan purchase is already paid', 'ALREADY_PAID')
    if (current.status !== 'PENDING') throw fail(409, 'This plan purchase is closed. Start a new one from Plans & Billing.')
    if (current.payment_method === 'BANK_TRANSFER') throw fail(409, 'This purchase is paid by bank transfer. Upload your transfer slip from Plans & Billing.')
  }
  refuse(purchase)

  await recheckOpenPayments({ kind: PLAN_PURCHASE, id: purchase.id })
  purchase = await findOwnPurchase(userId, purchaseId)
  refuse(purchase)

  // The price is the purchase's own; only whether the plan can still be given is asked again.
  const plan = await prisma.plan.findUnique({ where: { id: purchase.plan_id }, select: { is_active: true, kind: true } })
  // A purchase for a team (team_id) is of a TEAM plan; any other is of an ACCOUNT plan.
  if (!plan || !plan.is_active || plan.kind !== (purchase.team_id ? 'TEAM' : 'ACCOUNT')) throw fail(409, 'This plan is no longer on sale. Cancel this purchase and choose another plan.')

  return {
    amount: purchaseAmountToCharge(purchase),
    name: `QRCard ${purchase.plan_name} Plan, ${purchaseRules.monthsWord(purchase.months)}`.slice(0, 100),
    chosen: async () => {
      if (purchase.payment_method !== provider) await prisma.planPurchase.updateMany({ where: { id: purchase.id, status: 'PENDING' }, data: { payment_method: provider } })
    },
  }
}

/**
 * Starts a payment for one of the caller's own unpaid online orders, or for one of their own
 * pending plan purchases: `body` names exactly one of order_id / plan_purchase_id.
 * `clientBase` is the trusted address of the site (config/origins.js).
 */
async function initiatePayment(userId, body, clientBase) {
  const { provider } = body
  const target = requestTarget(body)
  if (!target) throw fail(400, 'Send either order_id or plan_purchase_id')

  // Ownership is decided first, for both kinds: somebody else's record is a plain 404 whatever else is true.
  if (target.kind === ORDER) await findOwnOrder(userId, target.id)
  else await findOwnPurchase(userId, target.id)

  const config = providerConfig(provider)
  if (!config?.available) {
    throw fail(503, `${config?.label || 'This payment method'} is not set up yet. Choose another payment method.`, 'PROVIDER_UNAVAILABLE')
  }

  const paying = target.kind === ORDER
    ? await orderToPay(userId, target.id, provider)
    : await purchaseToPay(userId, target.id, provider)
  const { amount } = paying
  if (provider === 'KHALTI' && amount <= khalti.MIN_AMOUNT) {
    throw fail(400, 'Khalti only accepts payments above Rs. 10')
  }
  if (!clientBase) throw fail(500, 'The site address is not configured, so the payment cannot be started')

  const payment = await prisma.$transaction(async (tx) => {
    const created = await tx.payment.create({
      data: {
        ...targetColumns(target),
        user_id: userId,
        provider,
        amount,
        reference: newReference(),
        test_mode: config.testMode,
      },
    })
    if (target.kind === ORDER) {
      await orderEvents.recordOrderEvent(tx, { orderId: target.id, code: 'PAYMENT_STARTED', detail: { provider, amount, reference: created.reference }, actor: { type: 'CUSTOMER', id: userId } })
    }
    return created
  })
  await paying.chosen()

  const common = { provider, reference: payment.reference, amount, test_mode: config.testMode }
  // The reference is in the path: eSewa adds "?data=…" and Khalti adds its own query.
  const back = (outcome) => `${clientBase}/payment/${provider.toLowerCase()}/${outcome}/${payment.reference}`

  if (provider === 'ESEWA') {
    const form = esewa.buildForm({ amount, reference: payment.reference, successUrl: back('success'), failureUrl: back('failure') }, config)
    return { ...common, method: 'FORM', url: form.url, fields: form.fields }
  }

  try {
    const started = await khalti.initiate({
      amount,
      reference: payment.reference,
      orderName: paying.name,
      returnUrl: back('return'),
      websiteUrl: clientBase,
    }, config)
    await prisma.payment.update({
      where: { id: payment.id },
      data: { provider_ref: started.pidx, provider_response: { pidx: started.pidx } },
    })
    return { ...common, method: 'REDIRECT', url: started.paymentUrl }
  } catch (err) {
    await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } }).catch(() => {})
    if (target.kind === ORDER) await orderEvents.recordOrderEventSafe({ orderId: target.id, code: 'PAYMENT_FAILED', detail: { provider, reason: 'FAILED', reference: payment.reference } })
    throw err
  }
}

const targetWord = (payment) => (paymentTarget(payment).kind === PLAN_PURCHASE ? 'plan purchase' : 'order')

/** eSewa's signed answer, as the browser brought it back to the success address. */
async function verifyEsewa(userId, { reference, data }) {
  const config = providerConfig('ESEWA')
  if (!config.available) throw fail(503, 'eSewa is not set up yet', 'PROVIDER_UNAVAILABLE')

  const fields = esewa.decodeCallback(data)
  const theirs = String(fields.transaction_uuid || '')
  if (!theirs || (reference && reference !== theirs)) throw fail(400, 'This payment response does not belong to this payment')

  const payment = await findOwnPayment(userId, theirs, 'ESEWA')
  try {
    esewa.verifyCallback(fields, config.secret)
    if (fields.product_code !== config.productCode) throw fail(400, 'This payment response is for a different merchant')
    if (esewa.toPaisa(fields.total_amount) !== payment.amount) throw fail(400, 'This payment response is for a different amount')
  } catch (err) {
    console.warn(`[payments] eSewa response rejected for ${payment.reference}: ${err.message}`)
    throw err
  }

  // A replay of an answer we already acted on: nothing to do.
  if (payment.status === 'PAID') return outcomeFor(payment.id, paymentTarget(payment))

  // The signed answer is only a hint. eSewa's status service decides.
  const check = await checkWithProvider(payment)
  await settle(payment, check)
  return outcomeFor(payment.id, paymentTarget(payment), check.mismatch ? `eSewa reports a payment that does not match this ${targetWord(payment)}. Please contact support.` : undefined)
}

/** The customer came back from Khalti with a pidx. Only Khalti's lookup is believed. */
async function verifyKhalti(userId, { reference, pidx }) {
  const payment = await findOwnPayment(userId, reference, 'KHALTI')
  if (khaltiPidx(payment) !== pidx) throw fail(400, 'This payment response does not belong to this payment')
  if (payment.status === 'PAID') return outcomeFor(payment.id, paymentTarget(payment))

  const check = await checkWithProvider(payment)
  await settle(payment, check)
  return outcomeFor(payment.id, paymentTarget(payment), check.mismatch ? `Khalti reports a payment that does not match this ${targetWord(payment)}. Please contact support.` : undefined)
}

/**
 * Asks the provider again about one attempt (`reference`) or about the open attempts of
 * an order (`order_id`) or a plan purchase (`plan_purchase_id`). `abandoned` says the customer
 * came back through the provider's failure address; it can close an open attempt but never
 * changes what the provider reports.
 */
async function recheckPayment(userId, { reference, abandoned, ...body }) {
  if (reference) {
    const payment = await findOwnPayment(userId, reference)
    if (payment.status !== 'PAID') await settle(payment, await checkWithProvider(payment), { abandoned: abandoned === true })
    return outcomeFor(payment.id, paymentTarget(payment))
  }

  const target = requestTarget(body)
  if (!target) throw fail(400, 'Send one of order_id, plan_purchase_id or reference')
  if (target.kind === ORDER) {
    const order = await findOwnOrder(userId, target.id)
    if (order.payment_status === 'PAID') return outcomeFor(null, target)
  } else {
    const purchase = await findOwnPurchase(userId, target.id)
    if (purchase.status === 'PAID') return outcomeFor(null, target)
  }

  const { latest, unreachable } = await recheckOpenPayments(target)
  const newest = latest || await prisma.payment.findFirst({ where: targetWhere(target), orderBy: { created_at: 'desc' } })
  const result = await outcomeFor(newest?.id || null, target, unreachable ? 'The payment provider could not be reached. Please check again in a moment.' : undefined)
  // Paid through an attempt other than the newest: show that one.
  if (result.outcome === 'PAID' && result.payment?.status !== 'PAID') {
    const paid = await prisma.payment.findFirst({ where: { ...targetWhere(target), status: 'PAID' } })
    result.payment = presentPayment(paid)
  }
  // A target with no attempt at all is simply unpaid, not "confirming".
  if (!newest && result.outcome === 'PENDING') result.outcome = 'FAILED'
  return result
}

/**
 * Admin-only recheck of any online payment attempt by its reference.
 * Calls the provider (eSewa / Khalti) server-to-server and settles the attempt and what it
 * paid for (the order, or the plan purchase and the account's plan) if it is paid.
 */
async function adminRecheckAttempt(reference, adminId = null) {
  const payment = await prisma.payment.findUnique({ where: { reference: String(reference || '').trim() } })
  if (!payment) throw notFound()
  const target = paymentTarget(payment)
  if (payment.status === 'PAID') return outcomeFor(payment.id, target, 'This payment is already settled as Paid.')
  const check = await checkWithProvider(payment)
  const settled = await settle(payment, check, { actorId: adminId })
  const provider = payment.provider === 'ESEWA' ? 'eSewa' : 'Khalti'
  let message = `${provider} status is ${check.summary?.status || check.state}.`
  if (check.mismatch) message = `${payment.provider} reports a payment that does not match this ${targetWord(payment)}'s amount or merchant.`
  else if (settled === 'DUPLICATE') message = `Confirmed with ${provider}, but this ${targetWord(payment)} was already paid another way: this attempt needs a refund.`
  else if (check.state === 'PAID') {
    message = target.kind === PLAN_PURCHASE
      ? `Confirmed with ${provider}: payment settled and the plan activated on the account.`
      : `Confirmed with ${provider}: payment settled and order marked Paid.`
  }
  return outcomeFor(payment.id, target, message)
}

module.exports = {
  listProviders,
  initiatePayment,
  verifyEsewa,
  verifyKhalti,
  recheckPayment,
  adminRecheckAttempt,
  presentPayment,
  summarisePayments,
  recheckOpenPayments,
  // For tests
  markPaid,
  amountToCharge,
  purchaseAmountToCharge,
}
