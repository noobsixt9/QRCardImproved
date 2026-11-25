/*
 * Run with: node --test src/modules/plans/plan.purchase.rules.test.js
 * Buying a plan: prices, what is on sale, the period a purchase buys, reminders, the receipt
 * and what a payment may be for. No database query and no network call is made.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./plan.purchase.rules')
const { paymentTarget, requestTarget, targetColumns, targetWhere } = require('../payments/payment.target')
const { initiateSchema, recheckSchema } = require('../payments/payment.schema')
const { purchaseAmountToCharge } = require('../payments/payment.service')
const { reminderFor, renewalState, daysUntil } = require('./plan.reminders')
const { buildPurchaseReceipt, purchaseReceiptPdf } = require('./plan.purchase.receipt')
const notices = require('./plan.purchase.notices')
const esewa = require('../payments/esewa')

const PLAN = { id: 'p1', key: 'PRO', name: 'Pro', kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 49900, price_yearly: 39900, badge: null, is_default: false, is_active: true }
const UUID_A = '11111111-1111-4111-8111-111111111111'
const UUID_B = '22222222-2222-4222-8222-222222222222'

/* ── What is on sale ──────────────────────────────────────────────────────── */

test('purchasable: an active monthly account plan with a price, not Coming Soon, not the default', () => {
  assert.equal(rules.isPurchasable(PLAN), true)
  assert.equal(rules.isPurchasable({ ...PLAN, badge: 'BEST_VALUE' }), true)
  for (const [change, why] of [
    [{ badge: 'COMING_SOON' }, 'coming soon'],
    [{ is_active: false }, 'inactive'],
    [{ kind: 'PRODUCT' }, 'a product'],
    [{ kind: 'TEAM' }, 'a team tier'],
    [{ billing: 'FREE' }, 'free'],
    [{ billing: 'ONE_TIME' }, 'one-time'],
    [{ billing: 'PER_MEMBER' }, 'per member'],
    [{ billing: 'CUSTOM' }, 'custom'],
    [{ price_monthly: 0 }, 'no price'],
    [{ price_monthly: 499.5 }, 'not whole paisa'],
    [{ is_default: true }, 'the default plan'],
  ]) assert.equal(rules.isPurchasable({ ...PLAN, ...change }), false, why)
  assert.equal(rules.isPurchasable(null), false)
})

/* ── Prices ───────────────────────────────────────────────────────────────── */

test('terms on sale are 1, 6 and 12 months; anything else has no price', () => {
  assert.deepEqual(rules.TERMS, [1, 6, 12])
  for (const months of [0, 2, 3, 13, 24, -1, 1.5, '6', null]) assert.equal(rules.termPrice(PLAN, months), null)
  assert.equal(rules.termPrice({ ...PLAN, price_monthly: 0 }, 6), null)
})

test('amount = monthly price × months, in whole paisa', () => {
  assert.deepEqual(rules.termPrice(PLAN, 1), { months: 1, billing_period: 'MONTHLY', unit_price: 49900, amount: 49900, full_amount: 49900, saving: 0, yearly_rate: false })
  assert.deepEqual(rules.termPrice(PLAN, 6), { months: 6, billing_period: 'MONTHLY', unit_price: 49900, amount: 299400, full_amount: 299400, saving: 0, yearly_rate: false })
  for (const price of rules.termPrices({ ...PLAN, price_monthly: 33333, price_yearly: 22221 })) {
    assert.ok(Number.isInteger(price.amount) && Number.isInteger(price.saving))
  }
})

test('12 months use the yearly rate when it is set and lower, and show the saving', () => {
  assert.deepEqual(rules.termPrice(PLAN, 12), { months: 12, billing_period: 'YEARLY', unit_price: 39900, amount: 478800, full_amount: 598800, saving: 120000, yearly_rate: true })
  // No yearly rate, an equal one or a higher one: twelve times the monthly price, no saving.
  for (const yearly of [0, 49900, 59900, null, undefined, -5]) {
    assert.deepEqual(rules.termPrice({ ...PLAN, price_yearly: yearly }, 12), { months: 12, billing_period: 'MONTHLY', unit_price: 49900, amount: 598800, full_amount: 598800, saving: 0, yearly_rate: false })
  }
  // The yearly rate never touches the shorter terms.
  assert.equal(rules.termPrice(PLAN, 6).unit_price, 49900)
})

