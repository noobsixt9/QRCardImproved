/*
 * The coupon use and the store credit of a plan purchase, against the database. Every function
 * runs INSIDE the caller's transaction (`tx`), next to the change of the purchase row itself.
 *
 * They follow what print orders do (coupons/coupon.service.js, rewards/rewards.service.js):
 *   - a coupon's use and the credit spent are taken when the purchase is STARTED, and given
 *     back when it is cancelled or closes unpaid;
 *   - the coupon's row is locked before it is counted (coupon.service lockCoupon) and the
 *     buyer's account row before a balance is read (rewards.service lockUser), so the last use
 *     of a code is taken once and a balance is never spent twice. Locks are always taken in
 *     that order (coupon, then account), the same order placing a print order takes them;
 *   - the ledger is the truth: what a purchase still holds is the sum of its own rows.
 *
 * Credit rows of a purchase carry `plan_purchase_id` and one of these reasons:
 *   PLAN_SPENT           negative: store credit used on the purchase
 *   PLAN_REFUNDED        positive: that credit given back (cancelled, closed unpaid, refunded)
 *   PLAN_CHANGE_CREDIT   positive: unused value of the plan that was left, beyond what the new
 *                        term cost (see plan.purchase.pricing.js)
 */
const { lockUser, creditBalance } = require('../rewards/rewards.service')

const HELD_REASONS = ['PLAN_SPENT', 'PLAN_REFUNDED']
const ref = (id) => String(id).slice(0, 8).toUpperCase()

/** After coupon.service lockCoupon(): records the use on this purchase. */
async function recordCouponUse(tx, coupon, { userId, purchaseId, amount }) {
  await tx.couponRedemption.create({ data: { coupon_id: coupon.id, user_id: userId, plan_purchase_id: purchaseId, amount } })
  await tx.coupon.update({ where: { id: coupon.id }, data: { used_count: { increment: 1 } } })
}

/** Gives a purchase's coupon use back. used_count goes down by exactly the rows removed, so twice releases once. */
async function releaseCouponUse(tx, purchaseId) {
  const rows = await tx.couponRedemption.findMany({ where: { plan_purchase_id: purchaseId }, select: { id: true, coupon_id: true } })
  let released = 0
  for (const row of rows) {
    const removed = await tx.couponRedemption.deleteMany({ where: { id: row.id } })
    if (removed.count !== 1) continue
    await tx.coupon.updateMany({ where: { id: row.coupon_id, used_count: { gt: 0 } }, data: { used_count: { decrement: 1 } } })
    released += 1
  }
  return released
}

/** The buyer's account row must already be locked. Writes the negative row. */
async function spendCredit(tx, { userId, purchaseId, amount }) {
  if (!Number.isInteger(amount) || amount <= 0) return
  await tx.credit.create({
    data: { user_id: userId, amount: -amount, reason: 'PLAN_SPENT', plan_purchase_id: purchaseId, note: `Used on plan purchase #${ref(purchaseId)}` },
  })
}

/** What a purchase still holds of the buyer's credit: spent minus already given back. Never negative. */
async function heldCredit(tx, purchase) {
  const sum = await tx.credit.aggregate({ where: { user_id: purchase.user_id, plan_purchase_id: purchase.id, reason: { in: HELD_REASONS } }, _sum: { amount: true } })
  return Math.max(0, -(sum._sum.amount || 0))
}

/**
 * Gives back up to `amount` of the credit a purchase holds (all of it when `amount` is not
 * given). Locks the buyer's ledger first. Resolves the paisa returned (0 when it holds none).
 */
async function returnCredit(tx, purchase, { amount = null, note } = {}) {
  if (!Number.isInteger(purchase.credit_used) || purchase.credit_used <= 0) return 0
  await lockUser(tx, purchase.user_id)
  const held = await heldCredit(tx, purchase)
  const back = amount === null ? held : Math.min(held, Math.max(0, amount))
  if (back <= 0) return 0
  await tx.credit.create({
    data: { user_id: purchase.user_id, amount: back, reason: 'PLAN_REFUNDED', plan_purchase_id: purchase.id, note: note || `Returned from plan purchase #${ref(purchase.id)}` },
  })
  return back
}

