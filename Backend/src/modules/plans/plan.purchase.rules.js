/*
 * Buying an account plan: the rules, with no database and no network.
 *
 *   - which plans can be bought at all (isPurchasable);
 *   - what a term costs (termPrice): the ONE place a price is worked out. The quote, the
 *     creation of a purchase, the amount a provider is asked for and the receipt all read it
 *     (the last two through purchaseAmount, which re-checks the stored snapshot against it);
 *   - the period a paid purchase buys (purchasePeriod), in calendar months of Nepal time.
 *
 * There is no automatic renewal: a purchase buys a fixed number of months. What comes off the
 * list price (the unused value of a plan being left, a coupon, store credit) is worked out in
 * plan.purchase.pricing.js; every stored purchase keeps
 *   list_amount - proration_credit - coupon_discount - credit_used = amount.
 * Money is whole paisa.
 */
const { z } = require('zod')
const { NEPAL_OFFSET_MS } = require('./plan.config')

/** The terms on sale, in months. */
const TERMS = [1, 6, 12]
/** An unpaid purchase nobody finished is closed after this many days (bank transfers with a slip waiting are kept). */
const STALE_PENDING_DAYS = 3
/** The first reminder is made when a plan's last day is this many days away or fewer. */
const REMINDER_DAYS = 7
/** The second reminder is made when the last day is this many days away or fewer (tomorrow, or today). */
const LAST_REMINDER_DAYS = 1
/** The Plans & Billing page still says "your plan ended" this many days after the day it ended. */
const ENDED_BANNER_DAYS = 30
/** "Your plan ended" is still said this many days after the day it ended, never later. */
const LAPSED_LOOKBACK_DAYS = 3

const STATUSES = ['PENDING', 'PAID', 'CANCELLED', 'EXPIRED']
const METHODS = ['ESEWA', 'KHALTI', 'BANK_TRANSFER']
/** Stored as the method of a purchase that the change credit, a coupon or store credit covered in full. */
const NO_PAYMENT = 'NONE'
const BILLING_PERIODS = ['MONTHLY', 'YEARLY']
const KINDS = ['NEW', 'EXTEND', 'CHANGE']
const ONLINE_METHODS = ['ESEWA', 'KHALTI']
const DAY_MS = 24 * 60 * 60 * 1000

const isPrice = (value) => Number.isInteger(value) && value > 0

/**
 * Can an account buy this plan itself? Only an active ACCOUNT plan that is billed monthly, has
 * a monthly price, is not marked Coming Soon and is not the default plan (which everyone has).
 */
function isPurchasable(plan) {
  return Boolean(plan)
    && plan.is_active === true
    && plan.kind === 'ACCOUNT'
    && plan.billing === 'MONTHLY'
    && isPrice(plan.price_monthly)
    && plan.badge !== 'COMING_SOON'
    && plan.is_default !== true
}

/**
 * Does the plan have a yearly price? `price_yearly` is the price PER MONTH when a whole year is
 * paid at once (the landing page reads it the same way, components/landing/pricing-plans.js),
 * and it only counts when it is lower than the monthly price.
 */
const hasYearlyPrice = (plan) => Boolean(plan) && isPrice(plan.price_monthly) && isPrice(plan.price_yearly) && plan.price_yearly < plan.price_monthly

/**
 * What `months` of a plan cost:
 * { months, billing_period, unit_price, amount, full_amount, saving, yearly_rate },
 * or null for a term that is not on sale or a plan with no monthly price.
 *
 * Monthly billing: amount = price_monthly × months. Twelve months of a plan that has a yearly
 * price are YEARLY billing: amount = price_yearly × 12. `full_amount` is the same months at the
 * monthly price; `saving` is the difference.
 */
function termPrice(plan, months) {
  if (!TERMS.includes(months) || !plan || !isPrice(plan.price_monthly)) return null
  const yearlyRate = months === 12 && hasYearlyPrice(plan)
  const unitPrice = yearlyRate ? plan.price_yearly : plan.price_monthly
  const fullAmount = plan.price_monthly * months
  const amount = unitPrice * months
  return { months, billing_period: yearlyRate ? 'YEARLY' : 'MONTHLY', unit_price: unitPrice, amount, full_amount: fullAmount, saving: fullAmount - amount, yearly_rate: yearlyRate }
}

/** Every term of a plan, cheapest commitment first. */
const termPrices = (plan) => TERMS.map((months) => termPrice(plan, months)).filter(Boolean)

/**
 * The term a request asks for. `billing_period` is optional: YEARLY alone means the yearly term
 * (12 months); when both are sent they must agree with what is on sale. Null when they do not.
 */
