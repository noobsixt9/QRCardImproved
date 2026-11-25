/*
 * The one transaction that turns a paid plan purchase into the account's plan.
 *
 * It is reached from two places: a provider confirming an online payment
 * (payments/payment.service.js) and an admin marking a bank transfer paid
 * (plan.purchase.service.js). Both get the same guarantees:
 *
 *   - the purchase row is the gate: only the request that flips it to PAID changes anything,
 *     so a verification that runs twice, or two that race, activate the plan once;
 *   - the buyer's account row is locked while the period is worked out, so two purchases of
 *     one account can never both read the same "current expiry";
 *   - the purchase, the payment attempt and the account change together or not at all.
 */
const prisma = require('../../config/db')
const rules = require('./plan.purchase.rules')
const { notify } = require('../notifications/notification.service')
const { planActivated } = require('./plan.purchase.notices')
const discounts = require('./plan.purchase.discounts')

/**
 * The activation itself, inside a transaction the caller already has (`tx`). Resolves
 * { result, activated, until, shortfall }; the caller says so afterwards (announce()).
 * `changeRemainder` is the unused value of the plan being left beyond what the new term cost:
 * it is only ever passed by the request that starts AND completes a covered purchase at once.
 */
async function activateInTransaction(tx, purchaseId, { from = ['PENDING'], payment = null, check = null, markedBy = '', now = new Date(), changeRemainder = 0 } = {}) {
  const gate = await tx.planPurchase.updateMany({
    where: { id: purchaseId, status: { in: from } },
    data: { status: 'PAID', paid_at: now, ...(payment ? { payment_method: payment.provider } : {}) },
  })
  if (gate.count !== 1) {
    if (!payment) return { result: 'ALREADY_PAID' }
    const current = await tx.payment.findUnique({ where: { id: payment.id }, select: { status: true } })
    if (current?.status === 'PAID') return { result: 'ALREADY_PAID' }
    await tx.payment.update({
      where: { id: payment.id },
      data: { provider_ref: check.providerRef, provider_response: { ...check.summary, duplicate: true } },
    })
    return { result: 'DUPLICATE' }
  }

  if (payment) {
    await tx.payment.updateMany({
      where: { id: payment.id, status: { not: 'PAID' } },
      data: { status: 'PAID', paid_at: now, provider_ref: check.providerRef, provider_response: check.summary },
    })
  }

  const purchase = await tx.planPurchase.findUnique({ where: { id: purchaseId } })
  // A TEAM plan purchase goes on the team (its plan, expiry and seats), never on the buyer's account: plan.team.service.js.
  if (purchase.team_id) {
    const team = await require('./plan.team.service').activateTeamPurchase(tx, purchase, { now })
    return { result: 'PAID_NOW', activated: team.activated, until: team.until, notice: team.notice, shortfall: 0, changeRemainder: 0 }
  }
  // Nobody else may work out a period (or spend this account's credit) until this one is written.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${purchase.user_id}::uuid FOR UPDATE`
  // Paid after it was cancelled or closed: its coupon use and credit had been given back.
  const shortfall = await discounts.holdDiscountsAgain(tx, purchase)

  const user = await tx.user.findUnique({
    where: { id: purchase.user_id },
    select: { plan_id: true, plan_expires_at: true, plan: { select: { is_active: true } } },
  })
  const period = rules.purchasePeriod(user, purchase, now)
  // Moving to another plan: the paid periods of the plan being left end now. Their unused value
  // was taken off this purchase when it was started (proration_credit).
  if (period.relation === 'switch') {
    const left = (await discounts.runningPaidPurchases(tx, purchase.user_id, now)).filter((row) => row.id !== purchase.id && row.plan_id !== purchase.plan_id)
    await discounts.endPeriodsNow(tx, left, now)
  }
  await discounts.creditChangeRemainder(tx, purchase, changeRemainder)

  const activated = await tx.planPurchase.update({
    where: { id: purchaseId },
    data: { starts_at: period.starts_at, ends_at: period.ends_at },
  })
  await tx.user.update({
    where: { id: purchase.user_id },
    data: {
      plan_id: purchase.plan_id,
      plan_expires_at: period.plan_expires_at,
      plan_note: rules.purchaseNote(activated, { now, markedBy }),
    },
  })
  return { result: 'PAID_NOW', activated, until: period.plan_expires_at, shortfall, changeRemainder }
}

/** After the transaction has committed: said once, by the request that activated it. */
async function announce(outcome, payment = null, { actorId = null } = {}) {
  if (outcome.result === 'PAID_NOW' && outcome.activated) {
    // A team purchase brings its own words (`notice`, about the team); an account purchase gets the plan notice.
    await notify(outcome.activated.user_id, 'notice' in outcome ? outcome.notice : planActivated(outcome.activated, { until: outcome.until, changeRemainder: outcome.changeRemainder }))
    if (outcome.shortfall > 0) {
      console.error(`[plans] Plan purchase ${outcome.activated.id} was paid after it had been closed; ${outcome.shortfall} paisa of the store credit it used could not be taken again.`)
    }
  }
  if (outcome.result === 'DUPLICATE' && payment) {
    console.error(`[payments] Duplicate payment: ${payment.reference} was completed for a plan purchase that is already paid. It needs a refund.`)
    // The admins' bell (admin/admin.alerts.js): not waited for. `actorId` is the admin who rechecked it, if one did.
    require('../admin/admin.alerts').events.duplicatePayment(payment, { actorId })
  }
}

/**
 * Activates one purchase.
 *   from       the statuses it may be paid from. A provider's confirmation also pays a purchase
 *              that was cancelled or had expired meanwhile: the money was taken for it.
 *   payment    the online attempt that paid it (with `check`, the provider's answer), or null
 *   markedBy   who marked it paid by hand (kept in the account's plan note)
 *
 * Resolves 'PAID_NOW', 'ALREADY_PAID' (this very attempt, or a manual repeat) or 'DUPLICATE'
 * (the purchase was already paid another way and the provider took money for this attempt too).
 */
async function activatePurchase(purchaseId, options = {}) {
  const outcome = await prisma.$transaction((tx) => activateInTransaction(tx, purchaseId, options))
  await announce(outcome, options.payment || null, { actorId: options.actorId || null })
  return outcome.result
}

module.exports = { activatePurchase, activateInTransaction, announce }