/** A purchase was cancelled or closed unpaid: its coupon use and its credit go back. */
async function releaseDiscounts(tx, purchase) {
  await releaseCouponUse(tx, purchase.id)
  return returnCredit(tx, purchase, { note: `Returned from ${purchase.status === 'EXPIRED' ? 'unfinished' : 'cancelled'} plan purchase #${ref(purchase.id)}` })
}

/**
 * A purchase is being paid. Normally its coupon use and credit are still held from when it was
 * started and nothing happens here. A provider can however confirm money for a purchase that
 * was cancelled or closed meanwhile, after both were given back: the buyer paid the discounted
 * amount, so they are taken again: the coupon use always (even past its limit), the credit as
 * far as the balance goes. Resolves the paisa of credit that could NOT be taken again.
 */
async function holdDiscountsAgain(tx, purchase) {
  if (purchase.coupon_discount > 0 && purchase.coupon_code) {
    const uses = await tx.couponRedemption.count({ where: { plan_purchase_id: purchase.id } })
    if (uses === 0) {
      const coupon = await tx.coupon.findUnique({ where: { code: purchase.coupon_code } })
      if (coupon) await recordCouponUse(tx, coupon, { userId: purchase.user_id, purchaseId: purchase.id, amount: purchase.coupon_discount })
    }
  }
  if (!(purchase.credit_used > 0)) return 0
  // The caller holds the buyer's account row.
  const missing = purchase.credit_used - await heldCredit(tx, purchase)
  if (missing <= 0) return 0
  const again = Math.min(missing, Math.max(0, await creditBalance(tx, purchase.user_id)))
  await spendCredit(tx, { userId: purchase.user_id, purchaseId: purchase.id, amount: again })
  return missing - again
}

/** The unused value of a plan that was left, beyond what the new term cost: added to the buyer's credit. */
async function creditChangeRemainder(tx, purchase, amount) {
  if (!Number.isInteger(amount) || amount <= 0) return
  await tx.credit.create({
    data: { user_id: purchase.user_id, amount, reason: 'PLAN_CHANGE_CREDIT', plan_purchase_id: purchase.id, note: `Unused value of your previous plan, from plan change #${ref(purchase.id)}` },
  })
}

/** The fields of a purchase the proration and refund rules read. */
const VALUE_FIELDS = { id: true, status: true, plan_id: true, amount: true, credit_used: true, proration_credit: true, refunded_amount: true, starts_at: true, ends_at: true }

/**
 * The account's own paid periods that are still running or still to come at `now` (never a
 * team's). With `planId`, only those of that plan.
 */
function runningPaidPurchases(db, userId, now, planId = null) {
  return db.planPurchase.findMany({
    where: { user_id: userId, team_id: null, status: 'PAID', ends_at: { gt: now }, ...(planId ? { plan_id: planId } : {}) },
    select: VALUE_FIELDS,
    orderBy: { starts_at: 'asc' },
  })
}

/** Ends the given paid periods at `now`: what was not used is no longer on the account. */
async function endPeriodsNow(tx, purchases, now) {
  for (const purchase of purchases) {
    await tx.planPurchase.updateMany({
      where: { id: purchase.id, status: 'PAID', ends_at: { gt: now } },
      data: { ends_at: now, ...(purchase.starts_at && new Date(purchase.starts_at) > now ? { starts_at: now } : {}) },
    })
  }
}

module.exports = {
  recordCouponUse, releaseCouponUse, spendCredit, heldCredit, returnCredit, releaseDiscounts,
  holdDiscountsAgain, creditChangeRemainder, runningPaidPurchases, endPeriodsNow, VALUE_FIELDS,
}
