/* Run with: node --test src/modules/admin/admin.orders.rules.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./admin.orders.rules')
const { createVendorSchema, updateVendorSchema, assignVendorSchema } = require('../vendor/vendor.schema')

// Keys a schema leaves undefined are not part of what is compared.
const clean = (value) => JSON.parse(JSON.stringify(value))

const ID = '3f2a9c1b-0000-4000-8000-000000000001'
const base = (changes = {}) => ({
  id: ID,
  status: 'PENDING',
  payment_method: 'COD',
  payment_status: 'UNPAID',
  payment_proof_url: null,
  print_file_url: null,
  vendor_id: null,
  team_id: null,
  total_amount: 90000,
  coupon_discount: 0,
  credit_used: 0,
  ...changes,
})

/* A small evaluator for the Prisma filters used by the queues, so each queue's `where`
   and its `matches` predicate are proved to be the same rule on the same fixtures. */
function holds(where, row) {
  return Object.entries(where).every(([key, want]) => {
    if (key === 'OR') return want.some((part) => holds(part, row))
    if (key === 'AND') return want.every((part) => holds(part, row))
    const have = row[key] ?? null
    if (want === null || typeof want !== 'object') return have === want
    if ('not' in want) return have !== want.not
    if ('in' in want) return want.in.includes(have)
    if ('gt' in want) return have !== null && have > want.gt
    throw new Error(`filter not understood: ${key}`)
  })
}

const FIXTURES = [
  base(),
  base({ status: 'CONFIRMED' }),
  base({ status: 'CONFIRMED', print_file_url: '/print-files/a.pdf' }),
  base({ status: 'CONFIRMED', print_file_url: '/print-files/a.pdf', vendor_id: 'v1' }),
  base({ status: 'CONFIRMED', team_id: 't1' }),
  base({ status: 'CONFIRMED', team_id: 't1', print_file_url: '/print-files/t.pdf' }),
  base({ status: 'PROCESSING', team_id: 't1', vendor_id: 'v1' }),
  base({ status: 'DELIVERED', team_id: 't1' }),
  base({ status: 'CANCELLED', team_id: 't1' }),
  base({ payment_method: 'BANK_TRANSFER' }),
  base({ payment_method: 'BANK_TRANSFER', payment_proof_url: '/payment-proofs/p.jpg' }),
  base({ payment_method: 'BANK_TRANSFER', payment_proof_url: '/payment-proofs/p.jpg', payment_status: 'PAID' }),
  base({ payment_method: 'BANK_TRANSFER', payment_proof_url: '/payment-proofs/p.jpg', status: 'CANCELLED' }),
  base({ payment_method: 'COD', payment_proof_url: '/payment-proofs/p.jpg' }),
  base({ status: 'CANCELLED', payment_status: 'PAID' }),
  base({ status: 'CANCELLED', payment_status: 'PAID', total_amount: 0, coupon_discount: 80000 }),
  base({ status: 'CANCELLED', payment_status: 'PAID', total_amount: null }),
  base({ status: 'CANCELLED' }),
  base({ status: 'COMPLETED', payment_status: 'PAID' }),
  base({ status: 'CANCELLED', payment_status: 'PAID', refunded_at: new Date('2026-03-05T00:00:00Z'), refund_amount: 90000 }),
]

test('each queue: the database filter and the predicate agree on every fixture', () => {
  for (const id of rules.QUEUE_IDS) {
    for (const [index, row] of FIXTURES.entries()) {
      assert.equal(holds(rules.QUEUES[id].where, row), rules.QUEUES[id].matches(row), `${id} on fixture ${index}`)
    }
  }
})

