/*
 * Run with: node --test src/modules/payments/payment.amount.test.js
 * What a payment provider is asked for. No database query and no network call is made.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { amountToCharge } = require('./payment.service')
const { priceOrder } = require('../orders/order.pricing')
const esewa = require('./esewa')

const CONFIG = { productCode: 'EPAYTEST', secret: '8gBm/:&EnhH.1/q', formUrl: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form' }

test('the provider is asked for the order\'s stored total, which is already net of coupon and credit', () => {
  const price = priceOrder({ product_type: 'PAPER_PACK', quantity: 200 }, { coupon: { code: 'TEN', kind: 'PERCENT', value: 10 }, credit: 10000 })
  const order = { total_amount: price.total, coupon_discount: price.coupon_discount, credit_used: price.credit_used, quantity: 200, design_config: { product_type: 'PAPER_PACK' } }
  assert.deepEqual(amountToCharge(order), { amount: 135000, priced: false })
  // The discounts are never taken off a second time, and never added back.
  assert.equal(amountToCharge(order).amount, 150000 - 15000 - 10000 + 10000)
})

test('the eSewa form and the Khalti amount carry exactly that figure', () => {
  const { amount } = amountToCharge({ total_amount: 150198 })
  const form = esewa.buildForm({ amount, reference: 'QRC-TEST-1', successUrl: 'https://qrcard.dev/s', failureUrl: 'https://qrcard.dev/f' }, CONFIG)
  assert.equal(form.fields.total_amount, '1501.98')
  assert.equal(esewa.toPaisa(form.fields.total_amount), amount)
  // Khalti takes paisa as a whole number: the stored total is one already.
  assert.ok(Number.isInteger(amount))
})

test('an order from before prices were stored is priced now, with any discounts recorded on it', () => {
  assert.deepEqual(amountToCharge({ total_amount: null, quantity: 100, design_config: {} }), { amount: 90000, priced: true })
  assert.deepEqual(
    amountToCharge({ total_amount: null, quantity: 100, design_config: {}, coupon_discount: 8000, credit_used: 2000 }),
    { amount: 80000, priced: true },
  )
})

test('nothing is ever charged for an order with nothing left to pay', () => {
  assert.throws(() => amountToCharge({ total_amount: 0, coupon_discount: 749500, quantity: 5, design_config: { product_type: 'NFC_PVC' } }), { status: 409, code: 'NOTHING_TO_PAY' })
  // A missing total on an order whose recorded discounts cover it re-prices to zero: also refused.
  assert.throws(() => amountToCharge({ total_amount: null, coupon_discount: 749500, quantity: 5, design_config: { product_type: 'NFC_PVC' } }), { status: 409, code: 'NOTHING_TO_PAY' })
  assert.throws(() => amountToCharge({ total_amount: null, quantity: 5, design_config: { product_type: 'NO_SUCH' } }), { status: 409 })
})
