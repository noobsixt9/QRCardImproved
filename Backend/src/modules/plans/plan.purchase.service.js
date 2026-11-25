/*
 * Buying an account plan, against the database. The rules are in plan.purchase.rules.js, the
 * activation transaction in plan.purchase.activate.js, the online payment itself in
 * payments/payment.service.js (a plan purchase is paid exactly like a print order).
 *
 * What holds here:
 *   - every read and write of a purchase by its buyer is scoped { id, user_id: caller };
 *     somebody else's purchase is "not found";
 *   - an account has at most ONE pending purchase. A second one is refused until the first is
 *     paid or cancelled: replacing it silently could leave a payment in flight at eSewa or
 *     Khalti pointing at a purchase the buyer no longer sees;
 *   - a pending purchase nobody finished is closed after STALE_PENDING_DAYS, lazily, whenever
 *     purchases are listed (there is no scheduler);
 *   - every amount is worked out here (plan.purchase.pricing.js), inside the transaction that
 *     stores it: the unused value of a plan being left, a coupon and store credit come off the
 *     list price in that order. The coupon's use and the credit are taken when the purchase is
 *     started and given back when it is cancelled or closes unpaid (plan.purchase.discounts.js),
 *     exactly as print orders do; a purchase with nothing left to pay is completed at once,
 *     without a payment provider;
 *   - the transfer slip is private: stored under an unguessable name outside /uploads and
 *     handed out only to its buyer and to admins.
 */
const prisma = require('../../config/db')
const { providerConfig, listProviders } = require('../../config/payments')
const { uploadFile, deleteFile, readFile } = require('../../utils/storageService')
const { sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { paginationMeta } = require('../../utils/pagination')
const { LIMITS, FEATURES, enforcing } = require('./plan.config')
const planRules = require('./plan.rules')
const rules = require('./plan.purchase.rules')
const pricing = require('./plan.purchase.pricing')
const discounts = require('./plan.purchase.discounts')
const { activatePurchase, activateInTransaction, announce } = require('./plan.purchase.activate')
const { planProofRejected, planRefunded } = require('./plan.purchase.notices')
const { renewalState } = require('./plan.reminders')
const couponRules = require('../coupons/coupon.rules')
const coupons = require('../coupons/coupon.service')
const rewards = require('../rewards/rewards.service')
const { notify } = require('../notifications/notification.service')
// What a TEAM plan purchase adds to a purchase as it is shown (its team and seats).
const teamPlans = require('./plan.team.service')

const KHALTI_MIN = 10_00
// A purchase may wait its turn behind another one holding the same coupon or account row.
const TX = { maxWait: 15000, timeout: 20000 }

function fail(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) { err.code = code; err.adminCode = code }
  return err
}

const notFound = () => fail(404, 'Plan purchase not found', 'NOT_FOUND')
const iso = (d) => (d ? new Date(d).toISOString() : null)

// payment.service needs this module's neighbours, so it is asked for only when a purchase is rechecked or listed.
const payments = () => require('../payments/payment.service')

/** A purchase as its buyer sees it. Never the slip's address, never a provider's raw answer. */
function presentPurchase(purchase) {
  const pending = purchase.status === 'PENDING'
  return {
    id: purchase.id,
    plan: { id: purchase.plan_id, key: purchase.plan?.key || null, name: purchase.plan_name },
    months: purchase.months,
    billing_period: purchase.billing_period || 'MONTHLY',
    kind: purchase.kind || 'NEW',
    unit_price: purchase.unit_price,
    // How the amount was reached: list_amount - proration_credit - coupon_discount - credit_used = amount.
    list_amount: purchase.list_amount ?? purchase.unit_price * purchase.months,
    proration_credit: purchase.proration_credit || 0,
    coupon_code: purchase.coupon_discount > 0 ? purchase.coupon_code || null : null,
    coupon_discount: purchase.coupon_discount || 0,
    credit_used: purchase.credit_used || 0,
    amount: purchase.amount,
    // Recorded by an admin; the money itself is returned outside the app.
    refunded_amount: purchase.refunded_amount || 0,
    refunded_at: iso(purchase.refunded_at),
    status: purchase.status,
    payment_method: purchase.payment_method,
    paid_at: iso(purchase.paid_at),
    starts_at: iso(purchase.starts_at),
    ends_at: iso(purchase.ends_at),
    has_payment_proof: Boolean(purchase.payment_proof_url),
    payment_proof_at: iso(purchase.payment_proof_at),
    // When an unfinished purchase is closed (never while a transfer slip is waiting to be checked).
    closes_at: pending && !purchase.payment_proof_url
      ? iso(new Date(new Date(purchase.created_at).getTime() + rules.STALE_PENDING_DAYS * 24 * 60 * 60 * 1000))
      : null,
    ...(Array.isArray(purchase.payments) ? { payment: payments().summarisePayments(purchase.payments) } : {}),
    created_at: iso(purchase.created_at),
    // A TEAM plan purchase: { team: { id, name }, seats, line } (plan.team.service.js). Nothing for an account purchase.
    ...teamPlans.teamPurchaseFields(purchase),
  }
}