function requestedTerm(plan, { months, billing_period: period } = {}) {
  const term = termPrice(plan, months === undefined && period === 'YEARLY' ? 12 : months)
  if (!term) return null
  return period && period !== term.billing_period ? null : term
}

const paisa = (value) => (Number.isInteger(value) && value > 0 ? value : 0)

/**
 * The list price a stored purchase started from: `list_amount` when it has one (it must then
 * equal unit price × months × seats), else unit price × months (purchases made before discounts
 * existed). Null when the snapshot does not add up.
 */
function purchaseListAmount(purchase) {
  // A team's extra seats (kind SEATS, plan.team.rules.js) run for the rest of a period: 1 to 13 whole months.
  const termOk = purchase && (TERMS.includes(purchase.months) || (purchase.kind === 'SEATS' && Boolean(purchase.team_id) && Number.isInteger(purchase.months) && purchase.months >= 1 && purchase.months <= 13))
  if (!termOk || !isPrice(purchase.unit_price)) return null
  const seats = purchase.seats === null || purchase.seats === undefined ? 1 : purchase.seats
  if (!isPrice(seats)) return null
  const worked = purchase.unit_price * purchase.months * seats
  if (purchase.list_amount === null || purchase.list_amount === undefined) return worked
  return purchase.list_amount === worked ? worked : null
}

/**
 * What a stored purchase is owed after everything that came off it, or null when the row does
 * not keep list_amount - proration_credit - coupon_discount - credit_used = amount. Zero is a
 * real answer: the purchase was covered in full and needs no payment.
 */
function purchaseDue(purchase) {
  const list = purchaseListAmount(purchase)
  if (list === null || !Number.isInteger(purchase.amount) || purchase.amount < 0) return null
  const off = [purchase.proration_credit, purchase.coupon_discount, purchase.credit_used].map((value) => (value === null || value === undefined ? 0 : value))
  if (off.some((value) => !Number.isInteger(value) || value < 0)) return null
  return list - off[0] - off[1] - off[2] === purchase.amount ? purchase.amount : null
}

/**
 * The paisa a payment provider is asked for a stored purchase: its own snapshot, taken when it
 * was started. Returns null when the snapshot does not add up, or when nothing is owed, so a
 * damaged row is never charged and a covered one is never sent to a provider.
 */
function purchaseAmount(purchase) {
  const due = purchaseDue(purchase)
  return due !== null && due > 0 ? due : null
}

/* ── Calendar months in Nepal ─────────────────────────────────────────────── */

/**
 * The instant `months` calendar months after `date`, counted on the Nepal calendar: the same
 * day of the month and time of day in Kathmandu, or the month's last day when it has no such
 * day (31 January + 1 month = 28 or 29 February).
 */
function addNepalMonths(date, months) {
  const local = new Date(new Date(date).getTime() + NEPAL_OFFSET_MS)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth() + months
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const moved = Date.UTC(year, month, Math.min(local.getUTCDate(), lastDay), local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds(), local.getUTCMilliseconds())
  return new Date(moved - NEPAL_OFFSET_MS)
}

/**
 * What an account's present assignment means for buying `planId`:
 *   'extend'      on that same plan with time still to run: the new months are added after it
 *   'indefinite'  on that same plan with no end date: there is nothing to buy
 *   'switch'      on ANOTHER assigned plan that is still running: it is replaced at once. What
 *                 was paid for its unused days comes off the new purchase (a CHANGE, see
 *                 plan.purchase.pricing.js); a plan that was never paid for carries nothing
 *   'new'         anything else (default plan, an expired or inactive assignment)
 * `user` needs plan_id, plan_expires_at and, when known, its `plan` row ({ is_active }).
 */
function purchaseRelation(user, planId, now = new Date()) {
  if (!user?.plan_id) return 'new'
  const expires = user.plan_expires_at ? new Date(user.plan_expires_at).getTime() : null
  const running = expires === null || expires > new Date(now).getTime()
  if (user.plan_id === planId) {
    if (expires === null) return 'indefinite'
    return running ? 'extend' : 'new'
  }
  // An assignment to a plan that was switched off does not apply any more: nothing is lost.
  const live = user.plan ? user.plan.is_active !== false : true
  return running && live ? 'switch' : 'new'
}

/**
 * The period a purchase buys at the moment it is paid:
 * { relation, starts_at, ends_at, plan_expires_at }.
 * Extending starts where the running period ends; everything else starts now. An account that
 * holds the same plan with no end date keeps it that way (plan_expires_at stays null): a
 * purchase never takes time away.
 */
function purchasePeriod(user, { plan_id: planId, months }, now = new Date()) {
  const relation = purchaseRelation(user, planId, now)
  const startsAt = relation === 'extend' ? new Date(user.plan_expires_at) : new Date(now)
  const endsAt = addNepalMonths(startsAt, months)
  return { relation, starts_at: startsAt, ends_at: endsAt, plan_expires_at: relation === 'indefinite' ? null : endsAt }
}

