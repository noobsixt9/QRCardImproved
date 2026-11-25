/*
 * The payment receipt for a paid plan purchase: what it says (buildPurchaseReceipt, pure) and
 * the PDF (purchaseReceiptPdf), drawn with the same text, money and date helpers as the print
 * order receipt (utils/pdf.js) so the two read alike.
 *
 * LEGAL: this is a payment receipt and nothing more. It is not a tax invoice: it shows no
 * VAT and must never be titled or described as an invoice. Dates are AD only.
 */
const PDFDocument = require('pdfkit')
const { receiptText, receiptMoney, receiptDate } = require('../../utils/pdf')
const { purchaseDue, monthsWord } = require('./plan.purchase.rules')
const { teamReceiptWords } = require('./plan.team.rules')

const METHOD_LABELS = { ESEWA: 'eSewa', KHALTI: 'Khalti', BANK_TRANSFER: 'Bank Transfer / Fonepay', NONE: 'No Payment Needed' }
const KIND_WORDS = { EXTEND: 'Renewal', CHANGE: 'Plan Change' }
const shortCode = (id) => String(id).slice(0, 8).toUpperCase()

/**
 * Everything the receipt shows, from the purchase's own snapshot. `purchase` needs its
 * `payments` and `user` (with `profile`). Throws for a purchase that is not paid.
 *
 * `breakdown` is how the amount paid was reached, line by line: the list price, then what came
 * off it (credit for the plan that was left, a coupon, store credit), the amount paid, and any
 * refund recorded since. Only the lines that apply are listed, besides the list price and the
 * amount paid.
 */
function buildPurchaseReceipt(purchase, now = new Date()) {
  if (purchase.status !== 'PAID') throw new Error('Only a paid purchase has a receipt')
  const paidBy = Array.isArray(purchase.payments) ? purchase.payments.find((p) => p.status === 'PAID') : null
  // The amount is the one the purchase was started with; a snapshot that no longer adds up shows the total alone.
  const exact = purchaseDue(purchase) !== null
  const list = exact ? purchase.list_amount ?? purchase.unit_price * purchase.months : purchase.amount
  const off = exact ? { change: purchase.proration_credit || 0, coupon: purchase.coupon_discount || 0, credit: purchase.credit_used || 0 } : { change: 0, coupon: 0, credit: 0 }
  const refunded = Math.min(Math.max(0, purchase.refunded_amount || 0), purchase.amount)
  const yearly = purchase.billing_period === 'YEARLY'
  const kind = KIND_WORDS[purchase.kind] || ''
  // A TEAM plan purchase: the line names the seats, and the buyer block the team (plan.team.rules.js).
  const team = purchase.team_id ? teamReceiptWords(purchase) : null
  return {
    reference: `RCT-P${shortCode(purchase.id)}`,
    purchase_ref: `#${shortCode(purchase.id)}`,
    issued_at: now,
    purchased_at: purchase.created_at,
    paid_at: purchase.paid_at,
    method: METHOD_LABELS[purchase.payment_method] || 'Not Recorded',
    provider_ref: paidBy?.provider_ref || '',
    // Paid through a provider's sandbox: no real money moved, and the receipt says so.
    test_mode: Boolean(paidBy?.test_mode),
    buyer: {
      name: purchase.user?.profile?.full_name || purchase.user?.username || '',
      email: purchase.user?.email || '',
      phone: purchase.user?.phone || '',
      team: team ? purchase.team_name || '' : '',
    },
    line: {
      description: team ? team.description : `${purchase.plan_name} Plan - ${monthsWord(purchase.months)}${yearly ? ' (yearly billing)' : ''}${kind ? ` - ${kind}` : ''}`,
      quantity: purchase.months,
      unit_price: exact ? purchase.unit_price : null,
      amount: list,
    },
    period: { starts_at: purchase.starts_at, ends_at: purchase.ends_at },
    breakdown: [
      { key: 'list', label: 'List Price', amount: list },
      ...(off.change > 0 ? [{ key: 'change', label: team ? team.proration_label : 'Credit for Unused Time on Previous Plan', amount: -off.change }] : []),
      ...(off.coupon > 0 ? [{ key: 'coupon', label: `Coupon${purchase.coupon_code ? ` ${purchase.coupon_code}` : ''}`, amount: -off.coupon }] : []),
      ...(off.credit > 0 ? [{ key: 'credit', label: 'Store Credit Used', amount: -off.credit }] : []),
      { key: 'paid', label: 'Amount Paid', amount: purchase.amount },
      ...(refunded > 0 ? [{ key: 'refunded', label: 'Refunded', amount: -refunded }] : []),
    ],
    refund: refunded > 0 ? { amount: refunded, at: purchase.refunded_at || null, full: refunded >= purchase.amount } : null,
    total: purchase.amount,
  }
}