test('each queue holds exactly the orders it should', () => {
  const inQueue = (id) => FIXTURES.map((row, index) => (rules.QUEUES[id].matches(row) ? index : null)).filter((n) => n !== null)
  assert.deepEqual(inQueue('to_confirm'), [0, 9, 10, 11, 13])
  // A bank transfer, unpaid, with a proof, not cancelled. A proof on a COD order is not one.
  assert.deepEqual(inQueue('proofs'), [10])
  // Cancelled and paid; not the one its discounts paid for in full (nothing was collected).
  assert.deepEqual(inQueue('refunds'), [14, 16])
  // Confirmed with no vendor: an ordinary order, or a team order once it has artwork.
  assert.deepEqual(inQueue('ready_for_vendor'), [1, 2, 5])
  // Team orders with no file that are still open.
  assert.deepEqual(inQueue('team_artwork'), [4, 6])
  // Once a refund is recorded the order leaves Refunds Needed (fixture 19 is not in it above).
  assert.deepEqual(inQueue('refunded'), [19])
  assert.equal(rules.QUEUES.refunded.action, false)
  // Cash still owed: accepted cash-on-delivery orders, never pending, cancelled or paid ones.
  // The Payments page lists this queue under the count the money summary gives for it.
  assert.deepEqual(inQueue('cod_to_collect'), [1, 2, 3, 4, 5, 6, 7])
  assert.equal(rules.QUEUES.cod_to_collect.action, false)
})

test('search text: trimmed, at most 100 characters, and no control characters', () => {
  assert.equal(rules.listQuerySchema.parse({ q: '  ram  ' }).q, 'ram')
  assert.equal(rules.listQuerySchema.parse({ q: '   ' }).q, undefined)
  // A NUL byte reaches Postgres as an invalid text value: refused here, never a 500.
  assert.equal(rules.listQuerySchema.safeParse({ q: 'a\u0000b' }).success, false)
  assert.equal(rules.filterSchema.safeParse({ q: 'line\nbreak' }).success, false)
  assert.equal(rules.listQuerySchema.safeParse({ q: 'x'.repeat(101) }).success, false)
  assert.equal(rules.listQuerySchema.safeParse({ q: ['a', 'b'] }).success, false)
})

