/* Run with: node --test src/utils/pdfText.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const zlib = require('zlib')
const PDFDocument = require('pdfkit')
const fontkit = require('fontkit')
const pdfText = require('./pdfText')
const { generateReceiptPDF, receiptLanguage, receiptDate, receiptValue, receiptText } = require('./pdf')
const { buildReceipt, receiptPdf } = require('../modules/orders/order.receipt')
const en = require('../i18n/receipts.en')
const ne = require('../i18n/receipts.ne')

const DEVANAGARI = /[ऀ-ॿ]/
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(',')
const EMPTY_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'qrcard-nofont-'))

/** Every stream of a PDF, inflated, as one latin1 string: enough to look for font names and operators. */
function inflated(buffer) {
  const text = buffer.toString('latin1')
  let out = text
  for (const match of text.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try { out += zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1') } catch { /* not deflated */ }
  }
  return out
}

const ORDER = {
  id: '0b3f8f4e-2a11-4c8e-9d1b-3f6f0a1c2d3e', created_at: new Date('2026-11-20T05:00:00Z'), status: 'PENDING', quantity: 100,
  design_config: { product_type: 'PAPER_PACK', paper_type: 'Standard' }, delivery_zone: 'KATHMANDU_VALLEY',
  notes: 'Product: Standard Paper Pack. Name: आरव श्रेष्ठ. Address: नयाँ बानेश्वर. Phone: 9800000000. Notes: None',
  payment_method: 'COD', payment_status: 'UNPAID', total_amount: 90000,
}

test('the Devanagari font is on this server, is the OFL Mukta subset, and can shape conjuncts', () => {
  const fonts = pdfText.devanagariFonts()
  assert.ok(fonts, 'assets/fonts/Mukta-Devanagari-*.woff are missing: Nepali PDFs fall back to English')
  assert.ok(fs.existsSync(path.join(pdfText.FONT_DIR, 'OFL.txt')), 'the font licence must ship with the font')
  for (const [weight, name] of [['regular', 'Mukta-Regular'], ['bold', 'Mukta-Bold']]) {
    const font = fontkit.create(fonts[weight])
    assert.equal(font.postscriptName, name)
    const features = new Set(font.GSUB.featureList.map((feature) => feature.tag))
    for (const needed of ['akhn', 'rphf', 'half', 'pres', 'abvs', 'blws', 'psts']) assert.ok(features.has(needed), `${name} lacks ${needed}`)
    // क्ष (क + ् + ष) becomes ONE glyph, and the i-matra is drawn BEFORE its consonant.
    assert.equal(font.layout('क्ष').glyphs.length, 1)
    const ki = font.layout('कि').glyphs.map((glyph) => glyph.id)
    assert.equal(ki.length, 2)
    assert.equal(ki[1], font.glyphForCodePoint(0x915).id, 'the consonant comes second on the page')
    // The reph: र + ् + क is two glyphs with the र mark after the क.
    assert.equal(font.layout('र्क').glyphs.length, 2)
    assert.equal(font.layout('र्क').glyphs[0].id, font.glyphForCodePoint(0x915).id)
    // It is the Devanagari subset: no Latin letters, which is why runs are split by script.
    assert.equal(font.hasGlyphForCodePoint(0x41), false)
  }
})

test('text is cut into runs by script, with spaces kept on the run before them', () => {
  assert.deepEqual(pdfText.splitRuns('QRCard अर्डर #AB12 पुष्टि भयो।'), [
    { text: 'QRCard ', devanagari: false },
    { text: 'अर्डर ', devanagari: true },
    { text: '#AB12 ', devanagari: false },
    { text: 'पुष्टि भयो।', devanagari: true },
  ])
  assert.deepEqual(pdfText.splitRuns(''), [])
  assert.deepEqual(pdfText.splitRuns('Rs. 1,500.00'), [{ text: 'Rs. 1,500.00', devanagari: false }])
  // The joiner that makes र्‍य stays inside its Devanagari run.
  assert.equal(pdfText.splitRuns('गर्‍यो').length, 1)
})

test('only what a font can draw is kept: other scripts, emoji and control characters are dropped', () => {
  assert.equal(pdfText.drawable('  आरव \n श्रेष्ठ\t(Aarav)  '), 'आरव श्रेष्ठ (Aarav)')
  assert.equal(pdfText.drawable('Aarav 😀 山田 \u0000‮'), 'Aarav')
  assert.equal(pdfText.drawable('आरव Aarav', { devanagari: false }), 'Aarav')
  assert.equal(pdfText.drawable('x'.repeat(50), { max: 10 }).length, 10)
  assert.equal(pdfText.drawable(null), '')
})

test('the writer measures, wraps and draws mixed text without throwing', () => {
  const doc = new PDFDocument({ size: 'A4' })
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const writer = pdfText.createWriter(doc)
  assert.equal(writer.devanagari, true)
  const text = 'छापिएका कागजका भिजिटिङ कार्ड - Standard कागज (टिम अर्डर, 3 जना सदस्य)'
  assert.ok(writer.width(text, { size: 10 }) > 200)
  const lines = writer.lines(text, { size: 10, width: 150 })
  assert.ok(lines.length >= 2)
  assert.equal(lines.join(' '), text, 'wrapping loses nothing')
  for (const line of lines.slice(0, -1)) assert.ok(writer.width(line, { size: 10 }) <= 150)
  assert.ok(writer.height(text, { size: 10, width: 150 }) > writer.height('Standard', { size: 10, width: 150 }))
  assert.equal(writer.height('', { size: 10 }), 0)
  assert.ok(writer.draw(text, 50, 50, { size: 10, width: 150, align: 'right' }) > 0)
  // Latin-only lines keep Helvetica's own line height, so English documents do not move.
  assert.ok(Math.abs(writer.height('Payment Receipt', { size: 10 }) - 11.56) < 0.01)
  doc.end()
})

test('without the font files the writer is Latin only and Nepali is not attempted', () => {
  assert.equal(pdfText.devanagariFonts(EMPTY_DIR), null)
  assert.equal(pdfText.canDrawDevanagari(EMPTY_DIR), false)
  assert.equal(receiptLanguage('ne', EMPTY_DIR), 'en')
  assert.equal(receiptLanguage('ne'), 'ne')
  for (const other of ['en', undefined, null, 'fr', '', {}]) assert.equal(receiptLanguage(other), 'en')
  const doc = new PDFDocument()
  doc.on('data', () => {})
  const writer = pdfText.createWriter(doc, { fonts: null })
  assert.equal(writer.devanagari, false)
  assert.deepEqual(writer.lines('आरव Aarav', { size: 10 }), ['Aarav'])
  doc.end()
})

test('both receipt dictionaries carry the same keys and {placeholders}', () => {
  assert.deepEqual(Object.keys(en).filter((key) => !(key in ne)), [])
  assert.deepEqual(Object.keys(ne).filter((key) => !(key in en)), [])
  for (const key of Object.keys(en)) {
    assert.ok(en[key] && ne[key], key)
    assert.equal(placeholders(ne[key]), placeholders(en[key]), key)
    assert.ok(!/[०-९]/.test(ne[key]), `Devanagari digit in ${key}`)
  }
})

test('LEGAL: neither language calls the receipt an invoice, and each says once that it is not one', () => {
  for (const [dict, invoice] of [[en, /invoice/i], [ne, /invoice|बीजक|बिजक|इन्भ्वाइस/i]]) {
    const naming = Object.entries(dict).filter(([, text]) => invoice.test(text)).map(([key]) => key)
    assert.deepEqual(naming, ['footer.notInvoice'])
  }
  assert.equal(en['footer.notInvoice'], 'This is a payment receipt, not a tax invoice.')
  assert.match(ne['footer.notInvoice'], /होइन।$/)
  assert.ok(!/VAT/i.test(Object.entries(en).filter(([key]) => key !== 'buyer.pan').map(([, text]) => text).join(' ')), 'no VAT wording beyond the buyer\'s own number')
})

test('the receipt is worded in the language asked for; the numbers are the same in both', () => {
  const now = new Date('2026-11-23T05:00:00Z')
  const english = buildReceipt(ORDER, now)
  const nepali = buildReceipt(ORDER, now, 'ne')
  assert.equal(english.method, 'Cash on Delivery')
  assert.equal(english.line.description, 'Printed Paper Visiting Cards - Standard Paper')
  assert.equal(english.delivery.zone, 'Kathmandu Valley (Outside Ring Road)')
  assert.equal(nepali.method, 'क्यास अन डेलिभरी')
  assert.equal(nepali.line.description, 'छापिएका कागजका भिजिटिङ कार्ड - Standard कागज')
  assert.equal(nepali.delivery.zone, 'काठमाडौं उपत्यका (रिङरोडबाहिर)')
  for (const key of ['reference', 'order_ref', 'total', 'delivery_fee', 'paid', 'cancelled']) assert.deepEqual(nepali[key], english[key], key)
  assert.deepEqual(nepali.line.amount, english.line.amount)
  assert.deepEqual(nepali.buyer, english.buyer)
  assert.deepEqual(buildReceipt(ORDER, now, 'fr'), english)
  const team = buildReceipt({ ...ORDER, team_id: 't', team_members: [1], coupon_code: 'X1', coupon_discount: 1000, credit_used: 500, total_amount: 88500 }, now, 'ne')
  assert.match(team.line.description, /\(टिम अर्डर, 1 जना सदस्य\)$/)
  assert.deepEqual(team.discounts.map((d) => d.label), ['कुपन X1', 'रेफरल क्रेडिट'])
})

test('dates stay AD with Latin digits in both languages', () => {
  const at = new Date('2026-11-22T20:00:00Z') // already the 23rd in Nepal
  assert.equal(receiptDate(at), '23 Nov 2026 (AD)')
  assert.equal(receiptDate(at, 'ne'), '23 नोभेम्बर 2026 (AD)')
  assert.equal(receiptDate(null, 'ne'), '-')
  assert.equal(receiptDate('nonsense', 'ne'), '-')
})

test('what the buyer typed: Nepali is printed when it can be drawn, a note otherwise', () => {
  const note = '(note)'
  assert.equal(receiptValue('आरव श्रेष्ठ', 80, { devanagari: true, note }), 'आरव श्रेष्ठ')
  assert.equal(receiptValue('आरव श्रेष्ठ', 80, { devanagari: false, note }), note)
  assert.equal(receiptValue('Aarav 山田太郎山田太郎山田太郎', 80, { devanagari: true, note }), note)
  assert.equal(receiptValue('Aarav', 80, { devanagari: false, note }), 'Aarav')
  assert.equal(receiptValue('', 80, { devanagari: true, note }), '')
  // The Latin-only rule other callers rely on is unchanged.
  assert.equal(receiptText('आरव श्रेष्ठ'), '(Not in Latin script - see the order in QRCard)')
})

test('the Nepali receipt PDF embeds the Devanagari font; the English one of a Latin order does not', async () => {
  const nepali = await receiptPdf(ORDER, 'ne')
  assert.equal(nepali.lang, 'ne')
  assert.equal(nepali.filename, 'qrcard-payment-receipt-0B3F8F4E.pdf')
  assert.equal(nepali.buffer.subarray(0, 5).toString(), '%PDF-')
  const neText = inflated(nepali.buffer)
  assert.match(neText, /Mukta-Bold/)
  assert.match(neText, /Mukta-Regular/)
  assert.match(neText, /Helvetica/)
  assert.match(nepali.buffer.toString('latin1'), /\/Lang \(ne-NP\)/)

  const latinOrder = { ...ORDER, notes: 'Product: Standard Paper Pack. Name: Aarav Shrestha. Address: Baneshwor. Phone: 9800000000. Notes: None' }
  const english = await receiptPdf(latinOrder)
  assert.equal(english.lang, 'en')
  assert.ok(!/Mukta/.test(inflated(english.buffer)), 'an all-Latin English receipt carries no extra font')
  assert.match(english.buffer.toString('latin1'), /\/Lang \(en-GB\)/)

  // Asked for Nepali where the font is missing: an English receipt, never boxes.
  const fallback = await generateReceiptPDF(buildReceipt(ORDER, new Date(), receiptLanguage('ne', EMPTY_DIR)), { lang: 'ne', fontDir: EMPTY_DIR })
  assert.equal(fallback.subarray(0, 5).toString(), '%PDF-')
  assert.ok(!/Mukta/.test(inflated(fallback)))
  assert.match(fallback.toString('latin1'), /\/Lang \(en-GB\)/)
})
