/*
 * Run with: node --test src/modules/plans/plan.purchase.pricing.test.js
 * The money of a plan purchase, with exact paisa: yearly billing, the credit for changing plan
 * mid-term, coupons, store credit, the stored invariant, refunds and the receipt's breakdown.
 * No database query and no network call is made.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./plan.purchase.rules')
const pricing = require('./plan.purchase.pricing')
const notices = require('./plan.purchase.notices')
const { buildPurchaseReceipt, purchaseReceiptPdf } = require('./plan.purchase.receipt')
const { couponProblem } = require('../coupons/coupon.rules')
const { purchaseAmountToCharge } = require('../payments/payment.service')

const PLAN = { id: 'p1', key: 'PRO', name: 'Pro', kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 49900, price_yearly: 39900, badge: null, is_default: false, is_active: true }
const UUID_A = '11111111-1111-4111-8111-111111111111'
const DAY = 24 * 60 * 60 * 1000
const NOW = new Date('2026-11-23T06:15:00.000Z')
const days = (count) => new Date(NOW.getTime() + count * DAY)
const term = (months, plan = PLAN) => rules.termPrice(plan, months)

/* ── Yearly billing ───────────────────────────────────────────────────────── */

test('yearly billing is 12 months at the yearly price, which is a price per month', () => {
  // Rs. 399 a month paid for a year at once = Rs. 4,788, against Rs. 5,988 month by month.
  assert.deepEqual(term(12), { months: 12, billing_period: 'YEARLY', unit_price: 39900, amount: 478800, full_amount: 598800, saving: 120000, yearly_rate: true })
  assert.equal(rules.hasYearlyPrice(PLAN), true)
  assert.deepEqual(rules.termPrices(PLAN).map((t) => [t.months, t.billing_period, t.amount]), [[1, 'MONTHLY', 49900], [6, 'MONTHLY', 299400], [12, 'YEARLY', 478800]])
  // No yearly price (0), or one that is not lower: twelve months are billed monthly, with no saving.
  for (const yearly of [0, 49900, 60000, null]) {
    assert.equal(rules.hasYearlyPrice({ ...PLAN, price_yearly: yearly }), false)
    assert.deepEqual([term(12, { ...PLAN, price_yearly: yearly }).billing_period, term(12, { ...PLAN, price_yearly: yearly }).amount], ['MONTHLY', 598800])
  }
})

test('a request names a term; a billing period, when sent, must agree with it', () => {
  assert.equal(rules.requestedTerm(PLAN, { months: 12 }).amount, 478800)
  assert.equal(rules.requestedTerm(PLAN, { months: 12, billing_period: 'YEARLY' }).amount, 478800)
  assert.equal(rules.requestedTerm(PLAN, { billing_period: 'YEARLY' }).months, 12)
  assert.equal(rules.requestedTerm(PLAN, { months: 6, billing_period: 'MONTHLY' }).amount, 299400)
  // Yearly for six months, monthly for the yearly term, yearly on a plan with no yearly price: not on sale.
  assert.equal(rules.requestedTerm(PLAN, { months: 6, billing_period: 'YEARLY' }), null)
  assert.equal(rules.requestedTerm(PLAN, { months: 12, billing_period: 'MONTHLY' }), null)
  assert.equal(rules.requestedTerm({ ...PLAN, price_yearly: 0 }, { months: 12, billing_period: 'YEARLY' }), null)
  assert.equal(rules.requestedTerm({ ...PLAN, price_yearly: 0 }, { months: 12, billing_period: 'MONTHLY' }).amount, 598800)
  assert.equal(rules.requestedTerm(PLAN, { months: 3 }), null)
})

/* ── Changing plan mid-term ───────────────────────────────────────────────── */

const paid = (data) => ({ status: 'PAID', amount: 0, credit_used: 0, proration_credit: 0, refunded_amount: 0, ...data })

