/* An order's history lines without a database: what a line is, and what a customer is sent. */
const test = require('node:test')
const assert = require('node:assert/strict')
const events = require('./order.events')

const ORDER = '2b0f7a52-3c7f-4b0e-9a55-0f6a3d1c9e11'
const ADMIN = '7d3c1f6e-13aa-4b9d-8e0b-2f8f6b9d0c55'

test('every code has a known kind, a visibility, a list of public keys and an English sentence', () => {
  for (const [code, spec] of Object.entries(events.CODES)) {
    assert.ok(events.KINDS.includes(spec.kind), `${code}: kind`)
    assert.equal(typeof spec.public, 'boolean', `${code}: public`)
    assert.ok(Array.isArray(spec.data), `${code}: data`)
    const line = spec.summary({}, 'CONFIRMED')
    assert.ok(typeof line === 'string' && line.length > 3 && !/undefined|null|NaN/.test(line), `${code}: summary "${line}"`)
  }
  // Every kind the schema names is written by something.
  const used = new Set(Object.values(events.CODES).map((spec) => spec.kind))
  assert.deepEqual([...used].sort(), [...events.KINDS].sort())
})

test('a line: its kind, default visibility, actor and one-line summary', () => {
  const placed = events.buildEvent({ orderId: ORDER, code: 'ORDER_PLACED', status: 'PENDING', actor: events.customer('u1') })
  assert.deepEqual(placed, { order_id: ORDER, kind: 'CREATED', status: 'PENDING', summary: 'Order placed', detail: { code: 'ORDER_PLACED' }, actor_type: 'CUSTOMER', actor_id: 'u1', is_public: true })

  const moved = events.buildEvent({ orderId: ORDER, code: 'STATUS_CHANGED', status: 'PROCESSING', detail: { from: 'CONFIRMED' }, actor: events.admin(ADMIN) })
  assert.equal(moved.summary, 'Status changed from Confirmed to Processing')
  assert.equal(moved.actor_type, 'ADMIN')

  // Vendor lines and notes are private unless said otherwise.
  assert.equal(events.buildEvent({ orderId: ORDER, code: 'VENDOR_ASSIGNED', detail: { vendor_name: 'Print House' } }).is_public, false)
  assert.equal(events.buildEvent({ orderId: ORDER, code: 'NOTE', detail: { text: 'x' } }).is_public, false)
  assert.equal(events.buildEvent({ orderId: ORDER, code: 'NOTE', detail: { text: 'x' }, isPublic: true }).is_public, true)
  assert.equal(events.buildEvent({ orderId: ORDER, code: 'PAYMENT_RECEIVED', detail: { provider: 'ESEWA', amount: 150050 } }).summary, 'Payment received: Rs. 1,500.5 (eSewa)')
  // A summary is one line however it was written.
  assert.equal(events.buildEvent({ orderId: ORDER, code: 'NOTE', summary: 'a\u0000b\u0007c' }).summary, 'a b c')

  assert.throws(() => events.buildEvent({ orderId: ORDER, code: 'MADE_UP' }), /Unknown order event code/)
  assert.throws(() => events.buildEvent({ code: 'NOTE' }), /needs the order id/)
  assert.throws(() => events.buildEvent({ orderId: ORDER, code: 'NOTE', actor: { type: 'ROOT' } }), /Unknown order event actor/)
})

