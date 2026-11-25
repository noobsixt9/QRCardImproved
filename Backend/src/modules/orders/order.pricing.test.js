/*
 * Run with: node --test src/modules/orders/order.pricing.test.js
 * No database is touched. The expected figures are the ones the checkout used to work
 * out in the browser (Pages/User/PrintingOrders.jsx), in paisa.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { quoteOrder, quoteForOrder, pricingCatalog, DELIVERY_ZONES, zoneLabel } = require('./order.pricing')

const paper = (quantity) => quoteOrder({ product_type: 'PAPER_PACK', quantity })

test('paper: Rs. 8 a card plus Rs. 100 delivery', () => {
  const quote = paper(100)
  assert.equal(quote.unit_price, 800)
  assert.equal(quote.subtotal, 80000)
  assert.equal(quote.delivery, 10000)
  assert.equal(quote.total, 90000)
  assert.equal(quote.bulk_saving, 0)
  assert.equal(paper(199).total, 199 * 800 + 10000)
})

test('paper: 200 or more cost Rs. 7.50 each, 500 or more Rs. 7 each', () => {
  assert.equal(paper(200).unit_price, 750)
  assert.equal(paper(200).total, 160000)
  assert.equal(paper(200).bulk_saving, 10000)
  assert.equal(paper(499).unit_price, 750)
  assert.equal(paper(500).unit_price, 700)
  assert.equal(paper(500).total, 360000)
  assert.equal(paper(2000).total, 1410000)
})

test('paper: an odd quantity at Rs. 7.50 gives a total with 50 paisa, kept exactly', () => {
  assert.equal(paper(201).subtotal, 150750)
  assert.equal(paper(201).total, 160750)
})

test('paper is the default product and is sold from 50 to 2,000', () => {
  assert.deepEqual(quoteOrder({ quantity: 100 }), paper(100))
  assert.equal(paper(50).total, 50000)
  assert.throws(() => paper(49), { status: 400 })
  assert.throws(() => paper(2001), { status: 400 })
  assert.throws(() => paper(100.5), { status: 400 })
  assert.throws(() => quoteOrder({ product_type: 'PAPER_PACK', quantity: '100' }), { status: 400 })
})

test('smart cards: list price, Rs. 100 delivery under five cards', () => {
  assert.equal(quoteOrder({ product_type: 'NFC_PVC', quantity: 1 }).total, 149900 + 10000)
  assert.equal(quoteOrder({ product_type: 'NFC_BAMBOO', quantity: 4 }).total, 4 * 199900 + 10000)
  assert.equal(quoteOrder({ product_type: 'NFC_METAL', quantity: 5 }).total, 5 * 349900)
  assert.equal(quoteOrder({ product_type: 'NFC_PVC', quantity: 9 }).unit_price, 149900)
})

test('smart cards: ten or more cost 15% less, rounded to the nearest rupee', () => {
  // Math.round(1499 * 0.85) = 1274, Math.round(1999 * 0.85) = 1699, Math.round(3499 * 0.85) = 2974
  assert.equal(quoteOrder({ product_type: 'NFC_PVC', quantity: 10 }).unit_price, 127400)
  assert.equal(quoteOrder({ product_type: 'NFC_BAMBOO', quantity: 10 }).unit_price, 169900)
  assert.equal(quoteOrder({ product_type: 'NFC_METAL', quantity: 10 }).unit_price, 297400)
  const quote = quoteOrder({ product_type: 'NFC_PVC', quantity: 10 })
  assert.equal(quote.delivery, 0)
  assert.equal(quote.total, 1274000)
  assert.equal(quote.bulk_saving, 10 * 149900 - 1274000)
})

test('smart cards are sold from 1 to 100, and unknown products are refused', () => {
  assert.throws(() => quoteOrder({ product_type: 'NFC_PVC', quantity: 0 }), { status: 400 })
  assert.throws(() => quoteOrder({ product_type: 'NFC_PVC', quantity: 101 }), { status: 400 })
  assert.throws(() => quoteOrder({ product_type: 'GOLD', quantity: 1 }), { status: 400 })
  assert.throws(() => quoteOrder({ product_type: 'constructor', quantity: 1 }), { status: 400 })
})

test('a stored order is priced from its own product and quantity', () => {
  assert.equal(quoteForOrder({ quantity: 100, design_config: { product_type: 'PAPER_PACK', total: 1 } }).total, 90000)
  assert.equal(quoteForOrder({ quantity: 2, design_config: { product_type: 'NFC_METAL' } }).total, 2 * 349900 + 10000)
  assert.equal(quoteForOrder({ quantity: 100, design_config: null }).total, 90000)
})

test('delivery zones: one fee table, Rs. 100 everywhere for now, and free delivery still applies', () => {
  const catalog = pricingCatalog()
  assert.deepEqual(catalog.delivery_zones.map((zone) => zone.id), ['INSIDE_RING_ROAD', 'KATHMANDU_VALLEY', 'OUTSIDE_VALLEY'])
  for (const zone of catalog.delivery_zones) {
    assert.equal(zone.fee, 10000, `${zone.id} stays at Rs. 100 until the owner sets real prices`)
    assert.equal(zone.fee, DELIVERY_ZONES[zone.id].fee)
    const quote = quoteOrder({ product_type: 'PAPER_PACK', quantity: 100, delivery_zone: zone.id })
    assert.equal(quote.delivery, zone.fee)
    assert.equal(quote.total, 80000 + zone.fee)
    assert.equal(quote.delivery_zone, zone.id)
    // Five or more smart cards are delivered free whatever the zone.
    assert.equal(quoteOrder({ product_type: 'NFC_PVC', quantity: 5, delivery_zone: zone.id }).delivery, 0)
    assert.equal(quoteOrder({ product_type: 'NFC_PVC', quantity: 1, delivery_zone: zone.id }).total, 149900 + zone.fee)
  }
  assert.ok(catalog.delivery_cities.includes('Pokhara'))
  assert.equal(zoneLabel('OUTSIDE_VALLEY'), 'Outside Valley')
  assert.equal(zoneLabel('constructor'), null)
})

test('delivery zones: no zone uses the flat fee, an unknown zone is refused', () => {
  assert.equal(paper(100).delivery_zone, null)
  assert.equal(quoteOrder({ quantity: 100, delivery_zone: null }).total, 90000)
  assert.throws(() => quoteOrder({ quantity: 100, delivery_zone: 'MARS' }), { status: 400 })
  assert.throws(() => quoteOrder({ quantity: 100, delivery_zone: 'constructor' }), { status: 400 })
})

test('a stored order is priced with its own zone, and an order from before zones still prices', () => {
  assert.equal(quoteForOrder({ quantity: 100, delivery_zone: 'OUTSIDE_VALLEY', design_config: {} }).delivery_zone, 'OUTSIDE_VALLEY')
  assert.equal(quoteForOrder({ quantity: 100, delivery_zone: null, design_config: {} }).total, 90000)
  assert.equal(quoteForOrder({ quantity: 100, delivery_zone: 'GONE', design_config: {} }).total, 90000)
})

test('every amount is a whole number of paisa', () => {
  for (const product of ['PAPER_PACK', ...Object.keys(pricingCatalog().nfc.materials)]) {
    for (let quantity = 50; quantity <= 100; quantity += 1) {
      const quote = quoteOrder({ product_type: product, quantity })
      for (const key of ['unit_price', 'subtotal', 'delivery', 'total', 'bulk_saving']) assert.ok(Number.isInteger(quote[key]), `${product} ${quantity} ${key}`)
    }
  }
})

/* ── Discounts: coupon, then credit, then delivery ───────────────────────── */