test('change credit = what was paid × whole days left ÷ days in the period, rounded down', () => {
  // Rs. 499 paid for 30 days, 10 whole days left: 49900 × 10 / 30 = 16633.33 → 16633 paisa.
  const month = paid({ amount: 49900, starts_at: days(-20), ends_at: days(10) })
  assert.deepEqual(pricing.periodDays(month, NOW), { total: 30, left: 10 })
  assert.equal(pricing.unusedValue(month, NOW), 16633)
  // 10 days and 23 hours left are still 10 whole days; 23 hours left are none.
  assert.equal(pricing.unusedValue({ ...month, ends_at: new Date(days(10).getTime() + 23 * 60 * 60 * 1000), starts_at: new Date(days(-20).getTime() + 23 * 60 * 60 * 1000) }, NOW), 16633)
  assert.equal(pricing.unusedValue(paid({ amount: 49900, starts_at: days(-29.5), ends_at: days(0.5) }), NOW), 0)
  // A year for Rs. 4,788 with 200 of 365 days left: 478800 × 200 / 365 = 262356.16 → 262356.
  assert.equal(pricing.unusedValue(paid({ amount: 478800, starts_at: days(-165), ends_at: days(200) }), NOW), 262356)
})

test('the change credit is never more than was paid, never negative, and nothing for a period that is over', () => {
  // Bought a moment ago: every day is left, the whole payment comes back, not a paisa more.
  assert.equal(pricing.unusedValue(paid({ amount: 49900, starts_at: NOW, ends_at: days(30) }), NOW), 49900)
  // An extension bought in advance has not started: its whole value counts.
  assert.equal(pricing.unusedValue(paid({ amount: 299400, starts_at: days(10), ends_at: days(190) }), NOW), 299400)
  for (const none of [
    paid({ amount: 49900, starts_at: days(-40), ends_at: days(-10) }),
    paid({ amount: 49900, starts_at: days(-20), ends_at: days(10), status: 'PENDING' }),
    paid({ amount: 49900, starts_at: null, ends_at: null }),
    paid({ amount: 49900, starts_at: days(10), ends_at: days(5) }),
    paid({ amount: 0, starts_at: days(-20), ends_at: days(10) }),
    null,
  ]) assert.equal(pricing.unusedValue(none, NOW), 0)
})

test('what was paid: money kept after refunds, store credit kept, earlier change credit; never a coupon', () => {
  // List Rs. 499: Rs. 100 coupon, Rs. 99 store credit, Rs. 300 paid. Value = 300 + 99, the coupon was never paid.
  const mixed = paid({ amount: 30000, credit_used: 9900, coupon_discount: 10000, starts_at: days(-15), ends_at: days(15) })
  assert.equal(pricing.paidValue(mixed), 39900)
  assert.equal(pricing.unusedValue(mixed, NOW), 19950)
  // Half the money refunded: half the credit went back with it, so half the value is left.
  const half = { ...mixed, refunded_amount: 15000 }
  assert.equal(pricing.creditReturnedAt(half, 15000), 4950)
  assert.equal(pricing.paidValue(half), 15000 + 4950)
  // Refunded in full: worth nothing.
  assert.equal(pricing.paidValue({ ...mixed, refunded_amount: 30000 }), 0)
  // A purchase that was itself a change carries the credit it was bought with.
  assert.equal(pricing.paidValue(paid({ amount: 180000, proration_credit: 60000 })), 240000)
})

test('a running period plus an extension bought ahead are credited together', () => {
  const running = paid({ amount: 49900, starts_at: days(-20), ends_at: days(10) })
  const ahead = paid({ amount: 49900, starts_at: days(10), ends_at: days(40) })
  assert.deepEqual(pricing.prorationCredit([running, ahead], NOW), { credit: 16633 + 49900, days_left: 40 })
  assert.deepEqual(pricing.prorationCredit([], NOW), { credit: 0, days_left: 0 })
})

/* ── The price of a purchase ──────────────────────────────────────────────── */

const invariant = (price) => price.list_amount - price.proration_credit - price.coupon_discount - price.credit_used === price.amount

test('upgrade: the unused value comes off the new plan, the rest is paid', () => {
  // Pro monthly with 10 of 30 days left (Rs. 166.33 unused) → Max for a year at Rs. 7,188.
  const max = { ...PLAN, price_monthly: 79900, price_yearly: 59900 }
  const price = pricing.pricePurchase({ term: term(12, max), proration: 16633 })
  assert.deepEqual(price, {
    list_amount: 718800, proration_credit: 16633, proration_remainder: 0, due_before_discounts: 702167,
    coupon_code: null, coupon_discount: 0, credit_used: 0, amount: 702167,
  })
  assert.ok(invariant(price))
})