/** Is a PENDING purchase old enough to be closed? One with a transfer slip waiting for an admin never is. */
function isStale(purchase, now = new Date()) {
  return purchase.status === 'PENDING'
    && !purchase.payment_proof_url
    && new Date(now).getTime() - new Date(purchase.created_at).getTime() > STALE_PENDING_DAYS * DAY_MS
}

/** The instant before which a PENDING purchase must have been started to count as stale. */
const staleBefore = (now = new Date()) => new Date(new Date(now).getTime() - STALE_PENDING_DAYS * DAY_MS)

/** "23 May 2027", on the Nepal calendar day. */
function longDay(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kathmandu' }).format(date)
}

const monthsWord = (months) => `${months} ${months === 1 ? 'month' : 'months'}`

const METHOD_WORDS = { ESEWA: 'eSewa', KHALTI: 'Khalti', BANK_TRANSFER: 'bank transfer', [NO_PAYMENT]: 'no payment needed' }

/** The line kept on the account (User.plan_note) when a purchase is activated. At most 200 characters. */
function purchaseNote(purchase, { now = new Date(), markedBy = '' } = {}) {
  const by = markedBy ? `, marked paid by ${String(markedBy).slice(0, 60)}` : ''
  const how = purchase.payment_method === NO_PAYMENT ? 'covered by credit or a coupon' : `with ${METHOD_WORDS[purchase.payment_method] || 'an online payment'}`
  return `Purchased ${String(purchase.plan_name).slice(0, 60)} for ${monthsWord(purchase.months)} ${how} on ${longDay(now)}${by}`.slice(0, 200)
}

/* ── What the routes accept ───────────────────────────────────────────────── */

const planId = z.string({ required_error: 'Choose a plan' }).uuid('Choose a plan')
const monthsField = z.number({ required_error: 'Choose how many months', invalid_type_error: 'Choose how many months' }).int('Choose how many months')
  .refine((value) => TERMS.includes(value), { message: `Plans are sold for ${TERMS.join(', ')} months` })
const periodField = z.enum(BILLING_PERIODS, { errorMap: () => ({ message: 'Choose monthly or yearly billing' }) }).optional()
// A typed code: trimmed here, checked against the coupon rules by the service.
const couponField = z.string({ invalid_type_error: 'The coupon code must be text' }).trim().max(20, 'A coupon code is at most 20 characters').optional()
const creditField = z.boolean({ invalid_type_error: 'use_credit must be true or false' }).optional()

/** POST /api/plans/quote: what a purchase would cost. Nothing is stored or reserved. */
const quoteSchema = z
  .object({ plan_id: planId, months: monthsField, billing_period: periodField, coupon_code: couponField, use_credit: creditField })
  .strict()

/**
 * POST /api/plans/purchases. The amount is never the request's: `expected_amount` only lets the
 * server refuse when what the buyer was shown is no longer what it would charge. A payment
 * method is needed unless nothing is left to pay.
 */
const createPurchaseSchema = z
  .object({
    plan_id: planId,
    months: monthsField,
    billing_period: periodField,
    payment_method: z.enum(METHODS, { errorMap: () => ({ message: 'Choose a payment method' }) }).optional(),
    coupon_code: couponField,
    use_credit: creditField,
    expected_amount: z.number({ invalid_type_error: 'expected_amount must be a number of paisa' }).int().min(0).max(100_000_000).optional(),
  })
  .strict()

/** POST /api/plans/end-now: the caller must say so on purpose. */
const endNowSchema = z.object({ confirm: z.literal(true, { errorMap: () => ({ message: 'Confirm that you want to end your plan now' }) }) }).strict()

module.exports = {
  TERMS,
  STALE_PENDING_DAYS,
  REMINDER_DAYS,
  LAST_REMINDER_DAYS,
  ENDED_BANNER_DAYS,
  LAPSED_LOOKBACK_DAYS,
  DAY_MS,
  STATUSES,
  METHODS,
  NO_PAYMENT,
  BILLING_PERIODS,
  KINDS,
  hasYearlyPrice,
  requestedTerm,
  purchaseListAmount,
  purchaseDue,
  quoteSchema,
  endNowSchema,
  ONLINE_METHODS,
  METHOD_WORDS,
  isPurchasable,
  termPrice,
  termPrices,
  purchaseAmount,
  addNepalMonths,
  purchaseRelation,
  purchasePeriod,
  isStale,
  staleBefore,
  longDay,
  monthsWord,
  purchaseNote,
  createPurchaseSchema,
}
