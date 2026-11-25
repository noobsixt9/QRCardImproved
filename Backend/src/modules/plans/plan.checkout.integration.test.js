/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/plans/plan.checkout.integration.test.js
 *
 * The checkout of an account plan against the database (a local one only): yearly billing,
 * coupons and store credit (with the races for the last use of a code and for a balance),
 * purchases that need no payment, changing plan mid-term, ending a plan early and an admin's
 * refund. Purchases are paid by bank transfer (an admin marks them paid), so no payment
 * provider is involved and no call leaves this machine; emails are built and logged, never
 * sent. It creates throwaway accounts, plans and coupons and deletes them at the end; the
 * plans already in the database are only read. Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const DAY = 24 * 60 * 60 * 1000

test('the plan checkout against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')
  Object.assign(process.env, { BANK_NAME: 'Test Bank', BANK_ACCOUNT_NUMBER: '0001', NOTIFY_EMAIL_DRY_RUN: '1' })
  const enforcementBefore = process.env.ENFORCE_PLAN_LIMITS

  const prisma = require('../../config/db')
  const purchases = require('./plan.purchase.service')
  const { activatePurchase } = require('./plan.purchase.activate')
  const pricing = require('./plan.purchase.pricing')
  const { addNepalMonths } = require('./plan.purchase.rules')
  const { buildPurchaseReceipt } = require('./plan.purchase.receipt')
  const rewards = require('../rewards/rewards.service')
  const planService = require('./plan.service')

  const tag = crypto.randomBytes(4).toString('hex').toUpperCase()
  const made = { users: [], plans: [], coupons: [] }
  let endPlansTurn = async () => {}

  t.after(async () => {
    try {
      if (enforcementBefore === undefined) delete process.env.ENFORCE_PLAN_LIMITS
      else process.env.ENFORCE_PLAN_LIMITS = enforcementBefore
      // Accounts first: their purchases, redemptions, credit rows and notifications go with them.
      await prisma.credit.deleteMany({ where: { user_id: { in: made.users } } })
      await prisma.user.deleteMany({ where: { id: { in: made.users } } })
      await prisma.coupon.deleteMany({ where: { id: { in: made.coupons } } })
      await prisma.plan.deleteMany({ where: { id: { in: made.plans } } })
    } finally {
      await endPlansTurn().catch(() => {})
      await prisma.$disconnect().catch(() => {})
    }
  })

  // plan.integration.test.js counts the plans in the database: files that add plans take turns (plan.test-lock.js).
  endPlansTurn = await require('./plan.test-lock').takePlansTurn(prisma)

  async function makeUser(name, credit = 0) {
    const username = `checkout_${name}_${crypto.randomBytes(5).toString('hex')}`
    const user = await prisma.user.create({ data: { email: `${username}@qrcard.test`, username, is_verified: true } })
    made.users.push(user.id)
    if (credit) await prisma.credit.create({ data: { user_id: user.id, amount: credit, reason: 'ADMIN', note: 'Test credit' } })
    return user
  }
  async function makePlan(suffix, data = {}) {
    const plan = await prisma.plan.create({
      data: { key: `K${tag}${suffix}`, name: `Checkout ${suffix}`, kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 50000, price_yearly: 40000, sort_order: 991, ...data },
    })
    made.plans.push(plan.id)
    return plan
  }
  async function makeCoupon(suffix, data = {}) {
    const coupon = await prisma.coupon.create({ data: { code: `C${tag}${suffix}`.slice(0, 20), kind: 'PERCENT', value: 10, per_user_limit: 1, ...data } })
    made.coupons.push(coupon.id)
    return coupon
  }
  const adminUser = await makeUser('admin')
  const admin = { id: adminUser.id, username: adminUser.username }
  const balance = (user) => rewards.creditBalance(prisma, user.id)
  const ledger = (purchaseId) => prisma.credit.findMany({ where: { plan_purchase_id: purchaseId }, orderBy: { created_at: 'asc' }, select: { amount: true, reason: true } })
  const coupon = (id) => prisma.coupon.findUnique({ where: { id }, include: { redemptions: true } })
  const account = (user) => prisma.user.findUnique({ where: { id: user.id }, select: { plan_id: true, plan_expires_at: true, plan_note: true } })
  const row = (id) => prisma.planPurchase.findUnique({ where: { id }, include: { payments: true } })
  const invariant = (p) => assert.equal(p.list_amount - p.proration_credit - p.coupon_discount - p.credit_used, p.amount, 'list - change credit - coupon - credit = amount')
  /** A purchase by bank transfer, marked paid by the admin. */
  async function buyByBank(user, body) {
    const purchase = await purchases.createPurchase(user.id, { payment_method: 'BANK_TRANSFER', ...body })
    await purchases.adminMarkPaid(purchase.id, admin)
    return row(purchase.id)
  }

  const pro = await makePlan('P')
  const max = await makePlan('M', { price_monthly: 90000, price_yearly: 75000 })

  await t.test('yearly billing: 12 months at the yearly price, stored as YEARLY; the quote shows the saving', async () => {
    const yan = await makeUser('yearly')
    const quoted = await purchases.quotePurchase(yan.id, { plan_id: pro.id, months: 12, billing_period: 'YEARLY' })
    assert.deepEqual(
      [quoted.kind, quoted.billing_period, quoted.unit_price, quoted.list_amount, quoted.full_amount, quoted.saving, quoted.amount, quoted.needs_payment],
      ['NEW', 'YEARLY', 40000, 480000, 600000, 120000, 480000, true],
    )
    assert.equal(new Date(quoted.period.ends_at).getTime(), addNepalMonths(new Date(quoted.period.starts_at), 12).getTime())
    // Nothing was stored or reserved by asking.
    assert.equal(await prisma.planPurchase.count({ where: { user_id: yan.id } }), 0)
    // Yearly is the 12-month term only; a plan with no yearly price has none.
    await assert.rejects(purchases.quotePurchase(yan.id, { plan_id: pro.id, months: 6, billing_period: 'YEARLY' }), { status: 400, code: 'TERM_NOT_ON_SALE' })
    await assert.rejects(purchases.createPurchase(yan.id, { plan_id: pro.id, months: 12, billing_period: 'MONTHLY', payment_method: 'BANK_TRANSFER' }), { status: 400, code: 'TERM_NOT_ON_SALE' })
    const noYearly = await makePlan('N', { price_yearly: 0 })
    await assert.rejects(purchases.quotePurchase(yan.id, { plan_id: noYearly.id, months: 12, billing_period: 'YEARLY' }), { status: 400 })
    assert.deepEqual((await purchases.quote(yan.id)).plans.find((p) => p.id === noYearly.id).terms.map((term) => term.billing_period), ['MONTHLY', 'MONTHLY', 'MONTHLY'])

    const paid = await buyByBank(yan, { plan_id: pro.id, months: 12, billing_period: 'YEARLY', expected_amount: 480000 })
    assert.deepEqual([paid.billing_period, paid.kind, paid.months, paid.list_amount, paid.amount], ['YEARLY', 'NEW', 12, 480000, 480000])
    invariant(paid)
    // The buyer agreed to another amount than the server works out: refused, nothing stored.
    await assert.rejects(purchases.createPurchase(yan.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', expected_amount: 49999 }), { status: 409, code: 'PRICE_CHANGED' })
    await assert.rejects(purchases.createPurchase(yan.id, { plan_id: pro.id, months: 1 }), { status: 400, code: 'METHOD_REQUIRED' })
    assert.equal(await prisma.planPurchase.count({ where: { user_id: yan.id, status: 'PENDING' } }), 0)
  })

  await t.test('a coupon: checked by the quote with the print order rules, used when the purchase starts, given back when it is cancelled or closes unpaid', async () => {
    const cara = await makeUser('coupon')
    const ten = await makeCoupon('TEN', { min_amount: 100000 })
    // Too small for the code: reported, and simply left out of the amount.
    const small = await purchases.quotePurchase(cara.id, { plan_id: pro.id, months: 1, coupon_code: ten.code })
    assert.deepEqual([small.coupon.applied, small.coupon.problem, small.coupon.min_amount, small.coupon_discount, small.amount], [false, 'COUPON_MIN_AMOUNT', 100000, 0, 50000])
    const unknown = await purchases.quotePurchase(cara.id, { plan_id: pro.id, months: 6, coupon_code: 'NOSUCHCODE1' })
    assert.deepEqual([unknown.coupon.problem, unknown.amount], ['COUPON_UNKNOWN', 300000])
    for (const [data, problem] of [[{ is_active: false }, 'COUPON_INACTIVE'], [{ starts_at: new Date(Date.now() + DAY) }, 'COUPON_NOT_STARTED'], [{ expires_at: new Date(Date.now() - DAY) }, 'COUPON_EXPIRED'], [{ max_uses: 3, used_count: 3 }, 'COUPON_USED_UP']]) {
      const bad = await makeCoupon(problem.replace(/[^A-Z]/g, '').slice(6, 10) + crypto.randomBytes(2).toString('hex').toUpperCase(), data)
      assert.equal((await purchases.quotePurchase(cara.id, { plan_id: pro.id, months: 6, coupon_code: bad.code })).coupon.problem, problem)
      await assert.rejects(purchases.createPurchase(cara.id, { plan_id: pro.id, months: 6, payment_method: 'BANK_TRANSFER', coupon_code: bad.code }), { status: 409, code: problem })
    }
    assert.equal(await prisma.planPurchase.count({ where: { user_id: cara.id } }), 0, 'a refused coupon stores nothing')

    // 10% of Rs. 3,000 = Rs. 300. Typed in lower case with spaces: the same code.
    const quoted = await purchases.quotePurchase(cara.id, { plan_id: pro.id, months: 6, coupon_code: ` ${ten.code.toLowerCase()} ` })
    assert.deepEqual([quoted.coupon.applied, quoted.coupon.code, quoted.coupon_discount, quoted.amount], [true, ten.code, 30000, 270000])
    assert.equal((await coupon(ten.id)).used_count, 0, 'a quote reserves nothing')

    const purchase = await purchases.createPurchase(cara.id, { plan_id: pro.id, months: 6, payment_method: 'BANK_TRANSFER', coupon_code: ten.code, expected_amount: 270000 })
    assert.deepEqual([purchase.status, purchase.list_amount, purchase.coupon_code, purchase.coupon_discount, purchase.amount], ['PENDING', 300000, ten.code, 30000, 270000])
    invariant(purchase)
    let used = await coupon(ten.id)
    assert.equal(used.used_count, 1)
    assert.deepEqual(used.redemptions.map((r) => [r.plan_purchase_id, r.order_id, r.user_id, r.amount]), [[purchase.id, null, cara.id, 30000]])

    // Cancelled (twice, at once): the use goes back exactly once and the code can be used again.
    await Promise.allSettled([purchases.cancelPurchase(cara.id, purchase.id), purchases.cancelPurchase(cara.id, purchase.id)])
    used = await coupon(ten.id)
    assert.deepEqual([used.used_count, used.redemptions.length], [0, 0])

    // Started again and never finished: closed after three days, and the use goes back.
    const second = await purchases.createPurchase(cara.id, { plan_id: pro.id, months: 6, payment_method: 'BANK_TRANSFER', coupon_code: ten.code })
    assert.equal((await coupon(ten.id)).used_count, 1)
    await prisma.planPurchase.update({ where: { id: second.id }, data: { created_at: new Date(Date.now() - 4 * DAY) } })
    await purchases.listPurchases(cara.id)
    assert.equal((await row(second.id)).status, 'EXPIRED')
    assert.deepEqual([(await coupon(ten.id)).used_count, (await coupon(ten.id)).redemptions.length], [0, 0])

    // Paid: the use stays, and this buyer cannot use the code a second time.
    const paid = await buyByBank(cara, { plan_id: pro.id, months: 6, coupon_code: ten.code })
    assert.deepEqual([paid.status, paid.amount, paid.coupon_discount], ['PAID', 270000, 30000])
    assert.deepEqual([(await coupon(ten.id)).used_count, (await coupon(ten.id)).redemptions[0].plan_purchase_id], [1, paid.id])
    assert.equal((await purchases.quotePurchase(cara.id, { plan_id: pro.id, months: 6, coupon_code: ten.code })).coupon.problem, 'COUPON_ALREADY_USED')
    await assert.rejects(purchases.createPurchase(cara.id, { plan_id: pro.id, months: 6, payment_method: 'BANK_TRANSFER', coupon_code: ten.code }), { status: 409, code: 'COUPON_ALREADY_USED' })
  })

  await t.test('RACE: a coupon with one use left and eight buyers at once is used exactly once', async () => {
    const last = await makeCoupon('LAST', { kind: 'FIXED', value: 10000, max_uses: 1 })
    const buyers = await Promise.all(Array.from({ length: 8 }, (_, index) => makeUser(`race${index}`)))
    const results = await Promise.allSettled(buyers.map((buyer) => purchases.createPurchase(buyer.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', coupon_code: last.code })))
    const won = results.filter((result) => result.status === 'fulfilled')
    const lost = results.filter((result) => result.status === 'rejected')
    assert.equal(won.length, 1, 'exactly one buyer gets the last use')
    assert.equal(lost.length, 7)
    for (const result of lost) assert.deepEqual([result.reason.status, result.reason.code], [409, 'COUPON_USED_UP'])
    const used = await coupon(last.id)
    assert.deepEqual([used.used_count, used.redemptions.length], [1, 1])
    assert.equal(won[0].value.amount, 40000)
    // The losers stored nothing at all.
    assert.equal(await prisma.planPurchase.count({ where: { user_id: { in: buyers.map((b) => b.id) } } }), 1)

    // The winner cancels and eight buyers try again: again exactly one.
    await purchases.cancelPurchase(won[0].value.user_id || buyers.find((b) => b.id === used.redemptions[0].user_id).id, won[0].value.id)
    assert.equal((await coupon(last.id)).used_count, 0)
    const again = await Promise.allSettled(buyers.map((buyer) => purchases.createPurchase(buyer.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', coupon_code: last.code })))
    assert.equal(again.filter((result) => result.status === 'fulfilled').length, 1)
    assert.equal((await coupon(last.id)).used_count, 1)
  })

  await t.test('store credit: spent when the purchase starts, back when it is cancelled, never spent twice and never below zero', async () => {
    const dev = await makeUser('credit', 20000)
    assert.deepEqual((await purchases.quote(dev.id)).credit, { balance: 20000 })
    // Not asked for: none is used.
    assert.deepEqual((await purchases.quotePurchase(dev.id, { plan_id: pro.id, months: 1 })).credit, { available: 20000, usable: 20000, used: 0 })
    const quoted = await purchases.quotePurchase(dev.id, { plan_id: pro.id, months: 1, use_credit: true })
    assert.deepEqual([quoted.credit.used, quoted.credit_used, quoted.amount], [20000, 20000, 30000])
    assert.equal(await balance(dev), 20000, 'a quote spends nothing')

    // Six "Buy" requests at once, all asking for the credit: one purchase, the credit spent once.
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => purchases.createPurchase(dev.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', use_credit: true })))
    const won = results.filter((result) => result.status === 'fulfilled')
    assert.equal(won.length, 1)
    for (const result of results.filter((r) => r.status === 'rejected')) assert.equal(result.reason.code, 'PURCHASE_PENDING')
    const purchase = won[0].value
    assert.deepEqual([purchase.credit_used, purchase.amount], [20000, 30000])
    invariant(purchase)
    assert.equal(await balance(dev), 0)
    assert.deepEqual(await ledger(purchase.id), [{ amount: -20000, reason: 'PLAN_SPENT' }])

    // Cancelled three times at once: given back once.
    await Promise.allSettled([1, 2, 3].map(() => purchases.cancelPurchase(dev.id, purchase.id)))
    assert.equal(await balance(dev), 20000)
    assert.deepEqual(await ledger(purchase.id), [{ amount: -20000, reason: 'PLAN_SPENT' }, { amount: 20000, reason: 'PLAN_REFUNDED' }])

    // Closed unpaid after three days: given back too.
    const stale = await purchases.createPurchase(dev.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', use_credit: true })
    assert.equal(await balance(dev), 0)
    await prisma.planPurchase.update({ where: { id: stale.id }, data: { created_at: new Date(Date.now() - 4 * DAY) } })
    assert.equal((await purchases.quote(dev.id)).pending, null)
    assert.equal(await balance(dev), 20000)

    // A plan purchase and a credit deduction by an admin at the same moment: the ledger never goes below zero.
    const [bought] = await Promise.allSettled([
      purchases.createPurchase(dev.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', use_credit: true }),
      prisma.$transaction(async (tx) => {
        await rewards.lockUser(tx, dev.id)
        const now = await rewards.creditBalance(tx, dev.id)
        if (now >= 15000) await tx.credit.create({ data: { user_id: dev.id, amount: -15000, reason: 'ADMIN', note: 'Test deduction' } })
      }),
    ])
    assert.equal(bought.status, 'fulfilled')
    assert.ok([20000, 5000].includes(bought.value.credit_used), `used what was really there: ${bought.value.credit_used}`)
    assert.ok(await balance(dev) >= 0)
    invariant(bought.value)
    await purchases.cancelPurchase(dev.id, bought.value.id)
  })

  await t.test('nothing left to pay: completed at once with no payment method and no provider, for both settings of plan limits', async () => {
    for (const enforce of ['0', '1']) {
      process.env.ENFORCE_PLAN_LIMITS = enforce
      const fay = await makeUser(`free${enforce}`, 70000)
      const quoted = await purchases.quotePurchase(fay.id, { plan_id: pro.id, months: 1, use_credit: true })
      assert.deepEqual([quoted.amount, quoted.needs_payment, quoted.credit_used], [0, false, 50000])
      assert.equal((await purchases.quote(fay.id)).enforced, enforce === '1')

      // A payment method sent anyway is ignored: there is nothing to pay with it.
      const purchase = await purchases.createPurchase(fay.id, { plan_id: pro.id, months: 1, use_credit: true, expected_amount: 0, ...(enforce === '1' ? { payment_method: 'ESEWA' } : {}) })
      assert.deepEqual([purchase.status, purchase.completed, purchase.amount, purchase.payment_method, purchase.credit_used], ['PAID', true, 0, 'NONE', 50000])
      invariant(purchase)
      const stored = await row(purchase.id)
      assert.equal(stored.payments.length, 0, 'no payment attempt exists')
      assert.ok(stored.paid_at && stored.starts_at && stored.ends_at)
      const user = await account(fay)
      assert.equal(user.plan_id, pro.id)
      assert.equal(user.plan_expires_at.getTime(), stored.ends_at.getTime())
      assert.match(user.plan_note, /covered by credit or a coupon/)
      assert.equal((await planService.planContext(fay.id)).plan.id, pro.id)
      assert.equal(await balance(fay), 20000)
      assert.equal(await prisma.notification.count({ where: { user_id: fay.id, dedupe_key: `plan_purchase:${purchase.id}:paid` } }), 1)
      // It has a receipt like any paid purchase, and cannot be cancelled or refunded as money.
      const receipt = buildPurchaseReceipt(await purchases.getOwnPaidPurchase(fay.id, purchase.id))
      assert.deepEqual(receipt.breakdown.map((line) => [line.key, line.amount]), [['list', 50000], ['credit', -50000], ['paid', 0]])
      await assert.rejects(purchases.cancelPurchase(fay.id, purchase.id), { status: 409, code: 'ALREADY_PAID' })
      await assert.rejects(purchases.adminRefund(purchase.id, { amount: 100, note: 'Sent by eSewa' }, admin), { status: 409, code: 'NOTHING_PAID' })
    }
    // A 100% coupon covers it the same way.
    const whole = await makeCoupon('FREE', { value: 100 })
    const gil = await makeUser('fullcoupon')
    const free = await purchases.createPurchase(gil.id, { plan_id: pro.id, months: 1, coupon_code: whole.code })
    assert.deepEqual([free.status, free.amount, free.coupon_discount, free.payment_method], ['PAID', 0, 50000, 'NONE'])
    assert.equal((await coupon(whole.id)).used_count, 1)
  })

  await t.test('changing plan mid-term: the unused value comes off; what is beyond the new price goes to store credit; the old period ends', async () => {
    const hal = await makeUser('change')
    const first = await buyByBank(hal, { plan_id: max.id, months: 12, billing_period: 'YEARLY' })
    assert.equal(first.amount, 900000)
    // About sixty-five days later, 299 whole days of the 365 are left.
    const total = Math.round((first.ends_at - first.starts_at) / DAY)
    const later = new Date(first.ends_at.getTime() - 300 * DAY + 60 * 1000)
    const unused = Math.floor((900000 * 299) / total)
    assert.equal(pricing.prorationCredit([first], later).credit, unused)

    // Downgrade to Pro for six months (Rs. 3,000): covered in full, the rest to store credit.
    const quoted = await purchases.quotePurchase(hal.id, { plan_id: pro.id, months: 6 }, later)
    assert.deepEqual([quoted.kind, quoted.list_amount, quoted.proration_credit, quoted.amount, quoted.needs_payment], ['CHANGE', 300000, 300000, 0, false])
    assert.deepEqual(quoted.proration, { credit: 300000, days_left: 299, to_store_credit: unused - 300000 })
    // A coupon is not used up on a purchase with nothing left to take it off.
    const spare = await makeCoupon('SPARE')
    assert.equal((await purchases.quotePurchase(hal.id, { plan_id: pro.id, months: 6, coupon_code: spare.code }, later)).coupon.problem, 'COUPON_NOTHING_DUE')

    const changed = await purchases.createPurchase(hal.id, { plan_id: pro.id, months: 6, coupon_code: spare.code, use_credit: true, expected_amount: 0 }, later)
    assert.deepEqual([changed.status, changed.kind, changed.proration_credit, changed.coupon_discount, changed.credit_used, changed.amount, changed.store_credit_added], ['PAID', 'CHANGE', 300000, 0, 0, 0, unused - 300000])
    invariant(changed)
    assert.equal((await coupon(spare.id)).used_count, 0)
    assert.equal(await balance(hal), unused - 300000)
    assert.deepEqual(await ledger(changed.id), [{ amount: unused - 300000, reason: 'PLAN_CHANGE_CREDIT' }])
    // The new period starts at that moment; the old one ends there.
    const user = await account(hal)
    assert.equal(user.plan_id, pro.id)
    assert.equal(user.plan_expires_at.getTime(), addNepalMonths(later, 6).getTime())
    assert.equal((await row(first.id)).ends_at.getTime(), later.getTime())
    // Going back the next day credits only what the six months were bought with, never the old year again.
    const back = await purchases.quotePurchase(hal.id, { plan_id: max.id, months: 12 }, new Date(later.getTime() + DAY))
    assert.ok(back.proration_credit < 300000 && back.proration_credit > 290000, String(back.proration_credit))
    assert.equal(back.amount, 900000 - back.proration_credit)

    // Upgrade with money to pay: Pro monthly, then Max for a month after ten days.
    const ian = await makeUser('upgrade', 5000)
    const month = await buyByBank(ian, { plan_id: pro.id, months: 1 })
    const days = Math.round((month.ends_at - month.starts_at) / DAY)
    const tenIn = new Date(month.starts_at.getTime() + 10 * DAY + 60 * 1000)
    const credit = Math.floor((50000 * (days - 11)) / days)
    const up = await purchases.createPurchase(ian.id, { plan_id: max.id, months: 1, payment_method: 'BANK_TRANSFER', use_credit: true }, tenIn)
    assert.deepEqual([up.kind, up.list_amount, up.proration_credit, up.credit_used, up.amount], ['CHANGE', 90000, credit, 5000, 90000 - credit - 5000])
    invariant(up)
    // Still on Pro until it is paid; an admin cannot record a refund of the old purchase meanwhile.
    assert.equal((await account(ian)).plan_id, pro.id)
    await assert.rejects(purchases.adminRefund(month.id, { amount: 50000, note: 'Sent by eSewa' }, admin), { status: 409, code: 'CHANGE_PENDING' })
    await purchases.adminMarkPaid(up.id, admin)
    assert.equal((await account(ian)).plan_id, max.id)
    assert.ok((await row(month.id)).ends_at.getTime() <= Date.now())

    // A plan an admin gave by hand was never paid for: leaving it carries no credit.
    const jo = await makeUser('assigned')
    await prisma.user.update({ where: { id: jo.id }, data: { plan_id: max.id, plan_expires_at: new Date(Date.now() + 100 * DAY) } })
    const none = await purchases.quotePurchase(jo.id, { plan_id: pro.id, months: 1 })
    assert.deepEqual([none.kind, none.proration_credit, none.amount], ['CHANGE', 0, 50000])
  })

  await t.test('End My Plan Now: back on the default plan at once, nothing refunded, the paid period ends', async () => {
    const kim = await makeUser('endnow')
    await assert.rejects(purchases.endPlanNow(kim.id), { status: 409, code: 'NO_PLAN_TO_END' })
    const paid = await buyByBank(kim, { plan_id: pro.id, months: 6 })
    assert.equal((await purchases.quote(kim.id)).current.can_end_now, true)
    // A purchase waiting for payment has to be finished or cancelled first.
    const waiting = await purchases.createPurchase(kim.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER' })
    await assert.rejects(purchases.endPlanNow(kim.id), { status: 409, code: 'PURCHASE_PENDING' })
    await purchases.cancelPurchase(kim.id, waiting.id)

    const results = await Promise.allSettled([purchases.endPlanNow(kim.id), purchases.endPlanNow(kim.id)])
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
    const ended = results.find((r) => r.status === 'fulfilled').value
    assert.deepEqual([ended.ended.plan_id, ended.refunded], [pro.id, false])
    const user = await account(kim)
    assert.deepEqual([user.plan_id, user.plan_expires_at], [null, null])
    assert.match(user.plan_note, /ended early by the account holder .*nothing was refunded/)
    const after = await row(paid.id)
    assert.deepEqual([after.status, after.refunded_amount, after.amount], ['PAID', 0, 300000])
    assert.ok(after.ends_at.getTime() <= Date.now())
    assert.equal(await balance(kim), 0, 'no credit is given either')
    const quote = await purchases.quote(kim.id)
    assert.deepEqual([quote.current.source === 'assigned', quote.current.can_end_now], [false, false])
    assert.notEqual((await planService.planContext(kim.id)).plan.id, pro.id)
    // Buying it again is a new purchase, with nothing carried over.
    assert.deepEqual([(await purchases.quotePurchase(kim.id, { plan_id: pro.id, months: 1 })).kind, (await purchases.quotePurchase(kim.id, { plan_id: max.id, months: 1 })).proration_credit], ['NEW', 0])
  })

  await t.test('an admin\'s refund: at most what was paid, part refunds add up, the same share of credit goes back, the plan can end', async () => {
    const lee = await makeUser('refund', 9900)
    const before = await purchases.purchaseSummary()
    // Rs. 500 - Rs. 100 coupon - Rs. 99 credit = Rs. 301 paid.
    const off = await makeCoupon('OFF', { kind: 'FIXED', value: 10000 })
    const paid = await buyByBank(lee, { plan_id: pro.id, months: 1, coupon_code: off.code, use_credit: true })
    assert.deepEqual([paid.coupon_discount, paid.credit_used, paid.amount], [10000, 9900, 30100])
    assert.equal(await balance(lee), 0)
    const afterPaid = await purchases.purchaseSummary()
    assert.equal(afterPaid.paid.amount - before.paid.amount, 30100)
    assert.equal(afterPaid.paid.gross - before.paid.gross, 30100)

    // Refusals: not paid, too much, nothing, someone else's id.
    const pending = await purchases.createPurchase((await makeUser('refundpending')).id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER' })
    await assert.rejects(purchases.adminRefund(pending.id, { amount: 100, note: 'Sent by eSewa' }, admin), { status: 409, code: 'NOT_PAID' })
    await assert.rejects(purchases.adminRefund(paid.id, { amount: 30101, note: 'Sent by eSewa' }, admin), { status: 400, code: 'REFUND_TOO_MUCH' })
    await assert.rejects(purchases.adminRefund(paid.id, { amount: 0, note: 'Sent by eSewa' }, admin), { status: 400, code: 'REFUND_AMOUNT' })
    await assert.rejects(purchases.adminRefund(crypto.randomUUID(), { amount: 100, note: 'Sent by eSewa' }, admin), { status: 404 })
    assert.equal((await row(paid.id)).refunded_amount, 0)

    // Rs. 100 of Rs. 301: 9900 × 10000 / 30100 = 3289.03 → 3289 paisa of credit back. The plan stays.
    const first = await purchases.adminRefund(paid.id, { amount: 10000, note: 'Sent Rs. 100 by eSewa' }, admin)
    assert.deepEqual([first.refunded_amount, first.refundable, first.credit_returned, first.plan_ended, first.refund_note, first.refunded_by_name], [10000, 20100, 3289, false, 'Sent Rs. 100 by eSewa', admin.username])
    assert.ok(first.refunded_at)
    assert.equal(await balance(lee), 3289)
    assert.equal((await account(lee)).plan_id, pro.id)
    // The coupon's use stays: the purchase was paid.
    assert.equal((await coupon(off.id)).used_count, 1)
    const afterFirst = await purchases.purchaseSummary()
    assert.equal(afterFirst.paid.amount - before.paid.amount, 20100, 'plan revenue is what was kept')
    assert.equal(afterFirst.paid.refunded - before.paid.refunded, 10000)
    assert.equal(afterFirst.refunds.amount - before.refunds.amount, 10000)
    assert.equal(afterFirst.refunds.purchases - before.refunds.purchases, 1)

    // The rest, by two admins at the same moment: recorded once, never past what was paid.
    const rest = await Promise.allSettled([
      purchases.adminRefund(paid.id, { amount: 20100, note: 'Sent the rest by bank' }, admin),
      purchases.adminRefund(paid.id, { amount: 20100, note: 'Sent the rest by bank' }, admin),
    ])
    assert.deepEqual(rest.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
    assert.equal(rest.find((r) => r.status === 'rejected').reason.code, 'ALREADY_REFUNDED')
    const done = rest.find((r) => r.status === 'fulfilled').value
    // A full refund ends the plan unless the admin says otherwise, and returns every paisa of credit still held.
    assert.deepEqual([done.refunded_amount, done.refundable, done.credit_returned, done.plan_ended], [30100, 0, 6611, true])
    assert.equal(done.refund_note, 'Sent Rs. 100 by eSewa | Sent the rest by bank')
    assert.equal(await balance(lee), 9900)
    assert.deepEqual((await ledger(paid.id)).map((r) => r.amount), [-9900, 3289, 6611])
    const user = await account(lee)
    assert.deepEqual([user.plan_id, user.plan_expires_at], [null, null])
    assert.match(user.plan_note, /ended on .* with a refund recorded by checkout_admin_/)
    await assert.rejects(purchases.adminRefund(paid.id, { amount: 1, note: 'Once more' }, admin), { status: 409, code: 'ALREADY_REFUNDED' })
    assert.equal((await purchases.purchaseSummary()).paid.amount - before.paid.amount, 0)

    // The buyer is told each time, sees the refund in their history and on the receipt; the note stays with admins.
    assert.equal(await prisma.notification.count({ where: { user_id: lee.id, title: { contains: 'Refunded for Your' } } }), 2)
    const mine = (await purchases.listPurchases(lee.id)).find((p) => p.id === paid.id)
    assert.deepEqual([mine.refunded_amount, mine.status], [30100, 'PAID'])
    assert.ok(mine.refunded_at)
    assert.equal(mine.refund_note, undefined)
    const receipt = buildPurchaseReceipt(await purchases.getOwnPaidPurchase(lee.id, paid.id))
    assert.deepEqual(receipt.breakdown.map((line) => [line.key, line.amount]), [['list', 50000], ['coupon', -10000], ['credit', -9900], ['paid', 30100], ['refunded', -30100]])
    assert.equal((await purchases.adminList({ page: 1, limit: 20, refunded: true, q: lee.username })).items.length, 1)

    // A full refund that keeps the plan, when the admin says so.
    const mo = await makeUser('refundkeep')
    const kept = await buyByBank(mo, { plan_id: pro.id, months: 1 })
    const result = await purchases.adminRefund(kept.id, { amount: 50000, note: 'Goodwill refund', end_plan: false }, admin)
    assert.deepEqual([result.refunded_amount, result.plan_ended, result.credit_returned], [50000, false, 0])
    assert.equal((await account(mo)).plan_id, pro.id)
    // A part refund that ends the plan, when the admin says so.
    const ned = await makeUser('refundend')
    const cut = await buyByBank(ned, { plan_id: pro.id, months: 6 })
    assert.equal((await purchases.adminRefund(cut.id, { amount: 100000, note: 'Part refund, plan ended', end_plan: true }, admin)).plan_ended, true)
    assert.equal((await account(ned)).plan_id, null)
  })

  await t.test('money that arrives after a purchase was cancelled: the coupon use and the credit are taken again', async () => {
    const late = await makeCoupon('LATE', { kind: 'FIXED', value: 10000, max_uses: 1 })
    const oli = await makeUser('late', 5000)
    const purchase = await purchases.createPurchase(oli.id, { plan_id: pro.id, months: 1, payment_method: 'BANK_TRANSFER', coupon_code: late.code, use_credit: true })
    await purchases.cancelPurchase(oli.id, purchase.id)
    assert.deepEqual([(await coupon(late.id)).used_count, await balance(oli)], [0, 5000])
    // Part of the credit was spent elsewhere meanwhile.
    await prisma.credit.create({ data: { user_id: oli.id, amount: -2000, reason: 'ADMIN', note: 'Test deduction' } })

    // What payment.service does when a provider confirms a closed purchase.
    assert.equal(await activatePurchase(purchase.id, { from: ['PENDING', 'CANCELLED', 'EXPIRED'] }), 'PAID_NOW')
    assert.equal((await account(oli)).plan_id, pro.id)
    const used = await coupon(late.id)
    assert.deepEqual([used.used_count, used.redemptions[0].plan_purchase_id], [1, purchase.id])
    assert.equal(await balance(oli), 0, 'as much as the balance allowed, never below zero')
    // A second confirmation changes nothing.
    assert.equal(await activatePurchase(purchase.id, { from: ['PENDING', 'CANCELLED', 'EXPIRED'] }), 'ALREADY_PAID')
    assert.deepEqual([(await coupon(late.id)).used_count, await balance(oli)], [1, 0])
  })
})
