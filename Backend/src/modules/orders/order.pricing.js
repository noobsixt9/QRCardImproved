/*
 * What a print order costs. The one place prices are decided: the checkout shows these
 * figures (GET /api/orders/pricing, POST /api/orders/quote) and an order is charged them.
 * Nothing a browser sends is ever used as an amount.
 *
 * Every amount is in paisa (Rs. 1 = 100 paisa), as a whole number.
 */

const DELIVERY = 100_00

/*
 * Delivery fee by zone. THE ONE PLACE TO CHANGE DELIVERY PRICES: set `fee` (in paisa)
 * for each zone here and the checkout, the quote and new orders all follow.
 * Every zone is Rs. 100 until the owner sets real prices. Free-delivery rules (smart
 * cards from five up) still make the fee 0 whatever the zone.
 * Orders placed before zones existed have no zone and use DELIVERY above.
 */
const DELIVERY_ZONES = {
  INSIDE_RING_ROAD: { label: 'Inside Ring Road (Kathmandu)', fee: 100_00 },
  KATHMANDU_VALLEY: { label: 'Kathmandu Valley (Outside Ring Road)', fee: 100_00 },
  OUTSIDE_VALLEY: { label: 'Outside Valley', fee: 100_00 },
}
const ZONE_IDS = Object.keys(DELIVERY_ZONES)

// Cities offered for Outside Valley. "Other" is typed in by the buyer.
const DELIVERY_CITIES = ['Pokhara', 'Chitwan / Bharatpur', 'Biratnagar', 'Butwal', 'Dharan']

const PAPER = {
  min_quantity: 50,
  max_quantity: 2000,
  delivery: DELIVERY,
  // Price for each card, by how many are ordered. Checked top to bottom.
  tiers: [
    { min_quantity: 500, unit_price: 7_00 },
    { min_quantity: 200, unit_price: 7_50 },
    { min_quantity: 1, unit_price: 8_00 },
  ],
}

const NFC = {
  min_quantity: 1,
  max_quantity: 100,
  delivery: DELIVERY,
  // Ten or more cards cost 15% less each, rounded to the nearest rupee.
  bulk_min_quantity: 10,
  bulk_discount_percent: 15,
  // Five or more are delivered free.
  free_delivery_min_quantity: 5,
  materials: {
    NFC_PVC: { label: 'Matte PVC', unit_price: 1499_00 },
    NFC_BAMBOO: { label: 'Eco Bamboo', unit_price: 1999_00 },
    NFC_METAL: { label: 'Brushed Metal', unit_price: 3499_00 },
  },
}

function fail(message) {
  const err = new Error(message)
  err.status = 400
  return err
}

/** The price rules, for the checkout to describe them. */
function pricingCatalog() {
  return {
    currency: 'NPR',
    paper: PAPER,
    nfc: NFC,
    delivery_zones: ZONE_IDS.map((id) => ({ id, label: DELIVERY_ZONES[id].label, fee: DELIVERY_ZONES[id].fee })),
    delivery_cities: DELIVERY_CITIES,
    team: { quantity_steps: TEAM_QUANTITY_STEPS, max_members: TEAM_MAX_MEMBERS },
  }
}

/** The delivery fee for a zone; the flat fee when no zone is given. Throws a 400 for an unknown zone. */
function deliveryFee(zone) {
  if (zone === undefined || zone === null || zone === '') return DELIVERY
  if (!Object.hasOwn(DELIVERY_ZONES, zone)) throw fail('Unknown delivery zone')
  return DELIVERY_ZONES[zone].fee
}

const zoneLabel = (zone) => (Object.hasOwn(DELIVERY_ZONES, zone || '') ? DELIVERY_ZONES[zone].label : null)

/**
 * Prices an order of `quantity` cards of `productType` (PAPER_PACK when not given),
 * delivered to `delivery_zone` (the flat fee when not given).
 * Throws a 400 for a product, quantity or zone that is not sold.
 */
function quoteOrder({ product_type: productType, quantity, delivery_zone: zone }) {
  const product = productType || 'PAPER_PACK'
  if (!Number.isInteger(quantity)) throw fail('Quantity must be a whole number')
  const fee = deliveryFee(zone)
  const build = (...args) => ({ ...buildQuote(...args), delivery_zone: zone || null })

  if (product === 'PAPER_PACK') {
    if (quantity < PAPER.min_quantity || quantity > PAPER.max_quantity) {
      throw fail(`Paper cards are sold in orders of ${PAPER.min_quantity} to ${PAPER.max_quantity.toLocaleString('en-US')}`)
    }
    const baseUnit = PAPER.tiers[PAPER.tiers.length - 1].unit_price
    const unit = PAPER.tiers.find((tier) => quantity >= tier.min_quantity).unit_price
    return build(product, quantity, unit, baseUnit, fee)
  }

  const material = Object.hasOwn(NFC.materials, product) ? NFC.materials[product] : null
  if (!material) throw fail('Unknown product type')
  if (quantity < NFC.min_quantity || quantity > NFC.max_quantity) {
    throw fail(`Smart cards are sold in orders of ${NFC.min_quantity} to ${NFC.max_quantity}`)
  }
  const baseUnit = material.unit_price
  const unit = quantity >= NFC.bulk_min_quantity
    ? Math.round((baseUnit / 100) * (1 - NFC.bulk_discount_percent / 100)) * 100
    : baseUnit
  const delivery = quantity >= NFC.free_delivery_min_quantity ? 0 : fee
  return build(product, quantity, unit, baseUnit, delivery)
}