const WITH_PLAN = { plan: { select: { key: true } }, payments: true }

/**
 * Closes pending purchases that were never finished, for one account or for everyone (the
 * admin list). Each is closed in its own transaction, together with giving back the coupon
 * use and the store credit it was holding.
 */
async function expireStale(userId = null, now = new Date()) {
  const stale = await prisma.planPurchase.findMany({
    where: { ...(userId ? { user_id: userId } : {}), status: 'PENDING', payment_proof_url: null, created_at: { lt: rules.staleBefore(now) } },
    select: { id: true, user_id: true, credit_used: true },
    take: 500,
  })
  let closed = 0
  for (const purchase of stale) {
    closed += await prisma.$transaction(async (tx) => {
      // Only while it is still unpaid and has no slip: a payment or an upload that got there first wins.
      const gate = await tx.planPurchase.updateMany({ where: { id: purchase.id, status: 'PENDING', payment_proof_url: null }, data: { status: 'EXPIRED' } })
      if (gate.count !== 1) return 0
      await discounts.releaseDiscounts(tx, { ...purchase, status: 'EXPIRED' })
      return 1
    })
  }
  return closed
}

async function findOwn(userId, id) {
  const purchase = await prisma.planPurchase.findFirst({ where: { id, user_id: userId }, include: WITH_PLAN })
  if (!purchase) throw notFound()
  return purchase
}

/* ── What can be bought ───────────────────────────────────────────────────── */

/** Every plan on sale, in the order of the pricing section. */
async function purchasablePlans() {
  const plans = await prisma.plan.findMany({ where: { is_active: true, kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: { gt: 0 }, is_default: false } })
  // The database narrows; the rule decides (the badge, and anything the query does not say).
  return plans.filter(rules.isPurchasable).sort(planRules.byLandingOrder)
}

/** The payment methods a plan can be paid with, as the checkout shows them (no credentials). */
const paymentMethods = () => listProviders()

const ACCOUNT_FIELDS = { id: true, plan_id: true, plan_expires_at: true, plan: true }

/**
 * What buying `plan` does to the account as it stands: the relation (plan.purchase.rules.js),
 * the kind stored on the purchase, and for a change the unused value of the paid plan being
 * left. Only paid periods that lie inside the account's present assignment count, so a plan an
 * admin gave by hand, or one with no end date, carries no credit.
 */
async function changeContext(db, user, plan, now) {
  const relation = rules.purchaseRelation(user, plan.id, now)
  let proration = { credit: 0, days_left: 0 }
  if (relation === 'switch' && user.plan_expires_at) {
    const until = new Date(user.plan_expires_at).getTime()
    const running = (await discounts.runningPaidPurchases(db, user.id, now, user.plan_id)).filter((row) => new Date(row.ends_at).getTime() <= until)
    proration = pricing.prorationCredit(running, now)
  }
  return { relation, kind: pricing.kindOf(relation), proration }
}

const alreadyOnPlan = (plan) => fail(409, `Your account already has the ${plan.name} plan with no end date, so there is nothing to buy.`, 'ALREADY_ON_PLAN')

/** A plan and term that can be bought, from a request. Throws the refusal otherwise. */
async function planAndTerm({ plan_id: planId, months, billing_period: period }) {
  const plan = await prisma.plan.findUnique({ where: { id: planId } })
  if (!plan) throw fail(404, 'Plan not found', 'PLAN_NOT_FOUND')
  if (!rules.isPurchasable(plan)) throw fail(409, 'This plan is not on sale', 'PLAN_NOT_PURCHASABLE')
  const term = rules.requestedTerm(plan, { months, billing_period: period })
  if (!term) {
    throw period === 'YEARLY'
      ? fail(400, 'Yearly billing is 12 months of a plan that has a yearly price', 'TERM_NOT_ON_SALE')
      : fail(400, `Plans are sold for ${rules.TERMS.join(', ')} months`, 'TERM_NOT_ON_SALE')
  }
  return { plan, term }
}

/** A worked-out price as the checkout shows it. */
function presentQuote({ plan, term, context, price, coupon, balance, period }) {
  return {
    plan: { id: plan.id, key: plan.key, name: plan.name },
    kind: context.kind,
    months: term.months,
    billing_period: term.billing_period,
    unit_price: term.unit_price,
    // The same months at the monthly price, and what yearly billing saves against that.
    full_amount: term.full_amount,
    saving: term.saving,
    list_amount: price.list_amount,
    proration: context.kind === 'CHANGE'
      ? { credit: price.proration_credit, days_left: context.proration.days_left, to_store_credit: price.proration_remainder }
      : null,
    proration_credit: price.proration_credit,
    coupon,
    coupon_discount: price.coupon_discount,
    credit: { available: balance, usable: Math.min(balance, price.due_before_discounts - price.coupon_discount), used: price.credit_used },
    credit_used: price.credit_used,
    amount: price.amount,
    // False: the purchase is completed at once, with no payment method.
    needs_payment: price.amount > 0,
    period: { starts_at: iso(period.starts_at), ends_at: iso(period.ends_at) },
  }
}