test('what a customer is sent: exactly the public keys, "QRCard" for anyone but themselves, only the allowed facts', () => {
  const row = (code, extra = {}) => ({
    id: 'e1', order_id: ORDER, kind: events.CODES[code].kind, status: null, summary: 'ADMIN-ONLY SENTENCE about Print House', actor_type: 'ADMIN', actor_id: ADMIN,
    is_public: true, created_at: new Date('2026-03-01T08:20:00Z'), detail: { code }, ...extra,
  })

  const refund = events.presentPublicEvent(row('REFUND_RECORDED', { detail: { code: 'REFUND_RECORDED', amount: 90000, admin_note: 'sent from my own eSewa 98xxxxxxxx' } }))
  assert.deepEqual(Object.keys(refund), events.PUBLIC_EVENT_KEYS)
  assert.deepEqual(refund.data, { amount: 90000 })
  assert.equal(refund.by, 'QRCARD')
  assert.equal(refund.note, null)

  const paid = events.presentPublicEvent(row('PAYMENT_RECEIVED', { actor_type: 'SYSTEM', actor_id: null, detail: { code: 'PAYMENT_RECEIVED', provider: 'ESEWA', amount: 90000, reference: 'QRC-123', by_hand: true } }))
  assert.deepEqual(paid.data, { provider: 'ESEWA', amount: 90000 })

  const mine = events.presentPublicEvent(row('PROOF_UPLOADED', { actor_type: 'CUSTOMER', detail: { code: 'PROOF_UPLOADED', replaced: true } }))
  assert.equal(mine.by, 'YOU')
  assert.deepEqual(mine.data, { replaced: true })

  const rejected = events.presentPublicEvent(row('PROOF_REJECTED', { detail: { code: 'PROOF_REJECTED', note: 'The amount is cut off' } }))
  assert.equal(rejected.note, 'The amount is cut off')
  assert.deepEqual(rejected.data, {})

  const note = events.presentPublicEvent(row('NOTE', { detail: { code: 'NOTE', text: 'Your cards are at the courier.' } }))
  assert.equal(note.note, 'Your cards are at the courier.')

  // Even a vendor line made public by mistake carries no vendor, and nothing ever carries the
  // admin's id, the admin-only sentence or a provider reference.
  const vendor = events.presentPublicEvent(row('VENDOR_CHANGED', { detail: { code: 'VENDOR_CHANGED', vendor_id: 'v1', vendor_name: 'Print House', previous_vendor_name: 'Old Press' } }))
  assert.deepEqual(vendor.data, {})
  for (const sent of [refund, paid, mine, rejected, note, vendor]) {
    const text = JSON.stringify(sent)
    for (const banned of [ADMIN, 'Print House', 'Old Press', 'ADMIN-ONLY', 'QRC-123', 'eSewa 98', 'actor', 'summary', 'by_hand']) assert.ok(!text.includes(banned), `${banned} reached the customer: ${text}`)
  }

  // An object smuggled into an allowed key is not passed on, and an unknown code reads as a note with nothing in it.
  assert.deepEqual(events.presentPublicEvent(row('REFUND_RECORDED', { detail: { code: 'REFUND_RECORDED', amount: { admin: ADMIN } } })).data, {})
  const odd = events.presentPublicEvent(row('NOTE', { detail: { code: 'SOMETHING_NEW', vendor_name: 'Print House' } }))
  assert.equal(odd.code, 'NOTE')
  assert.equal(odd.note, null)
  assert.equal(events.presentPublicEvent(row('ORDER_PLACED', { detail: { code: 'ORDER_PLACED', reconstructed: true } })).reconstructed, true)
})

test('the backfill rebuilds a minimal, honest timeline from the dates an order already holds', () => {
  // The script opens no connection until it is run.
  const { reconstruct } = require('../../../prisma/backfill-order-events')
  const order = {
    id: ORDER, user_id: 'u1', status: 'PROCESSING', created_at: new Date('2026-03-01T08:00:00Z'), updated_at: new Date('2026-03-05T09:00:00Z'),
    payment_status: 'PAID', payment_method: 'BANK_TRANSFER', paid_at: new Date('2026-03-02T10:00:00Z'), total_amount: 90000,
    payment_proof_url: '/uploads/payment-proofs/x.png', payment_proof_at: new Date('2026-03-01T12:00:00Z'),
    vendor_id: 'v1', vendor: { name: 'Print House' }, courier_name: null, tracking_number: null, refunded_at: null,
  }
  const lines = reconstruct(order)
  assert.deepEqual(lines.map((line) => line.detail.code), ['ORDER_PLACED', 'PROOF_UPLOADED', 'PAYMENT_RECEIVED', 'VENDOR_ASSIGNED', 'STATUS_CHANGED'])
  assert.ok(lines.every((line) => line.detail.reconstructed === true && line.order_id === ORDER))
  // Oldest first, and only the lines whose moment was never stored are marked approximate.
  assert.deepEqual(lines.map((line) => line.created_at.getTime()), [...lines.map((line) => line.created_at.getTime())].sort((a, b) => a - b))
  assert.deepEqual(lines.map((line) => line.detail.time_approximate === true), [false, false, false, true, true])
  assert.equal(lines[4].status, 'PROCESSING')
  assert.equal(lines[3].is_public, false)
  // The steps in between were never recorded and are not invented.
  assert.equal(lines.filter((line) => line.kind === 'STATUS').length, 1)
  // What a customer is sent for a rebuilt line says so, and still names no vendor.
  const shown = lines.filter((line) => line.is_public).map((line, i) => events.presentPublicEvent({ id: `e${i}`, ...line }))
  assert.ok(shown.every((line) => line.reconstructed === true))
  assert.ok(!JSON.stringify(shown).includes('Print House'))

  const plain = reconstruct({ id: ORDER, user_id: 'u1', status: 'PENDING', created_at: new Date('2026-03-01T08:00:00Z'), updated_at: new Date('2026-03-01T08:00:00Z'), payment_status: 'UNPAID' })
  assert.deepEqual(plain.map((line) => line.detail.code), ['ORDER_PLACED'])
  const refunded = reconstruct({ id: ORDER, user_id: 'u1', status: 'CANCELLED', created_at: new Date('2026-03-01T08:00:00Z'), updated_at: new Date('2026-03-03T08:00:00Z'), payment_status: 'PAID', paid_at: new Date('2026-03-01T09:00:00Z'), payment_method: 'ESEWA', total_amount: 5000, refunded_at: new Date('2026-03-04T08:00:00Z'), refund_amount: 5000, refund_note: 'by hand', refunded_by: ADMIN })
  assert.deepEqual(refunded.map((line) => line.detail.code), ['ORDER_PLACED', 'PAYMENT_RECEIVED', 'ORDER_CANCELLED', 'REFUND_RECORDED'])
})
