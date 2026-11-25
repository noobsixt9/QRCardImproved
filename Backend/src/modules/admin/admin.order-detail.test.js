/* Run with: node --test src/modules/admin/admin.order-detail.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const { presentOrderDetail, recordedMoments } = require('./admin.order-detail')
const { withoutPreviews } = require('./admin.orders')
const { quoteForOrder } = require('../orders/order.pricing')

const ID = '3f2a9c1b-0000-4000-8000-000000000001'
const USER_ID = '3f2a9c1b-0000-4000-8000-000000000002'
const ADMIN_ID = '3f2a9c1b-0000-4000-8000-000000000003'
const TEAM_ID = '3f2a9c1b-0000-4000-8000-000000000004'
const PLACED = new Date('2026-03-01T08:00:00Z')
const PAID = new Date('2026-03-02T09:30:00Z')

const row = (changes = {}) => ({
  id: ID,
  user_id: USER_ID,
  vendor_id: null,
  vendor: null,
  design_config: { product_type: 'PAPER_PACK', paper_type: 'Matte', template: 'minimal' },
  qr_type: 'ONLINE',
  quantity: 100,
  status: 'PENDING',
  notes: 'Product: Paper. Name: Sita Rai. Address: Baneshwor 10, Kathmandu. Phone: 9800000001. Notes: Ring twice',
  profile_snapshot: { full_name: 'Sita Rai', phone: '9800000001' },
  print_file_url: null,
  total_amount: null,
  payment_method: 'COD',
  payment_status: 'UNPAID',
  paid_at: null,
  payment_proof_url: null,
  payment_proof_at: null,
  delivery_zone: 'INSIDE_RING_ROAD',
  delivery_city: null,
  delivery_landmark: 'Near the bridge',
  courier_name: null,
  tracking_number: null,
  buyer_company: null,
  buyer_pan: null,
  coupon_code: null,
  coupon_discount: 0,
  credit_used: 0,
  team_id: null,
  team_members: null,
  reorder_of: null,
  refunded_at: null,
  refunded_by: null,
  refund_amount: null,
  refund_note: null,
  created_at: PLACED,
  updated_at: PLACED,
  user: {
    id: USER_ID,
    username: 'sita',
    email: 'sita@example.com',
    // What getOrderById loads of the profile. None of it but the name may leave the server.
    profile: { full_name: 'Sita Rai', phone: '9811111111', date_of_birth: new Date('1990-01-01'), gender: 'FEMALE', private_notes: 'x' },
  },
  payments: [],
  ...changes,
})

/** Every key anywhere in a value, so a field cannot hide inside a nested object. */
function allKeys(value, found = new Set()) {
  if (Array.isArray(value)) value.forEach((item) => allKeys(item, found))
  else if (value && typeof value === 'object' && !(value instanceof Date)) {
    for (const [key, inner] of Object.entries(value)) { found.add(key); allKeys(inner, found) }
  }
  return found
}

test('the answer has every part the order panel reads', () => {
  const detail = presentOrderDetail(row())
  for (const key of [
    'id', 'status', 'quantity', 'qr_type', 'notes', 'created_at', 'updated_at', 'design_config',
    'payment_method', 'payment_status', 'paid_at', 'total_amount', 'payment_proof_at',
    'delivery_zone', 'delivery_city', 'delivery_landmark', 'courier_name', 'tracking_number',
    'buyer_company', 'buyer_pan', 'coupon_code', 'coupon_discount', 'credit_used', 'reorder_of',
    'refunded_at', 'refund_amount', 'refund_note', 'refunded_by_name', 'team_members',
    'has_print_file', 'has_payment_proof', 'is_team_order', 'payment', 'vendor',
    'user', 'customer', 'delivery', 'product', 'price', 'payments', 'refund', 'team', 'recorded', 'allowed_statuses',
  ]) assert.ok(key in detail, `missing ${key}`)
  // `phone` is the number the account signs in with (null for none): for a customer with no email it is the only contact.
  assert.deepEqual(detail.customer, { id: USER_ID, username: 'sita', email: 'sita@example.com', phone: null, full_name: 'Sita Rai' })
  assert.deepEqual(detail.user, { id: USER_ID, username: 'sita', email: 'sita@example.com', phone: null })
  assert.deepEqual(detail.delivery, { name: 'Sita Rai', phone: '9800000001', address: 'Baneshwor 10, Kathmandu', customer_notes: 'Ring twice' })
  assert.equal(detail.product, 'Printed Paper Visiting Cards - Matte Paper')
  assert.equal(detail.team, null)
  assert.equal(detail.refund, null)
  assert.equal(detail.payment, null)
  assert.deepEqual(detail.payments, [])
})