test('downgrade: more unused value than the new term costs covers it in full; the rest goes to store credit', () => {
  // Max yearly with Rs. 5,000 unused → Pro for one month (Rs. 499): nothing to pay, Rs. 4,501 to store credit.
  const price = pricing.pricePurchase({ term: term(1), proration: 500000, coupon: { code: 'TEN', kind: 'PERCENT', value: 10 }, credit: 20000 })
  assert.deepEqual(price, {
    list_amount: 49900, proration_credit: 49900, proration_remainder: 450100, due_before_discounts: 0,
    coupon_code: null, coupon_discount: 0, credit_used: 0, amount: 0,
  })
  assert.ok(invariant(price))
  assert.equal(pricing.kindOf('switch'), 'CHANGE')
  assert.deepEqual(['new', 'extend', 'indefinite'].map(pricing.kindOf), ['NEW', 'EXTEND', null])
})

test('a coupon is worked out on what is left after the change credit; a percentage is rounded down', () => {
  // 15% of Rs. 499: 7485 paisa. 15% of 33,267 paisa (after a 16,633 change credit): 4990.05 → 4990.
  assert.equal(pricing.pricePurchase({ term: term(1), coupon: { code: 'P15', kind: 'PERCENT', value: 15 } }).coupon_discount, 7485)
  const changed = pricing.pricePurchase({ term: term(1), proration: 16633, coupon: { code: 'P15', kind: 'PERCENT', value: 15 } })
  assert.deepEqual([changed.due_before_discounts, changed.coupon_discount, changed.amount, changed.coupon_code], [33267, 4990, 28277, 'P15'])
  // A capped percentage, and a fixed amount larger than the price (it takes off the price, never more).
  assert.equal(pricing.pricePurchase({ term: term(12), coupon: { code: 'HALF', kind: 'PERCENT', value: 50, max_discount: 100000 } }).coupon_discount, 100000)
  const free = pricing.pricePurchase({ term: term(1), coupon: { code: 'BIG', kind: 'FIXED', value: 9999900 } })
  assert.deepEqual([free.coupon_discount, free.amount], [49900, 0])
  assert.ok(invariant(changed) && invariant(free))
})

test('the coupon rules are the print order ones: active, dates, minimum, total uses, uses per buyer', () => {
  const coupon = { is_active: true, starts_at: null, expires_at: null, max_uses: 1, used_count: 0, per_user_limit: 1, min_amount: 40000 }
  const facts = { subtotal: 49900, userUses: 0, now: NOW }
  assert.equal(couponProblem(coupon, facts), null)
  assert.equal(couponProblem(null, facts), 'COUPON_UNKNOWN')
  assert.equal(couponProblem({ ...coupon, is_active: false }, facts), 'COUPON_INACTIVE')
  assert.equal(couponProblem({ ...coupon, starts_at: days(1) }, facts), 'COUPON_NOT_STARTED')
  assert.equal(couponProblem({ ...coupon, expires_at: days(-1) }, facts), 'COUPON_EXPIRED')
  assert.equal(couponProblem({ ...coupon, used_count: 1 }, facts), 'COUPON_USED_UP')
  assert.equal(couponProblem(coupon, { ...facts, userUses: 1 }), 'COUPON_ALREADY_USED')
  // The minimum is measured against what is due after the change credit.
  assert.equal(couponProblem(coupon, { ...facts, subtotal: 33267 }), 'COUPON_MIN_AMOUNT')
})

test('store credit: at most the balance, at most what is still owed, after the coupon', () => {
  // Rs. 499, Rs. 100 coupon, Rs. 150 of credit: 49900 - 10000 - 15000 = 24900.
  const some = pricing.pricePurchase({ term: term(1), coupon: { code: 'C100', kind: 'FIXED', value: 10000 }, credit: 15000 })
  assert.deepEqual([some.coupon_discount, some.credit_used, some.amount], [10000, 15000, 24900])
  // More credit than is owed: only what is owed is used, and nothing is left to pay.
  const all = pricing.pricePurchase({ term: term(1), coupon: { code: 'C100', kind: 'FIXED', value: 10000 }, credit: 9999999 })
  assert.deepEqual([all.credit_used, all.amount], [39900, 0])
  // No credit, a negative balance, not a number: none is used.
  for (const credit of [0, -500, 12.5, '5000', null, undefined]) assert.equal(pricing.pricePurchase({ term: term(1), credit }).credit_used, 0)
  assert.ok(invariant(some) && invariant(all))
})

