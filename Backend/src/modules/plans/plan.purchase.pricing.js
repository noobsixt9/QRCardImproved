/*
 * What comes off the list price of a plan purchase, and what an admin's refund gives back.
 * Pure: no database, no clock unless passed in. Covered by plan.purchase.pricing.test.js.
 * Money is whole paisa; every division is rounded DOWN, so nothing is ever credited or
 * discounted by a fraction more than it should be.
 *
 * The order things come off (pricePurchase):
 *   list_amount                    the term at its price (plan.purchase.rules.js termPrice)
 *   - proration_credit             CHANGE only: the unused value of the paid plan being left
 *   - coupon_discount              worked out on what is left after the change credit
 *   - credit_used                  store credit, at most what is still owed
 *   = amount                       what a payment provider is asked for; 0 needs no payment
 *
 * Changing plan mid-term (unusedValue / prorationCredit): each paid period of the plan being
 * left is worth what was really paid for it (money kept after refunds + store credit kept +
 * any change credit it was itself bought with; a coupon's discount was never paid, so it is
 * not counted). Its unused value is that × whole days still to run ÷ whole days in the period.
 * It can never be more than was paid. When the unused value is more than the new term costs,
 * the term is covered in full and the rest (`remainder`) is added to the buyer's store credit;
 * nothing is paid out and no time is added.
 */
const { couponAmount } = require('../orders/order.pricing')
const { DAY_MS } = require('./plan.purchase.rules')

const whole = (value) => (Number.isInteger(value) && value > 0 ? value : 0)

/**
 * The store credit a refund of `refundedTotal` paisa (all refunds so far, together) gives back
 * on a purchase: the same share of `credit_used` as the share of the money that was refunded.
 * A full refund gives back all of it.
 */
function creditReturnedAt(purchase, refundedTotal) {
  const paid = whole(purchase?.amount)
  const credit = whole(purchase?.credit_used)
  if (!paid || !credit) return 0
  return Math.floor((credit * Math.min(whole(refundedTotal), paid)) / paid)
}

/** What was really paid for a purchase and is still kept: money, store credit and change credit. */
function paidValue(purchase) {
  if (!purchase) return 0
  const money = Math.max(0, whole(purchase.amount) - whole(purchase.refunded_amount))
  const credit = whole(purchase.credit_used) - creditReturnedAt(purchase, purchase.refunded_amount)
  return money + credit + whole(purchase.proration_credit)
}

/** Whole days in a paid period, and whole days of it still to run at `now` (rounded down). */
function periodDays(purchase, now = new Date()) {
  const start = purchase?.starts_at ? new Date(purchase.starts_at).getTime() : NaN
  const end = purchase?.ends_at ? new Date(purchase.ends_at).getTime() : NaN
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return { total: 0, left: 0 }
  const total = Math.max(1, Math.round((end - start) / DAY_MS))
  const left = Math.floor((end - Math.max(new Date(now).getTime(), start)) / DAY_MS)
  return { total, left: Math.max(0, Math.min(total, left)) }
}

/** The unused value of ONE paid purchase at `now`: paid value × days left ÷ days in the period. */
function unusedValue(purchase, now = new Date()) {
  if (!purchase || purchase.status !== 'PAID') return 0
  const { total, left } = periodDays(purchase, now)
  if (!total || !left) return 0
  return Math.floor((paidValue(purchase) * left) / total)
}

/**
 * The credit for leaving a plan mid-term: the unused value of every paid period of it that is
 * still running or still to come (an extension bought in advance). { credit, days_left }.
 */
function prorationCredit(purchases, now = new Date()) {
  let credit = 0
  let days = 0
  for (const purchase of purchases || []) {
    const value = unusedValue(purchase, now)
    if (value <= 0) continue
    credit += value
    days += periodDays(purchase, now).left
  }
  return { credit, days_left: days }
}

/** NEW | EXTEND | CHANGE for a relation of plan.purchase.rules.js purchaseRelation; null when there is nothing to buy. */
function kindOf(relation) {
  return { new: 'NEW', extend: 'EXTEND', switch: 'CHANGE' }[relation] || null
}

/**
 * The price of a purchase. `term` is a termPrice(); `proration` the unused value of the plan
 * being left (0 unless it is a change); `coupon` an already-checked coupon or null; `credit`
 * the store credit the buyer may spend (their balance, or 0 when they chose not to use it).
 */
function pricePurchase({ term, proration = 0, coupon = null, credit = 0 }) {
  const list = term.amount
  const prorationCredit = Math.min(whole(proration), list)
  const due = list - prorationCredit
  const couponDiscount = couponAmount(coupon, due)
  const creditUsed = Math.min(whole(credit), due - couponDiscount)
  return {
    list_amount: list,
    proration_credit: prorationCredit,
    // More unused value than the new term costs: this part goes to the buyer's store credit.
    proration_remainder: whole(proration) - prorationCredit,
    // What a coupon's minimum is measured against, and what it is a percentage of.
    due_before_discounts: due,
    coupon_code: coupon && couponDiscount > 0 ? coupon.code || null : null,
    coupon_discount: couponDiscount,
    credit_used: creditUsed,
    amount: due - couponDiscount - creditUsed,
  }
}

/* ── Refunds recorded by an admin ─────────────────────────────────────────── */

/** The money of a paid purchase that has not been refunded yet. */
const refundable = (purchase) => Math.max(0, whole(purchase?.amount) - whole(purchase?.refunded_amount))

/** Why a refund of `amount` paisa cannot be recorded on this purchase: { status, code, message }, or null. */
function refundProblem(purchase, amount) {
  if (!purchase || purchase.status !== 'PAID') return { status: 409, code: 'NOT_PAID', message: 'Only a paid purchase can be refunded' }
  if (!whole(purchase.amount)) return { status: 409, code: 'NOTHING_PAID', message: 'No money was paid for this purchase (it was covered by credit or a coupon), so there is nothing to refund' }
  if (!Number.isInteger(amount) || amount <= 0) return { status: 400, code: 'REFUND_AMOUNT', message: 'Enter the amount that was refunded' }
  const left = refundable(purchase)
  if (left <= 0) return { status: 409, code: 'ALREADY_REFUNDED', message: 'This purchase has already been refunded in full' }
  if (amount > left) return { status: 400, code: 'REFUND_TOO_MUCH', message: 'The refund cannot be more than what was paid and not yet refunded' }
  return null
}

/**
 * The store credit to give back when a refund of `amount` is recorded now. `held` is what the
 * purchase still holds in the ledger (spent minus already returned), so repeating never
 * returns the same credit twice and the last refund returns whatever is left.
 */
function creditToReturn(purchase, amount, held) {
  const after = whole(purchase.refunded_amount) + whole(amount)
  const keep = whole(purchase.credit_used) - creditReturnedAt(purchase, after)
  return Math.max(0, whole(held) - keep)
}

module.exports = {
  creditReturnedAt, paidValue, periodDays, unusedValue, prorationCredit, kindOf, pricePurchase,
  refundable, refundProblem, creditToReturn,
}
