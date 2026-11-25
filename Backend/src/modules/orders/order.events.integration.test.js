/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/orders/order.events.integration.test.js
 *
 * An order's history against the database in DATABASE_URL (a local one only), through the
 * real app on a free port: a line for every change (placing, each status, cancelling, the
 * transfer slip, payments, tracking, the vendor, the refund, notes), written with the change;
 * what the customer is sent (public lines only, a fixed list of keys, never who at QRCard
 * did it); and who may read it. eSewa is a stand-in server in this process. Everything it
 * creates is deleted at the end.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  // This file reads the audit lines its own admin requests write (admin.audit.js).
  process.env.AUDIT_LOG_IN_TESTS = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')

const SECRET = 'order-events-test-secret'
const tag = crypto.randomBytes(4).toString('hex')
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

// The stand-in eSewa: answers the status lookup with whatever the test set.
const esewa = { status: 'COMPLETE' }
const provider = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({
    product_code: url.searchParams.get('product_code'),
    transaction_uuid: url.searchParams.get('transaction_uuid'),
    total_amount: Number(url.searchParams.get('total_amount')),
    status: esewa.status,
    ref_id: esewa.status === 'COMPLETE' ? '000TEST' : null,
  }))
})

function signedCallback({ reference, amount }) {
  const names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names'
  const total = (amount / 100).toFixed(1)
  const signature = crypto.createHmac('sha256', SECRET)
    .update(`transaction_code=000TEST,status=COMPLETE,total_amount=${total},transaction_uuid=${reference},product_code=TESTMERCHANT,signed_field_names=${names}`)
    .digest('base64')
  return Buffer.from(`{"transaction_code":"000TEST","status":"COMPLETE","total_amount":${total},"transaction_uuid":"${reference}","product_code":"TESTMERCHANT","signed_field_names":"${names}","signature":"${signature}"}`).toString('base64')
}