test('every combination keeps list - change credit - coupon - store credit = amount, with amount never negative', () => {
  const coupons = [null, { code: 'A', kind: 'PERCENT', value: 33 }, { code: 'B', kind: 'FIXED', value: 70000 }, { code: 'C', kind: 'PERCENT', value: 100 }]
  for (const months of rules.TERMS) for (const proration of [0, 1, 16633, 49900, 9999999]) for (const coupon of coupons) for (const credit of [0, 1, 25000, 9999999]) {
    const price = pricing.pricePurchase({ term: term(months), proration, coupon, credit })
    assert.ok(invariant(price), JSON.stringify(price))
    for (const key of ['proration_credit', 'proration_remainder', 'coupon_discount', 'credit_used', 'amount']) assert.ok(Number.isInteger(price[key]) && price[key] >= 0, key)
    assert.equal(price.proration_credit + price.proration_remainder, proration)
  }
})

/* ── The stored snapshot ──────────────────────────────────────────────────── */

test('a stored purchase is charged only when its breakdown adds up; one with nothing owed is never charged', () => {
  const row = { months: 1, unit_price: 49900, list_amount: 49900, proration_credit: 16633, coupon_discount: 4990, credit_used: 8277, amount: 20000 }
  assert.equal(rules.purchaseDue(row), 20000)
  assert.equal(purchaseAmountToCharge(row), 20000)
  // Covered in full: a real answer (0) for the books, but nothing a provider may be asked for.
  const covered = { ...row, credit_used: 28277, amount: 0 }
  assert.equal(rules.purchaseDue(covered), 0)
  assert.equal(rules.purchaseAmount(covered), null)
  assert.throws(() => purchaseAmountToCharge(covered), { status: 409 })
  for (const damaged of [{ ...row, amount: 20001 }, { ...row, list_amount: 50000 }, { ...row, coupon_discount: -1 }, { ...row, credit_used: 1.5 }, { ...row, amount: -1 }]) {
    assert.equal(rules.purchaseDue(damaged), null, JSON.stringify(damaged))
    assert.throws(() => purchaseAmountToCharge(damaged), { status: 409 })
  }
  // A purchase from before discounts existed has no list_amount: unit price × months.
  assert.equal(rules.purchaseDue({ months: 6, unit_price: 49900, amount: 299400 }), 299400)
  // Seats (a team's purchase) multiply the list price.
  assert.equal(rules.purchaseDue({ months: 1, unit_price: 14900, seats: 5, list_amount: 74500, amount: 74500 }), 74500)
  assert.equal(rules.purchaseDue({ months: 1, unit_price: 14900, seats: 5, list_amount: 14900, amount: 14900 }), null)
})

