/*
 * Run with: node --test src/modules/orders/order.receipt.test.js
 * What the payment receipt says about discounts. No database is touched.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { buildReceipt, receiptPdf } = require('./order.receipt')
const { priceOrder } = require('./order.pricing')

const NOTES = 'Product: Standard Paper Pack. Name: Aarav Shrestha. Address: Baneshwor. Phone: 9800000000. Notes: None'
function order(input, discounts, changes = {}) {
  const price = priceOrder(input, discounts)
  return {
    id: '0b3f8f4e-2a11-4c8e-9d1b-3f6f0a1c2d3e',
    created_at: new Date('2026-11-20T05:00:00Z'),
    status: 'PENDING',
    quantity: input.quantity,
    design_config: { product_type: input.product_type, paper_type: 'Standard' },
    delivery_zone: input.delivery_zone || null,
    notes: NOTES,
    payment_method: 'COD',
    payment_status: 'UNPAID',
    total_amount: price.total,
    coupon_code: price.coupon_code,
    coupon_discount: price.coupon_discount,
    credit_used: price.credit_used,
    ...changes,
  }
}

test('no discounts: no discount lines, the same receipt as before', () => {
  const receipt = buildReceipt(order({ product_type: 'PAPER_PACK', quantity: 100 }))
  assert.deepEqual(receipt.discounts, [])
  assert.equal(receipt.line.amount, 80000)
  assert.equal(receipt.delivery_fee, 10000)
  assert.equal(receipt.total, 90000)
})

test('coupon and credit are shown as their own lines and add up to the stored total', () => {
  const receipt = buildReceipt(order({ product_type: 'PAPER_PACK', quantity: 200 }, { coupon: { code: 'DASHAIN10', kind: 'PERCENT', value: 10 }, credit: 10000 }))
  assert.deepEqual(receipt.discounts, [{ label: 'Coupon DASHAIN10', amount: 15000 }, { label: 'Referral Credit', amount: 10000 }])
  assert.equal(receipt.line.amount, 150000)
  assert.equal(receipt.line.unit_price, 750)
  assert.equal(receipt.total, 135000)
  assert.equal(receipt.line.amount - receipt.discounts.reduce((sum, row) => sum + row.amount, 0) + receipt.delivery_fee, receipt.total)
})

test('an order its discounts paid for: total 0, paid, and no payment method claimed', () => {
  const receipt = buildReceipt(order({ product_type: 'NFC_PVC', quantity: 5 }, { coupon: { code: 'FREE100', kind: 'PERCENT', value: 100 } }, { payment_status: 'PAID', paid_at: new Date('2026-11-20T05:00:00Z') }))
  assert.equal(receipt.total, 0)
  assert.equal(receipt.paid, true)
  assert.equal(receipt.method, 'No Payment Needed (Covered by Discounts)')
  assert.deepEqual(receipt.discounts, [{ label: 'Coupon FREE100', amount: 749500 }])
})

test('a stored total of 0 with no discounts still means "not recorded", as before', () => {
  const receipt = buildReceipt(order({ product_type: 'PAPER_PACK', quantity: 100 }, undefined, { total_amount: 0 }))
  assert.equal(receipt.total, 90000)
})

test('when today\'s prices no longer match, the one line is the price before the discounts', () => {
  const receipt = buildReceipt(order({ product_type: 'PAPER_PACK', quantity: 100 }, { coupon: { code: 'FLAT50', kind: 'FIXED', value: 5000 } }, { total_amount: 70000 }))
  assert.equal(receipt.line.unit_price, null)
  assert.equal(receipt.delivery_fee, null)
  assert.equal(receipt.line.amount, 75000)
  assert.equal(receipt.total, 70000)
})

test('a team order says so on its line, and the PDF is drawn with the discount lines', async () => {
  const team = order({ product_type: 'PAPER_PACK', quantity: 200 }, { coupon: { code: 'TEAM5', kind: 'PERCENT', value: 5 } }, {
    team_id: 'c0c7e1de-9c2f-4d0e-8a51-0d3c7d0d7a10',
    team_members: [{ member_id: 'a', name: 'A', quantity: 100 }, { member_id: 'b', name: 'B', quantity: 100 }],
  })
  assert.match(buildReceipt(team).line.description, /Team Order, 2 Members/)
  const { buffer, filename } = await receiptPdf(team)
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-')
  assert.match(filename, /^qrcard-payment-receipt-0B3F8F4E\.pdf$/)
})
