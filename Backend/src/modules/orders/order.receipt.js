/*
 * The payment receipt for a print order: what it says, worked out from the stored order.
 * The PDF itself is drawn in utils/pdf.js (generateReceiptPDF).
 *
 * This is a payment receipt and nothing more. It is not a tax invoice: it shows no VAT
 * and must never be titled or described as an invoice. Dates are AD only.
 */
const { quoteForOrder, zoneLabel } = require('./order.pricing')
const { generateReceiptPDF, receiptLanguage } = require('../../utils/pdf')
const { translator } = require('../../i18n/translate')

// The receipt's words in both languages (src/i18n/receipts.*.js). English unless asked.
const receiptWords = translator({ en: require('../../i18n/receipts.en'), ne: require('../../i18n/receipts.ne') })

const METHODS = ['COD', 'ESEWA', 'KHALTI', 'BANK_TRANSFER']
const NFC_PRODUCTS = ['NFC_PVC', 'NFC_BAMBOO', 'NFC_METAL']

const shortCode = (orderId) => String(orderId).slice(0, 8).toUpperCase()

/**
 * The checkout packs the delivery details into `notes`:
 *   "Product: … . Name: … . Address: … . Phone: … . Notes: …"   (current)
 *   "Name: … . Paper: … . Address: … . Phone: … . Notes: …"     (older orders)
 * Returns { name, address, phone }, or null when the notes do not follow either shape.
 */
function parseDeliveryNotes(notes) {
  const match = /(?:^|\. )Name: ([\s\S]*?)\. (?:Paper: [\s\S]*?\. )?Address: ([\s\S]*?)\. Phone: ([\s\S]*?)\. Notes: [\s\S]*$/.exec(notes || '')
  if (!match) return null
  const [, name, address, phone] = match
  return { name: name.trim(), address: address.trim(), phone: phone.trim() }
}

function productLine(order, t = receiptWords('en')) {
  const config = order.design_config && typeof order.design_config === 'object' ? order.design_config : {}
  const product = config.product_type || 'PAPER_PACK'
  const members = order.team_id && Array.isArray(order.team_members) ? order.team_members.length : 0
  const withTeam = (line) => (members ? t(members === 1 ? 'product.teamOne' : 'product.teamMany', { line, count: members }) : line)
  if (product === 'PAPER_PACK') {
    // The paper's name is the catalogue's own (Standard, Matte, ...) and stays as stored.
    const paper = typeof config.paper_type === 'string' && config.paper_type.trim() ? config.paper_type.trim() : null
    return withTeam(paper ? t('product.paperOf', { paper }) : t('product.paper'))
  }
  return withTeam(t('product.nfc', { material: NFC_PRODUCTS.includes(product) ? t(`nfc.${product}`) : t('product.nfcDefault') }))
}

/**
 * Everything the receipt shows. `order` needs the order row; `order.user` (with `profile`)
 * is used for the buyer's name when the order's own notes do not give one.
 * `lang` ("en" by default, or "ne") words the method, the product line, the discount labels
 * and the delivery zone; the numbers and everything the buyer typed are the same in both.
 */
function buildReceipt(order, now = new Date(), lang = 'en') {
  const t = receiptWords(lang)
  let quote = null
  try { quote = quoteForOrder(order) } catch { /* a product that is no longer sold */ }

  // What was taken off, as recorded on the order when it was placed.
  const couponDiscount = Number.isInteger(order.coupon_discount) && order.coupon_discount > 0 ? order.coupon_discount : 0
  const creditUsed = Number.isInteger(order.credit_used) && order.credit_used > 0 ? order.credit_used : 0
  const discounted = couponDiscount + creditUsed > 0

  // A stored total of 0 is real only on an order its discounts paid for; otherwise it means "not recorded".
  const stored = Number.isInteger(order.total_amount) && (order.total_amount > 0 || (order.total_amount === 0 && discounted)) ? order.total_amount : null
  const total = stored ?? quote?.total ?? null
  // The breakdown is only shown when today's price rules still add up to what was charged.
  // quoteForOrder already takes the order's own discounts off, by the same rule as the checkout.
  const exact = Boolean(quote) && quote.total === total

  const notes = parseDeliveryNotes(order.notes)
  const snapshot = order.profile_snapshot && typeof order.profile_snapshot === 'object' ? order.profile_snapshot : {}
  const paid = order.payment_status === 'PAID'
  // Nothing was collected for an order its discounts covered in full.
  const nothingToPay = total === 0 && discounted
  const method = nothingToPay ? t('method.none') : METHODS.includes(order.payment_method) ? t(`method.${order.payment_method}`) : t('method.unknown')

  return {
    reference: `RCT-${shortCode(order.id)}`,
    order_ref: `#${shortCode(order.id)}`,
    issued_at: now,
    ordered_at: order.created_at,
    cancelled: order.status === 'CANCELLED',
    paid,
    paid_at: paid ? order.paid_at : null,
    method,
    buyer: {
      name: notes?.name || snapshot.full_name || order.user?.profile?.full_name || order.user?.username || '',
      phone: notes?.phone || '',
      company: order.buyer_company || '',
      pan: order.buyer_pan || '',
    },
    delivery: {
      address: notes?.address || '',
      landmark: order.delivery_landmark || '',
      city: order.delivery_city || '',
      zone: zoneLabel(order.delivery_zone) ? t(`zone.${order.delivery_zone}`) : '',
    },
    line: {
      description: productLine(order, t),
      quantity: order.quantity,
      unit_price: exact ? quote.unit_price : null,
      // Without an exact breakdown the one line is the price before the discounts listed below it.
      amount: exact ? quote.subtotal : total === null ? null : total + couponDiscount + creditUsed,
    },
    // Lines between the cards and the total. Empty when nothing was taken off.
    discounts: [
      ...(couponDiscount ? [{ label: order.coupon_code ? t('discount.couponCode', { code: String(order.coupon_code).slice(0, 20) }) : t('discount.coupon'), amount: couponDiscount }] : []),
      ...(creditUsed ? [{ label: t('discount.credit'), amount: creditUsed }] : []),
    ],
    team: order.team_id ? { members: Array.isArray(order.team_members) ? order.team_members.length : 0 } : null,
    // null: the delivery charge is part of the amount above and is not split out.
    delivery_fee: exact ? quote.delivery : null,
    total,
  }
}

/**
 * The receipt PDF for one order: { buffer, filename, lang }. `lang` is the language asked
 * for; the receipt is in Nepali only when the server can draw Nepali properly
 * (utils/pdfText.js), otherwise in English. The file name is the same fixed shape in both.
 */
async function receiptPdf(order, lang = 'en') {
  const drawn = receiptLanguage(lang)
  const receipt = buildReceipt(order, new Date(), drawn)
  const buffer = await generateReceiptPDF(receipt, { lang: drawn })
  return { buffer, filename: `qrcard-payment-receipt-${shortCode(order.id)}.pdf`, lang: drawn }
}

module.exports = { buildReceipt, receiptPdf, parseDeliveryNotes, receiptWords }