test('the purchase and quote requests: a coupon, store credit and the amount the buyer saw, never a price', () => {
  const body = { plan_id: UUID_A, months: 12, billing_period: 'YEARLY', payment_method: 'ESEWA', coupon_code: ' save10 ', use_credit: true, expected_amount: 430920 }
  const parsed = rules.createPurchaseSchema.parse(body)
  assert.equal(parsed.coupon_code, 'save10')
  // No payment method: allowed by the request (the server needs one only when something is owed).
  assert.equal(rules.createPurchaseSchema.safeParse({ plan_id: UUID_A, months: 1, use_credit: true }).success, true)
  for (const bad of [{ ...body, billing_period: 'WEEKLY' }, { ...body, use_credit: 'yes' }, { ...body, expected_amount: -1 }, { ...body, expected_amount: 1.5 }, { ...body, coupon_code: 'x'.repeat(21) }, { ...body, amount: 1 }, { ...body, proration_credit: 5 }, { ...body, credit_used: 5 }, { ...body, kind: 'CHANGE' }]) {
    assert.equal(rules.createPurchaseSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
  assert.equal(rules.quoteSchema.safeParse({ plan_id: UUID_A, months: 6, coupon_code: 'SAVE10', use_credit: false }).success, true)
  assert.equal(rules.quoteSchema.safeParse({ plan_id: UUID_A, months: 6, payment_method: 'ESEWA' }).success, false)
  assert.equal(rules.endNowSchema.safeParse({ confirm: true }).success, true)
  for (const bad of [{}, { confirm: false }, { confirm: 'true' }, { confirm: true, refund: true }]) assert.equal(rules.endNowSchema.safeParse(bad).success, false)
})

/* ── Refunds ──────────────────────────────────────────────────────────────── */

test('a refund is at most what was paid and not yet refunded', () => {
  const purchase = { status: 'PAID', amount: 30000, credit_used: 9900, refunded_amount: 0 }
  assert.equal(pricing.refundable(purchase), 30000)
  assert.equal(pricing.refundProblem(purchase, 30000), null)
  assert.equal(pricing.refundProblem(purchase, 1), null)
  assert.equal(pricing.refundProblem(purchase, 30001).code, 'REFUND_TOO_MUCH')
  for (const amount of [0, -1, 1.5, '100', null]) assert.equal(pricing.refundProblem(purchase, amount).code, 'REFUND_AMOUNT')
  // After Rs. 200 was refunded, Rs. 100 is left to refund.
  const partly = { ...purchase, refunded_amount: 20000 }
  assert.equal(pricing.refundable(partly), 10000)
  assert.equal(pricing.refundProblem(partly, 10000), null)
  assert.equal(pricing.refundProblem(partly, 10001).code, 'REFUND_TOO_MUCH')
  assert.equal(pricing.refundProblem({ ...purchase, refunded_amount: 30000 }, 1).code, 'ALREADY_REFUNDED')
  assert.equal(pricing.refundProblem({ ...purchase, status: 'PENDING' }, 100).code, 'NOT_PAID')
  assert.equal(pricing.refundProblem({ ...purchase, status: 'CANCELLED' }, 100).code, 'NOT_PAID')
  assert.equal(pricing.refundProblem(null, 100).code, 'NOT_PAID')
  // Covered by credit or a coupon: no money was paid, so there is none to refund.
  assert.equal(pricing.refundProblem({ status: 'PAID', amount: 0, credit_used: 49900, refunded_amount: 0 }, 100).code, 'NOTHING_PAID')
})

test('a refund gives back the same share of the store credit; part refunds add up to all of it, never more', () => {
  // Rs. 300 paid + Rs. 99 of credit. Refund Rs. 100: 9900 × 10000 / 30000 = 3300 of credit back.
  const purchase = { status: 'PAID', amount: 30000, credit_used: 9900, refunded_amount: 0 }
  assert.equal(pricing.creditToReturn(purchase, 10000, 9900), 3300)
  // Then Rs. 50 more: by now 9900 × 15000 / 30000 = 4950 in all, so 1650 this time.
  assert.equal(pricing.creditToReturn({ ...purchase, refunded_amount: 10000 }, 5000, 6600), 1650)
  // Then the last Rs. 150: everything still held, to the paisa.
  assert.equal(pricing.creditToReturn({ ...purchase, refunded_amount: 15000 }, 15000, 4950), 4950)
  // A full refund in one go returns all of it; a purchase with no credit returns none.
  assert.equal(pricing.creditToReturn(purchase, 30000, 9900), 9900)
  assert.equal(pricing.creditToReturn({ ...purchase, credit_used: 0 }, 30000, 0), 0)
  // Rounding never favours either side by more than a paisa, and never returns what is not held.
  const odd = { status: 'PAID', amount: 33333, credit_used: 10001, refunded_amount: 0 }
  assert.equal(pricing.creditToReturn(odd, 11111, 10001), 3333) // 10001 × 11111 / 33333 = 3333.6…
  assert.equal(pricing.creditToReturn(odd, 11111, 2000), 0) // the ledger already holds less than it should keep
  assert.equal(pricing.creditToReturn(odd, 33333, 2000), 2000)
})

/* ── Receipt and notices ──────────────────────────────────────────────────── */

test('the receipt lists the list price, what came off it, the amount paid and any refund', async () => {
  const purchase = {
    id: UUID_A, status: 'PAID', plan_name: 'Max', months: 12, billing_period: 'YEARLY', kind: 'CHANGE', unit_price: 59900,
    list_amount: 718800, proration_credit: 16633, coupon_code: 'SAVE10', coupon_discount: 70216, credit_used: 10000, amount: 621951,
    refunded_amount: 100000, refunded_at: NOW, payment_method: 'KHALTI', created_at: NOW, paid_at: NOW, starts_at: NOW, ends_at: days(365),
    payments: [{ status: 'PAID', provider_ref: 'K1' }], user: { username: 'buyer', email: 'buyer@example.com' },
  }
  assert.equal(rules.purchaseDue(purchase), 621951)
  const receipt = buildPurchaseReceipt(purchase, NOW)
  assert.deepEqual(receipt.breakdown.map((row) => [row.key, row.amount]), [
    ['list', 718800], ['change', -16633], ['coupon', -70216], ['credit', -10000], ['paid', 621951], ['refunded', -100000],
  ])
  assert.equal(receipt.breakdown.find((row) => row.key === 'coupon').label, 'Coupon SAVE10')
  assert.equal(receipt.line.description, 'Max Plan - 12 months (yearly billing) - Plan Change')
  assert.deepEqual([receipt.line.amount, receipt.total], [718800, 621951])
  assert.deepEqual(receipt.refund, { amount: 100000, at: NOW, full: false })
  assert.equal((await purchaseReceiptPdf(purchase)).buffer.subarray(0, 5).toString(), '%PDF-')

  // Nothing taken off, nothing refunded: the list price and the amount paid, and that is all.
  const plain = buildPurchaseReceipt({ ...purchase, kind: 'NEW', list_amount: 718800, proration_credit: 0, coupon_code: null, coupon_discount: 0, credit_used: 0, amount: 718800, refunded_amount: 0, refunded_at: null }, NOW)
  assert.deepEqual(plain.breakdown.map((row) => row.key), ['list', 'paid'])
  assert.equal(plain.refund, null)
  // Covered in full: paid Rs. 0, with no payment method.
  const covered = buildPurchaseReceipt({ ...purchase, proration_credit: 718800, coupon_code: null, coupon_discount: 0, credit_used: 0, amount: 0, refunded_amount: 0, payment_method: 'NONE', payments: [] }, NOW)
  assert.deepEqual([covered.total, covered.method], [0, 'No Payment Needed'])
  assert.ok(!JSON.stringify(receipt).toLowerCase().includes('vat'))
})

test('the notices say what was paid, what went to store credit and that a refund is sent outside the app', () => {
  const purchase = { id: UUID_A, plan_id: UUID_A, plan_name: 'Pro', months: 1, list_amount: 49900, proration_credit: 49900, coupon_discount: 0, credit_used: 0, amount: 0, payment_method: 'NONE', starts_at: NOW, ends_at: days(30) }
  const covered = notices.planActivated(purchase, { changeRemainder: 450100 })
  assert.match(covered.body, /needed no payment/)
  assert.match(covered.body, /Rs\. 4,501 of unused value from your previous plan was added to your store credit/)
  assert.match(covered.body, /no automatic renewal/)
  assert.deepEqual(covered.email.rows.find((row) => row[0] === 'Credit for Your Previous Plan'), ['Credit for Your Previous Plan', '- Rs. 499'])

  const refund = notices.planRefunded({ ...purchase, amount: 30000 }, { amount: 10000, creditReturned: 3300, ended: true, at: NOW })
  assert.equal(refund.title, 'Rs. 100 Refunded for Your Pro Plan')
  assert.match(refund.body, /returned to you directly, outside the app/)
  assert.match(refund.body, /Rs\. 33 of store credit used on it is back in your balance/)
  assert.match(refund.body, /has been ended/)
  assert.doesNotMatch(notices.planRefunded(purchase, { amount: 10000 }).body, /store credit|has been ended/)
  assert.equal(notices.renewLink({ key: 'PRO' }), '/plans?plan=PRO&renew=1')
  assert.equal(notices.renewLink({ key: 'bad key' }), '/plans')
})