test('order history: a line for every change, and who may read it', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve))
  Object.assign(process.env, {
    ESEWA_MODE: 'test', ESEWA_PRODUCT_CODE: 'TESTMERCHANT', ESEWA_SECRET_KEY: SECRET,
    ESEWA_STATUS_URL: `http://127.0.0.1:${provider.address().port}/status/`,
  })
  delete process.env.ESEWA_FORM_URL

  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const orders = require('./order.service')
  const payments = require('../payments/payment.service')
  const events = require('./order.events')

  const made = { users: [], vendors: [], orders: [] }
  let server
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  t.after(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { OR: [{ actor_id: { in: made.users } }, { target_id: { in: [...made.orders, ...made.users] } }] } })
    // The transfer slips this file stored.
    const slips = await prisma.printingOrder.findMany({ where: { user_id: { in: made.users }, payment_proof_url: { not: null } }, select: { payment_proof_url: true } })
    for (const slip of slips) await require('../../utils/storageService').deleteFile(slip.payment_proof_url).catch(() => {})
    await prisma.printingOrder.deleteMany({ where: { user_id: { in: made.users } } })
    await prisma.vendor.deleteMany({ where: { id: { in: made.vendors } } })
    await prisma.user.deleteMany({ where: { id: { in: made.users } } })
    await events.removeOrphanEvents()
    const left = await prisma.orderEvent.count({ where: { order_id: { in: made.orders } } })
    await new Promise((resolve) => server.close(resolve))
    await new Promise((resolve) => provider.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'history lines of the throwaway orders were left behind')
  })

  async function makeUser(label, role = 'USER') {
    const username = `oe${label}_${tag}`
    const user = await prisma.user.create({
      data: {
        email: `${username}@qrcard.test`, username, role, is_verified: true,
        profile: { create: { full_name: `Events ${label}`, notification_prefs: QUIET } },
        qr_codes: { create: { type: 'ONLINE', qr_data_url: `data:image/png;base64,${PNG.toString('base64')}` } },
      },
    })
    made.users.push(user.id)
    return { id: user.id, username, email: user.email, token: signToken({ id: user.id, username, role }) }
  }
  const alice = await makeUser('alice')
  const bob = await makeUser('bob')
  const boss = await makeUser('boss', 'ADMIN')
  const second = await makeUser('second', 'ADMIN')
  const makeVendor = async (label) => {
    const vendor = await prisma.vendor.create({ data: { name: `Vendor ${label} ${tag}`, email: `vendor_${label}_${tag}@qrcard.test` } })
    made.vendors.push(vendor.id)
    return vendor
  }

  let hop = 0
  async function call(method, path, caller, body) {
    hop += 1
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Forwarded-For': `10.77.${Math.floor(hop / 250)}.${hop % 250}`,
        ...(caller?.token ? { Authorization: `Bearer ${caller.token}` } : {}),
        ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? (body instanceof FormData ? body : JSON.stringify(body)) : undefined,
    })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers }
  }

  const NOTES = 'Product: Standard Paper Pack. Name: Test Buyer. Address: Baneshwor, Kathmandu. Phone: 9800000000. Notes: None'
  const placeCod = async (user = alice) => {
    const order = await orders.createOrder(user.id, {
      design_config: { template: 'Minimal', primary_color: '#2e8b65', secondary_color: '#ffffff', product_type: 'PAPER_PACK', paper_type: 'Standard', payment_method: 'cod' },
      qr_type: 'ONLINE', quantity: 100, notes: NOTES, delivery_zone: 'INSIDE_RING_ROAD',
    })
    made.orders.push(order.id)
    return order
  }
  // An order written straight to the table (no history yet), for the methods a local setup may not have switched on.
  const rawOrder = async (data = {}, user = alice) => {
    const order = await prisma.printingOrder.create({
      data: { user_id: user.id, design_config: { template: 'Minimal', product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000, payment_method: 'BANK_TRANSFER', ...data },
    })
    made.orders.push(order.id)
    return order
  }
  const lines = (orderId) => prisma.orderEvent.findMany({ where: { order_id: orderId }, orderBy: [{ created_at: 'asc' }, { id: 'asc' }] })
  const codes = async (orderId) => (await lines(orderId)).map((line) => line.detail.code)
  const publicLines = async (orderId, caller = alice) => (await call('GET', `/api/orders/${orderId}/events`, caller)).json.data

  await t.test('placing an order writes its first line, with the order', async () => {
    const order = await placeCod()
    const all = await lines(order.id)
    assert.equal(all.length, 1)
    assert.equal(all[0].kind, 'CREATED')
    assert.equal(all[0].status, 'PENDING')
    assert.equal(all[0].actor_type, 'CUSTOMER')
    assert.equal(all[0].actor_id, alice.id)
    assert.equal(all[0].is_public, true)

    const sent = await call('GET', `/api/orders/${order.id}/events`, alice)
    assert.equal(sent.status, 200)
    assert.match(sent.headers.get('cache-control'), /no-store/)
    assert.equal(sent.json.data.length, 1)
    assert.deepEqual(Object.keys(sent.json.data[0]), events.PUBLIC_EVENT_KEYS)
    assert.equal(sent.json.data[0].code, 'ORDER_PLACED')
    assert.equal(sent.json.data[0].by, 'YOU')
  })

  await t.test('every status transition the server accepts writes exactly one line, and a refused one writes none', async () => {
    const order = await placeCod()
    let before = (await lines(order.id)).length
    let from = 'PENDING'
    for (const to of ['CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED']) {
      assert.equal(orders.canTransition(from, to), true)
      const res = await call('PATCH', `/api/admin/orders/${order.id}/status`, boss, { status: to })
      assert.equal(res.status, 200, res.text)
      const all = await lines(order.id)
      assert.equal(all.length, before + 1, `${from} → ${to}: one line`)
      const line = all[all.length - 1]
      assert.equal(line.kind, 'STATUS')
      assert.equal(line.status, to)
      assert.equal(line.detail.from, from)
      assert.equal(line.actor_type, 'ADMIN')
      assert.equal(line.actor_id, boss.id)
      assert.equal(line.is_public, true)
      before = all.length
      from = to
    }
    // Not a transition the server accepts: refused, and the history is untouched.
    for (const to of ['PENDING', 'CONFIRMED', 'CANCELLED']) {
      assert.equal((await call('PATCH', `/api/admin/orders/${order.id}/status`, boss, { status: to })).status, 422)
    }
    assert.equal((await lines(order.id)).length, before)

    // Each change is in the audit log too, with the before and after.
    const audit = await prisma.adminAuditLog.findMany({ where: { target_id: order.id, action: 'ORDER_STATUS_CHANGED' }, orderBy: { created_at: 'asc' } })
    assert.deepEqual(audit.map((row) => `${row.detail.before.status}>${row.detail.after.status}`), ['PENDING>CONFIRMED', 'CONFIRMED>PROCESSING', 'PROCESSING>DELIVERED', 'DELIVERED>COMPLETED'])
    assert.ok(audit.every((row) => row.actor_id === boss.id && row.actor_email === boss.email))
  })

  await t.test('cancelling: by the customer and by an admin, one line each, and never two', async () => {
    const mine = await placeCod()
    const results = await Promise.all(Array.from({ length: 5 }, () => call('PATCH', `/api/orders/${mine.id}/cancel`, alice)))
    assert.equal(results.filter((res) => res.status === 200).length >= 1, true)
    assert.deepEqual(await codes(mine.id), ['ORDER_PLACED', 'ORDER_CANCELLED'])
    const cancelled = (await lines(mine.id))[1]
    assert.equal(cancelled.actor_type, 'CUSTOMER')
    assert.equal(cancelled.status, 'CANCELLED')
    assert.equal((await publicLines(mine.id))[1].by, 'YOU')

    const theirs = await placeCod()
    await call('PATCH', `/api/admin/orders/${theirs.id}/status`, boss, { status: 'CONFIRMED' })
    assert.equal((await call('PATCH', `/api/admin/orders/${theirs.id}/status`, boss, { status: 'CANCELLED' })).status, 200)
    assert.deepEqual(await codes(theirs.id), ['ORDER_PLACED', 'STATUS_CHANGED', 'ORDER_CANCELLED'])
    const sent = await publicLines(theirs.id)
    assert.equal(sent[2].by, 'QRCARD')
    assert.deepEqual(sent[2].data, { from: 'CONFIRMED' })
  })

  await t.test('RACE: two admins and five requests move one order at once: one change, one line', async () => {
    const order = await placeCod()
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => call('PATCH', `/api/admin/orders/${order.id}/status`, i % 2 ? boss : second, { status: 'CONFIRMED' })))
    assert.equal(results.filter((res) => res.status === 200).length, 1, results.map((res) => res.status).join(','))
    assert.ok(results.every((res) => [200, 409, 422].includes(res.status)))
    assert.deepEqual(await codes(order.id), ['ORDER_PLACED', 'STATUS_CHANGED'])
  })

  await t.test('the transfer slip: uploaded, replaced, rejected with a note, then paid by hand', async () => {
    const order = await rawOrder()
    const upload = async () => {
      const form = new FormData()
      form.append('file', new Blob([PNG], { type: 'image/png' }), 'slip.png')
      return call('POST', `/api/orders/${order.id}/payment-proof`, alice, form)
    }
    assert.equal((await upload()).status, 200)
    assert.equal((await upload()).status, 200)
    const reject = await call('POST', `/api/admin/orders/${order.id}/reject-proof`, boss, { note: 'The amount is cut off' })
    assert.equal(reject.status, 200, reject.text)
    assert.equal((await upload()).status, 200)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/mark-paid`, boss)).status, 200)
    // Paid already: a second click is refused and writes nothing.
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/mark-paid`, second)).status, 409)

    const all = await lines(order.id)
    assert.deepEqual(all.map((line) => line.detail.code), ['PROOF_UPLOADED', 'PROOF_UPLOADED', 'PROOF_REJECTED', 'PROOF_UPLOADED', 'PAYMENT_RECEIVED'])
    assert.deepEqual(all.map((line) => line.detail.replaced ?? null), [false, true, null, false, null])
    assert.equal(all[4].detail.by_hand, true)
    assert.equal(all[4].actor_id, boss.id)

    const sent = await publicLines(order.id)
    assert.equal(sent[2].note, 'The amount is cut off')
    assert.equal(sent[2].by, 'QRCARD')
    assert.deepEqual(sent[4].data, { provider: 'BANK_TRANSFER', amount: 90000 })
  })

  await t.test('tracking: a line when it changes, none when the same details are saved again; clearing is private', async () => {
    const order = await placeCod()
    const body = { courier_name: 'Nepal Can Move', tracking_number: 'NCM-12345' }
    assert.equal((await call('PATCH', `/api/admin/orders/${order.id}/tracking`, boss, body)).status, 200)
    assert.equal((await call('PATCH', `/api/admin/orders/${order.id}/tracking`, boss, body)).status, 200)
    assert.equal((await call('PATCH', `/api/admin/orders/${order.id}/tracking`, boss, { courier_name: '', tracking_number: '' })).status, 200)
    assert.deepEqual(await codes(order.id), ['ORDER_PLACED', 'TRACKING_ADDED', 'TRACKING_CLEARED'])
    const sent = await publicLines(order.id)
    assert.deepEqual(sent.map((line) => line.code), ['ORDER_PLACED', 'TRACKING_ADDED'])
    assert.deepEqual(sent[1].data, { courier_name: 'Nepal Can Move', tracking_number: 'NCM-12345' })
  })

  await t.test('the vendor: assigned, moved and sent again are private lines; the customer sees only "Processing"', async () => {
    const order = await placeCod()
    const one = await makeVendor('one')
    const two = await makeVendor('two')
    // Not confirmed yet: refused, nothing written.
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/send-to-vendor`, boss, { vendor_id: one.id })).status, 422)
    await call('PATCH', `/api/admin/orders/${order.id}/status`, boss, { status: 'CONFIRMED' })
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/send-to-vendor`, boss, { vendor_id: one.id })).status, 200)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/send-to-vendor`, boss, { vendor_id: two.id })).status, 200)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/send-to-vendor`, boss, { vendor_id: two.id })).status, 200)

    const all = await lines(order.id)
    assert.deepEqual(all.map((line) => line.detail.code), ['ORDER_PLACED', 'STATUS_CHANGED', 'VENDOR_ASSIGNED', 'STATUS_CHANGED', 'VENDOR_CHANGED', 'VENDOR_RESENT'])
    assert.equal(all[2].is_public, false)
    assert.equal(all[3].status, 'PROCESSING')
    assert.equal(all[4].detail.previous_vendor_name, one.name)
    assert.equal(all[4].detail.vendor_name, two.name)

    const sent = await call('GET', `/api/orders/${order.id}/events`, alice)
    assert.deepEqual(sent.json.data.map((line) => line.code), ['ORDER_PLACED', 'STATUS_CHANGED', 'STATUS_CHANGED'])
    assert.ok(!sent.text.includes(one.name) && !sent.text.includes(two.name) && !sent.text.includes(one.id), 'a vendor reached the customer')

    const admin = await call('GET', `/api/admin/orders/${order.id}/events`, second)
    assert.equal(admin.status, 200)
    assert.equal(admin.json.data.length, 6)
    assert.equal(admin.json.data[2].actor_name, boss.username)
    assert.equal(admin.json.data[2].detail.vendor_name, one.name)
    assert.equal(admin.json.data[0].actor_name, alice.username)
  })

  await t.test('a refund: the amount is public, the admin\'s note about how it was sent is not', async () => {
    const order = await rawOrder({ status: 'CANCELLED', payment_status: 'PAID', paid_at: new Date() })
    const res = await call('POST', `/api/admin/orders/${order.id}/mark-refunded`, boss, { amount: 90000, note: 'Sent back from the office eSewa 9811111111' })
    assert.equal(res.status, 200, res.text)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/mark-refunded`, second, { amount: 90000, note: 'Sent back again' })).status, 409)
    const all = await lines(order.id)
    assert.deepEqual(all.map((line) => line.detail.code), ['REFUND_RECORDED'])
    assert.equal(all[0].detail.admin_note, 'Sent back from the office eSewa 9811111111')
    const sent = await call('GET', `/api/orders/${order.id}/events`, alice)
    assert.deepEqual(sent.json.data[0].data, { amount: 90000 })
    assert.ok(!sent.text.includes('9811111111') && !sent.text.includes('office'))
  })

  await t.test('paying online: started, did not go through, started again, received (once)', async () => {
    const order = await rawOrder({ payment_method: 'ESEWA' })
    const first = await payments.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, 'http://localhost:5173')
    esewa.status = 'NOT_FOUND'
    const gone = await payments.recheckPayment(alice.id, { reference: first.reference, abandoned: true })
    assert.equal(gone.payment.status, 'CANCELLED')
    // Asking again about a closed attempt writes nothing more.
    await payments.recheckPayment(alice.id, { reference: first.reference, abandoned: true })

    const again = await payments.initiatePayment(alice.id, { order_id: order.id, provider: 'ESEWA' }, 'http://localhost:5173')
    esewa.status = 'COMPLETE'
    const data = signedCallback({ reference: again.reference, amount: 90000 })
    await Promise.all(Array.from({ length: 4 }, () => payments.verifyEsewa(alice.id, { reference: again.reference, data })))

    const all = await lines(order.id)
    assert.deepEqual(all.map((line) => line.detail.code), ['PAYMENT_STARTED', 'PAYMENT_FAILED', 'PAYMENT_STARTED', 'PAYMENT_RECEIVED'])
    assert.equal(all[1].detail.reason, 'CANCELLED')
    assert.equal(all[3].actor_type, 'SYSTEM')
    const sent = await call('GET', `/api/orders/${order.id}/events`, alice)
    assert.deepEqual(sent.json.data[3].data, { provider: 'ESEWA', amount: 90000 })
    // Our payment reference stays with us.
    assert.ok(!sent.text.includes(again.reference) && !sent.text.includes(first.reference))
  })

  await t.test('notes: private unless shown; a shown note reads "QRCard", never the admin', async () => {
    const order = await placeCod()
    const priv = await call('POST', `/api/admin/orders/${order.id}/notes`, boss, { text: `Customer phoned, sounded upset. Vendor says Friday. ${tag}` })
    assert.equal(priv.status, 201, priv.text)
    const pub = await call('POST', `/api/admin/orders/${order.id}/notes`, boss, { text: 'Your cards are being cut today.', is_public: true })
    assert.equal(pub.status, 201)
    assert.equal(pub.json.data.length, 3)
    assert.equal(pub.json.data[1].is_public, false)
    assert.equal(pub.json.data[2].is_public, true)
    assert.equal(pub.json.data[2].actor_name, boss.username)

    // Strict body: nothing else is accepted, and an empty or huge note is refused.
    for (const body of [{}, { text: '   ' }, { text: 'x'.repeat(1001) }, { text: 'ok', is_public: 'yes' }, { text: 'ok', actor_id: alice.id }, { text: 'ok', kind: 'REFUND' }]) {
      assert.equal((await call('POST', `/api/admin/orders/${order.id}/notes`, boss, body)).status, 400, JSON.stringify(body))
    }
    assert.equal((await call('POST', `/api/admin/orders/${crypto.randomUUID()}/notes`, boss, { text: 'no such order' })).status, 404)
    assert.equal((await call('POST', '/api/admin/orders/not-an-id/notes', boss, { text: 'x' })).status, 400)
    assert.equal((await lines(order.id)).length, 3)

    const sent = await call('GET', `/api/orders/${order.id}/events`, alice)
    assert.deepEqual(sent.json.data.map((line) => line.code), ['ORDER_PLACED', 'NOTE'])
    assert.equal(sent.json.data[1].note, 'Your cards are being cut today.')
    assert.equal(sent.json.data[1].by, 'QRCARD')
    for (const line of sent.json.data) assert.deepEqual(Object.keys(line), events.PUBLIC_EVENT_KEYS)
    for (const banned of ['sounded upset', boss.username, boss.id, boss.email, 'actor', 'summary', 'is_public']) {
      assert.ok(!sent.text.includes(banned), `${banned} reached the customer`)
    }

    // The note is in the audit log, written with it.
    const audit = await prisma.adminAuditLog.findMany({ where: { target_id: order.id, action: 'ORDER_NOTE_ADDED' } })
    assert.equal(audit.length, 2)

    // There is no way to change or remove a line.
    const eventId = pub.json.data[2].id
    for (const [method, path] of [
      ['PATCH', `/api/admin/orders/${order.id}/notes/${eventId}`], ['DELETE', `/api/admin/orders/${order.id}/notes/${eventId}`],
      ['PUT', `/api/admin/orders/${order.id}/events/${eventId}`], ['DELETE', `/api/admin/orders/${order.id}/events`],
      ['POST', `/api/orders/${order.id}/events`], ['DELETE', `/api/orders/${order.id}/events`], ['POST', `/api/orders/${order.id}/notes`],
    ]) {
      assert.equal((await call(method, path, method && path.startsWith('/api/admin') ? boss : alice, { text: 'x', is_public: true })).status, 404, `${method} ${path}`)
    }
    assert.equal((await lines(order.id)).length, 3)
  })

  await t.test('ACCESS: only the order\'s owner reads its history; a stranger, an admin on the user route and a missing id all get the same 404', async () => {
    const order = await placeCod()
    await call('POST', `/api/admin/orders/${order.id}/notes`, boss, { text: 'Shown to the customer.', is_public: true })
    const bobs = await placeCod(bob)

    assert.equal((await call('GET', `/api/orders/${order.id}/events`, null)).status, 401)
    assert.equal((await call('GET', `/api/orders/${order.id}/events`, { token: 'not.a.token' })).status, 401)
    const stranger = await call('GET', `/api/orders/${order.id}/events`, bob)
    const missing = await call('GET', `/api/orders/${crypto.randomUUID()}/events`, bob)
    const adminOnUserRoute = await call('GET', `/api/orders/${order.id}/events`, boss)
    assert.equal(stranger.status, 404)
    assert.equal(adminOnUserRoute.status, 404)
    // Nothing tells somebody else's order from one that does not exist.
    assert.deepEqual(stranger.json, missing.json)
    assert.equal((await call('GET', '/api/orders/not-an-id/events', alice)).status, 400)
    // Each sees their own, and only their own.
    assert.equal((await publicLines(bobs.id, bob)).length, 1)
    assert.equal((await call('GET', `/api/orders/${bobs.id}/events`, alice)).status, 404)

    // The admin routes are for admins.
    assert.equal((await call('GET', `/api/admin/orders/${order.id}/events`, null)).status, 401)
    assert.equal((await call('GET', `/api/admin/orders/${order.id}/events`, alice)).status, 403)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/notes`, alice, { text: 'I approve my own refund', is_public: true })).status, 403)
    assert.equal((await call('POST', `/api/admin/orders/${order.id}/notes`, null, { text: 'x' })).status, 401)
    assert.equal((await call('GET', `/api/admin/orders/${crypto.randomUUID()}/events`, boss)).status, 404)
    assert.equal((await lines(order.id)).length, 2)
  })

  await t.test('a line that cannot be written takes its change back with it', async () => {
    const order = await placeCod()
    const original = prisma.orderEvent.create
    // The transaction client is a different object, so the failure is injected in the builder.
    const realCodes = events.CODES.STATUS_CHANGED
    events.CODES.STATUS_CHANGED = { ...realCodes, summary: () => { throw new Error('history is broken') } }
    try {
      const res = await call('PATCH', `/api/admin/orders/${order.id}/status`, boss, { status: 'CONFIRMED' })
      assert.equal(res.status, 500)
    } finally {
      events.CODES.STATUS_CHANGED = realCodes
      prisma.orderEvent.create = original
    }
    assert.equal((await prisma.printingOrder.findUnique({ where: { id: order.id } })).status, 'PENDING')
    assert.deepEqual(await codes(order.id), ['ORDER_PLACED'])
  })

  await t.test('orphans: the lines of a deleted order are swept, and nobody else\'s are touched', async () => {
    const keep = await placeCod()
    const gone = await placeCod()
    await prisma.printingOrder.delete({ where: { id: gone.id } })
    assert.equal(await prisma.orderEvent.count({ where: { order_id: gone.id } }), 1)
    await events.removeOrphanEvents()
    assert.equal(await prisma.orderEvent.count({ where: { order_id: gone.id } }), 0)
    assert.equal(await prisma.orderEvent.count({ where: { order_id: keep.id } }), 1)
  })
})