function buildQuote(product, quantity, unit, baseUnit, delivery) {
  const subtotal = quantity * unit
  return {
    currency: 'NPR',
    product_type: product,
    quantity,
    unit_price: unit,
    base_unit_price: baseUnit,
    subtotal,
    bulk_saving: Math.max(0, quantity * baseUnit - subtotal),
    delivery,
    total: subtotal + delivery,
  }
}

/* ── Discounts: coupon codes and referral credit ─────────────────────────── */

/*
 * THE ORDER OF OPERATIONS, the same for the checkout quote, the stored order, the amount
 * a payment provider is asked for and the receipt (all of them go through priceOrder or
 * applyDiscounts below, so they cannot disagree):
 *
 *   1. subtotal        quantity x unit price. The bulk tier is already in the unit price.
 *   2. coupon          taken off the subtotal:
 *                        PERCENT  floor(subtotal x percent / 100), then capped at max_discount
 *                        FIXED    the coupon's value
 *                      and never more than the subtotal.
 *   3. credit          referral credit, at most what is left of the subtotal after the coupon.
 *   4. + delivery      added last. Discounts never touch the delivery fee.
 *
 *   total = subtotal - coupon_discount - credit_used + delivery
 *
 * So the amount to pay is never below the delivery fee, and it is 0 only when delivery is
 * free and the discounts cover every card. Every figure is a whole number of paisa: the one
 * division (the percentage) is rounded DOWN, so a discount is never a fraction of a paisa
 * and never larger than advertised.
 */

const wholePaisa = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0)

/** What a coupon takes off `subtotal` (paisa). `coupon` is { kind, value, max_discount }. */
function couponAmount(coupon, subtotal) {
  if (!coupon) return 0
  const cards = wholePaisa(subtotal)
  let amount = 0
  if (coupon.kind === 'FIXED') amount = wholePaisa(coupon.value)
  else if (coupon.kind === 'PERCENT') {
    const percent = Math.min(100, wholePaisa(coupon.value))
    amount = Math.floor((cards * percent) / 100)
    if (coupon.max_discount !== null && coupon.max_discount !== undefined) amount = Math.min(amount, wholePaisa(coupon.max_discount))
  }
  return Math.min(amount, cards)
}

/**
 * Takes a coupon and credit off a quote made by quoteOrder. `coupon` must already have been
 * checked (modules/coupons/coupon.rules.js); `credit` is the paisa of referral credit the
 * buyer may spend (their balance, or 0 when they chose not to use it).
 */
function applyDiscounts(base, { coupon = null, credit = 0 } = {}) {
  const couponDiscount = couponAmount(coupon, base.subtotal)
  const creditUsed = Math.min(wholePaisa(credit), base.subtotal - couponDiscount)
  return {
    ...base,
    coupon_code: coupon && couponDiscount > 0 ? coupon.code || null : null,
    coupon_discount: couponDiscount,
    credit_used: creditUsed,
    // What the order would cost with no coupon and no credit.
    total_before_discounts: base.subtotal + base.delivery,
    total: base.subtotal - couponDiscount - creditUsed + base.delivery,
  }
}

/** The price of an order with its discounts: quoteOrder, then applyDiscounts. */
function priceOrder(input, discounts) {
  return applyDiscounts(quoteOrder(input), discounts)
}

/**
 * The quote for a stored order, from what the order itself says was bought, with the
 * discounts that were recorded on it when it was placed.
 */
function quoteForOrder(order) {
  const base = quoteOrder({
    product_type: order.design_config?.product_type,
    quantity: order.quantity,
    // A zone that is no longer sold is priced as no zone rather than refused.
    delivery_zone: zoneLabel(order.delivery_zone) ? order.delivery_zone : undefined,
  })
  const couponDiscount = Math.min(wholePaisa(order.coupon_discount), base.subtotal)
  const creditUsed = Math.min(wholePaisa(order.credit_used), base.subtotal - couponDiscount)
  return {
    ...base,
    coupon_code: couponDiscount > 0 ? order.coupon_code || null : null,
    coupon_discount: couponDiscount,
    credit_used: creditUsed,
    total_before_discounts: base.subtotal + base.delivery,
    total: base.subtotal - couponDiscount - creditUsed + base.delivery,
  }
}

/*
 * A team order: how many cards one member may be given. The price is the ordinary price
 * for the TOTAL number of cards, so the product's own minimum and maximum still apply.
 */
const TEAM_QUANTITY_STEPS = {
  PAPER_PACK: [50, 100, 200, 500],
  NFC: [1, 2, 3, 5],
}
const TEAM_MAX_MEMBERS = 100

const teamQuantitySteps = (productType) => (String(productType || 'PAPER_PACK') === 'PAPER_PACK' ? TEAM_QUANTITY_STEPS.PAPER_PACK : TEAM_QUANTITY_STEPS.NFC)

module.exports = {
  pricingCatalog, quoteOrder, quoteForOrder, zoneLabel, ZONE_IDS, DELIVERY_ZONES, DELIVERY_CITIES,
  couponAmount, applyDiscounts, priceOrder, teamQuantitySteps, TEAM_QUANTITY_STEPS, TEAM_MAX_MEMBERS,
}