function drawPurchaseReceipt(receipt) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 50,
        info: { Title: `Payment Receipt ${receipt.reference}`, Subject: `Payment receipt for plan purchase ${receipt.purchase_ref}`, Creator: 'QRCard', Producer: 'QRCard (PDFKit)' },
      })
      const chunks = []
      doc.on('data', (chunk) => chunks.push(chunk))
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      const LEFT = 50
      const RIGHT = doc.page.width - 50
      const WIDTH = RIGHT - LEFT
      const INK = '#111827'
      const MUTED = '#6b7280'
      const RULE = '#d1d5db'
      const GREEN = '#15803d'
      const rule = (y) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(RULE).stroke()

      doc.font('Helvetica-Bold').fontSize(11).fillColor(MUTED).text('QRCard', LEFT, 50)
      doc.font('Helvetica-Bold').fontSize(24).fillColor(INK).text('Payment Receipt', LEFT, 66)
      const stampW = 104
      doc.roundedRect(RIGHT - stampW, 54, stampW, 34, 5).lineWidth(1.6).strokeColor(GREEN).stroke()
      doc.font('Helvetica-Bold').fontSize(16).fillColor(GREEN).text('PAID', RIGHT - stampW, 64, { width: stampW, align: 'center' })

      let y = 108
      rule(y)
      y += 12
      const meta = [
        ['Receipt No.', receipt.reference],
        ['Plan Purchase', receipt.purchase_ref],
        ['Receipt Date', receiptDate(receipt.issued_at)],
        ['Purchased', receiptDate(receipt.purchased_at)],
      ]
      const metaW = WIDTH / meta.length
      meta.forEach(([label, value], index) => {
        const x = LEFT + index * metaW
        doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(label.toUpperCase(), x, y, { width: metaW - 8, characterSpacing: 0.4 })
        doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(value, x, y + 12, { width: metaW - 8 })
      })
      y += 40
      rule(y)
      y += 16

      const colW = WIDTH / 2 - 12
      const block = (x, title, rows) => {
        let top = y
        doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(title.toUpperCase(), x, top, { width: colW, characterSpacing: 0.4 })
        top += 14
        const shown = rows.filter(([, value]) => value)
        if (shown.length === 0) {
          doc.font('Helvetica').fontSize(10).fillColor(MUTED).text('Not recorded', x, top, { width: colW })
          return top + 14
        }
        for (const [label, value, bold] of shown) {
          const text = label ? `${label}: ${value}` : value
          doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor(INK)
          const height = doc.heightOfString(text, { width: colW })
          doc.text(text, x, top, { width: colW })
          top += height + 3
        }
        return top
      }
      const buyerEnd = block(LEFT, 'Received From', [
        ['', receiptText(receipt.buyer.name, 80), true],
        ['Email', receiptText(receipt.buyer.email, 120)],
        ['Phone', receiptText(receipt.buyer.phone, 30)],
        ['Team', receiptText(receipt.buyer.team, 80)],
      ])
      const periodEnd = block(LEFT + WIDTH / 2 + 12, 'Plan Period', [
        ['From', receipt.period.starts_at ? receiptDate(receipt.period.starts_at) : ''],
        ['Until', receipt.period.ends_at ? receiptDate(receipt.period.ends_at) : ''],
        ['', 'No automatic renewal'],
      ])
      y = Math.max(buyerEnd, periodEnd) + 14

      const cols = { item: LEFT + 8, qty: LEFT + 290, unit: LEFT + 345, amount: LEFT + 420 }
      const numW = { qty: 45, unit: 70, amount: WIDTH - 420 - 8 }
      doc.rect(LEFT, y, WIDTH, 22).fill('#f3f4f6')
      doc.font('Helvetica-Bold').fontSize(8.5).fillColor(MUTED)
      doc.text('ITEM', cols.item, y + 7, { width: 270 })
      doc.text('MONTHS', cols.qty, y + 7, { width: numW.qty, align: 'right' })
      doc.text('PER MONTH', cols.unit, y + 7, { width: numW.unit, align: 'right' })
      doc.text('AMOUNT', cols.amount, y + 7, { width: numW.amount, align: 'right' })
      y += 30

      const description = receiptText(receipt.line.description, 120)
      doc.font('Helvetica').fontSize(10).fillColor(INK)
      const lineHeight = doc.heightOfString(description, { width: 270 })
      doc.text(description, cols.item, y, { width: 270 })
      doc.text(String(Number(receipt.line.quantity) || 0), cols.qty, y, { width: numW.qty, align: 'right' })
      doc.text(receipt.line.unit_price === null ? '-' : receiptMoney(receipt.line.unit_price), cols.unit, y, { width: numW.unit, align: 'right' })
      doc.text(receiptMoney(receipt.line.amount), cols.amount, y, { width: numW.amount, align: 'right' })
      y += lineHeight + 10
      rule(y)
      y += 10

      // How the amount paid was reached. A receipt with nothing taken off shows the paid line alone.
      const totalsX = LEFT + 230
      const money = (amount) => (amount < 0 ? `- ${receiptMoney(-amount)}` : receiptMoney(amount))
      const plain = receipt.breakdown.length === 2
      for (const row of receipt.breakdown) {
        if (plain && row.key === 'list') continue
        const strong = row.key === 'paid'
        doc.font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10).fillColor(row.key === 'refunded' ? '#b91c1c' : INK)
        doc.text(receiptText(row.label, 60), totalsX, y, { width: 190 })
        doc.text(money(row.amount), cols.amount - 40, y, { width: numW.amount + 40, align: 'right' })
        y += strong ? 22 : 16
      }
      y += 12

      rule(y)
      y += 14
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('PAYMENT', LEFT, y, { characterSpacing: 0.4 })
      y += 14
      doc.font('Helvetica-Bold').fontSize(12).fillColor(GREEN).text(`Paid${receipt.paid_at ? ` on ${receiptDate(receipt.paid_at)}` : ''}`, LEFT, y, { width: WIDTH })
      y += 18
      doc.font('Helvetica').fontSize(10).fillColor(INK).text(`Payment Method: ${receipt.method}`, LEFT, y, { width: WIDTH })
      y += 15
      if (receipt.provider_ref) {
        doc.text(`Provider Reference: ${receiptText(receipt.provider_ref, 80)}`, LEFT, y, { width: WIDTH })
        y += 15
      }
      if (receipt.refund) {
        const when = receipt.refund.at ? ` on ${receiptDate(receipt.refund.at)}` : ''
        doc.font('Helvetica').fontSize(10).fillColor('#b91c1c').text(`${receipt.refund.full ? 'Refunded in full' : `Refund of ${receiptMoney(receipt.refund.amount)} recorded`}${when}. The money was returned outside the app.`, LEFT, y, { width: WIDTH })
        y += 15
      }
      if (receipt.test_mode) {
        doc.font('Helvetica-Bold').fontSize(10).fillColor('#b91c1c').text('Test payment: made in the payment provider\'s sandbox. No real money moved.', LEFT, y, { width: WIDTH })
        y += 15
      }

      const footerY = doc.page.height - 50 - 34
      rule(footerY)
      doc.font('Helvetica').fontSize(8.5).fillColor(MUTED)
      doc.text('This is a payment receipt, not a tax invoice.', LEFT, footerY + 10, { width: WIDTH, lineBreak: false })
      doc.text(`${receipt.reference} · Plan Purchase ${receipt.purchase_ref} · Amounts in Nepalese Rupees (NPR) · Dates in AD`, LEFT, footerY + 22, { width: WIDTH, lineBreak: false })

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

/** The receipt PDF of one paid purchase: { buffer, filename }. */
async function purchaseReceiptPdf(purchase) {
  const buffer = await drawPurchaseReceipt(buildPurchaseReceipt(purchase))
  return { buffer, filename: `qrcard-plan-receipt-${shortCode(purchase.id)}.pdf` }
}

module.exports = { buildPurchaseReceipt, purchaseReceiptPdf }