/**
 * POST /api/plans/quote: what a purchase would cost this account right now, with a typed coupon
 * and with or without its store credit. Nothing is stored or reserved; a coupon that does not
 * apply is reported in `coupon.problem` and simply left out of the amount.
 */
async function quotePurchase(userId, body, now = new Date()) {
  const { plan, term } = await planAndTerm(body)
  const user = await prisma.user.findUnique({ where: { id: userId }, select: ACCOUNT_FIELDS })
  if (!user) throw fail(404, 'Account not found', 'NOT_FOUND')
  const context = await changeContext(prisma, user, plan, now)
  if (!context.kind && user.plan?.is_active !== false) throw alreadyOnPlan(plan)
  if (!context.kind) { context.kind = 'NEW'; context.relation = 'new' }

  const due = term.amount - Math.min(context.proration.credit, term.amount)
  let coupon = null
  let couponInfo = null
  if (body.coupon_code) {
    // Nothing left to take a coupon off: the code is not looked up, and not used up.
    const checked = due > 0 ? await coupons.checkCoupon(userId, body.coupon_code, due, now) : { problem: 'COUPON_NOTHING_DUE' }
    coupon = checked.coupon || null
    couponInfo = coupon
      ? { code: coupon.code, applied: true, kind: coupon.kind, value: coupon.value }
      : { code: String(body.coupon_code).trim().toUpperCase().slice(0, 20), applied: false, problem: checked.problem, ...(checked.min_amount ? { min_amount: checked.min_amount } : {}) }
  }
  const balance = Math.max(0, await rewards.creditBalance(prisma, userId))
  const price = pricing.pricePurchase({ term, proration: context.proration.credit, coupon, credit: body.use_credit === true ? balance : 0 })
  return presentQuote({ plan, term, context, price, coupon: couponInfo, balance, period: rules.purchasePeriod(user, { plan_id: plan.id, months: term.months }, now) })
}

/**
 * GET /api/plans/purchasable: the plans and terms with their list prices, the caller's plan now
 * and when it ends, their store credit, the payment methods, and their pending purchase if
 * there is one. What a purchase really costs (a change credit, a coupon, credit) is asked for
 * with POST /api/plans/quote.
 */
async function quote(userId, now = new Date()) {
  await expireStale(userId, now)
  const [user, defaultPlan, plans, pending, balance] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: ACCOUNT_FIELDS }),
    prisma.plan.findFirst({ where: { is_default: true, kind: 'ACCOUNT' }, orderBy: { created_at: 'asc' } }),
    purchasablePlans(),
    prisma.planPurchase.findFirst({ where: { user_id: userId, team_id: null, status: 'PENDING' }, orderBy: { created_at: 'desc' }, include: WITH_PLAN }),
    rewards.creditBalance(prisma, userId),
  ])
  if (!user) throw fail(404, 'Account not found', 'NOT_FOUND')
  const effective = planRules.effectivePlan(user, defaultPlan, now)

  return {
    // False: limits are counted but nothing is refused yet, so a paid plan unlocks nothing extra today.
    enforced: enforcing(),
    terms: rules.TERMS,
    stale_days: rules.STALE_PENDING_DAYS,
    auto_renew: false,
    // A coupon and store credit can be used on a plan purchase (POST /api/plans/quote works them out).
    discounts_apply: true,
    credit: { balance: Math.max(0, balance) },
    current: {
      plan_id: effective.plan.id,
      key: effective.plan.key,
      name: effective.plan.name,
      source: effective.source,
      expires_at: iso(effective.expires_at),
      // A plan that is on the account (not the default one) can be ended early by its holder.
      can_end_now: effective.source === 'assigned' && effective.plan.is_default !== true,
    },
    // "Your plan ends on ..." within the reminder window, "it ended on ..." afterwards; null otherwise.
    renewal: renewalState(user, now),
    reminder_days: rules.REMINDER_DAYS,
    config: {
      limits: LIMITS.map(({ key, kind, label, unit }) => ({ key, kind, label, unit })),
      features: FEATURES.map(({ key, label, description }) => ({ key, label, description })),
    },
    plans: plans.map((plan) => {
      const marketing = planRules.resolveMarketing(plan.marketing)
      return {
        id: plan.id,
        key: plan.key,
        name: plan.name,
        name_ne: marketing.name_ne,
        description: plan.description || '',
        description_ne: marketing.description_ne,
        badge: plan.badge || null,
        price_monthly: plan.price_monthly,
        // Per month when a whole year is paid at once; 0 when the plan has no yearly price.
        price_yearly: rules.hasYearlyPrice(plan) ? plan.price_yearly : 0,
        limits: planRules.resolveLimits(plan.limits),
        features: planRules.resolveFeatures(plan.features),
        terms: rules.termPrices(plan),
        // extend | indefinite | switch | new (see purchaseRelation): what buying it does to the plan the account has now.
        relation: rules.purchaseRelation(user, plan.id, now),
      }
    }),
    methods: paymentMethods(),
    pending: pending ? presentPurchase(pending) : null,
  }
}