const { couponAmount, applyDiscounts, priceOrder, teamQuantitySteps, TEAM_QUANTITY_STEPS } = require('./order.pricing')

const percent = (value, max = null) => ({ code: 'PCT', kind: 'PERCENT', value, max_discount: max })
const fixed = (value) => ({ code: 'FIX', kind: 'FIXED', value })
const whole = (quote) => ['subtotal', 'delivery', 'coupon_discount', 'credit_used', 'total', 'total_before_discounts'].every((key) => Number.isInteger(quote[key]) && quote[key] >= 0)

test('no coupon and no credit: the total is the plain quote, with zero discounts recorded', () => {
  const quote = priceOrder({ product_type: 'PAPER_PACK', quantity: 100 })
  assert.equal(quote.total, paper(100).total)
  assert.equal(quote.coupon_discount, 0)
  assert.equal(quote.credit_used, 0)
  assert.equal(quote.coupon_code, null)
  assert.equal(quote.total_before_discounts, 90000)
  assert.deepEqual(applyDiscounts(paper(100)), quote)
})

test('order of operations: subtotal (bulk tier) -> coupon -> credit -> + delivery', () => {
  // 200 cards at the Rs. 7.50 tier = Rs. 1,500. 10% off = Rs. 150. Rs. 100 credit. + Rs. 100 delivery.
  const quote = priceOrder({ product_type: 'PAPER_PACK', quantity: 200 }, { coupon: percent(10), credit: 10000 })
  assert.equal(quote.subtotal, 150000)
  assert.equal(quote.bulk_saving, 10000)
  assert.equal(quote.coupon_discount, 15000)
  assert.equal(quote.credit_used, 10000)
  assert.equal(quote.delivery, 10000)
  assert.equal(quote.total, 150000 - 15000 - 10000 + 10000)
  assert.equal(quote.coupon_code, 'PCT')
  // The percentage is of the cards after the bulk tier, never of the delivery fee or the pre-tier price.
  assert.equal(couponAmount(percent(10), quote.subtotal), 15000)
})