test('filters: accepted values are normalised, anything else is refused', () => {
  const ok = rules.listQuerySchema.parse({ status: 'pending', payment_status: 'paid', payment_method: 'bank_transfer', queue: 'PROOFS', q: '  ram  ', page: '3' })
  assert.deepEqual(clean(ok), { status: 'PENDING', payment_status: 'PAID', payment_method: 'BANK_TRANSFER', queue: 'proofs', q: 'ram', page: 3, limit: 20 })
  assert.deepEqual(clean(rules.listQuerySchema.parse({ status: '', q: '', queue: '' })), { page: 1, limit: 20 })
  for (const bad of [{ status: 'SHIPPED' }, { queue: 'everything' }, { page: '0' }, { page: 'x' }, { limit: '51' }, { limit: '5000' }, { payment_method: 'CARD' }, { vendor_id: 'abc' }, { q: 'x'.repeat(101) }, { status: { not: 'PENDING' } }]) {
    assert.equal(rules.listQuerySchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
})

test('ordersWhere: every filter is ANDed, and no filter means every order', () => {
  assert.deepEqual(rules.ordersWhere({}), {})
  const where = rules.ordersWhere({ status: 'CONFIRMED', payment_method: 'COD', queue: 'ready_for_vendor' })
  assert.deepEqual(where.AND, [{ status: 'CONFIRMED' }, { payment_method: 'COD' }, rules.QUEUES.ready_for_vendor.where])
})

test('search: an order id prefix becomes a range of ids; other text does not', () => {
  assert.deepEqual(rules.idRange('#3F2A9C1B'), { gte: '3f2a9c1b-0000-0000-0000-000000000000', lte: '3f2a9c1b-ffff-ffff-ffff-ffffffffffff' })
  assert.deepEqual(rules.idRange(ID), { gte: ID, lte: ID })
  assert.deepEqual(rules.idRange('3f2a-9c'), { gte: '3f2a9c00-0000-0000-0000-000000000000', lte: '3f2a9cff-ffff-ffff-ffff-ffffffffffff' })
  for (const text of ['ram', 'abc', '', 'aarav@example.com', '9800000000x', 'g'.repeat(8), 'a'.repeat(33)]) assert.equal(rules.idRange(text), null, text)

  const [{ OR }] = rules.ordersWhere({ q: 'abcd' }).AND
  assert.ok(OR.some((part) => part.id), 'hex text also searches ids')
  assert.ok(OR.some((part) => part.user?.is?.email))
  const [{ OR: plain }] = rules.ordersWhere({ q: 'Sita' }).AND
  assert.ok(!plain.some((part) => part.id))
})

test('sending to a vendor: who, and when', () => {
  const active = { id: 'v1', is_active: true }
  const other = { id: 'v2', is_active: true }
  assert.deepEqual(rules.vendorMove(base({ status: 'CONFIRMED' }), active), { ok: true, action: 'assign' })
  assert.deepEqual(rules.vendorMove(base({ status: 'PROCESSING' }), active), { ok: true, action: 'assign' })
  assert.deepEqual(rules.vendorMove(base({ status: 'CONFIRMED', vendor_id: 'v1' }), other), { ok: true, action: 'reassign' })
  assert.deepEqual(rules.vendorMove(base({ status: 'PROCESSING', vendor_id: 'v1' }), other), { ok: true, action: 'reassign' })
  assert.deepEqual(rules.vendorMove(base({ status: 'PROCESSING', vendor_id: 'v1' }), active), { ok: true, action: 'resend' })

  // Not before it is confirmed, and never once it is delivered, completed or cancelled.
  for (const status of ['PENDING', 'DELIVERED', 'COMPLETED', 'CANCELLED']) {
    for (const vendorId of [null, 'v1']) {
      const result = rules.vendorMove(base({ status, vendor_id: vendorId }), other)
      assert.equal(result.ok, false, `${status} ${vendorId}`)
      assert.equal(result.status, 422)
    }
  }
  // A blocked or unknown vendor is never given an order.
  assert.equal(rules.vendorMove(base({ status: 'CONFIRMED' }), { id: 'v3', is_active: false }).status, 404)
  assert.equal(rules.vendorMove(base({ status: 'CONFIRMED' }), null).status, 404)
  // A team order has nothing to send until its artwork is uploaded.
  assert.equal(rules.vendorMove(base({ status: 'CONFIRMED', team_id: 't1' }), active).status, 422)
  assert.deepEqual(rules.vendorMove(base({ status: 'CONFIRMED', team_id: 't1', print_file_url: '/print-files/t.pdf' }), active), { ok: true, action: 'assign' })
})

test('team artwork: only team orders, only while the order is open', () => {
  assert.equal(rules.artworkProblem(base({ team_id: 't1' })), null)
  assert.equal(rules.artworkProblem(base({ team_id: 't1', status: 'PROCESSING', print_file_url: '/print-files/x.pdf' })), null)
  assert.equal(rules.artworkProblem(base()).status, 422)
  for (const status of ['DELIVERED', 'COMPLETED', 'CANCELLED']) assert.equal(rules.artworkProblem(base({ team_id: 't1', status })).status, 422, status)
})

test('money figures: sums are read as paisa and an empty sum is 0', () => {
  const figures = rules.moneyFigures({
    paid: { _sum: { total_amount: 250000 }, _count: { _all: 3 } },
    paidRecent: { _sum: { total_amount: 90000 }, _count: { _all: 1 } },
    sandbox: { _sum: { total_amount: null }, _count: { _all: 0 } },
    cod: { _sum: { total_amount: 180000 }, _count: { _all: 2 } },
    codUnpriced: 1,
    discounts: { _sum: { coupon_discount: 8000, credit_used: 5000 }, _count: { _all: 9 } },
    refunded: { _sum: { refund_amount: 45000 }, _count: { _all: 1 } },
  })
  assert.deepEqual(figures, {
    paid_revenue: { amount: 250000, orders: 3 },
    paid_revenue_30_days: { amount: 90000, orders: 1 },
    sandbox_paid: { amount: 0, orders: 0 },
    cod_to_collect: { amount: 180000, orders: 2, orders_without_price: 1 },
    discounts_given: { amount: 8000 },
    credit_redeemed: { amount: 5000 },
    refunded: { amount: 45000, orders: 1 },
  })
  const empty = rules.moneyFigures({})
  assert.equal(empty.paid_revenue.amount, 0)
  assert.equal(empty.cod_to_collect.orders, 0)
  assert.deepEqual(empty.refunded, { amount: 0, orders: 0 })
})

test('CSV cells: formulas are made plain text, and quotes, commas and line breaks are quoted', () => {
  assert.equal(rules.csvCell('Sita Sharma'), 'Sita Sharma')
  assert.equal(rules.csvCell('सीता शर्मा'), 'सीता शर्मा')
  assert.equal(rules.csvCell('=HYPERLINK("http://evil","x")'), `"'=HYPERLINK(""http://evil"",""x"")"`)
  assert.equal(rules.csvCell('+977 9800000000'), `'+977 9800000000`)
  assert.equal(rules.csvCell('-1+1'), `'-1+1`)
  assert.equal(rules.csvCell('@SUM(A1)'), `'@SUM(A1)`)
  assert.equal(rules.csvCell('\tcmd'), `'\tcmd`)
  assert.equal(rules.csvCell('\rcmd'), `"'\rcmd"`)
  assert.equal(rules.csvCell('Acme, Ltd'), '"Acme, Ltd"')
  assert.equal(rules.csvCell('say "hi"'), '"say ""hi"""')
  assert.equal(rules.csvCell('two\nlines'), '"two\nlines"')
  assert.equal(rules.csvCell(null), '')
  assert.equal(rules.csvCell(undefined), '')
  assert.equal(rules.csvCell(0), '0')
  assert.equal(rules.csvLine(['a', '=b', 'c,d']), `a,'=b,"c,d"`)
})

test('amounts are rupees with two decimals; a missing figure is blank', () => {
  assert.equal(rules.rupees(120000), '1200.00')
  assert.equal(rules.rupees(5), '0.05')
  assert.equal(rules.rupees(0), '0.00')
  assert.equal(rules.rupees(149950), '1499.50')
  assert.equal(rules.rupees(null), '')
  assert.equal(rules.rupees(undefined), '')
  assert.equal(rules.rupees(12.5), '')
})

test('dates are written in Nepal time (UTC+5:45)', () => {
  assert.equal(rules.nepalTime('2026-03-01T08:20:00.000Z'), '2026-03-01 14:05')
  // Late evening UTC is already the next day in Nepal.
  assert.equal(rules.nepalTime(new Date('2026-12-31T18:30:00.000Z')), '2027-01-01 00:15')
  assert.equal(rules.nepalTime(null), '')
  assert.equal(rules.nepalTime('not a date'), '')
})

const paperOrder = (changes = {}) => ({
  id: ID,
  created_at: new Date('2026-03-01T08:20:00.000Z'),
  quantity: 100,
  status: 'CONFIRMED',
  design_config: { product_type: 'PAPER_PACK', paper_type: 'Standard' },
  delivery_zone: 'INSIDE_RING_ROAD',
  total_amount: 90000,
  coupon_code: null,
  coupon_discount: 0,
  credit_used: 0,
  payment_method: 'COD',
  payment_status: 'UNPAID',
  paid_at: null,
  buyer_company: null,
  buyer_pan: null,
  user: { email: 'buyer@example.com' },
  vendor: null,
  payments: [],
  ...changes,
})

test('order amounts: the columns add up to the stored total, or are left blank', () => {
  // 100 paper cards at Rs. 8 + Rs. 100 delivery.
  assert.deepEqual(rules.orderAmounts(paperOrder()), { subtotal: 80000, coupon: 0, credit: 0, delivery: 10000, total: 90000 })

  const discounted = rules.orderAmounts(paperOrder({ coupon_code: 'DASHAIN', coupon_discount: 8000, credit_used: 5000, total_amount: 77000 }))
  assert.deepEqual(discounted, { subtotal: 80000, coupon: 8000, credit: 5000, delivery: 10000, total: 77000 })
  assert.equal(discounted.subtotal - discounted.coupon - discounted.credit + discounted.delivery, discounted.total)

  // From before prices were stored: nothing is guessed.
  assert.deepEqual(rules.orderAmounts(paperOrder({ total_amount: null })), { subtotal: null, coupon: 0, credit: 0, delivery: null, total: null })
  assert.deepEqual(rules.orderAmounts(paperOrder({ total_amount: 0 })), { subtotal: null, coupon: 0, credit: 0, delivery: null, total: null })

  // Charged under price rules that have since changed: the total stands, the split is blank.
  assert.deepEqual(rules.orderAmounts(paperOrder({ total_amount: 85000 })), { subtotal: null, coupon: 0, credit: 0, delivery: null, total: 85000 })

  // A product that is no longer sold cannot be priced, and must not throw.
  assert.deepEqual(rules.orderAmounts(paperOrder({ design_config: { product_type: 'GOLD_LEAF' }, total_amount: 500000 })), { subtotal: null, coupon: 0, credit: 0, delivery: null, total: 500000 })

  // Free delivery, and discounts that cover every card: a real total of 0.
  const free = rules.orderAmounts(paperOrder({ design_config: { product_type: 'NFC_PVC' }, quantity: 5, coupon_discount: 749500, total_amount: 0 }))
  assert.deepEqual(free, { subtotal: 749500, coupon: 749500, credit: 0, delivery: 0, total: 0 })
})

test('a CSV row has one cell for each column, in order', () => {
  const describe = { name: 'सीता शर्मा', product: 'Printed Paper Visiting Cards - Standard Paper' }
  const unpaid = rules.csvRow(paperOrder(), describe)
  assert.equal(unpaid.length, rules.CSV_COLUMNS.length)
  const cell = (row, column) => row[rules.CSV_COLUMNS.indexOf(column)]
  assert.equal(cell(unpaid, 'Order ID'), ID)
  assert.equal(cell(unpaid, 'Date (Nepal Time)'), '2026-03-01 14:05')
  assert.equal(cell(unpaid, 'Customer Name'), 'सीता शर्मा')
  assert.equal(cell(unpaid, 'Quantity'), 100)
  assert.equal(cell(unpaid, 'Subtotal'), '800.00')
  assert.equal(cell(unpaid, 'Coupon Discount'), '0.00')
  assert.equal(cell(unpaid, 'Delivery Fee'), '100.00')
  assert.equal(cell(unpaid, 'Total'), '900.00')
  assert.equal(cell(unpaid, 'Payment Method'), 'Cash on Delivery')
  assert.equal(cell(unpaid, 'Payment Status'), 'Unpaid')
  assert.equal(cell(unpaid, 'Paid At (Nepal Time)'), '')
  assert.equal(cell(unpaid, 'Provider'), '')
  assert.equal(cell(unpaid, 'Order Status'), 'Confirmed')
  assert.equal(cell(unpaid, 'Vendor'), '')

  const paid = rules.csvRow(paperOrder({
    payment_method: 'ESEWA', payment_status: 'PAID', paid_at: '2026-03-02T00:00:00.000Z', status: 'PROCESSING',
    buyer_company: '=cmd|calc', buyer_pan: '601234567', vendor: { name: 'Everest Press' },
    payments: [
      { status: 'FAILED', provider: 'KHALTI', provider_ref: 'nope', reference: 'r1', test_mode: false },
      { status: 'PAID', provider: 'ESEWA', provider_ref: '000ABC', reference: 'r2', test_mode: true },
    ],
  }), describe)
  assert.equal(cell(paid, 'Payment Method'), 'eSewa')
  assert.equal(cell(paid, 'Payment Status'), 'Paid')
  assert.equal(cell(paid, 'Paid At (Nepal Time)'), '2026-03-02 05:45')
  assert.equal(cell(paid, 'Provider'), 'eSewa')
  assert.equal(cell(paid, 'Provider Reference'), '000ABC')
  assert.equal(cell(paid, 'Vendor'), 'Everest Press')
  assert.equal(cell(paid, 'Sandbox Payment'), 'Yes')
  // The hostile company name is neutralised when the row is written out.
  assert.ok(rules.csvLine(paid).includes(`,'=cmd|calc,`))

  // Refund columns are blank until a refund is recorded.
  for (const column of ['Refunded At (Nepal Time)', 'Refund Amount', 'Refund Note']) assert.equal(cell(paid, column), '', column)
  const refunded = rules.csvRow(paperOrder({ status: 'CANCELLED', payment_status: 'PAID', refunded_at: '2026-03-03T00:00:00.000Z', refund_amount: 85050, refund_note: '=eSewa refund, ref 000ABC' }), describe)
  assert.equal(cell(refunded, 'Refunded At (Nepal Time)'), '2026-03-03 05:45')
  assert.equal(cell(refunded, 'Refund Amount'), '850.50')
  assert.ok(rules.csvLine(refunded).endsWith(`,"'=eSewa refund, ref 000ABC"`))
  assert.deepEqual(rules.CSV_COLUMNS.slice(-4), ['Sandbox Payment', 'Refunded At (Nepal Time)', 'Refund Amount', 'Refund Note'])

  const blank = rules.csvRow(paperOrder({ total_amount: null }), describe)
  for (const column of ['Subtotal', 'Delivery Fee', 'Total']) assert.equal(cell(blank, column), '', column)
})

test('vendor details: validated, trimmed, and blank optional fields are cleared', () => {
  const made = createVendorSchema.parse({ name: '  Everest Press ', email: ' Print@Everest.NP ', phone: ' 9800000000 ', address: '', notes: undefined })
  assert.deepEqual(clean(made), { name: 'Everest Press', email: 'print@everest.np', phone: '9800000000', address: null })
  for (const bad of [{ name: '', email: 'a@b.np' }, { name: 'A', email: 'nope' }, { name: 'A', email: 'a@b.np', phone: 'call me' }, { name: 'A', email: 'a@b.np', notes: 'x'.repeat(501) }, { email: 'a@b.np' }]) {
    assert.equal(createVendorSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }

  assert.deepEqual(clean(updateVendorSchema.parse({ is_active: true })), { is_active: true })
  assert.deepEqual(clean(updateVendorSchema.parse({ phone: '', notes: '  call first ' })), { phone: null, notes: 'call first' })
  // Unknown keys are dropped, so a body with nothing real in it is refused rather than "saved".
  for (const bad of [{}, { id: 'x' }, { is_active: 'yes' }, { name: '   ' }, { email: 'bad' }]) {
    assert.equal(updateVendorSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }

  assert.equal(assignVendorSchema.parse({ vendor_id: ID }).notify_previous_vendor, false)
  assert.equal(assignVendorSchema.safeParse({ vendor_id: ID, notify_previous_vendor: 'yes' }).success, false)
  assert.equal(assignVendorSchema.safeParse({ vendor_id: 'abc' }).success, false)
})

test('refund: the body is an amount in paisa and a one-line note', () => {
  assert.deepEqual(rules.refundSchema.parse({ amount: 90000, note: '  eSewa refund, ref 000ABC ' }), { amount: 90000, note: 'eSewa refund, ref 000ABC' })
  for (const bad of [
    {}, { amount: 90000 }, { note: 'eSewa refund' }, { amount: 0, note: 'eSewa refund' }, { amount: -5, note: 'eSewa refund' },
    { amount: 900.5, note: 'eSewa refund' }, { amount: '90000', note: 'eSewa refund' }, { amount: 90000, note: 'abc' },
    { amount: 90000, note: '    a    ' }, { amount: 90000, note: 'x'.repeat(201) }, { amount: 90000, note: 'two\nlines here' },
    { amount: 3_000_000_000, note: 'eSewa refund' },
  ]) assert.equal(rules.refundSchema.safeParse(bad).success, false, JSON.stringify(bad))
})

test('refund: only a cancelled, paid order with a recorded amount, once, and never more than was paid', () => {
  const paidCancelled = base({ status: 'CANCELLED', payment_status: 'PAID', total_amount: 90000 })
  assert.equal(rules.refundProblem(paidCancelled, 90000), null)
  assert.equal(rules.refundProblem(paidCancelled, 1), null)
  assert.equal(rules.refundProblem(paidCancelled, 90001).status, 400)
  assert.equal(rules.refundProblem({ ...paidCancelled, refunded_at: new Date() }, 90000).status, 409)
  for (const status of ['PENDING', 'CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED']) {
    assert.equal(rules.refundProblem({ ...paidCancelled, status }, 90000).status, 409, status)
  }
  assert.equal(rules.refundProblem({ ...paidCancelled, payment_status: 'UNPAID' }, 90000).status, 409)
  // Covered in full by discounts, or from before prices were stored: nothing to refund against.
  assert.equal(rules.refundProblem({ ...paidCancelled, total_amount: 0 }, 1).status, 409)
  assert.equal(rules.refundProblem({ ...paidCancelled, total_amount: null }, 1).status, 409)

  // The guarded update repeats every condition, so a race cannot record it twice.
  assert.deepEqual(rules.refundGate(ID, 500), { id: ID, status: 'CANCELLED', payment_status: 'PAID', refunded_at: null, total_amount: { gte: 500, gt: 0 } })
  // The evaluator from the queue test proves the gate and the rule agree.
  for (const [order, amount] of [[paidCancelled, 90000], [paidCancelled, 90001], [{ ...paidCancelled, refunded_at: new Date() }, 5], [{ ...paidCancelled, status: 'PENDING' }, 5], [{ ...paidCancelled, payment_status: 'UNPAID' }, 5], [{ ...paidCancelled, total_amount: null }, 5]]) {
    const { id: _id, total_amount: total, ...where } = rules.refundGate(ID, amount)
    const passes = holds(where, order) && Number.isInteger(order.total_amount) && order.total_amount >= total.gte && order.total_amount > 0
    assert.equal(passes, rules.refundProblem(order, amount) === null)
  }
})

test('rejectProof: validates note and only allows rejecting unpaid, non-cancelled orders with a proof', () => {
  assert.deepEqual(rules.rejectProofSchema.parse({ note: '  Receipt is blurry, please re-upload ' }), { note: 'Receipt is blurry, please re-upload' })
  for (const bad of [{}, { note: 'abc' }, { note: '   ' }, { note: 'two\nlines' }, { note: 'x'.repeat(201) }]) {
    assert.equal(rules.rejectProofSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }

  const withProof = base({ payment_method: 'BANK_TRANSFER', payment_proof_url: '/payment-proofs/p.jpg' })
  assert.equal(rules.rejectProofProblem(withProof), null)
  assert.equal(rules.rejectProofProblem(base({ payment_method: 'BANK_TRANSFER' })).status, 409)
  assert.equal(rules.rejectProofProblem({ ...withProof, payment_status: 'PAID' }).status, 409)
  assert.equal(rules.rejectProofProblem({ ...withProof, status: 'CANCELLED' }).status, 409)
})