/* ── Starting, listing, cancelling ────────────────────────────────────────── */

/**
 * POST /api/plans/purchases: a PENDING purchase with the amount worked out here. The payment
 * itself is started afterwards (POST /api/payments/initiate { plan_purchase_id, provider }) or,
 * for a bank transfer, a slip is uploaded and an admin marks it paid. When nothing is left to
 * pay (covered by the change credit, a coupon or store credit) it is completed here, at once.
 *
 * One transaction: the coupon's row is locked, then the buyer's account row (the order print
 * orders use), so the last use of a code and the buyer's credit are each taken exactly once.
 */
async function createPurchase(userId, body, now = new Date()) {
  await expireStale(userId, now)
  const { plan, term } = await planAndTerm(body)
  const method = body.payment_method || null
  const couponCode = body.coupon_code ? couponRules.normaliseCode(body.coupon_code) : null
  if (body.coupon_code && !couponCode) throw couponRules.couponError('COUPON_UNKNOWN')

  let outcome = null
  const created = await prisma.$transaction(async (tx) => {
    // Held until the transaction ends: another purchase (or print order) asking for the same code waits here.
    let coupon = null
    if (couponCode) {
      const locked = await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code = ${couponCode} FOR UPDATE`
      if (locked.length === 0) throw couponRules.couponError('COUPON_UNKNOWN')
      coupon = await tx.coupon.findUnique({ where: { id: locked[0].id } })
    }
    // One at a time per account: two "Buy" requests at once cannot both find no pending purchase,
    // and neither can spend the same store credit.
    await rewards.lockUser(tx, userId)
    const user = await tx.user.findUnique({ where: { id: userId }, select: ACCOUNT_FIELDS })
    if (!user) throw fail(404, 'Account not found', 'NOT_FOUND')
    const context = await changeContext(tx, user, plan, now)
    if (!context.kind && user.plan?.is_active !== false) throw alreadyOnPlan(plan)
    if (!context.kind) context.kind = 'NEW'
    const open = await tx.planPurchase.count({ where: { user_id: userId, team_id: null, status: 'PENDING' } })
    if (open > 0) {
      throw fail(409, 'You already have a plan purchase waiting for payment. Finish or cancel it before starting another.', 'PURCHASE_PENDING')
    }

    const due = term.amount - Math.min(context.proration.credit, term.amount)
    if (coupon) {
      if (due <= 0) coupon = null
      else {
        const userUses = await tx.couponRedemption.count({ where: { coupon_id: coupon.id, user_id: userId } })
        const problem = couponRules.couponProblem(coupon, { subtotal: due, userUses, now })
        if (problem) throw couponRules.couponError(problem, coupon)
      }
    }
    const balance = body.use_credit === true ? Math.max(0, await rewards.creditBalance(tx, userId)) : 0
    const price = pricing.pricePurchase({ term, proration: context.proration.credit, coupon, credit: balance })

    // The buyer agreed to an amount on the page: a different one is never charged silently.
    if (body.expected_amount !== undefined && body.expected_amount !== price.amount) {
      const err = fail(409, 'The price changed while you were checking out. Check the new amount and confirm again.', 'PRICE_CHANGED')
      err.details = { amount: price.amount }
      throw err
    }
    if (price.amount > 0) {
      if (!method) throw fail(400, 'Choose a payment method', 'METHOD_REQUIRED')
      const config = providerConfig(method)
      if (!config?.available) {
        throw fail(503, `${config?.label || 'This payment method'} is not set up yet. Choose another payment method.`, 'PROVIDER_UNAVAILABLE')
      }
      if (method === 'KHALTI' && price.amount <= KHALTI_MIN) throw fail(400, 'Khalti only accepts payments above Rs. 10', 'KHALTI_MINIMUM')
    }

    const row = await tx.planPurchase.create({
      data: {
        user_id: userId,
        plan_id: plan.id,
        months: term.months,
        billing_period: term.billing_period,
        kind: context.kind,
        unit_price: term.unit_price,
        list_amount: price.list_amount,
        proration_credit: price.proration_credit,
        coupon_code: price.coupon_code,
        coupon_discount: price.coupon_discount,
        credit_used: price.credit_used,
        amount: price.amount,
        plan_name: plan.name,
        payment_method: price.amount > 0 ? method : rules.NO_PAYMENT,
      },
    })
    if (coupon && price.coupon_discount > 0) {
      await discounts.recordCouponUse(tx, coupon, { userId, purchaseId: row.id, amount: price.coupon_discount })
    }
    await discounts.spendCredit(tx, { userId, purchaseId: row.id, amount: price.credit_used })

    // Nothing left to pay: it is paid now, in this same transaction, with no provider involved.
    if (price.amount === 0) outcome = await activateInTransaction(tx, row.id, { now, changeRemainder: price.proration_remainder })
    return tx.planPurchase.findUnique({ where: { id: row.id }, include: WITH_PLAN })
  }, TX)
  if (outcome) await announce(outcome)
  return { ...presentPurchase(created), completed: created.status === 'PAID', store_credit_added: outcome?.changeRemainder || 0 }
}

/** GET /api/plans/purchases: the caller's own purchases, newest first. */
async function listPurchases(userId, now = new Date()) {
  await expireStale(userId, now)
  const rows = await prisma.planPurchase.findMany({
    where: { user_id: userId },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    take: 50,
    include: WITH_PLAN,
  })
  return (await teamPlans.attachTeamNames(rows)).map(presentPurchase)
}

/**
 * Cancels one of the caller's own pending purchases. The provider is asked first about any
 * online attempt still open, so a purchase that was in fact paid is activated, not cancelled.
 */
async function cancelPurchase(userId, id) {
  let purchase = await findOwn(userId, id)
  if (purchase.status === 'PENDING' && rules.ONLINE_METHODS.includes(purchase.payment_method)) {
    await payments().recheckOpenPayments({ kind: 'PLAN_PURCHASE', id: purchase.id }).catch(() => {})
    purchase = await findOwn(userId, id)
  }
  if (purchase.status === 'PAID') throw fail(409, 'This purchase is already paid and cannot be cancelled', 'ALREADY_PAID')
  if (purchase.status !== 'PENDING') throw fail(409, 'This purchase is already closed')

  // The purchase closes and its coupon use and store credit go back together, or not at all.
  const closed = await prisma.$transaction(async (tx) => {
    const gate = await tx.planPurchase.updateMany({
      where: { id, user_id: userId, status: 'PENDING' },
      data: { status: 'CANCELLED', payment_proof_url: null, payment_proof_at: null },
    })
    if (gate.count !== 1) return false
    await discounts.releaseDiscounts(tx, { ...purchase, status: 'CANCELLED' })
    return true
  })
  if (!closed) throw fail(409, 'This purchase changed while it was being cancelled. Refresh and check it again.')
  if (purchase.payment_proof_url) await deleteFile(purchase.payment_proof_url).catch(() => {})

  // Attempts still open are closed as ours ("closed_by"), so the provider is still asked about
  // them for a day: money that arrives after all is not lost (payment.service settle()).
  for (const payment of purchase.payments.filter((p) => p.status === 'INITIATED')) {
    const kept = payment.provider_response && typeof payment.provider_response === 'object' ? payment.provider_response : {}
    await prisma.payment.updateMany({
      where: { id: payment.id, status: 'INITIATED' },
      data: { status: 'CANCELLED', provider_response: { ...kept, closed_by: 'customer_cancel' } },
    })
  }
  return presentPurchase(await findOwn(userId, id))
}

/* ── Ending a plan early ──────────────────────────────────────────────────── */

/**
 * POST /api/plans/end-now: the holder takes the plan off their own account at once. The
 * account is on the default plan from this moment; the paid periods still running end now.
 * NOTHING is refunded by this: a refund is a separate decision an admin records.
 */
async function endPlanNow(userId, now = new Date()) {
  return prisma.$transaction(async (tx) => {
    await rewards.lockUser(tx, userId)
    const [user, defaultPlan] = await Promise.all([
      tx.user.findUnique({ where: { id: userId }, select: ACCOUNT_FIELDS }),
      tx.plan.findFirst({ where: { is_default: true, kind: 'ACCOUNT' }, orderBy: { created_at: 'asc' } }),
    ])
    if (!user) throw fail(404, 'Account not found', 'NOT_FOUND')
    const effective = planRules.effectivePlan(user, defaultPlan, now)
    if (effective.source !== 'assigned' || effective.plan.is_default === true) {
      throw fail(409, 'Your account is not on a plan that can be ended', 'NO_PLAN_TO_END')
    }
    const open = await tx.planPurchase.count({ where: { user_id: userId, team_id: null, status: 'PENDING' } })
    if (open > 0) throw fail(409, 'You have a plan purchase waiting for payment. Finish or cancel it before ending your plan.', 'PURCHASE_PENDING')

    await discounts.endPeriodsNow(tx, await discounts.runningPaidPurchases(tx, userId, now), now)
    await tx.user.update({
      where: { id: userId },
      data: { plan_id: null, plan_expires_at: null, plan_note: `${String(effective.plan.name).slice(0, 60)} ended early by the account holder on ${rules.longDay(now)}; nothing was refunded`.slice(0, 200) },
    })
    return { ended: { plan_id: effective.plan.id, key: effective.plan.key, name: effective.plan.name }, ended_at: iso(now), refunded: false }
  })
}

/* ── Bank transfer slip ───────────────────────────────────────────────────── */

/** Saves (or replaces) the slip of one of the caller's own pending bank transfer purchases. */
async function savePaymentProof(userId, id, file) {
  if (!file?.buffer?.length) throw fail(400, 'Choose a photo or screenshot of your transfer slip')
  const type = sniffType(file.buffer)
  if (!IMAGE_TYPES.includes(type)) throw fail(400, 'The file is not a JPEG, PNG or WebP image')

  const purchase = await findOwn(userId, id)
  if (purchase.payment_method !== 'BANK_TRANSFER') throw fail(409, 'This purchase is not paid by bank transfer')
  if (purchase.status === 'PAID') throw fail(409, 'This purchase is already paid, so its proof can no longer be changed')
  if (purchase.status !== 'PENDING') throw fail(409, 'This purchase is closed. Start a new one from Plans & Billing.')

  let stored
  try {
    stored = await uploadFile('payment-proofs', userId, { buffer: file.buffer, mimetype: type }, { unguessable: true })
  } catch (cause) {
    console.error('Plan payment proof could not be stored:', cause)
    throw fail(500, 'The file could not be saved. Please try again.')
  }

  // Only while still pending: a slip must not change under a purchase an admin has just checked.
  const saved = await prisma.planPurchase.updateMany({
    where: { id, user_id: userId, payment_method: 'BANK_TRANSFER', status: 'PENDING' },
    data: { payment_proof_url: stored.url, payment_proof_at: new Date() },
  })
  if (saved.count !== 1) {
    await deleteFile(stored.url).catch(() => {})
    throw fail(409, 'This purchase can no longer take a payment proof')
  }
  if (purchase.payment_proof_url) await deleteFile(purchase.payment_proof_url).catch(() => {})
  // The admins' bell (admin/admin.alerts.js), for the first slip only: a replaced one is still
  // the same check waiting. Not waited for.
  else require('../admin/admin.alerts').events.planProofUploaded(purchase)
  return presentPurchase(await findOwn(userId, id))
}

async function readProof(purchase) {
  if (!purchase.payment_proof_url) throw fail(404, 'This purchase has no payment proof', 'NOT_FOUND')
  const buffer = await readFile(purchase.payment_proof_url)
  const type = buffer ? sniffType(buffer) : null
  if (!buffer || !IMAGE_TYPES.includes(type)) throw fail(404, 'The payment proof for this purchase could not be found', 'NOT_FOUND')
  return { buffer, type }
}

const getOwnPaymentProof = async (userId, id) => readProof(await findOwn(userId, id))

/** One of the caller's own PAID purchases, with what the receipt needs. */
async function getOwnPaidPurchase(userId, id) {
  const purchase = await prisma.planPurchase.findFirst({
    where: { id, user_id: userId },
    include: { payments: true, user: { select: { username: true, email: true, phone: true, profile: { select: { full_name: true } } } } },
  })
  if (!purchase) throw notFound()
  if (purchase.status !== 'PAID') throw fail(409, 'A receipt is available once this purchase is paid')
  return teamPlans.attachTeamNames(purchase)
}

/* ── Admin ────────────────────────────────────────────────────────────────── */

const ADMIN_INCLUDE = {
  plan: { select: { key: true } },
  payments: true,
  user: { select: { id: true, username: true, email: true, phone: true, profile: { select: { full_name: true } } } },
}

function presentAdminPurchase(purchase, names = new Map()) {
  const paidBy = Array.isArray(purchase.payments) ? purchase.payments.find((p) => p.status === 'PAID') : null
  return {
    ...presentPurchase(purchase),
    // Paid through a provider's sandbox: no real money moved.
    test_mode: Boolean(paidBy?.test_mode),
    // Admins only: how the refund was sent and who recorded it.
    refund_note: purchase.refund_note || null,
    refunded_by_name: purchase.refunded_by ? names.get(purchase.refunded_by) || null : null,
    refundable: purchase.status === 'PAID' ? pricing.refundable(purchase) : 0,
    user: purchase.user
      ? { id: purchase.user.id, username: purchase.user.username, email: purchase.user.email || '', phone: purchase.user.phone || '', full_name: purchase.user.profile?.full_name || '' }
      : null,
  }
}

/** The filter for "real plan revenue": paid, and not through a provider's sandbox. */
const SANDBOX_PAID = { payments: { some: { status: 'PAID', test_mode: true } } }

/**
 * Plan purchases in figures, kept apart from print order revenue:
 * { paid: { amount, gross, refunded, purchases }, sandbox: { ... }, refunds: { amount, purchases }, pending, proofs }.
 * `amount` is what was kept: the money paid (`gross`) minus the refunds admins recorded
 * (`refunded`). Store credit and coupons were never money, so they are in neither.
 */
async function purchaseSummary() {
  const sum = (where) => prisma.planPurchase.aggregate({ where, _sum: { amount: true, refunded_amount: true }, _count: { _all: true } })
  const figures = (row) => {
    const gross = row._sum.amount || 0
    const refunded = row._sum.refunded_amount || 0
    return { amount: gross - refunded, gross, refunded, purchases: row._count._all }
  }
  const [paid, sandbox, refunds, pending, proofs] = await Promise.all([
    sum({ status: 'PAID', NOT: SANDBOX_PAID }),
    sum({ status: 'PAID', ...SANDBOX_PAID }),
    prisma.planPurchase.aggregate({ where: { status: 'PAID', refunded_amount: { gt: 0 }, NOT: SANDBOX_PAID }, _sum: { refunded_amount: true }, _count: { _all: true } }),
    prisma.planPurchase.count({ where: { status: 'PENDING' } }),
    prisma.planPurchase.count({ where: { status: 'PENDING', payment_method: 'BANK_TRANSFER', payment_proof_url: { not: null } } }),
  ])
  return {
    paid: figures(paid),
    sandbox: figures(sandbox),
    refunds: { amount: refunds._sum.refunded_amount || 0, purchases: refunds._count._all },
    pending,
    proofs,
  }
}

/** GET /api/admin/plan-purchases */
async function adminList({ status, method, q, proof, refunded, page, limit }, now = new Date()) {
  await expireStale(null, now)
  const and = []
  if (status) and.push({ status })
  if (method) and.push({ payment_method: method })
  if (proof) and.push({ status: 'PENDING', payment_method: 'BANK_TRANSFER', payment_proof_url: { not: null } })
  if (refunded) and.push({ refunded_amount: { gt: 0 } })
  if (q) {
    const contains = { contains: q, mode: 'insensitive' }
    and.push({
      OR: [
        { plan_name: contains },
        { user: { is: { username: contains } } },
        { user: { is: { email: contains } } },
        { user: { is: { phone: contains } } },
        { user: { is: { profile: { is: { full_name: contains } } } } },
      ],
    })
  }
  const where = and.length ? { AND: and } : {}
  const [rows, total, summary] = await Promise.all([
    prisma.planPurchase.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], include: ADMIN_INCLUDE }),
    prisma.planPurchase.count({ where }),
    purchaseSummary(),
  ])
  const names = await adminNames(rows)
  await teamPlans.attachTeamNames(rows)
  return { items: rows.map((row) => presentAdminPurchase(row, names)), meta: paginationMeta(total, page, limit), summary, enforced: enforcing(), stale_days: rules.STALE_PENDING_DAYS }
}

/** The usernames of the admins who recorded refunds on these purchases (an account may be gone since). */
async function adminNames(rows) {
  const ids = [...new Set(rows.map((row) => row.refunded_by).filter(Boolean))]
  if (!ids.length) return new Map()
  const admins = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } })
  return new Map(admins.map((admin) => [admin.id, admin.username]))
}

const presentOneAdmin = async (purchase) => presentAdminPurchase(purchase, await adminNames([purchase]))

async function adminFind(id) {
  const purchase = await prisma.planPurchase.findUnique({ where: { id }, include: ADMIN_INCLUDE })
  if (!purchase) throw notFound()
  return teamPlans.attachTeamNames(purchase)
}

const adminPaymentProof = async (id) => readProof(await adminFind(id))

/**
 * An admin has checked the bank transfer and marks the purchase paid: the same activation
 * transaction an online payment runs. eSewa and Khalti purchases are never marked here: only
 * the provider's own confirmation settles those. A purchase that expired while the buyer was
 * at the bank can still be marked paid; a cancelled one cannot.
 */
async function adminMarkPaid(id, admin) {
  const purchase = await adminFind(id)
  if (purchase.status === 'PAID') throw fail(409, 'This purchase is already paid', 'ALREADY_PAID')
  if (purchase.payment_method !== 'BANK_TRANSFER') {
    throw fail(422, 'eSewa and Khalti payments are confirmed by the provider and cannot be marked paid by hand', 'NOT_BANK_TRANSFER')
  }
  if (purchase.status === 'CANCELLED') throw fail(422, 'The buyer cancelled this purchase, so it cannot be marked paid', 'PURCHASE_CANCELLED')

  const result = await activatePurchase(id, { from: ['PENDING', 'EXPIRED'], markedBy: admin?.email || admin?.username || admin?.id || 'an admin' })
  if (result !== 'PAID_NOW') throw fail(409, 'This purchase changed while it was being marked paid. Refresh and check it again.', 'PURCHASE_CHANGED')
  return presentOneAdmin(await adminFind(id))
}

/** Rejects an unreadable or wrong-amount slip so the buyer can upload a new one. The file is removed. */
async function adminRejectProof(id, { note }, admin) {
  const purchase = await adminFind(id)
  if (purchase.status !== 'PENDING' || purchase.payment_method !== 'BANK_TRANSFER') {
    throw fail(409, 'Only a pending bank transfer purchase has a slip to reject', 'NOT_REJECTABLE')
  }
  if (!purchase.payment_proof_url) throw fail(409, 'This purchase has no transfer slip to reject', 'NO_PROOF')

  const gate = await prisma.planPurchase.updateMany({
    where: { id, status: 'PENDING', payment_method: 'BANK_TRANSFER', payment_proof_url: purchase.payment_proof_url },
    data: { payment_proof_url: null, payment_proof_at: null },
  })
  if (gate.count !== 1) throw fail(409, 'This purchase changed while the transfer slip was being rejected. Refresh and check it again.', 'PURCHASE_CHANGED')

  await deleteFile(purchase.payment_proof_url).catch(() => {})
  // Who rejected it is kept with the notification (PlanPurchase has no note of its own).
  await notify(purchase.user_id, planProofRejected({ purchase, note, adminId: admin?.id || null }))
  return presentOneAdmin(await adminFind(id))
}

/**
 * POST /api/admin/plan-purchases/:id/refund: records a refund of a PAID purchase. It moves no
 * money: the admin has sent (or will send) the money by hand, outside the app.
 *
 *   amount     paisa, at most what was paid and not yet refunded (so several part refunds add up
 *              to the payment and never pass it)
 *   end_plan   take the plan off the account now. Left out, it is true for a refund of everything
 *              that was still refundable.
 *
 * The same share of the store credit used on the purchase goes back to the buyer's balance.
 * One transaction, behind the buyer's account lock, so two refunds at once are taken in turn.
 */
async function adminRefund(id, { amount, note, end_plan: endPlan }, admin, now = new Date()) {
  const result = await prisma.$transaction(async (tx) => {
    const found = await tx.planPurchase.findUnique({ where: { id }, select: { user_id: true } })
    if (!found) throw notFound()
    await rewards.lockUser(tx, found.user_id)
    // Read after the lock: the row as the last committed refund left it.
    const purchase = await tx.planPurchase.findUnique({ where: { id } })
    const problem = pricing.refundProblem(purchase, amount)
    if (problem) throw fail(problem.status, problem.message, problem.code)
    // A plan change waiting for payment already counts this account's unused value: refunding
    // under it would give the same money back twice.
    const changing = await tx.planPurchase.count({ where: { user_id: purchase.user_id, status: 'PENDING', kind: 'CHANGE', proration_credit: { gt: 0 } } })
    if (changing > 0) {
      throw fail(409, 'This account has a plan change waiting for payment that already counts the unused value of its plan. It must be paid, cancelled or closed before a refund is recorded.', 'CHANGE_PENDING')
    }

    const full = amount === pricing.refundable(purchase)
    const gate = await tx.planPurchase.updateMany({
      where: { id, status: 'PAID', refunded_amount: purchase.refunded_amount },
      data: {
        refunded_amount: { increment: amount },
        refunded_at: now,
        refunded_by: admin?.id || null,
        refund_note: [purchase.refund_note, note].filter(Boolean).join(' | ').slice(-500),
      },
    })
    if (gate.count !== 1) throw fail(409, 'This purchase changed while the refund was being recorded. Refresh and check it again.', 'PURCHASE_CHANGED')

    const held = await discounts.heldCredit(tx, purchase)
    const creditReturned = await discounts.returnCredit(tx, purchase, {
      amount: pricing.creditToReturn(purchase, amount, held),
      note: `Returned with the refund of plan purchase #${String(id).slice(0, 8).toUpperCase()}`,
    })

    // Ending the plan: only an account's own plan, and only while this purchase's plan is the one it is on.
    let ended = false
    if ((endPlan ?? full) && !purchase.team_id) {
      const user = await tx.user.findUnique({ where: { id: purchase.user_id }, select: { plan_id: true, plan_expires_at: true } })
      const running = user?.plan_id === purchase.plan_id && (!user.plan_expires_at || new Date(user.plan_expires_at) > now)
      if (running) {
        await discounts.endPeriodsNow(tx, await discounts.runningPaidPurchases(tx, purchase.user_id, now), now)
        await tx.user.update({
          where: { id: purchase.user_id },
          data: { plan_id: null, plan_expires_at: null, plan_note: `${String(purchase.plan_name).slice(0, 60)} ended on ${rules.longDay(now)} with a refund recorded by ${String(admin?.username || admin?.email || 'an admin').slice(0, 60)}`.slice(0, 200) },
        })
        ended = true
      }
    }
    return { purchase, creditReturned, ended }
  })

  await notify(result.purchase.user_id, planRefunded(result.purchase, { amount, creditReturned: result.creditReturned, ended: result.ended, at: now }))
  return { ...(await presentOneAdmin(await adminFind(id))), credit_returned: result.creditReturned, plan_ended: result.ended }
}

/** The newest purchase of one account, for the admin's user sheet. Null when it has none. */
async function lastPurchaseOf(userId) {
  const purchase = await prisma.planPurchase.findFirst({ where: { user_id: userId }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], include: WITH_PLAN })
  return purchase ? presentPurchase(purchase) : null
}

module.exports = {
  fail,
  presentPurchase,
  expireStale,
  purchasablePlans,
  quote,
  quotePurchase,
  createPurchase,
  endPlanNow,
  adminRefund,
  listPurchases,
  cancelPurchase,
  savePaymentProof,
  getOwnPaymentProof,
  getOwnPaidPurchase,
  purchaseSummary,
  adminList,
  adminPaymentProof,
  adminMarkPaid,
  adminRejectProof,
  lastPurchaseOf,
}