test('a stored purchase is charged its own snapshot, and only when it adds up', () => {
  const purchase = { months: 12, billing_period: 'YEARLY', unit_price: 39900, amount: 478800 }
  assert.equal(rules.purchaseAmount(purchase), 478800)
  assert.equal(purchaseAmountToCharge(purchase), 478800)
  // A later price change on the plan does not matter: nothing here reads the plan.
  for (const damaged of [{ ...purchase, amount: 478801 }, { ...purchase, amount: 0 }, { ...purchase, months: 5 }, { ...purchase, unit_price: 0 }, { ...purchase, amount: '478800' }, null]) {
    assert.equal(rules.purchaseAmount(damaged), null)
    assert.throws(() => purchaseAmountToCharge(damaged), { status: 409 })
  }
})

test('the eSewa form and the Khalti amount carry exactly the purchase amount', () => {
  const amount = purchaseAmountToCharge({ months: 6, unit_price: 49950, amount: 299700 })
  const form = esewa.buildForm({ amount, reference: 'QRC-TEST-1', successUrl: 'https://qrcard.dev/s', failureUrl: 'https://qrcard.dev/f' }, { productCode: 'EPAYTEST', secret: 'x', formUrl: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form' })
  assert.equal(esewa.toPaisa(form.fields.total_amount), 299700)
  assert.ok(Number.isInteger(amount))
})

/* ── Calendar months in Nepal ─────────────────────────────────────────────── */

const nepal = (text) => new Date(`${text}+05:45`)

test('months are calendar months in Nepal time, clamped to the month\'s last day', () => {
  assert.equal(rules.addNepalMonths(nepal('2026-11-23T14:30:00'), 6).toISOString(), nepal('2027-05-23T14:30:00').toISOString())
  assert.equal(rules.addNepalMonths(nepal('2026-11-23T14:30:00'), 12).toISOString(), nepal('2027-11-23T14:30:00').toISOString())
  assert.equal(rules.addNepalMonths(nepal('2027-01-31T10:00:00'), 1).toISOString(), nepal('2027-02-28T10:00:00').toISOString())
  assert.equal(rules.addNepalMonths(nepal('2028-01-31T10:00:00'), 1).toISOString(), nepal('2028-02-29T10:00:00').toISOString())
  assert.equal(rules.addNepalMonths(nepal('2027-08-31T10:00:00'), 6).toISOString(), nepal('2028-02-29T10:00:00').toISOString())
  assert.equal(rules.addNepalMonths(nepal('2026-12-15T00:00:00'), 1).toISOString(), nepal('2027-01-15T00:00:00').toISOString())
})

test('the day is Nepal\'s, not UTC\'s: late evening UTC is already the next day in Kathmandu', () => {
  // 31 Jan 20:00 UTC is 1 Feb 01:45 in Nepal: one month on is 1 Mar 01:45 Nepal, not 28 Feb.
  const start = new Date('2027-01-31T20:00:00.000Z')
  assert.equal(rules.addNepalMonths(start, 1).toISOString(), nepal('2027-03-01T01:45:00').toISOString())
  // 30 Jan 18:14:59 UTC is still 30 Jan 23:59:59 in Nepal.
  assert.equal(rules.addNepalMonths(new Date('2027-01-30T18:14:59.000Z'), 1).toISOString(), nepal('2027-02-28T23:59:59').toISOString())
})

/* ── The period a purchase buys ───────────────────────────────────────────── */

const NOW = nepal('2026-11-23T12:00:00')

test('a first purchase, or one after the plan ran out, starts now', () => {
  for (const user of [
    { plan_id: null, plan_expires_at: null },
    { plan_id: 'p1', plan_expires_at: nepal('2026-11-01T00:00:00') },
    { plan_id: 'p1', plan_expires_at: NOW },
  ]) {
    const period = rules.purchasePeriod(user, { plan_id: 'p1', months: 6 }, NOW)
    assert.equal(period.relation, 'new')
    assert.equal(period.starts_at.toISOString(), NOW.toISOString())
    assert.equal(period.ends_at.toISOString(), nepal('2027-05-23T12:00:00').toISOString())
    assert.equal(period.plan_expires_at.toISOString(), period.ends_at.toISOString())
  }
})

test('buying the same plan while it is running extends it from its current end', () => {
  const user = { plan_id: 'p1', plan_expires_at: nepal('2027-01-31T09:00:00'), plan: { is_active: true } }
  const period = rules.purchasePeriod(user, { plan_id: 'p1', months: 1 }, NOW)
  assert.equal(period.relation, 'extend')
  assert.equal(period.starts_at.toISOString(), nepal('2027-01-31T09:00:00').toISOString())
  assert.equal(period.ends_at.toISOString(), nepal('2027-02-28T09:00:00').toISOString())
  assert.equal(period.plan_expires_at.toISOString(), period.ends_at.toISOString())
})

test('buying a different plan replaces the running one now (its unused value is priced in plan.purchase.pricing.js)', () => {
  const user = { plan_id: 'other', plan_expires_at: nepal('2027-06-01T00:00:00'), plan: { is_active: true } }
  const period = rules.purchasePeriod(user, { plan_id: 'p1', months: 12 }, NOW)
  assert.equal(period.relation, 'switch')
  assert.equal(period.starts_at.toISOString(), NOW.toISOString())
  assert.equal(period.ends_at.toISOString(), nepal('2027-11-23T12:00:00').toISOString())
  // Another plan with no end date is a switch too; one that expired or was switched off loses nothing.
  assert.equal(rules.purchaseRelation({ plan_id: 'other', plan_expires_at: null, plan: { is_active: true } }, 'p1', NOW), 'switch')
  assert.equal(rules.purchaseRelation({ plan_id: 'other', plan_expires_at: nepal('2026-01-01T00:00:00'), plan: { is_active: true } }, 'p1', NOW), 'new')
  assert.equal(rules.purchaseRelation({ plan_id: 'other', plan_expires_at: null, plan: { is_active: false } }, 'p1', NOW), 'new')
})

test('the same plan with no end date is never shortened by a purchase', () => {
  const user = { plan_id: 'p1', plan_expires_at: null, plan: { is_active: true } }
  const period = rules.purchasePeriod(user, { plan_id: 'p1', months: 6 }, NOW)
  assert.equal(period.relation, 'indefinite')
  assert.equal(period.plan_expires_at, null)
})

test('stale: an unfinished purchase older than three days, unless a transfer slip is waiting', () => {
  const old = new Date(NOW.getTime() - 3 * 24 * 60 * 60 * 1000 - 1000)
  const fresh = new Date(NOW.getTime() - 3 * 24 * 60 * 60 * 1000 + 1000)
  assert.equal(rules.isStale({ status: 'PENDING', created_at: old }, NOW), true)
  assert.equal(rules.isStale({ status: 'PENDING', created_at: fresh }, NOW), false)
  assert.equal(rules.isStale({ status: 'PENDING', created_at: old, payment_proof_url: '/x' }, NOW), false)
  assert.equal(rules.isStale({ status: 'PAID', created_at: old }, NOW), false)
  assert.equal(rules.staleBefore(NOW).getTime(), NOW.getTime() - 3 * 24 * 60 * 60 * 1000)
})

test('the account note says what was bought, how, when and who marked it', () => {
  const purchase = { plan_name: 'Pro', months: 6, payment_method: 'BANK_TRANSFER' }
  assert.equal(rules.purchaseNote(purchase, { now: NOW, markedBy: 'admin1' }), 'Purchased Pro for 6 months with bank transfer on 23 November 2026, marked paid by admin1')
  assert.equal(rules.purchaseNote({ ...purchase, months: 1, payment_method: 'ESEWA' }, { now: NOW }), 'Purchased Pro for 1 month with eSewa on 23 November 2026')
  assert.ok(rules.purchaseNote({ ...purchase, plan_name: 'x'.repeat(500) }, { now: NOW, markedBy: 'y'.repeat(500) }).length <= 200)
})

test('the purchase request is strict: a plan, a term on sale and a method, nothing else', () => {
  const body = { plan_id: UUID_A, months: 6, payment_method: 'ESEWA' }
  assert.equal(rules.createPurchaseSchema.safeParse(body).success, true)
  for (const bad of [
    { ...body, months: 3 }, { ...body, months: '6' }, { ...body, payment_method: 'COD' }, { ...body, plan_id: 'x' },
    { ...body, amount: 100 }, { ...body, unit_price: 1 }, { months: 6, payment_method: 'ESEWA' },
  ]) assert.equal(rules.createPurchaseSchema.safeParse(bad).success, false, JSON.stringify(bad))
})

/* ── What a payment is for ────────────────────────────────────────────────── */

test('a payment is for an order or for a plan purchase: never both, never neither', () => {
  assert.deepEqual(paymentTarget({ order_id: UUID_A, plan_purchase_id: null }), { kind: 'ORDER', id: UUID_A })
  assert.deepEqual(paymentTarget({ order_id: null, plan_purchase_id: UUID_B }), { kind: 'PLAN_PURCHASE', id: UUID_B })
  assert.throws(() => paymentTarget({ order_id: UUID_A, plan_purchase_id: UUID_B }), { code: 'PAYMENT_TARGET' })
  assert.throws(() => paymentTarget({ order_id: null, plan_purchase_id: null }), { code: 'PAYMENT_TARGET' })
  assert.throws(() => paymentTarget(null), { code: 'PAYMENT_TARGET' })

  assert.equal(requestTarget({ order_id: UUID_A, plan_purchase_id: UUID_B }), null)
  assert.equal(requestTarget({}), null)
  assert.deepEqual(requestTarget({ plan_purchase_id: UUID_B }), { kind: 'PLAN_PURCHASE', id: UUID_B })

  // A new payment row always carries one id and an explicit null for the other.
  assert.deepEqual(targetColumns({ kind: 'ORDER', id: UUID_A }), { order_id: UUID_A, plan_purchase_id: null })
  assert.deepEqual(targetColumns({ kind: 'PLAN_PURCHASE', id: UUID_B }), { order_id: null, plan_purchase_id: UUID_B })
  assert.deepEqual(targetWhere({ kind: 'PLAN_PURCHASE', id: UUID_B }), { plan_purchase_id: UUID_B })
})

test('the payment routes accept exactly one target, and no amount', () => {
  assert.equal(initiateSchema.safeParse({ order_id: UUID_A, provider: 'ESEWA' }).success, true)
  assert.equal(initiateSchema.safeParse({ plan_purchase_id: UUID_B, provider: 'KHALTI' }).success, true)
  assert.equal(initiateSchema.safeParse({ order_id: UUID_A, plan_purchase_id: UUID_B, provider: 'ESEWA' }).success, false)
  assert.equal(initiateSchema.safeParse({ provider: 'ESEWA' }).success, false)
  assert.equal(initiateSchema.safeParse({ plan_purchase_id: UUID_B, provider: 'ESEWA', amount: 100 }).success, false)
  assert.equal(initiateSchema.safeParse({ plan_purchase_id: UUID_B, provider: 'BANK_TRANSFER' }).success, false)

  assert.equal(recheckSchema.safeParse({ plan_purchase_id: UUID_B }).success, true)
  assert.equal(recheckSchema.safeParse({ order_id: UUID_A }).success, true)
  assert.equal(recheckSchema.safeParse({ reference: 'QRC-ABC-123456' }).success, true)
  assert.equal(recheckSchema.safeParse({ order_id: UUID_A, plan_purchase_id: UUID_B }).success, false)
  assert.equal(recheckSchema.safeParse({ plan_purchase_id: UUID_B, reference: 'QRC-ABC-123456' }).success, false)
  assert.equal(recheckSchema.safeParse({}).success, false)
})

/* ── Reminders ────────────────────────────────────────────────────────────── */

test('reminders: a week before the last day, again the day before, and once it has ended', () => {
  const user = (expires) => ({ plan_expires_at: expires, plan: PLAN })
  assert.equal(reminderFor(user(nepal('2026-12-01T12:00:00')), NOW), null) // eight days away
  const soon = reminderFor(user(nepal('2026-11-30T23:00:00')), NOW)
  assert.equal(soon.title, 'Your Pro Plan Ends in 7 Days')
  assert.equal(soon.type, 'PAYMENT')
  assert.match(soon.body, /no automatic renewal/)
  assert.match(soon.body, /Buy more time/)
  // A plan that can be bought again: the notification and the email's button open its checkout.
  assert.equal(soon.email.kind, 'PLAN_RENEW')
  assert.equal(soon.link, '/plans?plan=PRO&renew=1')
  assert.equal(soon.dedupeKey, 'plan:p1:expiring:2026-11-30')
  // The same expiry date gives the same key on every day of the first stage, so it is said once.
  assert.equal(reminderFor(user(nepal('2026-11-30T23:00:00')), nepal('2026-11-28T08:00:00')).dedupeKey, soon.dedupeKey)

  // The day before (and the last day itself, should nothing have run): a second reminder with its own key.
  const tomorrow = reminderFor(user(nepal('2026-11-24T01:00:00')), NOW)
  assert.equal(tomorrow.title, 'Your Pro Plan Ends Tomorrow')
  // (The key carries the expiry's UTC day: 01:00 on the 24th in Kathmandu is still the 23rd in UTC.)
  assert.equal(tomorrow.dedupeKey, 'plan:p1:expiring:2026-11-23:last')
  const today = reminderFor(user(nepal('2026-11-23T23:00:00')), NOW)
  assert.equal(today.title, 'Your Pro Plan Ends Today')
  assert.equal(today.dedupeKey, 'plan:p1:expiring:2026-11-23:last')
  assert.equal(reminderFor(user(nepal('2026-11-25T12:00:00')), NOW).dedupeKey, 'plan:p1:expiring:2026-11-25')

  const ended = reminderFor(user(nepal('2026-11-23T09:00:00')), NOW)
  assert.equal(ended.title, 'Your Pro Plan Has Ended')
  assert.equal(ended.email.kind, 'PLAN_RENEW')
  assert.notEqual(ended.dedupeKey, today.dedupeKey)
  assert.ok(reminderFor(user(nepal('2026-11-20T09:00:00')), NOW))
  assert.equal(reminderFor(user(nepal('2026-11-19T23:00:00')), NOW), null) // too long ago
  // No expiry, no plan, an inactive plan: nothing. A plan that cannot be bought again is not offered for sale.
  assert.equal(reminderFor({ plan_expires_at: null, plan: PLAN }, NOW), null)
  assert.equal(reminderFor({ plan_expires_at: nepal('2026-11-24T01:00:00'), plan: null }, NOW), null)
  assert.equal(reminderFor({ plan_expires_at: nepal('2026-11-24T01:00:00'), plan: { ...PLAN, is_active: false } }, NOW), null)
  const notOnSale = reminderFor({ plan_expires_at: nepal('2026-11-24T01:00:00'), plan: { ...PLAN, badge: 'COMING_SOON' } }, NOW)
  assert.doesNotMatch(notOnSale.body, /Buy more time/)
  assert.deepEqual([notOnSale.link, notOnSale.email.kind], ['/plans', 'PLAN'])
  assert.equal(daysUntil(nepal('2026-11-24T00:10:00'), nepal('2026-11-23T23:50:00')), 1)
  // Nothing anywhere promises a renewal that happens by itself.
  for (const notice of [soon, tomorrow, today, ended]) assert.doesNotMatch(`${notice.title} ${notice.body}`, /auto-?renew|renews automatically|will be charged/i)
})

test('the Plans & Billing banner: "ends on" inside the reminder window, "ended" for thirty days after', () => {
  const user = (expires, plan = PLAN) => ({ plan_expires_at: expires, plan })
  assert.equal(renewalState(user(nepal('2026-12-01T12:00:00')), NOW), null)
  assert.deepEqual(renewalState(user(nepal('2026-11-30T23:00:00')), NOW), {
    state: 'ending', plan_id: 'p1', plan_key: 'PRO', plan_name: 'Pro', date: nepal('2026-11-30T23:00:00').toISOString(), days_left: 7, can_renew: true,
  })
  assert.equal(renewalState(user(nepal('2026-11-23T23:00:00')), NOW).days_left, 0)
  const ended = renewalState(user(nepal('2026-11-01T09:00:00')), NOW)
  assert.deepEqual([ended.state, ended.days_left, ended.can_renew], ['ended', 0, true])
  assert.equal(renewalState(user(nepal('2026-10-20T09:00:00')), NOW), null) // more than thirty days ago
  assert.equal(renewalState(user(nepal('2026-11-24T09:00:00'), { ...PLAN, badge: 'COMING_SOON' }), NOW).can_renew, false)
  for (const none of [user(null), user(nepal('2026-11-24T09:00:00'), null), user(nepal('2026-11-24T09:00:00'), { ...PLAN, is_active: false }), user(nepal('2026-11-24T09:00:00'), { ...PLAN, is_default: true })]) {
    assert.equal(renewalState(none, NOW), null)
  }
})

test('the activation notice names the plan and the day it runs to', () => {
  const purchase = { id: UUID_A, plan_id: UUID_B, plan_name: 'Pro', months: 6, amount: 299400, payment_method: 'KHALTI', starts_at: NOW, ends_at: nepal('2027-05-23T12:00:00') }
  const notice = notices.planActivated(purchase)
  assert.equal(notice.title, 'Your Pro Plan Is Active Until 23 May 2027')
  assert.match(notice.body, /Rs\. 2,994 received through Khalti for 6 months of Pro/)
  assert.match(notice.body, /no automatic renewal/)
  assert.equal(notice.link, '/plans')
  assert.equal(notice.dedupeKey, `plan_purchase:${UUID_A}:paid`)
  assert.equal(notices.planActivated(purchase, { until: null }).title, 'Your Pro Plan Is Active')
  assert.equal(notices.planProofRejected({ purchase, note: 'Blurry', adminId: UUID_B }).email, false)
})

/* ── Receipt ──────────────────────────────────────────────────────────────── */

test('the receipt is a payment receipt for the stored amount, never an invoice, with no VAT', async () => {
  const purchase = {
    id: UUID_A, status: 'PAID', plan_name: 'Pro', months: 12, unit_price: 39900, amount: 478800, payment_method: 'ESEWA',
    created_at: NOW, paid_at: NOW, starts_at: NOW, ends_at: nepal('2027-11-23T12:00:00'),
    payments: [{ status: 'FAILED', provider_ref: 'no' }, { status: 'PAID', provider_ref: '000ABC', test_mode: true }],
    user: { username: 'buyer', email: 'buyer@example.com', profile: { full_name: 'Buyer Name' } },
  }
  const receipt = buildPurchaseReceipt(purchase, NOW)
  assert.equal(receipt.reference, 'RCT-P11111111')
  assert.equal(receipt.total, 478800)
  assert.deepEqual(receipt.line, { description: 'Pro Plan - 12 months', quantity: 12, unit_price: 39900, amount: 478800 })
  assert.equal(receipt.method, 'eSewa')
  assert.equal(receipt.provider_ref, '000ABC')
  assert.equal(receipt.test_mode, true)
  assert.equal(receipt.buyer.name, 'Buyer Name')
  assert.ok(!JSON.stringify(receipt).toLowerCase().includes('vat'))
  assert.throws(() => buildPurchaseReceipt({ ...purchase, status: 'PENDING' }))

  const { buffer, filename } = await purchaseReceiptPdf(purchase)
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-')
  assert.equal(filename, 'qrcard-plan-receipt-11111111.pdf')
})
