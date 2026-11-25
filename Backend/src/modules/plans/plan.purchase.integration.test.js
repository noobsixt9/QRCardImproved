/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/plans/plan.purchase.integration.test.js
 *
 * Buying a plan against the database (a local one only), with a stand-in for eSewa's and
 * Khalti's services on this machine: no call leaves it and no email is sent. It creates
 * throwaway accounts and its own throwaway plans and deletes them at the end; the plans that
 * are already in the database are only read, never written. Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const SECRET = 'plan-purchase-test-secret'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

// What the stand-in providers answer next, and what they were asked.
const stub = { esewa: null, khaltiLookup: null, khaltiInitiate: null, asked: { esewa: [], khaltiInitiate: [] } }

function readJson(req) {
  return new Promise((resolve) => {
    let text = ''
    req.on('data', (chunk) => { text += chunk })
    req.on('end', () => { try { resolve(JSON.parse(text)) } catch { resolve({}) } })
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  if (url.pathname === '/status/') {
    stub.asked.esewa.push(Object.fromEntries(url.searchParams))
    const answer = typeof stub.esewa === 'function' ? stub.esewa(url.searchParams) : stub.esewa
    return send(200, {
      product_code: url.searchParams.get('product_code'),
      transaction_uuid: url.searchParams.get('transaction_uuid'),
      total_amount: Number(url.searchParams.get('total_amount')),
      status: 'NOT_FOUND',
      ref_id: null,
      ...answer,
    })
  }
  if (url.pathname === '/khalti/epayment/initiate/') {
    const body = await readJson(req)
    stub.asked.khaltiInitiate.push(body)
    const [status, answer] = stub.khaltiInitiate(body)
    return send(status, answer)
  }
  if (url.pathname === '/khalti/epayment/lookup/') {
    const [status, answer] = stub.khaltiLookup(await readJson(req))
    return send(status, answer)
  }
  return send(404, {})
})

function signedCallback({ reference, amount }) {
  const names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names'
  // eSewa answers "4800.0"; an amount with paisa keeps both decimals.
  const total = (amount / 100).toFixed(amount % 10 === 0 ? 1 : 2)
  const signature = crypto.createHmac('sha256', SECRET)
    .update(`transaction_code=000TEST,status=COMPLETE,total_amount=${total},transaction_uuid=${reference},product_code=TESTMERCHANT,signed_field_names=${names}`)
    .digest('base64')
  const json = `{"transaction_code":"000TEST","status":"COMPLETE","total_amount":${total},"transaction_uuid":"${reference}","product_code":"TESTMERCHANT","signed_field_names":"${names}","signature":"${signature}"}`
  return Buffer.from(json).toString('base64')
}

const BASE = 'http://localhost:5173'
const DAY = 24 * 60 * 60 * 1000

test('buying a plan against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  Object.assign(process.env, {
    ESEWA_MODE: 'test',
    ESEWA_PRODUCT_CODE: 'TESTMERCHANT',
    ESEWA_SECRET_KEY: SECRET,
    ESEWA_STATUS_URL: `${origin}/status/`,
    KHALTI_MODE: 'test',
    KHALTI_SECRET_KEY: 'integration-test-key',
    KHALTI_BASE_URL: `${origin}/khalti/`,
    BANK_NAME: 'Test Bank',
    BANK_ACCOUNT_NUMBER: '0001',
    // Emails are built and logged, never sent.
    NOTIFY_EMAIL_DRY_RUN: '1',
  })
  delete process.env.ESEWA_FORM_URL

  const prisma = require('../../config/db')
  const payments = require('../payments/payment.service')
  const purchases = require('./plan.purchase.service')
  const planService = require('./plan.service')
  const { addNepalMonths } = require('./plan.purchase.rules')
  const pricing = require('./plan.purchase.pricing')
  const { generatePlanReminders } = require('./plan.reminders')
  const { deleteFile } = require('../../utils/storageService')
  const adminPayments = require('../admin/admin.payments')
  const { buildEmail } = require('../notifications/notification.email')

  const tag = crypto.randomBytes(4).toString('hex').toUpperCase()
  const made = { users: [], plans: [], files: [] }
  let endPlansTurn = async () => {}

  t.after(async () => {
    // Nothing here may throw before the connections are closed: an open server or pool would
    // keep this file's process alive and hold up a whole test run.
    try {
      for (const url of made.files) await deleteFile(url).catch(() => {})
      await prisma.user.deleteMany({ where: { id: { in: made.users } } })
      await prisma.plan.deleteMany({ where: { id: { in: made.plans } } })
    } finally {
      await endPlansTurn().catch(() => {})
      await prisma.$disconnect().catch(() => {})
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  // plan.integration.test.js counts the plans in the database: files that add plans take turns (plan.test-lock.js).
  endPlansTurn = await require('./plan.test-lock').takePlansTurn(prisma)

  async function makeUser(name) {
    const username = `plantest_${name}_${crypto.randomBytes(5).toString('hex')}`
    const user = await prisma.user.create({ data: { email: `${username}@qrcard.test`, username, is_verified: true } })
    made.users.push(user.id)
    return user
  }
  async function makePlan(suffix, data = {}) {
    const plan = await prisma.plan.create({
      data: { key: `T${tag}${suffix}`, name: `Throwaway ${suffix}`, kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 50000, price_yearly: 40000, sort_order: 990, ...data },
    })
    made.plans.push(plan.id)
    return plan
  }
  const account = (id) => prisma.user.findUnique({ where: { id }, select: { plan_id: true, plan_expires_at: true, plan_note: true } })
  const purchaseRow = (id) => prisma.planPurchase.findUnique({ where: { id }, include: { payments: true } })
  const notices = (userId, key) => prisma.notification.count({ where: { user_id: userId, dedupe_key: key } })
  const complete = { status: 'COMPLETE', ref_id: '000PLAN' }

  /** Starts a purchase and an eSewa attempt for it; resolves { purchase, started }. */
  async function startEsewa(user, plan, months = 1) {
    const purchase = await purchases.createPurchase(user.id, { plan_id: plan.id, months, payment_method: 'ESEWA' })
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await payments.initiatePayment(user.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE)
    return { purchase, started }
  }
  const verify = (user, started) => payments.verifyEsewa(user.id, { reference: started.reference, data: signedCallback(started) })

  const plan = await makePlan('A')
  const other = await makePlan('B', { price_monthly: 90000, price_yearly: 0 })
  const alice = await makeUser('a')
  const bob = await makeUser('b')
  const admin = { id: bob.id, username: 'test_admin' }


  await t.test('what is on sale: server-computed amounts, the caller\'s plan, the methods; Coming Soon and the default are not', async () => {
    const quote = await purchases.quote(alice.id)
    const mine = quote.plans.find((p) => p.id === plan.id)
    assert.ok(mine, 'the throwaway plan is on sale')
    assert.deepEqual(mine.terms.map((term) => [term.months, term.unit_price, term.amount, term.saving]), [[1, 50000, 50000, 0], [6, 50000, 300000, 0], [12, 40000, 480000, 120000]])
    assert.equal(mine.relation, 'new')
    assert.deepEqual(quote.terms, [1, 6, 12])
    assert.equal(quote.auto_renew, false)
    assert.equal(quote.discounts_apply, true)
    assert.deepEqual(quote.credit, { balance: 0 })
    assert.equal(quote.renewal, null)
    assert.deepEqual(mine.terms.map((term) => term.billing_period), ['MONTHLY', 'MONTHLY', 'YEARLY'])
    assert.equal(typeof quote.enforced, 'boolean')
    assert.equal(quote.pending, null)
    assert.deepEqual(quote.methods.map((m) => [m.id, m.available]), [['ESEWA', true], ['KHALTI', true], ['BANK_TRANSFER', true]])
    assert.ok(!JSON.stringify(quote.methods).includes(SECRET))
    // Nothing that is Coming Soon, the default, free, inactive or not an account plan is offered.
    const all = await prisma.plan.findMany()
    for (const offered of quote.plans) {
      const row = all.find((p) => p.id === offered.id)
      assert.ok(row.is_active && row.kind === 'ACCOUNT' && row.billing === 'MONTHLY' && row.price_monthly > 0 && row.badge !== 'COMING_SOON' && !row.is_default, offered.key)
    }
    const comingSoon = await makePlan('C', { badge: 'COMING_SOON' })
    assert.ok(!(await purchases.quote(alice.id)).plans.some((p) => p.id === comingSoon.id))
    await assert.rejects(purchases.createPurchase(alice.id, { plan_id: comingSoon.id, months: 1, payment_method: 'ESEWA' }), { status: 409, code: 'PLAN_NOT_PURCHASABLE' })
    await assert.rejects(purchases.createPurchase(alice.id, { plan_id: crypto.randomUUID(), months: 1, payment_method: 'ESEWA' }), { status: 404 })
    await assert.rejects(purchases.createPurchase(alice.id, { plan_id: plan.id, months: 3, payment_method: 'ESEWA' }), { status: 400 })
    assert.equal(await prisma.planPurchase.count({ where: { user_id: alice.id } }), 0)
  })

  await t.test('a purchase is created with the server\'s amount, one pending at a time, and paid through eSewa for exactly that amount', async () => {
    const [first, second] = await Promise.allSettled([
      purchases.createPurchase(alice.id, { plan_id: plan.id, months: 12, payment_method: 'ESEWA' }),
      purchases.createPurchase(alice.id, { plan_id: plan.id, months: 1, payment_method: 'ESEWA' }),
    ])
    // Two "Buy" requests at once: one purchase, the other refused.
    assert.deepEqual([first.status, second.status].sort(), ['fulfilled', 'rejected'])
    assert.equal((first.status === 'rejected' ? first : second).reason.code, 'PURCHASE_PENDING')
    assert.equal(await prisma.planPurchase.count({ where: { user_id: alice.id, status: 'PENDING' } }), 1)
    await purchases.cancelPurchase(alice.id, (first.value || second.value).id)

    const purchase = await purchases.createPurchase(alice.id, { plan_id: plan.id, months: 12, payment_method: 'ESEWA' })
    assert.equal(purchase.status, 'PENDING')
    assert.equal(purchase.amount, 480000)
    assert.equal(purchase.unit_price, 40000)
    assert.equal(purchase.plan.name, 'Throwaway A')
    await assert.rejects(purchases.createPurchase(alice.id, { plan_id: other.id, months: 1, payment_method: 'KHALTI' }), { status: 409, code: 'PURCHASE_PENDING' })
    assert.equal((await purchases.quote(alice.id)).pending.id, purchase.id)

    // The plan's price changes after the purchase was started: the purchase keeps its own.
    await prisma.plan.update({ where: { id: plan.id }, data: { price_yearly: 10000 } })
    stub.esewa = { status: 'NOT_FOUND' }
    stub.asked.esewa = []
    const started = await payments.initiatePayment(alice.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE)
    await prisma.plan.update({ where: { id: plan.id }, data: { price_yearly: 40000 } })
    assert.equal(started.method, 'FORM')
    assert.equal(started.amount, 480000)
    assert.equal(started.fields.total_amount, '4800')
    assert.equal(started.fields.success_url, `${BASE}/payment/esewa/success/${started.reference}`)
    const row = await prisma.payment.findUnique({ where: { reference: started.reference } })
    assert.equal(row.plan_purchase_id, purchase.id)
    assert.equal(row.order_id, null)
    assert.equal(row.amount, 480000)
    assert.equal(row.test_mode, true)

    // Somebody else can neither pay for it, verify it nor learn of it.
    await assert.rejects(payments.initiatePayment(bob.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 404 })
    await assert.rejects(payments.recheckPayment(bob.id, { plan_purchase_id: purchase.id }), { status: 404 })
    await assert.rejects(payments.verifyEsewa(bob.id, { reference: started.reference, data: signedCallback(started) }), { status: 404 })
    await assert.rejects(purchases.cancelPurchase(bob.id, purchase.id), { status: 404 })
    // A purchase id is not an order id, and the other way round.
    await assert.rejects(payments.initiatePayment(alice.id, { order_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 404 })
    await assert.rejects(payments.recheckPayment(alice.id, { order_id: purchase.id }), { status: 404 })
    await assert.rejects(payments.initiatePayment(alice.id, { order_id: purchase.id, plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 400 })

    // Signed answer, but eSewa's status service does not confirm: nothing is activated.
    const pending = await verify(alice, started)
    assert.equal(pending.outcome, 'PENDING')
    assert.equal(pending.target, 'PLAN_PURCHASE')
    assert.equal(pending.order, undefined)
    assert.equal((await account(alice.id)).plan_id, null)
    // The status service was asked about our reference and the purchase's amount.
    assert.ok(stub.asked.esewa.every((q) => q.transaction_uuid === started.reference && Number(q.total_amount) === 4800))

    // Complete for another amount: not paid.
    stub.esewa = { ...complete, total_amount: 48 }
    assert.equal((await payments.recheckPayment(alice.id, { reference: started.reference })).outcome, 'PENDING')
    assert.equal((await account(alice.id)).plan_id, null)

    // Complete: verified four times at once and then again. Activated exactly once.
    stub.esewa = complete
    const before = Date.now()
    const results = await Promise.all([verify(alice, started), verify(alice, started), verify(alice, started), payments.recheckPayment(alice.id, { plan_purchase_id: purchase.id })])
    for (const result of results) {
      assert.equal(result.outcome, 'PAID')
      assert.equal(result.target, 'PLAN_PURCHASE')
      assert.equal(result.purchase.status, 'PAID')
    }
    const again = await verify(alice, started)
    assert.equal(again.outcome, 'PAID')
    assert.equal(again.payment.test_mode, true)

    const paid = await purchaseRow(purchase.id)
    assert.equal(paid.status, 'PAID')
    assert.equal(paid.payments.filter((p) => p.status === 'PAID').length, 1)
    assert.ok(paid.paid_at.getTime() >= before - 1000)
    assert.equal(paid.starts_at.getTime(), paid.paid_at.getTime())
    assert.equal(paid.ends_at.getTime(), addNepalMonths(paid.starts_at, 12).getTime())
    const user = await account(alice.id)
    assert.equal(user.plan_id, plan.id)
    assert.equal(user.plan_expires_at.getTime(), paid.ends_at.getTime())
    assert.match(user.plan_note, /^Purchased Throwaway A for 12 months with eSewa on /)
    assert.equal(again.purchase.ends_at.getTime(), paid.ends_at.getTime())
    // Told once, with the right subject for the email.
    assert.equal(await notices(alice.id, `plan_purchase:${purchase.id}:paid`), 1)
    const notice = await prisma.notification.findFirst({ where: { user_id: alice.id, dedupe_key: `plan_purchase:${purchase.id}:paid` } })
    assert.equal(notice.type, 'PAYMENT')
    assert.match(notice.title, /^Your Throwaway A Plan Is Active Until \d{1,2} [A-Z][a-z]+ \d{4}$/)
    assert.equal(buildEmail(notice, { kind: 'PLAN' }).subject, notice.title)

    // The effective plan is the bought one, and it lapses by itself when the period ends.
    assert.equal((await planService.planContext(alice.id)).plan.id, plan.id)
    assert.notEqual((await planService.planContext(alice.id, new Date(paid.ends_at.getTime() + 1000))).plan.id, plan.id)

    // Paid purchases cannot be paid, cancelled or given a slip.
    await assert.rejects(payments.initiatePayment(alice.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 409, code: 'ALREADY_PAID' })
    await assert.rejects(purchases.cancelPurchase(alice.id, purchase.id), { status: 409 })
    assert.equal((await purchases.quote(alice.id)).pending, null)
    assert.equal((await purchases.quote(alice.id)).plans.find((p) => p.id === plan.id).relation, 'extend')
    assert.equal((await purchases.quote(alice.id)).plans.find((p) => p.id === other.id).relation, 'switch')
  })

  await t.test('buying the same plan again extends from the current end; two attempts both completed activate once', async () => {
    const expiryBefore = (await account(alice.id)).plan_expires_at
    const purchase = await purchases.createPurchase(alice.id, { plan_id: plan.id, months: 6, payment_method: 'ESEWA' })
    stub.esewa = { status: 'NOT_FOUND' }
    const first = await payments.initiatePayment(alice.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE)
    const second = await payments.initiatePayment(alice.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE)
    stub.esewa = complete
    await Promise.all([verify(alice, first), verify(alice, second), verify(alice, first), verify(alice, second)])

    const paid = await purchaseRow(purchase.id)
    assert.equal(paid.status, 'PAID')
    assert.equal(paid.starts_at.getTime(), expiryBefore.getTime())
    assert.equal(paid.ends_at.getTime(), addNepalMonths(expiryBefore, 6).getTime())
    // Extended by six months once, not twice.
    assert.equal((await account(alice.id)).plan_expires_at.getTime(), addNepalMonths(expiryBefore, 6).getTime())
    assert.equal(paid.payments.filter((p) => p.status === 'PAID').length, 1)
    const loser = paid.payments.find((p) => p.status !== 'PAID')
    assert.equal(loser.provider_response.duplicate, true)
    assert.equal(await notices(alice.id, `plan_purchase:${purchase.id}:paid`), 1)

    // The admin's payments page shows both attempts as plan payments, flags the duplicate, and keeps order money apart.
    const attempts = await adminPayments.listAttempts({ page: 1, limit: 50, target: 'plan', q: alice.username })
    assert.equal(attempts.items.length, 3)
    for (const item of attempts.items) {
      assert.equal(item.target, 'PLAN_PURCHASE')
      assert.equal(item.order, null)
      assert.equal(item.order_id, null)
      assert.equal(item.plan_purchase.plan_name, 'Throwaway A')
    }
    assert.equal(attempts.items.filter((item) => item.duplicate).length, 1)
    assert.equal((await adminPayments.listAttempts({ page: 1, limit: 50, target: 'order', q: alice.username })).items.length, 0)
    const summary = await adminPayments.getPaymentsSummary()
    // These were sandbox payments: no real plan revenue, and print order money is untouched.
    assert.ok(summary.plan_revenue.sandbox.amount >= 480000 + 300000)
    assert.ok(summary.plan_revenue.sandbox.purchases >= 2)
    const orderPaid = await prisma.printingOrder.aggregate({ where: { user_id: alice.id }, _count: { _all: true } })
    assert.equal(orderPaid._count._all, 0)
  })

  await t.test('a different plan replaces the current one at once: the unused value of the old plan comes off the price', async () => {
    // Alice paid Rs. 4,800 for a year that has just started and Rs. 3,000 for six months after it.
    const before = await prisma.planPurchase.findMany({ where: { user_id: alice.id, status: 'PAID' }, orderBy: { starts_at: 'asc' } })
    const expected = pricing.prorationCredit(before, new Date()).credit
    assert.ok(expected > 480000 + 300000 - 2000 && expected <= 480000 + 300000, `the credit is the two payments less at most a day: ${expected}`)
    const quoted = await purchases.quotePurchase(alice.id, { plan_id: other.id, months: 12 })
    assert.equal(quoted.kind, 'CHANGE')
    assert.deepEqual([quoted.list_amount, quoted.proration_credit, quoted.amount], [1080000, expected, 1080000 - expected])
    assert.equal(quoted.proration.to_store_credit, 0)

    const { purchase, started } = await startEsewa(alice, other, 12)
    assert.deepEqual([purchase.kind, purchase.list_amount, purchase.proration_credit, purchase.amount], ['CHANGE', 1080000, expected, 1080000 - expected])
    assert.equal(started.amount, 1080000 - expected)
    stub.esewa = complete
    assert.equal((await verify(alice, started)).outcome, 'PAID')
    const paid = await purchaseRow(purchase.id)
    assert.equal(paid.starts_at.getTime(), paid.paid_at.getTime())
    const user = await account(alice.id)
    assert.equal(user.plan_id, other.id)
    assert.equal(user.plan_expires_at.getTime(), addNepalMonths(paid.paid_at, 12).getTime())
    // The periods of the plan that was left end at that moment: their value cannot be counted again.
    for (const old of await prisma.planPurchase.findMany({ where: { id: { in: before.map((row) => row.id) } } })) {
      assert.equal(old.ends_at.getTime(), paid.paid_at.getTime())
      assert.ok(old.starts_at.getTime() <= old.ends_at.getTime())
    }
    assert.equal((await purchases.quotePurchase(alice.id, { plan_id: plan.id, months: 1 })).proration_credit, 50000, 'going back credits the new plan only, capped at the price')
  })

  await t.test('Khalti: asked for the purchase amount, and only its lookup activates the plan', async () => {
    const purchase = await purchases.createPurchase(bob.id, { plan_id: plan.id, months: 6, payment_method: 'KHALTI' })
    stub.asked.khaltiInitiate = []
    stub.khaltiInitiate = () => [200, { pidx: 'pidxPLAN123456', payment_url: 'https://test-pay.khalti.com/?pidx=pidxPLAN123456' }]
    const started = await payments.initiatePayment(bob.id, { plan_purchase_id: purchase.id, provider: 'KHALTI' }, BASE)
    assert.equal(started.method, 'REDIRECT')
    assert.equal(started.amount, 300000)
    assert.equal(stub.asked.khaltiInitiate[0].amount, 300000)
    assert.equal(stub.asked.khaltiInitiate[0].purchase_order_id, started.reference)
    assert.equal(stub.asked.khaltiInitiate[0].purchase_order_name, 'QRCard Throwaway A Plan, 6 months')
    assert.equal(stub.asked.khaltiInitiate[0].return_url, `${BASE}/payment/khalti/return/${started.reference}`)

    await assert.rejects(payments.verifyKhalti(bob.id, { reference: started.reference, pidx: 'someoneElses1' }), { status: 400 })
    stub.khaltiLookup = () => [200, { pidx: 'pidxPLAN123456', total_amount: 300000, status: 'Pending', transaction_id: null }]
    assert.equal((await payments.verifyKhalti(bob.id, { reference: started.reference, pidx: 'pidxPLAN123456' })).outcome, 'PENDING')
    stub.khaltiLookup = () => [200, { pidx: 'pidxPLAN123456', total_amount: 100, status: 'Completed', transaction_id: 'TXN1' }]
    assert.equal((await payments.verifyKhalti(bob.id, { reference: started.reference, pidx: 'pidxPLAN123456' })).outcome, 'PENDING')
    assert.equal((await account(bob.id)).plan_id, null)

    stub.khaltiLookup = () => [200, { pidx: 'pidxPLAN123456', total_amount: 300000, status: 'Completed', transaction_id: 'TXN1' }]
    const results = await Promise.all([1, 2, 3].map(() => payments.verifyKhalti(bob.id, { reference: started.reference, pidx: 'pidxPLAN123456' })))
    for (const result of results) assert.equal(result.outcome, 'PAID')
    const user = await account(bob.id)
    assert.equal(user.plan_id, plan.id)
    assert.equal(user.plan_expires_at.getTime(), (await purchaseRow(purchase.id)).ends_at.getTime())
    assert.equal(await notices(bob.id, `plan_purchase:${purchase.id}:paid`), 1)

    // The admin's own re-check of a settled plan payment says so and changes nothing.
    const rechecked = await payments.adminRecheckAttempt(started.reference)
    assert.equal(rechecked.target, 'PLAN_PURCHASE')
    assert.match(rechecked.message, /already settled/)

    // The receipt: for the buyer only, and only once paid.
    const paid = await purchases.getOwnPaidPurchase(bob.id, purchase.id)
    assert.equal(paid.amount, 300000)
    await assert.rejects(purchases.getOwnPaidPurchase(alice.id, purchase.id), { status: 404 })
  })

  await t.test('bank transfer: slip, reject, new slip, mark paid (once, under a race), with the admin kept in the note', async () => {
    const carol = await makeUser('c')
    const purchase = await purchases.createPurchase(carol.id, { plan_id: plan.id, months: 1, payment_method: 'BANK_TRANSFER' })
    assert.equal(purchase.has_payment_proof, false)
    await assert.rejects(payments.initiatePayment(carol.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 409 })
    await assert.rejects(purchases.getOwnPaidPurchase(carol.id, purchase.id), { status: 409 })
    await assert.rejects(purchases.adminRejectProof(purchase.id, { note: 'Nothing there' }, admin), { status: 409, code: 'NO_PROOF' })

    await assert.rejects(purchases.savePaymentProof(carol.id, purchase.id, null), { status: 400 })
    await assert.rejects(purchases.savePaymentProof(carol.id, purchase.id, { buffer: Buffer.from('<svg onload=alert(1)>') }), { status: 400 })
    await assert.rejects(purchases.savePaymentProof(alice.id, purchase.id, { buffer: PNG }), { status: 404 })
    const withSlip = await purchases.savePaymentProof(carol.id, purchase.id, { buffer: PNG })
    assert.equal(withSlip.has_payment_proof, true)
    assert.equal(withSlip.closes_at, null)
    // The slip's address never leaves the server; its bytes go to the buyer and to admins only.
    assert.ok(!JSON.stringify(withSlip).includes('payment-proofs'))
    const firstUrl = (await purchaseRow(purchase.id)).payment_proof_url
    assert.match(firstUrl, /payment-proofs\//)
    assert.equal((await purchases.getOwnPaymentProof(carol.id, purchase.id)).type, 'image/png')
    await assert.rejects(purchases.getOwnPaymentProof(alice.id, purchase.id), { status: 404 })
    assert.equal((await purchases.adminPaymentProof(purchase.id)).type, 'image/png')

    const waiting = await purchases.adminList({ page: 1, limit: 20, proof: true, q: carol.username })
    assert.equal(waiting.items.length, 1)
    assert.equal(waiting.items[0].user.username, carol.username)
    assert.ok(waiting.summary.proofs >= 1)

    // Rejected: the slip is gone, the buyer is told with the note, the purchase stays pending.
    const rejected = await purchases.adminRejectProof(purchase.id, { note: 'The amount is cut off' }, admin)
    assert.equal(rejected.has_payment_proof, false)
    assert.equal(rejected.status, 'PENDING')
    await assert.rejects(purchases.getOwnPaymentProof(carol.id, purchase.id), { status: 404 })
    const told = await prisma.notification.findFirst({ where: { user_id: carol.id, title: { startsWith: 'New Payment Slip Needed' } } })
    assert.match(told.body, /The amount is cut off/)
    assert.equal(told.data.rejected_by, admin.id)
    assert.equal(told.link, '/plans')

    await purchases.savePaymentProof(carol.id, purchase.id, { buffer: PNG })
    made.files.push((await purchaseRow(purchase.id)).payment_proof_url)

    // Two admins press Mark Paid at once: one activation.
    const marks = await Promise.allSettled([purchases.adminMarkPaid(purchase.id, admin), purchases.adminMarkPaid(purchase.id, admin)])
    assert.deepEqual(marks.map((m) => m.status).sort(), ['fulfilled', 'rejected'])
    assert.equal(marks.find((m) => m.status === 'rejected').reason.status, 409)
    await assert.rejects(purchases.adminMarkPaid(purchase.id, admin), { status: 409, code: 'ALREADY_PAID' })
    const paid = await purchaseRow(purchase.id)
    const user = await account(carol.id)
    assert.equal(paid.status, 'PAID')
    assert.equal(user.plan_id, plan.id)
    assert.equal(user.plan_expires_at.getTime(), addNepalMonths(paid.paid_at, 1).getTime())
    assert.match(user.plan_note, /with bank transfer on .*, marked paid by test_admin$/)
    assert.equal(await notices(carol.id, `plan_purchase:${purchase.id}:paid`), 1)
    assert.equal(paid.payments.length, 0)
    // A paid slip can no longer be replaced or rejected.
    await assert.rejects(purchases.savePaymentProof(carol.id, purchase.id, { buffer: PNG }), { status: 409 })
    await assert.rejects(purchases.adminRejectProof(purchase.id, { note: 'Too late' }, admin), { status: 409 })

    // Real money (not a sandbox payment): it is plan revenue, and never print order revenue.
    const summary = await adminPayments.getPaymentsSummary()
    assert.ok(summary.plan_revenue.paid.amount >= 50000)
    const orders = await prisma.printingOrder.count({ where: { user_id: carol.id } })
    assert.equal(orders, 0)
    assert.equal((await planService.userPlan(carol.id)).last_purchase.id, purchase.id)

    // An online purchase can never be marked paid by hand.
    const dave = await makeUser('d')
    const online = await purchases.createPurchase(dave.id, { plan_id: plan.id, months: 1, payment_method: 'ESEWA' })
    await assert.rejects(purchases.adminMarkPaid(online.id, admin), { status: 422 })
    assert.equal((await account(dave.id)).plan_id, null)
  })

  await t.test('cancelling, and a payment that arrives after all', async () => {
    const erin = await makeUser('e')
    const { purchase, started } = await startEsewa(erin, plan, 1)
    const cancelled = await purchases.cancelPurchase(erin.id, purchase.id)
    assert.equal(cancelled.status, 'CANCELLED')
    assert.equal((await prisma.payment.findUnique({ where: { reference: started.reference } })).status, 'CANCELLED')
    await assert.rejects(purchases.cancelPurchase(erin.id, purchase.id), { status: 409 })
    await assert.rejects(payments.initiatePayment(erin.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 409 })
    // A new one can be started straight away.
    const next = await purchases.createPurchase(erin.id, { plan_id: plan.id, months: 1, payment_method: 'ESEWA' })
    await purchases.cancelPurchase(erin.id, next.id)

    // eSewa took the money for the cancelled purchase after all: it is honoured, not lost.
    stub.esewa = complete
    const late = await payments.recheckPayment(erin.id, { reference: started.reference })
    assert.equal(late.outcome, 'PAID')
    assert.equal((await purchaseRow(purchase.id)).status, 'PAID')
    assert.equal((await account(erin.id)).plan_id, plan.id)

    // Cancelling asks the provider first: a purchase that was in fact paid is activated instead.
    const frank = await makeUser('f')
    const paidMeanwhile = await startEsewa(frank, plan, 1)
    stub.esewa = complete
    await assert.rejects(purchases.cancelPurchase(frank.id, paidMeanwhile.purchase.id), { status: 409, code: 'ALREADY_PAID' })
    assert.equal((await account(frank.id)).plan_id, plan.id)
  })

  await t.test('unfinished purchases are closed after three days when listed; one with a slip waiting is kept', async () => {
    const gita = await makeUser('g')
    const hari = await makeUser('h')
    const old = new Date(Date.now() - 3 * DAY - 60 * 1000)
    const stale = await purchases.createPurchase(gita.id, { plan_id: plan.id, months: 1, payment_method: 'KHALTI' })
    await prisma.planPurchase.update({ where: { id: stale.id }, data: { created_at: old } })
    const kept = await purchases.createPurchase(hari.id, { plan_id: plan.id, months: 1, payment_method: 'BANK_TRANSFER' })
    await purchases.savePaymentProof(hari.id, kept.id, { buffer: PNG })
    made.files.push((await purchaseRow(kept.id)).payment_proof_url)
    await prisma.planPurchase.update({ where: { id: kept.id }, data: { created_at: old } })

    const listed = await purchases.listPurchases(gita.id)
    assert.equal(listed.find((p) => p.id === stale.id).status, 'EXPIRED')
    assert.equal((await purchases.listPurchases(hari.id))[0].status, 'PENDING')
    // Expired: nothing in the way of a new purchase, and it cannot be paid any more.
    await assert.rejects(payments.initiatePayment(gita.id, { plan_purchase_id: stale.id, provider: 'KHALTI' }, BASE), { status: 409 })
    const fresh = await purchases.createPurchase(gita.id, { plan_id: plan.id, months: 1, payment_method: 'KHALTI' })
    assert.equal(fresh.status, 'PENDING')
    assert.ok(new Date(fresh.closes_at).getTime() > Date.now() + 2 * DAY)
    assert.equal((await account(gita.id)).plan_id, null)

    // The admin list filters by status and finds people by name.
    const expired = await purchases.adminList({ page: 1, limit: 20, status: 'EXPIRED', q: gita.username })
    assert.deepEqual(expired.items.map((p) => p.id), [stale.id])
    assert.equal(typeof expired.enforced, 'boolean')
    // An expired bank transfer the admin finds the money for can still be marked paid; a cancelled one cannot.
    await prisma.planPurchase.update({ where: { id: kept.id }, data: { status: 'CANCELLED' } })
    await assert.rejects(purchases.adminMarkPaid(kept.id, admin), { status: 422 })
    await prisma.planPurchase.update({ where: { id: kept.id }, data: { status: 'EXPIRED' } })
    assert.equal((await purchases.adminMarkPaid(kept.id, admin)).status, 'PAID')
  })

  await t.test('reminders: a week before the plan ends, again the day before, and once when it has ended', async () => {
    const ina = await makeUser('i')
    const soon = new Date(Date.now() + 4 * DAY)
    await prisma.user.update({ where: { id: ina.id }, data: { plan_id: plan.id, plan_expires_at: soon } })
    assert.equal(await generatePlanReminders({ userId: ina.id }), 1)
    assert.equal(await generatePlanReminders({ userId: ina.id }), 0)
    assert.equal(await generatePlanReminders({ userId: ina.id, now: new Date(Date.now() + DAY) }), 0)
    const first = await prisma.notification.findFirst({ where: { user_id: ina.id } })
    assert.match(first.title, /^Your Throwaway A Plan Ends in (3|4|5) Days$/)
    // It opens the plan's checkout, in the app and in the email (the Renew button).
    assert.equal(first.link, `/plans?plan=${plan.key}&renew=1`)
    const mail = buildEmail(first, { kind: 'PLAN_RENEW', rows: [['Plan', 'Throwaway A']] })
    assert.equal(mail.subject, first.title)
    assert.match(mail.html, /Renew Plan/)
    assert.ok(mail.html.includes(`/plans?plan=${plan.key}&amp;renew=1`) || mail.html.includes(`/plans?plan=${plan.key}&renew=1`))
    assert.doesNotMatch(mail.html, /auto-?renew|renews automatically/i)

    // The day before: said again, once.
    assert.equal(await generatePlanReminders({ userId: ina.id, now: new Date(soon.getTime() - DAY) }), 1)
    assert.equal(await generatePlanReminders({ userId: ina.id, now: new Date(soon.getTime() - 60 * 1000) }), 0)

    // The day it lapses.
    assert.equal(await generatePlanReminders({ userId: ina.id, now: new Date(soon.getTime() + 60 * 1000) }), 1)
    assert.equal(await generatePlanReminders({ userId: ina.id, now: new Date(soon.getTime() + DAY) }), 0)
    const titles = (await prisma.notification.findMany({ where: { user_id: ina.id } })).map((n) => n.title)
    assert.ok(titles.includes('Your Throwaway A Plan Has Ended'))
    assert.equal(titles.length, 3)
    // An account with no expiry, or far from it, gets nothing.
    await prisma.user.update({ where: { id: ina.id }, data: { plan_expires_at: new Date(Date.now() + 40 * DAY) } })
    assert.equal(await generatePlanReminders({ userId: ina.id }), 0)
  })
})
