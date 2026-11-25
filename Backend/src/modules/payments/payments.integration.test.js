/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/payments/payments.integration.test.js
 *
 * Uses the database in DATABASE_URL (a local one only) and a stand-in for the providers'
 * status services on this machine: no call leaves it. It creates two throwaway accounts
 * with their orders and payments and deletes them at the end. Skipped unless
 * RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const SECRET = 'integration-test-secret'

// What the stand-in providers answer next, and how often they were asked.
const stub = { esewa: null, khaltiLookup: null, khaltiInitiate: null, calls: { esewa: 0, khaltiLookup: 0 } }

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
    stub.calls.esewa += 1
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
    const [status, answer] = stub.khaltiInitiate(body)
    return send(status, answer)
  }
  if (url.pathname === '/khalti/epayment/lookup/') {
    stub.calls.khaltiLookup += 1
    const body = await readJson(req)
    const [status, answer] = stub.khaltiLookup(body)
    return send(status, answer)
  }
  return send(404, {})
})

let prisma
let service
let alice
let bob
const made = { users: [] }

function signedCallback({ reference, amount, status = 'COMPLETE', productCode = 'TESTMERCHANT', secret = SECRET }) {
  const names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names'
  const total = (amount / 100).toFixed(1)
  const signature = crypto.createHmac('sha256', secret)
    .update(`transaction_code=000TEST,status=${status},total_amount=${total},transaction_uuid=${reference},product_code=${productCode},signed_field_names=${names}`)
    .digest('base64')
  const json = `{"transaction_code":"000TEST","status":"${status}","total_amount":${total},"transaction_uuid":"${reference}","product_code":"${productCode}","signed_field_names":"${names}","signature":"${signature}"}`
  return Buffer.from(json).toString('base64')
}

async function makeUser(tag) {
  const name = `paytest_${tag}_${crypto.randomBytes(5).toString('hex')}`
  const user = await prisma.user.create({ data: { email: `${name}@qrcard.test`, username: name, is_verified: true } })
  made.users.push(user.id)
  return user
}

function makeOrder(user, { method = 'ESEWA', total = 90000, quantity = 100 } = {}) {
  return prisma.printingOrder.create({
    data: {
      user_id: user.id,
      design_config: { template: 'Minimal', product_type: 'PAPER_PACK' },
      qr_type: 'ONLINE',
      quantity,
      total_amount: total,
      payment_method: method,
    },
  })
}

const BASE = 'http://localhost:5173'
const paidCount = (orderId) => prisma.payment.count({ where: { order_id: orderId, status: 'PAID' } })