test('percent: rounded DOWN to a whole paisa, never a fraction', () => {
  // 201 cards = 150,750 paisa. 7% = 10,552.5 -> 10,552.
  const quote = priceOrder({ product_type: 'PAPER_PACK', quantity: 201 }, { coupon: percent(7) })
  assert.equal(quote.subtotal, 150750)
  assert.equal(quote.coupon_discount, 10552)
  assert.equal(quote.total, 150750 - 10552 + 10000)
  assert.ok(whole(quote))
  // 33% of 150,750 = 49,747.5 -> 49,747
  assert.equal(couponAmount(percent(33), 150750), 49747)
  assert.equal(couponAmount(percent(1), 99), 0)
  assert.equal(couponAmount(percent(1), 100), 1)
})

test('percent: capped at max_discount; 100% takes the whole subtotal but not delivery', () => {
  assert.equal(couponAmount(percent(50, 20000), 150000), 20000)
  assert.equal(couponAmount(percent(50, 90000), 150000), 75000)
  // A cap of 0 is a cap, not "no cap".
  assert.equal(couponAmount(percent(50, 0), 150000), 0)
  const all = priceOrder({ product_type: 'PAPER_PACK', quantity: 100 }, { coupon: percent(100) })
  assert.equal(all.coupon_discount, 80000)
  assert.equal(all.total, all.delivery)
  assert.equal(all.total, 10000)
  // Percentages above 100 are treated as 100.
  assert.equal(couponAmount(percent(250), 80000), 80000)
})

test('fixed: the coupon value, never more than the cards cost', () => {
  assert.equal(couponAmount(fixed(5000), 80000), 5000)
  assert.equal(couponAmount(fixed(999999), 80000), 80000)
  const quote = priceOrder({ product_type: 'PAPER_PACK', quantity: 50 }, { coupon: fixed(999999), credit: 50000 })
  assert.equal(quote.coupon_discount, 40000)
  // Nothing of the subtotal is left for the credit, so none is spent.
  assert.equal(quote.credit_used, 0)
  assert.equal(quote.total, 10000)
})

test('credit: at most what is left of the subtotal after the coupon, and never the delivery fee', () => {
  const some = priceOrder({ product_type: 'PAPER_PACK', quantity: 100 }, { credit: 30000 })
  assert.equal(some.credit_used, 30000)
  assert.equal(some.total, 80000 - 30000 + 10000)
  const more = priceOrder({ product_type: 'PAPER_PACK', quantity: 100 }, { credit: 500000 })
  assert.equal(more.credit_used, 80000)
  assert.equal(more.total, 10000)
  const both = priceOrder({ product_type: 'PAPER_PACK', quantity: 100 }, { coupon: percent(25), credit: 500000 })
  assert.equal(both.coupon_discount, 20000)
  assert.equal(both.credit_used, 60000)
  assert.equal(both.total, 10000)
})