test('nothing private leaves the server', () => {
  const detail = presentOrderDetail(row({
    print_file_url: 'private/print-files/u/abc.pdf',
    payment_proof_url: 'private/payment-proofs/u/abc.jpg',
    payment_proof_at: PAID,
    payment_method: 'ESEWA',
    refunded_by: ADMIN_ID,
    design_config: { product_type: 'PAPER_PACK', custom: true, design: { huge: 'x'.repeat(1000) }, preview_front: 'data:image/png;base64,AAA', preview_back: 'data:image/png;base64,BBB' },
    payments: [{
      reference: 'QR-1', provider: 'ESEWA', status: 'PAID', amount: 90000, provider_ref: '000ABC', test_mode: true,
      provider_response: { source: 'esewa_status', token: 'secret', duplicate: false }, paid_at: PAID, created_at: PAID,
    }],
  }), { refundedByName: 'admin' })
  const keys = allKeys(detail)
  for (const banned of [
    'password', 'password_hash', 'token', 'refresh_token', 'provider_response', 'print_file_url', 'payment_proof_url',
    'refunded_by', 'profile', 'profile_snapshot', 'date_of_birth', 'gender', 'design', 'private_notes', 'google_id',
  ]) assert.ok(!keys.has(banned), `${banned} must not be returned`)
  const text = JSON.stringify(detail)
  assert.ok(!text.includes('secret'))
  assert.ok(!text.includes('private/'))
  assert.ok(!text.includes('9811111111'), 'the profile phone is not the delivery phone')
  // The previews are what the panel draws; the editable design is only flagged.
  assert.equal(detail.design_config.preview_front, 'data:image/png;base64,AAA')
  assert.equal(detail.design_config.preview_back, 'data:image/png;base64,BBB')
  assert.equal(detail.design_config.has_design, true)
  assert.equal(detail.has_print_file, true)
  assert.equal(detail.has_payment_proof, true)
})

test('payment attempts are listed newest first as loaded, with the duplicate flag and no raw answer', () => {
  const later = new Date('2026-03-02T10:00:00Z')
  const detail = presentOrderDetail(row({
    payment_method: 'KHALTI', payment_status: 'PAID', paid_at: PAID, total_amount: 90000,
    payments: [
      { reference: 'QR-2', provider: 'KHALTI', status: 'FAILED', amount: 90000, provider_ref: 'p2', test_mode: false, provider_response: { duplicate: true }, paid_at: null, created_at: later },
      { reference: 'QR-1', provider: 'KHALTI', status: 'PAID', amount: 90000, provider_ref: 'p1', test_mode: false, provider_response: null, paid_at: PAID, created_at: PAID },
    ],
  }))
  assert.deepEqual(detail.payments, [
    { reference: 'QR-2', provider: 'KHALTI', status: 'FAILED', amount: 90000, provider_ref: 'p2', test_mode: false, paid_at: null, created_at: later, duplicate: true },
    { reference: 'QR-1', provider: 'KHALTI', status: 'PAID', amount: 90000, provider_ref: 'p1', test_mode: false, paid_at: PAID, created_at: PAID, duplicate: false },
  ])
  assert.equal(detail.payment.reference, 'QR-1', 'the summary is still the paid attempt')
  assert.equal(detail.payment.duplicate, true)
})

test('the price breakdown is the receipt\'s own, and blank when no price was stored', () => {
  const blank = presentOrderDetail(row())
  assert.deepEqual(blank.price, { subtotal: null, coupon_discount: 0, credit_used: 0, delivery: null, total: null })

  const priced = row({ coupon_code: 'DASHAIN', coupon_discount: 5000, credit_used: 2000 })
  const quote = quoteForOrder(priced)
  const detail = presentOrderDetail({ ...priced, total_amount: quote.total })
  assert.deepEqual(detail.price, { subtotal: quote.subtotal, coupon_discount: 5000, credit_used: 2000, delivery: quote.delivery, total: quote.total })
  assert.equal(detail.price.subtotal - 5000 - 2000 + detail.price.delivery, detail.price.total)

  // A stored total today's prices do not add up to: the total is shown, the split is not guessed.
  const odd = presentOrderDetail({ ...priced, total_amount: quote.total + 1 })
  assert.deepEqual(odd.price, { subtotal: null, coupon_discount: 5000, credit_used: 2000, delivery: null, total: quote.total + 1 })

  // An order its discounts paid for in full really cost 0.
  const free = row({ coupon_code: 'FREE', coupon_discount: quoteForOrder(row()).subtotal })
  const freeQuote = quoteForOrder(free)
  assert.equal(presentOrderDetail({ ...free, total_amount: freeQuote.total, payment_status: 'PAID' }).price.total, freeQuote.total)
})

