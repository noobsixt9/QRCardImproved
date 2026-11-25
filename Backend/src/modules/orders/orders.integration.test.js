/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/orders/orders.integration.test.js
 *
 * Coupons, referral credit, reorders and team orders against the database in DATABASE_URL
 * (a local one only). No payment provider is called. It creates throwaway accounts,
 * coupons, a team and orders, and deletes every one of them at the end. Skipped unless
 * RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'

let prisma
let orders
let payments
let rewards
let admin
const made = { users: [], coupons: [] }

const tag = () => crypto.randomBytes(4).toString('hex')

async function makeUser(label, extra = {}) {
  const name = `ordtest_${label}_${tag()}`
  const { phone, ...userExtra } = extra
  const user = await prisma.user.create({
    data: {
      email: `${name}@qrcard.test`,
      username: name,
      is_verified: true,
      ...userExtra,
      profile: { create: { full_name: `Test ${label}`, ...(phone ? { phone } : {}) } },
      qr_codes: { create: { type: 'ONLINE', qr_data_url: 'data:image/png;base64,AAAA' } },
    },
  })
  made.users.push(user.id)
  return user
}

async function makeCoupon(changes = {}) {
  const coupon = await prisma.coupon.create({
    data: { code: `T${tag().toUpperCase()}${tag().toUpperCase()}`.slice(0, 16), kind: 'PERCENT', value: 10, per_user_limit: 1, ...changes },
  })
  made.coupons.push(coupon.id)
  return coupon
}

const NOTES = 'Product: Standard Paper Pack. Name: Test Buyer. Address: Baneshwor, Kathmandu. Phone: 9800000000. Notes: None'
const orderBody = (changes = {}) => ({
  design_config: { template: 'Minimal', primary_color: '#2e8b65', secondary_color: '#ffffff', product_type: 'PAPER_PACK', paper_type: 'Standard', payment_method: 'cod' },
  qr_type: 'ONLINE',
  quantity: 100,
  notes: NOTES,
  delivery_zone: 'INSIDE_RING_ROAD',
  ...changes,
})
const nfcBody = (quantity, changes = {}) => orderBody({
  design_config: { template: 'Minimal', primary_color: '#2e8b65', secondary_color: '#ffffff', product_type: 'NFC_PVC', paper_type: 'Matte PVC', payment_method: 'cod' },
  quantity,
  ...changes,
})

const settled = (results, status) => results.filter((result) => result.status === status)
const balance = (userId) => rewards.creditBalance(prisma, userId)
const freshCoupon = (id) => prisma.coupon.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } })

test('coupons, credit, reorders and team orders against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  prisma = require('../../config/db')
  orders = require('./order.service')
  payments = require('../payments/payment.service')
  rewards = require('../rewards/rewards.service')
  admin = require('../admin/admin.service')

  t.after(async () => {
    // Orders, redemptions, credits, teams and notifications go with their accounts.
    await prisma.user.deleteMany({ where: { id: { in: made.users } } })
    await prisma.coupon.deleteMany({ where: { id: { in: made.coupons } } })
    // The history lines of the deleted orders (no foreign key): order.events.js.
    await require('./order.events').removeOrphanEvents()
    await prisma.$disconnect()
  })

  const alice = await makeUser('alice')
  const bob = await makeUser('bob')

  /* ── Coupons ── */

  await t.test('quote: a coupon takes its discount off, and the quote equals the order that is then placed', async () => {
    const coupon = await makeCoupon({ value: 10 })
    const quote = await orders.quoteWithDiscounts(alice.id, { product_type: 'PAPER_PACK', quantity: 200, delivery_zone: 'INSIDE_RING_ROAD' }, { coupon_code: coupon.code.toLowerCase() })
    assert.deepEqual(quote.coupon, { code: coupon.code, applied: true, kind: 'PERCENT', value: 10 })
    assert.equal(quote.coupon_discount, 15000)
    assert.equal(quote.total, 145000)
    // Asking reserves nothing.
    assert.equal((await freshCoupon(coupon.id)).used_count, 0)

    const order = await orders.createOrder(alice.id, orderBody({ quantity: 200, coupon_code: coupon.code, expected_total: quote.total }))
    assert.equal(order.total_amount, quote.total)
    assert.equal(order.coupon_code, coupon.code)
    assert.equal(order.coupon_discount, 15000)
    assert.equal(order.payment_status, 'UNPAID')
    const after = await freshCoupon(coupon.id)
    assert.equal(after.used_count, 1)
    assert.equal(after._count.redemptions, 1)
    const redemption = await prisma.couponRedemption.findFirst({ where: { order_id: order.id } })
    assert.equal(redemption.amount, 15000)
    assert.equal(redemption.user_id, alice.id)
  })

  await t.test('quote: each reason a coupon does not apply comes back as its code, and takes nothing off', async () => {
    const input = { product_type: 'PAPER_PACK', quantity: 100, delivery_zone: 'INSIDE_RING_ROAD' }
    const problemOf = async (code, userId = bob.id) => {
      const quote = await orders.quoteWithDiscounts(userId, input, { coupon_code: code })
      assert.equal(quote.coupon.applied, false)
      assert.equal(quote.coupon_discount, 0)
      assert.equal(quote.total, 90000)
      return quote.coupon
    }
    assert.equal((await problemOf('NOSUCHCODE1')).problem, 'COUPON_UNKNOWN')
    assert.equal((await problemOf("x' OR '1'='1")).problem, 'COUPON_UNKNOWN')
    assert.equal((await problemOf((await makeCoupon({ is_active: false })).code)).problem, 'COUPON_INACTIVE')
    assert.equal((await problemOf((await makeCoupon({ starts_at: new Date(Date.now() + 86400000) })).code)).problem, 'COUPON_NOT_STARTED')
    assert.equal((await problemOf((await makeCoupon({ expires_at: new Date(Date.now() - 1000) })).code)).problem, 'COUPON_EXPIRED')
    assert.equal((await problemOf((await makeCoupon({ max_uses: 3, used_count: 3 })).code)).problem, 'COUPON_USED_UP')
    const small = await problemOf((await makeCoupon({ min_amount: 100000 })).code)
    assert.equal(small.problem, 'COUPON_MIN_AMOUNT')
    assert.equal(small.min_amount, 100000)

    const once = await makeCoupon()
    await orders.createOrder(bob.id, orderBody({ coupon_code: once.code }))
    assert.equal((await problemOf(once.code)).problem, 'COUPON_ALREADY_USED')
    // Another customer can still use it.
    assert.equal((await orders.quoteWithDiscounts(alice.id, input, { coupon_code: once.code })).coupon.applied, true)
  })

  await t.test('placing an order with a coupon that no longer applies is refused with the code, and nothing is created', async () => {
    const expired = await makeCoupon({ expires_at: new Date(Date.now() - 1000) })
    const before = await prisma.printingOrder.count({ where: { user_id: alice.id } })
    await assert.rejects(orders.createOrder(alice.id, orderBody({ coupon_code: expired.code })), { status: 409, code: 'COUPON_EXPIRED' })
    await assert.rejects(orders.createOrder(alice.id, orderBody({ coupon_code: 'NOSUCHCODE2' })), { status: 409, code: 'COUPON_UNKNOWN' })
    assert.equal(await prisma.printingOrder.count({ where: { user_id: alice.id } }), before)
    assert.equal((await freshCoupon(expired.id)).used_count, 0)
  })

  await t.test('RACE: many customers ordering at once with a coupon that has one use left: exactly one gets it', async () => {
    const coupon = await makeCoupon({ max_uses: 1, value: 20 })
    const racers = await Promise.all(Array.from({ length: 6 }, (_, index) => makeUser(`racer${index}`)))
    const results = await Promise.allSettled(racers.map((user) => orders.createOrder(user.id, orderBody({ coupon_code: coupon.code }))))

    assert.equal(settled(results, 'fulfilled').length, 1, 'one order placed')
    for (const lost of settled(results, 'rejected')) {
      assert.equal(lost.reason.code, 'COUPON_USED_UP')
      assert.equal(lost.reason.status, 409)
    }
    const after = await freshCoupon(coupon.id)
    assert.equal(after.used_count, 1)
    assert.equal(after._count.redemptions, 1)
    // The losers have no order at all: not one at full price, not one with the discount.
    assert.equal(await prisma.printingOrder.count({ where: { user_id: { in: racers.map((user) => user.id) } } }), 1)
    assert.equal(await prisma.printingOrder.count({ where: { coupon_code: coupon.code } }), 1)
  })

  await t.test('RACE: one customer sending the same order several times with a once-per-customer coupon: one use', async () => {
    const coupon = await makeCoupon({ per_user_limit: 1 })
    const user = await makeUser('double')
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => orders.createOrder(user.id, orderBody({ coupon_code: coupon.code }))))
    assert.equal(settled(results, 'fulfilled').length, 1)
    for (const lost of settled(results, 'rejected')) assert.equal(lost.reason.code, 'COUPON_ALREADY_USED')
    assert.equal((await freshCoupon(coupon.id)).used_count, 1)
    assert.equal(await prisma.couponRedemption.count({ where: { coupon_id: coupon.id, user_id: user.id } }), 1)
  })

  await t.test('customer cancel before payment releases the coupon: count down, row removed, usable again, once only', async () => {
    const coupon = await makeCoupon({ max_uses: 1 })
    const user = await makeUser('cancel')
    const order = await orders.createOrder(user.id, orderBody({ coupon_code: coupon.code }))
    assert.equal((await freshCoupon(coupon.id)).used_count, 1)

    const cancelled = await orders.cancelOrder(user.id, order.id)
    assert.equal(cancelled.status, 'CANCELLED')
    let after = await freshCoupon(coupon.id)
    assert.equal(after.used_count, 0)
    assert.equal(after._count.redemptions, 0)
    // What the order was charged stays on it, for the record.
    assert.equal(cancelled.coupon_code, coupon.code)

    // A second cancel changes nothing.
    await assert.rejects(orders.cancelOrder(user.id, order.id), { status: 422 })
    assert.equal((await freshCoupon(coupon.id)).used_count, 0)

    // The use is free again, for the same customer too.
    const again = await orders.createOrder(user.id, orderBody({ coupon_code: coupon.code }))
    assert.equal(again.coupon_discount, 8000)
    after = await freshCoupon(coupon.id)
    assert.equal(after.used_count, 1)
  })

  await t.test('admin cancel (pending or confirmed) releases the coupon too, and two cancels at once release once', async () => {
    const coupon = await makeCoupon({ max_uses: 5 })
    const user = await makeUser('admincancel')
    const pending = await orders.createOrder(user.id, orderBody({ coupon_code: coupon.code }))
    const other = await makeUser('admincancel2')
    const confirmed = await orders.createOrder(other.id, orderBody({ coupon_code: coupon.code }))
    await orders.updateOrderStatus(confirmed.id, 'CONFIRMED')
    assert.equal((await freshCoupon(coupon.id)).used_count, 2)

    const results = await Promise.allSettled([
      orders.updateOrderStatus(pending.id, 'CANCELLED'),
      orders.updateOrderStatus(pending.id, 'CANCELLED'),
      orders.cancelOrder(user.id, pending.id),
    ])
    assert.equal(settled(results, 'fulfilled').length, 1, 'cancelled exactly once')
    assert.equal((await freshCoupon(coupon.id)).used_count, 1)

    const { order } = await orders.updateOrderStatus(confirmed.id, 'CANCELLED')
    assert.equal(order.status, 'CANCELLED')
    const after = await freshCoupon(coupon.id)
    assert.equal(after.used_count, 0)
    assert.equal(after._count.redemptions, 0)
  })

  /* ── Zero left to pay ── */

  await t.test('an order its discounts cover in full is marked paid at once and can never be sent to a provider', async () => {
    const coupon = await makeCoupon({ value: 100 })
    const user = await makeUser('free')
    const quote = await orders.quoteWithDiscounts(user.id, { product_type: 'NFC_PVC', quantity: 5, delivery_zone: 'INSIDE_RING_ROAD' }, { coupon_code: coupon.code })
    assert.equal(quote.total, 0)

    const body = nfcBody(5, { coupon_code: coupon.code, expected_total: 0 })
    body.design_config.payment_method = 'esewa'
    // eSewa may not be set up on this machine; the method is beside the point here.
    let order
    try { order = await orders.createOrder(user.id, body) } catch (err) {
      if (!/not set up/.test(err.message)) throw err
      body.design_config.payment_method = 'cod'
      order = await orders.createOrder(user.id, body)
    }
    assert.equal(order.total_amount, 0)
    assert.equal(order.payment_status, 'PAID')
    assert.ok(order.paid_at)
    assert.equal(order.coupon_discount, 5 * 149900)
    assert.equal(await prisma.payment.count({ where: { order_id: order.id } }), 0)

    for (const provider of ['ESEWA', 'KHALTI']) {
      await assert.rejects(payments.initiatePayment(user.id, { order_id: order.id, provider }, 'http://localhost:5173'), (err) => err.status === 409 || err.status === 503)
    }
    assert.equal(await prisma.payment.count({ where: { order_id: order.id } }), 0)
    await assert.rejects(admin.markOrderPaid(order.id), { status: 409 })
    // Paid: the customer cannot cancel it themselves, the same as any paid order.
    await assert.rejects(orders.cancelOrder(user.id, order.id), { status: 422 })
    // With delivery to pay (four cards), the same coupon leaves the delivery fee, and the order is unpaid.
    const other = await makeUser('notfree')
    const paid = await orders.createOrder(other.id, nfcBody(4, { coupon_code: coupon.code }))
    assert.equal(paid.total_amount, 10000)
    assert.equal(paid.payment_status, 'UNPAID')
  })

  await t.test('the price the checkout showed is only a check: a different server total refuses the order', async () => {
    const user = await makeUser('expected')
    await assert.rejects(orders.createOrder(user.id, orderBody({ expected_total: 1 })), { status: 409, code: 'PRICE_CHANGED' })
    await assert.rejects(orders.createOrder(user.id, orderBody({ expected_total: 0 })), { status: 409, code: 'PRICE_CHANGED' })
    assert.equal(await prisma.printingOrder.count({ where: { user_id: user.id } }), 0)
    const order = await orders.createOrder(user.id, orderBody({ expected_total: 90000 }))
    assert.equal(order.total_amount, 90000)
  })

  /* ── Referral credit ── */

  await t.test('referral codes: made once, unique, and resolved only for a different person', async () => {
    const referrer = await makeUser('coder', { email: `ordtest.coder.${tag()}@gmail.com` })
    const [first, second, third] = await Promise.all([rewards.referralCodeFor(referrer.id), rewards.referralCodeFor(referrer.id), rewards.referralCodeFor(referrer.id)])
    assert.match(first, /^[A-HJKMNP-Z2-9]{8}$/)
    assert.equal(second, first)
    assert.equal(third, first)
    assert.equal(await rewards.resolveReferrer(first.toLowerCase(), { email: 'someone.else@qrcard.test' }), referrer.id)
    assert.equal(await rewards.resolveReferrer('ZZZZZZZZ', { email: 'x@qrcard.test' }), null)
    assert.equal(await rewards.resolveReferrer('', { email: 'x@qrcard.test' }), null)
    assert.equal(await rewards.resolveReferrer("'; DROP TABLE", { email: 'x@qrcard.test' }), null)
    // The same mailbox with a +tag or different dots is the same person: no self-referral.
    const [local, domain] = referrer.email.split('@')
    assert.equal(await rewards.resolveReferrer(first, { email: `${local.replace(/\./g, '')}+two@${domain}` }), null)
    // A switched-off account's code stops working.
    await prisma.user.update({ where: { id: referrer.id }, data: { is_active: false } })
    assert.equal(await rewards.resolveReferrer(first, { email: 'someone.else@qrcard.test' }), null)
  })

  await t.test('IDEMPOTENT: a referred user\'s first paid order earns the referrer Rs. 100 exactly once, however often it is verified', async () => {
    const referrer = await makeUser('referrer')
    const friend = await makeUser('friend', { referred_by_id: referrer.id })
    const order = await orders.createOrder(friend.id, orderBody())
    assert.equal(await rewards.rewardReferrerForOrder(order.id), 'NOT_PAID')
    assert.equal(await balance(referrer.id), 0)

    // Marked paid by an admin (cash on delivery), then "verified" again and again, at once.
    await admin.markOrderPaid(order.id)
    const repeats = await Promise.all(Array.from({ length: 8 }, () => rewards.rewardReferrerForOrder(order.id)))
    assert.ok(repeats.every((decision) => decision === 'ALREADY_REWARDED'), repeats.join(','))
    const rows = await prisma.credit.findMany({ where: { user_id: referrer.id } })
    assert.equal(rows.length, 1)
    assert.equal(rows[0].amount, 10000)
    assert.equal(rows[0].reason, 'REFERRAL_EARNED')
    assert.equal(rows[0].source_user_id, friend.id)
    assert.equal(rows[0].order_id, order.id)
    assert.equal(await balance(referrer.id), 10000)
    // One notification, and it does not say who the friend is.
    const notes = await prisma.notification.findMany({ where: { user_id: referrer.id, title: 'Referral Credit Earned' } })
    assert.equal(notes.length, 1)
    assert.ok(!notes[0].body.includes(friend.username))

    // The friend's second paid order earns nothing more.
    const second = await orders.createOrder(friend.id, orderBody())
    await admin.markOrderPaid(second.id)
    assert.equal(await prisma.credit.count({ where: { user_id: referrer.id } }), 1)
    // And the friend got no credit of their own.
    assert.equal(await balance(friend.id), 0)
  })

  await t.test('IDEMPOTENT: eight verifications racing on a freshly paid online order still give one reward', async () => {
    const referrer = await makeUser('referrer2')
    const friend = await makeUser('friend2', { referred_by_id: referrer.id })
    const order = await prisma.printingOrder.create({
      data: { user_id: friend.id, design_config: { product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000, payment_method: 'ESEWA' },
    })
    const payment = await prisma.payment.create({ data: { order_id: order.id, user_id: friend.id, provider: 'ESEWA', amount: 90000, reference: `QRC-TEST-${tag().toUpperCase()}`, test_mode: true } })
    const check = { state: 'PAID', providerRef: 'TESTREF', summary: { source: 'test' } }
    const results = await Promise.all(Array.from({ length: 8 }, () => payments.markPaid(payment, check)))
    assert.equal(results.filter((result) => result === 'PAID_NOW').length, 1)
    assert.equal(await prisma.credit.count({ where: { user_id: referrer.id, reason: 'REFERRAL_EARNED' } }), 1)
    assert.equal(await balance(referrer.id), 10000)
  })

  await t.test('no reward: an order that cost nothing, the same person twice, a referrer past the 30-day limit', async () => {
    const referrer = await makeUser('capped', { phone: '9811112222' })
    // Nothing paid: covered by a coupon.
    const coupon = await makeCoupon({ value: 100, max_uses: 50, per_user_limit: 5 })
    const freeFriend = await makeUser('freefriend', { referred_by_id: referrer.id })
    const free = await orders.createOrder(freeFriend.id, nfcBody(5, { coupon_code: coupon.code }))
    assert.equal(free.payment_status, 'PAID')
    assert.equal(await rewards.rewardReferrerForOrder(free.id), 'NOTHING_PAID')
    // ...but their first order that is really paid for still counts as the first.
    const real = await orders.createOrder(freeFriend.id, orderBody())
    await admin.markOrderPaid(real.id)
    assert.equal(await balance(referrer.id), 10000)

    // The same phone number on both profiles.
    const twin = await makeUser('twin', { referred_by_id: referrer.id, phone: '+977 981-1112222' })
    const twinOrder = await orders.createOrder(twin.id, orderBody())
    await admin.markOrderPaid(twinOrder.id)
    assert.equal(await rewards.rewardReferrerForOrder(twinOrder.id), 'SAME_PERSON')
    assert.equal(await balance(referrer.id), 10000)

    // Nine more rewards on record in the window: the limit of ten is reached.
    await prisma.credit.createMany({ data: Array.from({ length: 9 }, () => ({ user_id: referrer.id, amount: 10000, reason: 'REFERRAL_EARNED', note: 'test' })) })
    const late = await makeUser('late', { referred_by_id: referrer.id })
    const lateOrder = await orders.createOrder(late.id, orderBody())
    await admin.markOrderPaid(lateOrder.id)
    assert.equal(await rewards.rewardReferrerForOrder(lateOrder.id), 'MONTHLY_CAP')
    assert.equal(await prisma.credit.count({ where: { user_id: referrer.id, reason: 'REFERRAL_EARNED' } }), 10)
  })

  await t.test('spending credit: a negative row with the order, in the same transaction; cancelling writes it back once', async () => {
    const user = await makeUser('spender')
    await prisma.credit.create({ data: { user_id: user.id, amount: 25000, reason: 'ADMIN', note: 'test' } })

    const quote = await orders.quoteWithDiscounts(user.id, { product_type: 'PAPER_PACK', quantity: 100, delivery_zone: 'INSIDE_RING_ROAD' }, { use_credit: true })
    assert.deepEqual(quote.credit, { available: 25000, usable: 25000, used: 25000 })
    assert.equal(quote.total, 65000)
    // Without the switch nothing is spent, but the balance is still reported.
    const off = await orders.quoteWithDiscounts(user.id, { product_type: 'PAPER_PACK', quantity: 100 }, {})
    assert.deepEqual(off.credit, { available: 25000, usable: 25000, used: 0 })

    const order = await orders.createOrder(user.id, orderBody({ use_credit: true, expected_total: 65000 }))
    assert.equal(order.credit_used, 25000)
    assert.equal(order.total_amount, 65000)
    assert.equal(await balance(user.id), 0)
    const spent = await prisma.credit.findFirst({ where: { user_id: user.id, order_id: order.id } })
    assert.equal(spent.amount, -25000)
    assert.equal(spent.reason, 'ORDER_SPENT')

    await orders.cancelOrder(user.id, order.id)
    assert.equal(await balance(user.id), 25000)
    const rows = await prisma.credit.findMany({ where: { user_id: user.id, order_id: order.id }, orderBy: { created_at: 'asc' } })
    assert.deepEqual(rows.map((row) => [row.reason, row.amount]), [['ORDER_SPENT', -25000], ['ORDER_REFUNDED', 25000]])
    // Releasing again (as a repeated cancel would) returns nothing more.
    await prisma.$transaction((tx) => rewards.refundCredit(tx, order))
    assert.equal(await balance(user.id), 25000)

    // Credit covers the cards, never the delivery fee; a failed order spends nothing.
    await prisma.credit.create({ data: { user_id: user.id, amount: 500000, reason: 'ADMIN', note: 'test' } })
    await assert.rejects(orders.createOrder(user.id, orderBody({ use_credit: true, expected_total: 123 })), { code: 'PRICE_CHANGED' })
    assert.equal(await balance(user.id), 525000)
    const big = await orders.createOrder(user.id, orderBody({ use_credit: true }))
    assert.equal(big.credit_used, 80000)
    assert.equal(big.total_amount, 10000)
    assert.equal(await balance(user.id), 445000)
  })

  await t.test('RACE: several orders at once cannot spend the same credit: the balance never goes below zero', async () => {
    const user = await makeUser('racecredit')
    await prisma.credit.create({ data: { user_id: user.id, amount: 100000, reason: 'ADMIN', note: 'test' } })
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => orders.createOrder(user.id, orderBody({ use_credit: true }))))
    const placed = settled(results, 'fulfilled').map((result) => result.value)
    assert.equal(placed.length, 5)
    const used = placed.reduce((sum, order) => sum + order.credit_used, 0)
    // Rs. 1,000 of credit: one order takes Rs. 800 (all its cards), one takes the last Rs. 200, three take none.
    assert.equal(used, 100000)
    assert.deepEqual(placed.map((order) => order.credit_used).sort((a, b) => b - a), [80000, 20000, 0, 0, 0])
    assert.equal(await balance(user.id), 0)
    for (const order of placed) assert.equal(order.total_amount, 90000 - order.credit_used)
  })

  await t.test('the Refer & Earn summary: code, balance from the ledger, and history without anyone\'s identity', async () => {
    const referrer = await makeUser('summary')
    const friend = await makeUser('summaryfriend', { referred_by_id: referrer.id })
    const order = await orders.createOrder(friend.id, orderBody())
    await admin.markOrderPaid(order.id)
    const own = await orders.createOrder(referrer.id, orderBody({ use_credit: true }))

    const summary = await rewards.getSummary(referrer.id)
    assert.match(summary.code, /^[A-HJKMNP-Z2-9]{8}$/)
    assert.equal(summary.share_path, `/register?ref=${summary.code}`)
    assert.equal(summary.balance, 0)
    assert.deepEqual(summary.rule, { reward: 10000, max_rewards_per_30_days: 10 })
    assert.equal(summary.invited_count, 1)
    assert.equal(summary.rewarded_count, 1)
    assert.deepEqual(summary.history.map((row) => [row.reason, row.amount]).sort(), [['ORDER_SPENT', -10000], ['REFERRAL_EARNED', 10000]])
    const text = JSON.stringify(summary)
    assert.ok(!text.includes(friend.id) && !text.includes(friend.username) && !text.includes(friend.email))
    // The friend's order number is not shown either; the user's own order number is.
    assert.ok(!text.includes(order.id.slice(0, 8).toUpperCase()))
    assert.ok(text.includes(own.id.slice(0, 8).toUpperCase()))
  })

  /* ── Reorder ── */

  await t.test('reorder template: only for the owner, with the options and delivery details but no prices', async () => {
    const original = await orders.createOrder(alice.id, orderBody({
      quantity: 200,
      notes: 'Product: Premium Paper Pack. Name: Aarav Shrestha. Address: Baneshwor, Kathmandu. Phone: 9800000000. Notes: Call first',
      delivery_zone: 'OUTSIDE_VALLEY',
      delivery_city: 'Pokhara',
      delivery_landmark: 'Near Lakeside',
      buyer_company: 'Shrestha Traders',
      buyer_pan: '123456789',
      design_config: { template: 'Classic', primary_color: '#112233', secondary_color: '#ffffff', product_type: 'PAPER_PACK', paper_type: 'Premium', payment_method: 'cod' },
    }))

    // Someone else's order, and an order that does not exist: the same 404.
    await assert.rejects(orders.getReorderTemplate(bob.id, original.id), { status: 404 })
    await assert.rejects(orders.getReorderTemplate(alice.id, crypto.randomUUID()), { status: 404 })
    await assert.rejects(orders.createOrder(bob.id, orderBody({ reorder_of: original.id })), { status: 404 })

    const template = await orders.getReorderTemplate(alice.id, original.id)
    assert.equal(template.reorderable, true)
    assert.equal(template.quantity, 200)
    assert.equal(template.product_type, 'PAPER_PACK')
    assert.equal(template.paper_type, 'Premium')
    assert.equal(template.design_config.template, 'Classic')
    assert.deepEqual(template.delivery, {
      name: 'Aarav Shrestha', address: 'Baneshwor, Kathmandu', phone: '9800000000', notes: 'Call first',
      zone: 'OUTSIDE_VALLEY', city: 'Pokhara', landmark: 'Near Lakeside', company: 'Shrestha Traders', pan: '123456789',
    })
    assert.equal(template.outdated, false)
    for (const key of ['total_amount', 'total', 'unit_price', 'subtotal', 'coupon_code', 'coupon_discount', 'credit_used']) {
      assert.ok(!(key in template), `no ${key} in a reorder template`)
    }

    // The profile changed since: the template says what the old cards say.
    await prisma.profile.update({ where: { user_id: alice.id }, data: { job_title: 'Director' } })
    const changed = await orders.getReorderTemplate(alice.id, original.id)
    assert.equal(changed.outdated, true)
    assert.deepEqual(changed.changed, [{ field: 'job_title', printed: '', current: 'Director' }])
  })

  await t.test('reorder: the design comes from the earlier order, the price from today\'s rules, and reorder_of is stored', async () => {
    const original = await orders.createOrder(alice.id, orderBody({
      quantity: 100,
      design_config: { template: 'Classic', primary_color: '#112233', secondary_color: '#ffffff', product_type: 'PAPER_PACK', paper_type: 'Premium', payment_method: 'cod' },
    }))
    // A stale, cheap price on the old order must not carry over.
    await prisma.printingOrder.update({ where: { id: original.id }, data: { total_amount: 100, coupon_code: 'OLDCODE', coupon_discount: 5000, credit_used: 300 } })

    const again = await orders.createOrder(alice.id, orderBody({
      reorder_of: original.id,
      quantity: 500,
      // Sent by the browser, ignored: a reorder's design is the earlier order's.
      design_config: { template: 'Hacked', primary_color: '#ff0000', secondary_color: '#000000', product_type: 'PAPER_PACK', paper_type: 'Matte', payment_method: 'cod', total_amount: 1 },
    }))
    assert.equal(again.reorder_of, original.id)
    assert.equal(again.design_config.template, 'Classic')
    assert.equal(again.design_config.primary_color, '#112233')
    assert.equal(again.design_config.paper_type, 'Matte')
    assert.equal(again.quantity, 500)
    assert.equal(again.total_amount, 500 * 700 + 10000)
    assert.equal(again.coupon_code, null)
    assert.equal(again.coupon_discount, 0)
    assert.equal(again.credit_used, 0)
    assert.equal(again.status, 'PENDING')
    assert.equal(again.payment_status, 'UNPAID')
  })

  await t.test('reorder: a custom design whose print file is gone cannot be reordered, and says why', async () => {
    const order = await prisma.printingOrder.create({
      data: {
        user_id: alice.id, design_config: { template: 'Custom Studio', custom: true, product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000,
        print_file_url: 'http://localhost/uploads/print-files/doesnotexist0000000000000000000000000000000000.pdf',
      },
    })
    assert.deepEqual(await orders.getReorderTemplate(alice.id, order.id), { order_id: order.id, reorderable: false, reason: 'REORDER_FILE_MISSING' })
    await assert.rejects(orders.createOrder(alice.id, orderBody({ reorder_of: order.id })), { status: 409, code: 'REORDER_FILE_MISSING' })
    assert.equal(orders.presentOrder(order).can_reorder, true, 'offered, then explained when opened')
    assert.equal(orders.presentOrder({ ...order, print_file_url: null }).can_reorder, false)
  })

  /* ── Team orders ── */

  await t.test('team order: owner only, one order for the total quantity at the tier price, with the member list saved', async () => {
    const owner = await makeUser('owner')
    const joined = await makeUser('joined')
    const team = await prisma.team.create({
      data: {
        name: 'Test Traders', slug: `test-traders-${tag()}`, owner_id: owner.id, brand_color: '#123456',
        members: {
          create: [
            { name: 'Owner One', email: `o-${tag()}@qrcard.test`, role: 'OWNER', status: 'ACTIVE', user_id: owner.id, job_title: 'Director' },
            { name: 'Joined Two', email: `j-${tag()}@qrcard.test`, status: 'ACTIVE', user_id: joined.id, job_title: 'Sales' },
            { name: 'Invited Three', email: `i-${tag()}@qrcard.test`, status: 'INVITED', card_slug: `invited_${tag()}` },
            { name: 'Gone Four', email: `g-${tag()}@qrcard.test`, status: 'LEFT' },
          ],
        },
      },
      include: { members: true },
    })
    const member = (name) => team.members.find((row) => row.name === name)
    const lines = [
      { member_id: member('Owner One').id, quantity: 100 },
      { member_id: member('Joined Two').id, quantity: 50 },
      { member_id: member('Invited Three').id, quantity: 50 },
    ]
    const body = {
      team_id: team.id, members: lines, product_type: 'PAPER_PACK', paper_type: 'Premium', payment_method: 'cod',
      delivery_name: 'Owner One', delivery_phone: '9800000000', delivery_address: 'Putalisadak, Kathmandu', delivery_zone: 'INSIDE_RING_ROAD',
    }

    // Not the owner: a member of the team, and a stranger. Both get the same 404.
    await assert.rejects(orders.quoteTeamOrder(joined.id, body), { status: 404 })
    await assert.rejects(orders.createTeamOrder(joined.id, body), { status: 404 })
    await assert.rejects(orders.createTeamOrder(bob.id, body), { status: 404 })

    const quote = await orders.quoteTeamOrder(owner.id, body)
    // 200 cards in total: every card at the 200+ price, though no member has 200.
    assert.equal(quote.quantity, 200)
    assert.equal(quote.unit_price, 750)
    assert.equal(quote.total, 160000)
    assert.deepEqual(quote.lines.map((line) => [line.name, line.quantity, line.amount]), [['Owner One', 100, 75000], ['Joined Two', 50, 37500], ['Invited Three', 50, 37500]])
    assert.equal(quote.lines.reduce((sum, line) => sum + line.amount, 0), quote.subtotal)

    // A quantity that is not one of the steps, and a member who has left.
    await assert.rejects(orders.quoteTeamOrder(owner.id, { ...body, members: [{ member_id: lines[0].member_id, quantity: 75 }] }), { status: 400, code: 'TEAM_QUANTITY_STEP' })
    await assert.rejects(orders.quoteTeamOrder(owner.id, { ...body, members: [{ member_id: member('Gone Four').id, quantity: 50 }] }), { status: 409, code: 'TEAM_MEMBER_GONE' })
    await assert.rejects(orders.quoteTeamOrder(owner.id, { ...body, members: [{ member_id: crypto.randomUUID(), quantity: 50 }] }), { status: 409, code: 'TEAM_MEMBER_GONE' })

    // Coupons and credit go through the same pricing function.
    const coupon = await makeCoupon({ value: 10 })
    await prisma.credit.create({ data: { user_id: owner.id, amount: 5000, reason: 'ADMIN', note: 'test' } })
    const discounted = await orders.quoteTeamOrder(owner.id, { ...body, coupon_code: coupon.code, use_credit: true })
    assert.equal(discounted.coupon_discount, 15000)
    assert.equal(discounted.credit_used, 5000)
    assert.equal(discounted.total, 150000 - 15000 - 5000 + 10000)

    const order = await orders.createTeamOrder(owner.id, { ...body, coupon_code: coupon.code, use_credit: true, expected_total: discounted.total })
    assert.equal(order.team_id, team.id)
    assert.equal(order.quantity, 200)
    assert.equal(order.total_amount, 140000)
    assert.equal(order.print_file_url, null)
    assert.equal(order.profile_snapshot, null)
    assert.equal(order.design_config.team_order, true)
    assert.equal(order.design_config.primary_color, '#123456')
    assert.equal(order.design_config.company, 'Test Traders')
    assert.match(order.design_config.note, /artwork prepared by QRCard from the member list/)
    assert.deepEqual(order.team_members.map((row) => [row.name, row.job_title, row.card_slug, row.quantity]), [
      ['Owner One', 'Director', owner.username, 100],
      ['Joined Two', 'Sales', joined.username, 50],
      ['Invited Three', '', member('Invited Three').card_slug, 50],
    ])
    assert.equal(await balance(owner.id), 0)
    assert.equal((await freshCoupon(coupon.id)).used_count, 1)

    // It is not the owner's own "printed card", it cannot be reordered from My Orders, and it has no print file to download.
    const { getPrintedCard } = require('../profile/profile.service')
    assert.equal((await getPrintedCard(owner.id)).has_order, false)
    const shown = orders.presentOrder(order)
    assert.equal(shown.is_team_order, true)
    assert.equal(shown.can_reorder, false)
    assert.deepEqual(await orders.getReorderTemplate(owner.id, order.id), { order_id: order.id, reorderable: false, reason: 'REORDER_TEAM_ORDER' })
    await assert.rejects(admin.getOrderPrintFile(order.id), { status: 404, message: /team order has no print file/i })

    // Cancelling gives the coupon use and the credit back, like any other order.
    await orders.cancelOrder(owner.id, order.id)
    assert.equal(await balance(owner.id), 5000)
    assert.equal((await freshCoupon(coupon.id)).used_count, 0)
  })

  /* ── Admin coupons ── */

  await t.test('admin: create (upper case, unique), list with usage, deactivate, delete only when unused', async () => {
    const couponService = require('../coupons/coupon.service')
    const { createCouponSchema } = require('../coupons/coupon.schema')
    const code = `adm${tag()}`
    const created = await couponService.createCoupon(createCouponSchema.parse({ code, kind: 'FIXED', value: 5000, max_uses: 2, note: 'Test code' }))
    made.coupons.push(created.id)
    assert.equal(created.code, code.toUpperCase())
    await assert.rejects(couponService.createCoupon(createCouponSchema.parse({ code: code.toUpperCase(), kind: 'FIXED', value: 1 })), { status: 409 })

    const user = await makeUser('adminuse')
    const order = await orders.createOrder(user.id, orderBody({ coupon_code: code }))
    assert.equal(order.coupon_discount, 5000)
    const listed = (await couponService.listCoupons()).find((row) => row.id === created.id)
    assert.equal(listed.used_count, 1)
    assert.equal(listed.redemptions, 1)
    assert.equal(listed.discount_given, 5000)

    await assert.rejects(couponService.deleteCoupon(created.id), { status: 409 })
    const off = await couponService.updateCoupon(created.id, { is_active: false })
    assert.equal(off.is_active, false)
    assert.equal((await orders.quoteWithDiscounts(bob.id, { quantity: 100 }, { coupon_code: code })).coupon.problem, 'COUPON_INACTIVE')

    // Even after its only order is cancelled, a code an order names is kept.
    await orders.cancelOrder(user.id, order.id)
    await assert.rejects(couponService.deleteCoupon(created.id), { status: 409 })

    const unused = await couponService.createCoupon(createCouponSchema.parse({ code: `del${tag()}`, kind: 'PERCENT', value: 5 }))
    made.coupons.push(unused.id)
    assert.deepEqual(await couponService.deleteCoupon(unused.id), { id: unused.id })
    assert.equal(await prisma.coupon.findUnique({ where: { id: unused.id } }), null)
    await assert.rejects(couponService.deleteCoupon(unused.id), { status: 404 })
  })
})