test('the amount to pay is never below the delivery fee, whatever the discounts', () => {
  for (const zone of Object.keys(DELIVERY_ZONES)) {
    for (const quantity of [50, 199, 201, 500, 2000]) {
      for (const coupon of [null, percent(100), percent(37, 12345), fixed(1), fixed(10 ** 9)]) {
        for (const credit of [0, 1, 9999, 10 ** 9]) {
          const quote = priceOrder({ product_type: 'PAPER_PACK', quantity, delivery_zone: zone }, { coupon, credit })
          assert.ok(whole(quote), 'paisa integers only')
          assert.ok(quote.total >= quote.delivery)
          assert.ok(quote.coupon_discount + quote.credit_used <= quote.subtotal)
          assert.equal(quote.total, quote.subtotal - quote.coupon_discount - quote.credit_used + quote.delivery)
        }
      }
    }
  }
})

test('zero to pay: only when delivery is free and the discounts cover every card', () => {
  // Five smart cards are delivered free.
  const free = priceOrder({ product_type: 'NFC_PVC', quantity: 5 }, { coupon: percent(100) })
  assert.equal(free.delivery, 0)
  assert.equal(free.total, 0)
  const byCredit = priceOrder({ product_type: 'NFC_PVC', quantity: 5 }, { credit: 5 * 149900 })
  assert.equal(byCredit.total, 0)
  const short = priceOrder({ product_type: 'NFC_PVC', quantity: 5 }, { credit: 5 * 149900 - 1 })
  assert.equal(short.total, 1)
  // Four smart cards still pay delivery, so the total cannot reach zero.
  assert.equal(priceOrder({ product_type: 'NFC_PVC', quantity: 4 }, { coupon: percent(100), credit: 10 ** 9 }).total, 10000)
})

test('odd inputs are treated as nothing: negative, fractional or missing credit, an unknown coupon kind', () => {
  const base = paper(100)
  assert.equal(applyDiscounts(base, { credit: -500 }).credit_used, 0)
  assert.equal(applyDiscounts(base, { credit: 150.9 }).credit_used, 150)
  assert.equal(applyDiscounts(base, { credit: NaN }).credit_used, 0)
  assert.equal(applyDiscounts(base, { credit: undefined }).total, base.total)
  assert.equal(couponAmount({ kind: 'BOGUS', value: 50 }, 80000), 0)
  assert.equal(couponAmount(percent(-5), 80000), 0)
  assert.equal(couponAmount(fixed(-5), 80000), 0)
  // A coupon that takes nothing off leaves no code on the order.
  assert.equal(applyDiscounts(base, { coupon: percent(0) }).coupon_code, null)
})

test('a stored order prices to its own total with its recorded discounts', () => {
  const placed = priceOrder({ product_type: 'PAPER_PACK', quantity: 201, delivery_zone: 'OUTSIDE_VALLEY' }, { coupon: percent(7), credit: 4321 })
  const stored = quoteForOrder({
    quantity: 201,
    design_config: { product_type: 'PAPER_PACK' },
    delivery_zone: 'OUTSIDE_VALLEY',
    coupon_code: 'PCT',
    coupon_discount: placed.coupon_discount,
    credit_used: placed.credit_used,
  })
  assert.equal(stored.total, placed.total)
  assert.equal(stored.coupon_discount, 10552)
  assert.equal(stored.credit_used, 4321)
  // Orders from before discounts existed have neither column set.
  assert.equal(quoteForOrder({ quantity: 100, design_config: {} }).total, 90000)
  // Recorded discounts can never push a re-priced order below its delivery fee.
  assert.equal(quoteForOrder({ quantity: 50, design_config: {}, coupon_discount: 10 ** 9, credit_used: 10 ** 9 }).total, 10000)
})

test('team orders: the tier follows the TOTAL number of cards, and per-member steps are fixed', () => {
  assert.deepEqual(teamQuantitySteps('PAPER_PACK'), TEAM_QUANTITY_STEPS.PAPER_PACK)
  assert.deepEqual(teamQuantitySteps(undefined), TEAM_QUANTITY_STEPS.PAPER_PACK)
  assert.deepEqual(teamQuantitySteps('NFC_METAL'), TEAM_QUANTITY_STEPS.NFC)
  // Four members with 50 cards each: 200 cards, so every card is at the 200+ price.
  const team = priceOrder({ product_type: 'PAPER_PACK', quantity: 4 * 50 })
  assert.equal(team.unit_price, 750)
  assert.equal(team.subtotal, 4 * 50 * 750)
  assert.deepEqual(pricingCatalog().team.quantity_steps, TEAM_QUANTITY_STEPS)
})