test('a refund is given with its note and who recorded it', () => {
  const at = new Date('2026-03-05T04:00:00Z')
  const detail = presentOrderDetail(row({
    status: 'CANCELLED', payment_status: 'PAID', paid_at: PAID, total_amount: 90000,
    refunded_at: at, refunded_by: ADMIN_ID, refund_amount: 90000, refund_note: 'eSewa refund, ref 000ABC',
  }), { refundedByName: 'admin' })
  assert.deepEqual(detail.refund, { refunded_at: at, amount: 90000, note: 'eSewa refund, ref 000ABC', by_name: 'admin' })
  assert.equal(detail.refund_note, 'eSewa refund, ref 000ABC')
  assert.equal(detail.refunded_by_name, 'admin')
  // The admin's account was deleted since: the refund stays, the name is gone.
  assert.equal(presentOrderDetail(row({ refunded_at: at, refunded_by: ADMIN_ID, refund_amount: 1 })).refund.by_name, null)
})

test('a team order is summarised: members, cards and whether artwork is attached', () => {
  const members = [
    { member_id: 'm1', name: 'A', job_title: 'CEO', card_slug: 'a', quantity: 100 },
    { member_id: 'm2', name: 'B', job_title: '', card_slug: 'b', quantity: 50 },
  ]
  const waiting = presentOrderDetail(row({ team_id: TEAM_ID, team_members: members, quantity: 150 }), { teamName: 'Himal Traders' })
  assert.deepEqual(waiting.team, { id: TEAM_ID, name: 'Himal Traders', member_count: 2, card_count: 150, has_artwork: false })
  assert.equal(waiting.is_team_order, true)
  assert.equal(waiting.team_members.length, 2)
  const ready = presentOrderDetail(row({ team_id: TEAM_ID, team_members: members, print_file_url: 'private/x.pdf' }))
  assert.equal(ready.team.has_artwork, true)
  assert.equal(ready.team.name, null)
  assert.deepEqual(presentOrderDetail(row({ team_id: TEAM_ID, team_members: null })).team.member_count, 0)
})

test('only moments that were recorded are listed: there is no status history', () => {
  assert.deepEqual(recordedMoments(row()), [{ event: 'PLACED', at: PLACED }])
  const refunded = new Date('2026-03-05T04:00:00Z')
  assert.deepEqual(
    recordedMoments(row({ status: 'CANCELLED', payment_status: 'PAID', paid_at: PAID, payment_proof_url: 'p', payment_proof_at: PLACED, refunded_at: refunded })).map((moment) => moment.event),
    ['PLACED', 'PROOF_UPLOADED', 'PAID', 'REFUNDED'],
  )
  // A paid date left on an order that is unpaid again, or a slip that was rejected, is not a moment.
  assert.deepEqual(recordedMoments(row({ paid_at: PAID, payment_proof_at: PAID })).map((moment) => moment.event), ['PLACED'])
  // A status the order went through leaves nothing behind, so nothing is made up for it.
  assert.deepEqual(recordedMoments(row({ status: 'DELIVERED' })).map((moment) => moment.event), ['PLACED'])
})

test('the next statuses offered are exactly the ones the server accepts', () => {
  const next = (status) => presentOrderDetail(row({ status })).allowed_statuses
  assert.deepEqual(next('PENDING'), ['CONFIRMED', 'CANCELLED'])
  assert.deepEqual(next('CONFIRMED'), ['PROCESSING', 'CANCELLED'])
  assert.deepEqual(next('PROCESSING'), ['DELIVERED'])
  assert.deepEqual(next('DELIVERED'), ['COMPLETED'])
  assert.deepEqual(next('COMPLETED'), [])
  assert.deepEqual(next('CANCELLED'), [])
})

test('delivery details fall back honestly when the notes follow no known shape', () => {
  const detail = presentOrderDetail(row({ notes: 'call me first' }))
  assert.equal(detail.delivery.phone, null)
  assert.equal(detail.delivery.address, null)
  assert.equal(detail.delivery.customer_notes, 'call me first')
  assert.equal(detail.delivery.name, 'Sita Rai', 'the name on the order snapshot, as the receipt prints it')
  const none = presentOrderDetail(row({ notes: null, profile_snapshot: null, user: { id: USER_ID, username: 'sita', email: 's@example.com', profile: null } }))
  assert.deepEqual(none.delivery, { name: 'sita', phone: null, address: null, customer_notes: null })
  assert.equal(none.customer.full_name, null)
  // The older checkout wording, and a "None" note.
  const older = presentOrderDetail(row({ notes: 'Name: Hari. Paper: Matte. Address: Pokhara 6. Phone: 9841000000. Notes: None' }))
  assert.deepEqual(older.delivery, { name: 'Hari', phone: '9841000000', address: 'Pokhara 6', customer_notes: null })
})

test('the list leaves the preview images out and says whether there are any', () => {
  const plain = { id: ID, design_config: { template: 'minimal' } }
  assert.equal(withoutPreviews(plain), plain)
  assert.deepEqual(
    withoutPreviews({ id: ID, design_config: { custom: true, preview_front: 'data:a', preview_back: 'data:b', paper_type: 'Matte' } }),
    { id: ID, design_config: { custom: true, paper_type: 'Matte', has_preview: true } },
  )
  assert.deepEqual(withoutPreviews({ id: ID, design_config: null }), { id: ID, design_config: null })
})