test('payments against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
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
  })
  delete process.env.ESEWA_FORM_URL

  prisma = require('../../config/db')
  service = require('./payment.service')
  alice = await makeUser('a')
  bob = await makeUser('b')

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made.users } } })
    await require('../orders/order.events').removeOrphanEvents()
    await prisma.$disconnect()
    await new Promise((resolve) => server.close(resolve))
  })

  await t.test('initiate: an eSewa form for the order\'s own total, signed, with return addresses on the trusted site', async () => {
    const order = await makeOrder(alice, { total: 160750, quantity: 201 })
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    assert.equal(started.method, 'FORM')
    assert.equal(started.url, 'https://rc-epay.esewa.com.np/api/epay/main/v2/form')
    assert.equal(started.amount, 160750)
    assert.equal(started.test_mode, true)
    assert.equal(started.fields.total_amount, '1607.5')
    assert.equal(started.fields.transaction_uuid, started.reference)
    assert.match(started.reference, /^[A-Za-z0-9-]+$/)
    assert.equal(started.fields.success_url, `${BASE}/payment/esewa/success/${started.reference}`)
    assert.equal(started.fields.failure_url, `${BASE}/payment/esewa/failure/${started.reference}`)
    const expected = crypto.createHmac('sha256', SECRET).update(`total_amount=1607.5,transaction_uuid=${started.reference},product_code=TESTMERCHANT`).digest('base64')
    assert.equal(started.fields.signature, expected)
    const row = await prisma.payment.findUnique({ where: { reference: started.reference } })
    assert.equal(row.status, 'INITIATED')
    assert.equal(row.amount, 160750)
    assert.equal(row.user_id, alice.id)
  })

  await t.test('initiate: refused for cash orders, cancelled orders and orders without a usable price', async () => {
    const cash = await makeOrder(alice, { method: 'COD' })
    await assert.rejects(service.initiatePayment(alice.id, { order_id: cash.id, provider: 'ESEWA' }, BASE), { status: 409 })
    const cancelled = await makeOrder(alice)
    await prisma.printingOrder.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } })
    await assert.rejects(service.initiatePayment(alice.id, { order_id: cancelled.id, provider: 'ESEWA' }, BASE), { status: 409 })
    assert.equal(await prisma.payment.count({ where: { order_id: { in: [cash.id, cancelled.id] } } }), 0)
  })

  await t.test('a correctly signed success answer is not accepted while the status service says the transaction is not complete', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const data = signedCallback({ reference: started.reference, amount: 90000 })

    for (const status of ['NOT_FOUND', 'PENDING', 'AMBIGUOUS', 'CANCELED', 'FULL_REFUND', 'COMPLETED']) {
      stub.esewa = { status }
      const result = await service.verifyEsewa(alice.id, { reference: started.reference, data })
      assert.notEqual(result.outcome, 'PAID', status)
      assert.equal(result.order.payment_status, 'UNPAID', status)
    }
    assert.equal(await paidCount(order.id), 0)
    assert.equal((await prisma.printingOrder.findUnique({ where: { id: order.id } })).payment_status, 'UNPAID')
  })

  await t.test('complete at the provider but for another amount, merchant or reference: not paid', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const data = signedCallback({ reference: started.reference, amount: 90000 })
    for (const wrong of [{ total_amount: 9.0 }, { product_code: 'SOMEONE_ELSE' }, { transaction_uuid: 'QRC-OTHER' }]) {
      stub.esewa = { status: 'COMPLETE', ref_id: 'REF1', ...wrong }
      const result = await service.verifyEsewa(alice.id, { reference: started.reference, data })
      assert.equal(result.outcome, 'PENDING')
      assert.ok(result.message)
    }
    assert.equal(await paidCount(order.id), 0)
  })

  await t.test('tampered answers are rejected before the provider is asked', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'COMPLETE', ref_id: 'REF1' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const before = stub.calls.esewa
    const ref = started.reference
    const bad = [
      signedCallback({ reference: ref, amount: 90000, secret: 'wrong-secret' }),
      signedCallback({ reference: ref, amount: 100 }), // genuinely signed, but not our amount
      signedCallback({ reference: ref, amount: 90000, productCode: 'SOMEONE_ELSE' }),
      Buffer.from(Buffer.from(signedCallback({ reference: ref, amount: 90000 }), 'base64').toString().replace('900.0', '9.0')).toString('base64'),
    ]
    for (const data of bad) await assert.rejects(service.verifyEsewa(alice.id, { reference: ref, data }), { status: 400 })
    // The reference in the address must be the one that was signed.
    await assert.rejects(service.verifyEsewa(alice.id, { reference: 'QRC-SOMETHING-ELSE', data: signedCallback({ reference: ref, amount: 90000 }) }), { status: 400 })
    assert.equal(stub.calls.esewa, before, 'the status service was not called')
    assert.equal(await paidCount(order.id), 0)
  })

  await t.test('status COMPLETE: the payment and the order become PAID exactly once, under repeats and concurrency', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const data = signedCallback({ reference: started.reference, amount: 90000 })
    stub.esewa = { status: 'COMPLETE', ref_id: '0007G36' }

    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => (
      i % 3 === 2
        ? service.recheckPayment(alice.id, { order_id: order.id })
        : service.verifyEsewa(alice.id, { reference: started.reference, data })
    )))
    for (const result of results) {
      assert.equal(result.outcome, 'PAID')
      assert.equal(result.order.payment_status, 'PAID')
    }

    const paidOrder = await prisma.printingOrder.findUnique({ where: { id: order.id } })
    const payment = await prisma.payment.findUnique({ where: { reference: started.reference } })
    assert.equal(paidOrder.payment_status, 'PAID')
    assert.equal(await paidCount(order.id), 1)
    assert.equal(payment.status, 'PAID')
    assert.equal(payment.provider_ref, '0007G36')
    assert.equal(payment.provider_response.status, 'COMPLETE')
    assert.equal(payment.paid_at.getTime(), paidOrder.paid_at.getTime(), 'both rows were written by the same single settlement')

    // A replay later changes nothing and does not ask the provider again.
    const calls = stub.calls.esewa
    stub.esewa = { status: 'NOT_FOUND' }
    const replay = await service.verifyEsewa(alice.id, { reference: started.reference, data })
    assert.equal(replay.outcome, 'PAID')
    assert.equal(stub.calls.esewa, calls)
    const after = await prisma.payment.findUnique({ where: { reference: started.reference } })
    assert.equal(after.updated_at.getTime(), payment.updated_at.getTime())
    assert.equal((await prisma.printingOrder.findUnique({ where: { id: order.id } })).paid_at.getTime(), paidOrder.paid_at.getTime())

    // And a paid order cannot be paid again.
    await assert.rejects(service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE), { status: 409 })
  })

  await t.test('two attempts for one order, both completed at the provider at once: one PAID, the other flagged', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const first = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const second = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    assert.notEqual(first.reference, second.reference)
    stub.esewa = { status: 'COMPLETE', ref_id: 'DUP' }
    const results = await Promise.all([first, second, first, second].map((attempt) => (
      service.verifyEsewa(alice.id, { reference: attempt.reference, data: signedCallback({ reference: attempt.reference, amount: 90000 }) })
    )))
    for (const result of results) assert.equal(result.outcome, 'PAID')
    assert.equal(await paidCount(order.id), 1)
    const rows = await prisma.payment.findMany({ where: { order_id: order.id } })
    const other = rows.find((row) => row.status !== 'PAID')
    assert.equal(other.provider_response.duplicate, true)
    assert.equal(service.summarisePayments(rows).duplicate, true)
    assert.equal(service.summarisePayments(rows).status, 'PAID')
  })

  await t.test('a payment that went through after the tab was closed is found by the re-check', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    assert.equal((await service.recheckPayment(alice.id, { order_id: order.id })).outcome, 'PENDING')
    stub.esewa = { status: 'COMPLETE', ref_id: 'LATE1' }
    const result = await service.recheckPayment(alice.id, { order_id: order.id })
    assert.equal(result.outcome, 'PAID')
    assert.equal(result.payment.reference, started.reference)
    assert.equal(result.payment.provider_ref, 'LATE1')
  })

  await t.test('coming back through the failure address closes the attempt, and the order can be tried again', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    const result = await service.recheckPayment(alice.id, { reference: started.reference, abandoned: true })
    assert.equal(result.outcome, 'FAILED')
    assert.equal(result.payment.status, 'CANCELLED')
    const again = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    assert.notEqual(again.reference, started.reference)
    // The same when eSewa still calls the attempt pending (the customer left its page).
    stub.esewa = { status: 'PENDING' }
    assert.equal((await service.recheckPayment(alice.id, { reference: again.reference })).outcome, 'PENDING')
    assert.equal((await service.recheckPayment(alice.id, { reference: again.reference, abandoned: true })).payment.status, 'CANCELLED')
    // Starting another attempt asks about the ones we closed: one of them was in fact paid.
    stub.esewa = (query) => (query.get('transaction_uuid') === again.reference ? { status: 'COMPLETE', ref_id: 'CLOSED-BUT-PAID' } : { status: 'NOT_FOUND' })
    await assert.rejects(service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE), { status: 409, code: 'ALREADY_PAID' })
    assert.equal(await paidCount(order.id), 1)
    assert.equal((await prisma.payment.findUnique({ where: { reference: again.reference } })).status, 'PAID')
  })

  await t.test('"abandoned" never overrides the provider: a closed attempt is still honoured once it is paid', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    assert.equal((await service.recheckPayment(alice.id, { reference: started.reference, abandoned: true })).payment.status, 'CANCELLED')
    stub.esewa = { status: 'COMPLETE', ref_id: 'AFTER' }
    const late = await service.recheckPayment(alice.id, { reference: started.reference, abandoned: true })
    assert.equal(late.outcome, 'PAID')
    assert.equal(late.payment.status, 'PAID')
    assert.equal(await paidCount(order.id), 1)
  })

  await t.test('another user cannot initiate, verify or re-check, and learns nothing', async () => {
    const order = await makeOrder(alice)
    stub.esewa = { status: 'NOT_FOUND' }
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, BASE)
    stub.esewa = { status: 'COMPLETE', ref_id: 'SECRETREF' }
    const data = signedCallback({ reference: started.reference, amount: 90000 })
    const calls = stub.calls.esewa

    const same = (err, expected) => { assert.equal(err.status, 404); assert.equal(err.message, expected); return true }
    await assert.rejects(service.initiatePayment(bob.id, { order_id: order.id, provider: 'ESEWA' }, BASE), (err) => same(err, 'Order not found'))
    await assert.rejects(service.verifyEsewa(bob.id, { reference: started.reference, data }), (err) => same(err, 'Payment not found'))
    await assert.rejects(service.verifyEsewa(bob.id, { data }), (err) => same(err, 'Payment not found'))
    await assert.rejects(service.recheckPayment(bob.id, { reference: started.reference }), (err) => same(err, 'Payment not found'))
    await assert.rejects(service.recheckPayment(bob.id, { order_id: order.id }), (err) => same(err, 'Order not found'))
    await assert.rejects(service.verifyKhalti(bob.id, { reference: started.reference, pidx: 'whatever1' }), (err) => same(err, 'Payment not found'))
    // Exactly what a reference that does not exist answers.
    await assert.rejects(service.recheckPayment(bob.id, { reference: 'QRC-DOES-NOT-EXIST' }), (err) => same(err, 'Payment not found'))

    assert.equal(stub.calls.esewa, calls, 'the provider was never asked on the other user\'s behalf')
    assert.equal(await paidCount(order.id), 0)
    assert.equal((await prisma.payment.findUnique({ where: { reference: started.reference } })).status, 'INITIATED')
    assert.equal(await prisma.payment.count({ where: { user_id: bob.id } }), 0)
  })

  await t.test('Khalti: redirect to its page, then only its lookup decides', async () => {
    const order = await makeOrder(alice, { method: 'KHALTI' })
    let sent = null
    stub.khaltiInitiate = (body) => { sent = body; return [200, { pidx: 'PIDXtest0001', payment_url: 'https://test-pay.khalti.com/?pidx=PIDXtest0001', expires_at: 'x', expires_in: 1800 }] }
    stub.khaltiLookup = () => [200, { pidx: 'PIDXtest0001', total_amount: 90000, status: 'Initiated', transaction_id: null, fee: 0, refunded: false }]
    const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'KHALTI' }, BASE)
    assert.equal(started.method, 'REDIRECT')
    assert.equal(started.url, 'https://test-pay.khalti.com/?pidx=PIDXtest0001')
    assert.equal(sent.amount, 90000)
    assert.equal(sent.purchase_order_id, started.reference)
    assert.equal(sent.return_url, `${BASE}/payment/khalti/return/${started.reference}`)
    assert.equal(sent.website_url, BASE)

    // The browser's own claim (status=Completed in the address) is never sent to us at all;
    // a pidx that is not this payment's is refused.
    await assert.rejects(service.verifyKhalti(alice.id, { reference: started.reference, pidx: 'PIDXother999' }), { status: 400 })
    assert.equal((await service.verifyKhalti(alice.id, { reference: started.reference, pidx: 'PIDXtest0001' })).outcome, 'PENDING')

    // Completed, but for less than we asked: not paid.
    stub.khaltiLookup = () => [200, { pidx: 'PIDXtest0001', total_amount: 1000, status: 'Completed', transaction_id: 'TXN1', fee: 0, refunded: false }]
    assert.equal((await service.verifyKhalti(alice.id, { reference: started.reference, pidx: 'PIDXtest0001' })).outcome, 'PENDING')

    stub.khaltiLookup = () => [200, { pidx: 'PIDXtest0001', total_amount: 90000, status: 'Completed', transaction_id: 'TXN1', fee: 0, refunded: false }]
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map(() => service.verifyKhalti(alice.id, { reference: started.reference, pidx: 'PIDXtest0001' })))
    for (const result of results) assert.equal(result.outcome, 'PAID')
    assert.equal(await paidCount(order.id), 1)
    const row = await prisma.payment.findUnique({ where: { reference: started.reference } })
    assert.equal(row.provider_ref, 'TXN1')
    assert.equal((await prisma.printingOrder.findUnique({ where: { id: order.id } })).payment_method, 'KHALTI')
  })

  await t.test('Khalti: cancelled and expired payments fail, and a rejected key is a clean error', async () => {
    for (const [status, expected] of [['User canceled', 'CANCELLED'], ['Expired', 'EXPIRED'], ['Refunded', 'FAILED']]) {
      const order = await makeOrder(alice, { method: 'KHALTI' })
      const pidx = `PIDX${crypto.randomBytes(6).toString('hex')}`
      stub.khaltiInitiate = () => [200, { pidx, payment_url: `https://test-pay.khalti.com/?pidx=${pidx}` }]
      const started = await service.initiatePayment(alice.id, { order_id: order.id, provider: 'KHALTI' }, BASE)
      stub.khaltiLookup = () => [400, { pidx, total_amount: 90000, status, transaction_id: null, fee: 0, refunded: false }]
      const result = await service.verifyKhalti(alice.id, { reference: started.reference, pidx })
      assert.equal(result.outcome, 'FAILED')
      assert.equal(result.payment.status, expected)
      assert.equal(result.order.payment_status, 'UNPAID')
    }

    const order = await makeOrder(alice, { method: 'KHALTI' })
    stub.khaltiInitiate = () => [401, { detail: 'Invalid token.', status_code: 401 }]
    await assert.rejects(service.initiatePayment(alice.id, { order_id: order.id, provider: 'KHALTI' }, BASE), (err) => {
      assert.equal(err.status, 502)
      assert.ok(!err.message.includes('integration-test-key'))
      return true
    })
    const rows = await prisma.payment.findMany({ where: { order_id: order.id } })
    assert.deepEqual(rows.map((row) => row.status), ['FAILED'])
  })

  await t.test('a provider that is not set up cannot be used', async () => {
    const order = await makeOrder(alice, { method: 'KHALTI' })
    const key = process.env.KHALTI_SECRET_KEY
    process.env.KHALTI_SECRET_KEY = ''
    try {
      assert.equal(service.listProviders().find((p) => p.id === 'KHALTI').available, false)
      await assert.rejects(service.initiatePayment(alice.id, { order_id: order.id, provider: 'KHALTI' }, BASE), { status: 503, code: 'PROVIDER_UNAVAILABLE' })
      assert.equal(await prisma.payment.count({ where: { order_id: order.id } }), 0)
    } finally {
      process.env.KHALTI_SECRET_KEY = key
    }
  })
})
