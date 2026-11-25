const zlib = require('zlib')
const PDFDocument = require('pdfkit')

function dataUrlToBuffer(dataUrl) {
  if (!dataUrl) return null
  const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '')
  return Buffer.from(base64, 'base64')
}

async function fetchImageBuffer(url) {
  if (!url) return null
  if (url.startsWith('data:')) return dataUrlToBuffer(url)
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const arrayBuffer = await response.arrayBuffer()
    return Buffer.from(arrayBuffer)
  } catch {
    return null
  }
}

/**
 * Generates a print-ready PDF business card (3.5" × 2" = 252pt × 144pt).
 * Respects the user's actual design_config: themeColor, layout, fontStyle, cornerStyle, showLogo.
 */
function generateCardPDF(profile, qrDataUrl, designConfig = {}) {
  return new Promise(async (resolve, reject) => {
    try {
      const themeColor  = designConfig.theme_color  || '#6366f1'
      const layout      = designConfig.layout       || 'standard'
      const fontStyle   = designConfig.font_style   || 'modern'
      const showLogo    = designConfig.show_logo !== false

      // PDFKit only supports built-in fonts: Helvetica (sans), Times-Roman (serif), Courier (mono)
      const fontFace = fontStyle === 'classic' ? 'Times-Roman'
        : fontStyle === 'mono'    ? 'Courier'
        : 'Helvetica'
      const fontBold = fontStyle === 'classic' ? 'Times-Bold'
        : fontStyle === 'mono'    ? 'Courier-Bold'
        : 'Helvetica-Bold'

      // Business card: 3.5" × 2" at 72dpi = 252pt × 144pt
      const W = 252
      const H = 144

      const doc = new PDFDocument({ size: [W, H], margin: 0 })

      const chunks = []
      doc.on('data',  (chunk) => chunks.push(chunk))
      doc.on('end',   () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      // ── Background ──
      doc.rect(0, 0, W, H).fill('#ffffff')

      // ── Left accent stripe ──
      doc.rect(0, 0, 5, H).fill(themeColor)

      // ── Top-right soft glow (translucent rect simulation) ──
      doc.save()
      doc.opacity(0.06)
      doc.circle(W, 0, 90).fill(themeColor)
      doc.restore()

      // ── Logo label (top-left above name) ──
      if (showLogo) {
        doc.font(fontBold).fontSize(6.5)
          .fillColor(themeColor)
          .text('QR CARD', 18, 12, { characterSpacing: 1.5 })
      }

      // ── Name ──
      doc.font(fontBold).fontSize(13)
        .fillColor('#0f172a')
        .text(profile.full_name || 'QRCard User', 18, showLogo ? 22 : 14, { width: 155, lineBreak: false })

      // ── Title · Company ──
      const roleText = [profile.job_title, profile.company].filter(Boolean).join(' · ')
      if (roleText) {
        doc.font(fontFace).fontSize(7.5)
          .fillColor('#64748b')
          .text(roleText, 18, showLogo ? 38 : 30, { width: 155, lineBreak: false })
      }

      // ── Divider line ──
      const divY = showLogo ? 50 : 42
      doc.moveTo(18, divY).lineTo(46, divY)
        .strokeColor(themeColor).lineWidth(1.5).stroke()

      // ── Contact rows (standard layout only) ──
      if (layout === 'standard') {
        const contacts = [
          profile.phone        && `${profile.phone}`,
          profile.public_email && `${profile.public_email}`,
          profile.website      && `${(profile.website).replace(/^https?:\/\//, '')}`,
        ].filter(Boolean)

        contacts.forEach((line, i) => {
          const cy = divY + 8 + i * 14
          // dot bullet in accent color
          doc.circle(22, cy + 3, 2.5).fill(themeColor)
          doc.font(fontFace).fontSize(7)
            .fillColor('#475569')
            .text(line, 30, cy, { width: 140, lineBreak: false })
        })
      }

      // ── Profile URL ──
      const urlY = H - 16
      doc.font(fontBold).fontSize(7)
        .fillColor(themeColor)
        .text(`qrcard.dev/u/${profile.username || ''}`, 18, urlY, { width: 150, lineBreak: false })

      // ── QR code (right side, vertically centered) ──
      const qrBuffer = dataUrlToBuffer(qrDataUrl)
      const qrSize   = 64
      const qrX      = W - qrSize - 12
      const qrY      = (H - qrSize) / 2

      if (qrBuffer) {
        // White background rect behind QR
        doc.rect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8)
          .fill('#ffffff')
        // Thin accent border
        doc.rect(qrX - 4, qrY - 4, qrSize + 8, qrSize + 8)
          .strokeColor(themeColor).lineWidth(1).stroke()
        doc.image(qrBuffer, qrX, qrY, { width: qrSize, height: qrSize })
      }

      // ── SCAN ME label under QR ──
      doc.font(fontBold).fontSize(5.5)
        .fillColor(themeColor)
        .text('SCAN ME', qrX - 4, qrY + qrSize + 6, {
          width: qrSize + 8,
          align: 'center',
          characterSpacing: 1,
        })

      // ── Card border ──
      doc.rect(0, 0, W, H)
        .strokeColor('#e2e8f0').lineWidth(0.5).stroke()

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

/* ───────────────────────── Print-ready file for custom designs ─────────────────────────
 *
 * The card editor draws each side at 300 dpi with 3 mm of bleed already added:
 * 1050 x 600 px of card plus 36 px on every side = 1122 x 672 px. Those two images
 * go onto a two-page PDF (front, back) with crop marks and the page boxes a print
 * shop's software reads. The images are RGB, and the file says so.
 */

const PX_TO_PT = 72 / 300
const PRINT = {
  IMAGE_W: 1122,
  IMAGE_H: 672,
  BLEED_PX: 36,
  // One image may not be larger than this. An 8-bit RGBA picture of this size cannot
  // exceed about 3.03 MB even when it does not compress at all.
  MAX_IMAGE_BYTES: 3.2 * 1024 * 1024,
  TRIM_W: 252, // 3.5 in
  TRIM_H: 144, // 2 in
  BLEED: 36 * PX_TO_PT, // 8.64 pt = 3.05 mm, exactly the 36 px the image carries
  SLUG: 30, // room outside the bleed for crop marks and the job line
  MARK_GAP: 11, // crop marks start this far from the trim edge, clear of the bleed
  MARK_LENGTH: 14,
  MARK_WEIGHT: 0.25,
}
PRINT.PAGE_W = PRINT.TRIM_W + 2 * (PRINT.BLEED + PRINT.SLUG) // 329.28 pt
PRINT.PAGE_H = PRINT.TRIM_H + 2 * (PRINT.BLEED + PRINT.SLUG) // 221.28 pt

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_DATA_URL = 'data:image/png;base64,'

const CORNER_LABELS = {
  square: 'Square',
  rounded: 'Rounded (3 mm radius)',
  round: 'Extra Round (6 mm radius)',
}

function badImage(side, reason) {
  const err = new Error(`The ${side} print image was rejected: ${reason}`)
  err.status = 400
  return err
}

/**
 * Turns one print render (a PNG data URL from the editor) into plain RGB pixels.
 * Everything about it is checked here rather than trusted: that it really is a PNG,
 * that it is exactly 1122 x 672, that it is not oversized, and that it decodes fully.
 * Throws an error with status 400 and a readable reason otherwise.
 */
function decodePrintImage(dataUrl, side = 'front') {
  if (typeof dataUrl !== 'string' || !dataUrl) throw badImage(side, 'it is missing.')
  if (!dataUrl.startsWith(PNG_DATA_URL)) throw badImage(side, 'it must be a PNG image.')

  const base64 = dataUrl.slice(PNG_DATA_URL.length)
  if (base64.length > Math.ceil(PRINT.MAX_IMAGE_BYTES / 3) * 4) {
    throw badImage(side, `it is larger than ${(PRINT.MAX_IMAGE_BYTES / 1024 / 1024).toFixed(1)} MB.`)
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw badImage(side, 'it is not valid image data.')

  const png = Buffer.from(base64, 'base64')
  if (png.length < 57 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw badImage(side, 'it must be a PNG image.')

  // The header chunk always comes first: length 13, type IHDR.
  if (png.readUInt32BE(8) !== 13 || png.toString('latin1', 12, 16) !== 'IHDR') throw badImage(side, 'its PNG header is damaged.')
  const width = png.readUInt32BE(16)
  const height = png.readUInt32BE(20)
  const bitDepth = png[24]
  const colorType = png[25]
  const interlace = png[28]
  if (width !== PRINT.IMAGE_W || height !== PRINT.IMAGE_H) {
    throw badImage(side, `it is ${width} x ${height} px, but a print image must be exactly ${PRINT.IMAGE_W} x ${PRINT.IMAGE_H} px.`)
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0) {
    throw badImage(side, 'it must be an 8-bit RGB or RGBA PNG without interlacing.')
  }

  // Collect the compressed pixel data from every IDAT chunk.
  const parts = []
  let offset = 8
  let ended = false
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset)
    const type = png.toString('latin1', offset + 4, offset + 8)
    const start = offset + 8
    if (start + length + 4 > png.length) throw badImage(side, 'the file is cut short.')
    if (type === 'IDAT') parts.push(png.subarray(start, start + length))
    if (type === 'IEND') { ended = true; break }
    offset = start + length + 4
  }
  if (!ended || !parts.length) throw badImage(side, 'the file is cut short.')

  const channels = colorType === 6 ? 4 : 3
  const stride = width * channels
  const expected = (stride + 1) * height
  let raw
  try {
    // The output limit stops a small file from unpacking into something enormous.
    raw = zlib.inflateSync(Buffer.concat(parts), { maxOutputLength: expected })
  } catch {
    throw badImage(side, 'its pixel data could not be read.')
  }
  if (raw.length !== expected) throw badImage(side, 'its pixel data does not match its size.')

  // Undo the per-row PNG filters in place.
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const row = y * (stride + 1) + 1
    const prev = row - (stride + 1)
    if (filter > 4) throw badImage(side, 'its pixel data could not be read.')
    if (filter === 0) continue
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? raw[row + i - channels] : 0
      const b = y > 0 ? raw[prev + i] : 0
      let value
      if (filter === 1) value = a
      else if (filter === 2) value = b
      else if (filter === 3) value = (a + b) >> 1
      else {
        const c = i >= channels && y > 0 ? raw[prev + i - channels] : 0
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        value = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      raw[row + i] = (raw[row + i] + value) & 0xff
    }
  }

  // Plain RGB, with any transparency flattened onto white paper. Printers handle
  // an opaque image far more predictably than one with a transparency mask.
  const rgb = Buffer.allocUnsafe(width * height * 3)
  let out = 0
  for (let y = 0; y < height; y++) {
    let i = y * (stride + 1) + 1
    for (let x = 0; x < width; x++, i += channels) {
      const alpha = channels === 4 ? raw[i + 3] : 255
      if (alpha === 255) {
        rgb[out++] = raw[i]; rgb[out++] = raw[i + 1]; rgb[out++] = raw[i + 2]
      } else {
        const white = 255 - alpha
        rgb[out++] = Math.round((raw[i] * alpha + 255 * white) / 255)
        rgb[out++] = Math.round((raw[i + 1] * alpha + 255 * white) / 255)
        rgb[out++] = Math.round((raw[i + 2] * alpha + 255 * white) / 255)
      }
    }
  }
  return { width, height, rgb }
}

/** Checks both sides and returns their pixels. Throws a 400 error naming the side at fault. */
function decodePrintImages(front, back) {
  return { front: decodePrintImage(front, 'front'), back: decodePrintImage(back, 'back') }
}

// The built-in PDF fonts cover Latin-1 only, so anything else in a label is dropped.
function slugText(value, max = 40) {
  return String(value ?? '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, max)
}

function cornerLabel(corner) {
  return CORNER_LABELS[corner] || 'Not Specified'
}

/** An image PDFKit can place: opaque 8-bit RGB, compressed once, with no transparency mask. */
function rgbImage(image, label) {
  return {
    width: image.width,
    height: image.height,
    label,
    obj: null,
    embed(doc) {
      this.obj = doc.ref({
        Type: 'XObject',
        Subtype: 'Image',
        Width: image.width,
        Height: image.height,
        ColorSpace: 'DeviceRGB',
        BitsPerComponent: 8,
        Filter: 'FlateDecode',
      })
      this.obj.end(zlib.deflateSync(image.rgb, { level: 9 }))
    },
  }
}

function fittedLine(doc, text, centerX, y, maxWidth, size) {
  let fontSize = size
  doc.fontSize(fontSize)
  while (fontSize > 3 && doc.widthOfString(text) > maxWidth) {
    fontSize -= 0.25
    doc.fontSize(fontSize)
  }
  doc.text(text, centerX - doc.widthOfString(text) / 2, y, { lineBreak: false })
}

/**
 * Builds the print-ready PDF: page 1 is the front, page 2 the back.
 *
 * images: { front, back } as returned by decodePrintImages.
 * meta:   { orderId, corner, quantity, paper } — all optional; a file made straight
 *         from the editor has no order and says so.
 *
 * Each page is 329.28 x 221.28 pt: the 252 x 144 pt card (TrimBox), 8.64 pt of bleed
 * around it (BleedBox), and a 30 pt slug holding crop marks and the job line.
 */
function generatePrintPDF(images, meta = {}) {
  return new Promise((resolve, reject) => {
    try {
      const { TRIM_W, TRIM_H, BLEED, SLUG, PAGE_W, PAGE_H, MARK_GAP, MARK_LENGTH, MARK_WEIGHT } = PRINT
      const reference = meta.orderId ? `Order #${String(meta.orderId).slice(0, 8).toUpperCase()}` : 'Not Ordered (Editor Download)'

      const doc = new PDFDocument({
        size: [PAGE_W, PAGE_H],
        margin: 0,
        autoFirstPage: false,
        info: {
          Title: `QRCard Print File - ${reference}`,
          Subject: meta.orderId ? `Order ${meta.orderId}` : 'Business card, front and back',
          Creator: 'QRCard',
          Producer: 'QRCard (PDFKit)',
        },
      })

      const chunks = []
      doc.on('data', (chunk) => chunks.push(chunk))
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      // Trim rectangle, measured from the top-left of the page.
      const left = SLUG + BLEED
      const top = SLUG + BLEED
      const right = left + TRIM_W
      const bottom = top + TRIM_H
      const box = (inset) => [inset, inset, PAGE_W - inset, PAGE_H - inset].map((n) => Math.round(n * 100) / 100)

      const jobLine = [
        'QRCard',
        reference,
        null, // the side goes here
        meta.quantity ? `Qty ${Number(meta.quantity) || 0}` : null,
        meta.paper ? `Paper: ${slugText(meta.paper, 30)}` : null,
        `Corners: ${cornerLabel(meta.corner)}`,
      ]
      const specLine = 'Trim 89 × 51 mm · Bleed 3 mm · 300 dpi · RGB'

      const sides = [['Front', images.front, 'QRCardFront'], ['Back', images.back, 'QRCardBack']]
      for (const [side, image, label] of sides) {
        doc.addPage({ size: [PAGE_W, PAGE_H], margin: 0 })
        // The page is symmetrical, so these boxes read the same from either corner.
        doc.page.dictionary.data.BleedBox = box(SLUG)
        doc.page.dictionary.data.TrimBox = box(SLUG + BLEED)

        // The artwork fills the bleed box exactly, which keeps it at a true 300 dpi.
        doc.image(rgbImage(image, label), SLUG, SLUG, { width: TRIM_W + 2 * BLEED, height: TRIM_H + 2 * BLEED })

        // Crop marks at the four trim corners, starting outside the bleed.
        doc.lineWidth(MARK_WEIGHT).strokeColor('#000000')
        for (const x of [left, right]) {
          doc.moveTo(x, top - MARK_GAP).lineTo(x, top - MARK_GAP - MARK_LENGTH).stroke()
          doc.moveTo(x, bottom + MARK_GAP).lineTo(x, bottom + MARK_GAP + MARK_LENGTH).stroke()
        }
        for (const y of [top, bottom]) {
          doc.moveTo(left - MARK_GAP, y).lineTo(left - MARK_GAP - MARK_LENGTH, y).stroke()
          doc.moveTo(right + MARK_GAP, y).lineTo(right + MARK_GAP + MARK_LENGTH, y).stroke()
        }

        // The job line sits in the bottom slug, between the two lower crop marks.
        const centerX = PAGE_W / 2
        const maxWidth = TRIM_W - 12
        const slugTop = bottom + BLEED
        doc.font('Helvetica').fillColor('#000000')
        fittedLine(doc, jobLine.map((part, i) => (i === 2 ? side : part)).filter(Boolean).join(' · '), centerX, slugTop + 7, maxWidth, 5)
        fittedLine(doc, specLine, centerX, slugTop + 15, maxWidth, 5)
        if (meta.orderId) {
          fittedLine(doc, `Order ID ${slugText(meta.orderId, 40)} · ${side}`, centerX, SLUG - 14, maxWidth, 4.5)
        }
      }

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

/* ── Payment receipt ─────────────────────────────────────────────────────── */

const { createWriter, canDrawDevanagari, drawable } = require('./pdfText')
const { translator } = require('../i18n/translate')

const receiptWords = translator({ en: require('../i18n/receipts.en'), ne: require('../i18n/receipts.ne') })

/**
 * The language a receipt asked for in `lang` is really drawn in: Nepali only when it was
 * asked for AND the Devanagari font is on this server (assets/fonts); English otherwise.
 */
function receiptLanguage(lang, fontDir) {
  return lang === 'ne' && canDrawDevanagari(fontDir) ? 'ne' : 'en'
}

// The built-in PDF fonts cover Latin-1 only. Text in another script (Devanagari, say)
// cannot be drawn with them, so it is replaced by a short note instead of being printed as
// gibberish. (The receipt itself draws Devanagari when the font for it is installed: see
// receiptValue below. This function is the Latin-only rule, kept for callers that have no font.)
function receiptText(value, max = 160) {
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  const latin = raw.replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/\s+/g, ' ').trim()
  if (latin.length < raw.length / 2) return '(Not in Latin script - see the order in QRCard)'
  return latin.slice(0, max)
}

/**
 * Something the buyer typed, made drawable. With the Devanagari font a Nepali name or
 * address is printed as written; characters of any other script are dropped, and when that
 * loses more than half of the text a note is printed in its place.
 */
function receiptValue(value, max, { devanagari, note }) {
  if (!devanagari) {
    const text = receiptText(value, max)
    return text === '(Not in Latin script - see the order in QRCard)' ? note : text
  }
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!raw) return ''
  const kept = drawable(raw, { devanagari: true, max })
  return kept.length < raw.length / 2 ? note : kept
}

function receiptMoney(paisa) {
  if (!Number.isFinite(Number(paisa))) return '-'
  return `Rs. ${(Number(paisa) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

const RECEIPT_MONTHS_NE = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर']

// Dates are AD (Gregorian), on the Nepal calendar day. In Nepali the month is spelled out
// in Devanagari; the day and the year stay in Latin digits, and the date still says (AD).
function receiptDate(value, lang = 'en') {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return '-'
  if (lang === 'ne') {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'numeric', year: 'numeric', timeZone: 'Asia/Kathmandu' }).formatToParts(date).map((part) => [part.type, part.value]))
    return `${parts.day} ${RECEIPT_MONTHS_NE[Number(parts.month) - 1]} ${parts.year} (AD)`
  }
  return `${new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kathmandu' }).format(date)} (AD)`
}

/**
 * Draws the payment receipt for one order (A4, one page). `receipt` comes from
 * buildReceipt in modules/orders/order.receipt.js, worded in the same `lang`.
 *
 * `lang` "ne" draws the Nepali receipt; it needs the Devanagari font (utils/pdfText.js) and
 * quietly stays English without it, so Nepali is never printed as boxes. `fontDir` is for tests.
 *
 * LEGAL: this document is a payment receipt. It must not carry the words "tax invoice"
 * or "VAT invoice" as a title or description, and it shows no VAT breakdown. The one
 * line that names a tax invoice says that this is not one. The Nepali receipt is a
 * translation of the English one and says nothing more.
 */
function generateReceiptPDF(receipt, { lang: askedLang = 'en', fontDir } = {}) {
  return new Promise((resolve, reject) => {
    try {
      const lang = receiptLanguage(askedLang, fontDir)
      const nepali = lang === 'ne'
      const t = receiptWords(lang)
      const doc = new PDFDocument({
        size: 'A4',
        margin: 50,
        lang: nepali ? 'ne-NP' : 'en-GB',
        info: { Title: t('info.title', { reference: receipt.reference }), Subject: t('info.subject', { order: receipt.order_ref }), Creator: 'QRCard', Producer: 'QRCard (PDFKit)' },
      })
      const chunks = []
      doc.on('data', (chunk) => chunks.push(chunk))
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      // With the font installed, Devanagari the buyer typed is drawn in an English receipt too.
      const writer = createWriter(doc, fontDir ? { fonts: require('./pdfText').devanagariFonts(fontDir) } : undefined)
      const typed = (value, max) => receiptValue(value, max, { devanagari: writer.devanagari, note: t('text.notDrawable') })
      const date = (value) => receiptDate(value, lang)
      // Small labels are capitals with a little letter-spacing in English; Devanagari has neither.
      const label = (text) => (nepali ? text : text.toUpperCase())
      const tracking = nepali ? 0 : 0.4

      const LEFT = 50
      const RIGHT = doc.page.width - 50
      const WIDTH = RIGHT - LEFT
      const INK = '#111827'
      const MUTED = '#6b7280'
      const RULE = '#d1d5db'
      const GREEN = '#15803d'
      const RED = '#b91c1c'

      const rule = (y) => doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(RULE).stroke()

      // ── Heading and the paid / unpaid mark ──
      writer.draw('QRCard', LEFT, 50, { size: 11, bold: true, color: MUTED })
      writer.draw(t('title'), LEFT, nepali ? 60 : 66, { size: 24, bold: true, color: INK })

      const stamp = receipt.paid ? t('stamp.paid') : t('stamp.unpaid')
      const stampColor = receipt.paid ? GREEN : RED
      const stampSize = nepali ? 14 : 16
      const stampW = Math.max(104, writer.width(stamp, { size: stampSize, bold: true }) + 24)
      doc.roundedRect(RIGHT - stampW, 54, stampW, 34, 5).lineWidth(1.6).strokeColor(stampColor).stroke()
      writer.draw(stamp, RIGHT - stampW, nepali ? 60 : 64, { size: stampSize, bold: true, color: stampColor, width: stampW, align: 'center', wrap: false })

      // ── Reference block ──
      let y = 108
      rule(y)
      y += 12
      const meta = [
        [t('meta.receiptNo'), receipt.reference],
        [t('meta.order'), receipt.order_ref],
        [t('meta.receiptDate'), date(receipt.issued_at)],
        [t('meta.orderPlaced'), date(receipt.ordered_at)],
      ]
      const metaW = WIDTH / meta.length
      let metaHeight = 0
      meta.forEach(([name, value], index) => {
        const x = LEFT + index * metaW
        const nameHeight = writer.draw(label(name), x, y, { size: 8, color: MUTED, width: metaW - 8, characterSpacing: tracking })
        const top = y + Math.max(12, nameHeight + 1)
        metaHeight = Math.max(metaHeight, top - y + writer.draw(value, x, top, { size: 10.5, bold: true, color: INK, width: metaW - 8 }))
      })
      y += Math.max(40, metaHeight + 12)
      rule(y)
      y += 16

      // ── Buyer and delivery, side by side ──
      const colW = WIDTH / 2 - 12
      const block = (x, title, rows) => {
        let top = y
        top += Math.max(14, writer.draw(label(title), x, top, { size: 8, color: MUTED, width: colW, characterSpacing: tracking }) + 3)
        const shown = rows.filter(([, value]) => value)
        if (shown.length === 0) {
          return top + Math.max(14, writer.draw(t('block.empty'), x, top, { size: 10, color: MUTED, width: colW }))
        }
        for (const [name, value, bold] of shown) {
          const text = name ? t('block.labelled', { label: name, value }) : value
          top += writer.draw(text, x, top, { size: 10, bold: Boolean(bold), color: INK, width: colW }) + 3
        }
        return top
      }
      const buyerEnd = block(LEFT, t('buyer.title'), [
        ['', typed(receipt.buyer.name, 80), true],
        [t('buyer.company'), typed(receipt.buyer.company, 120)],
        [t('buyer.pan'), typed(receipt.buyer.pan, 20)],
        [t('buyer.phone'), typed(receipt.buyer.phone, 30)],
      ])
      const deliveryEnd = block(LEFT + WIDTH / 2 + 12, t('delivery.title'), [
        ['', typed(receipt.delivery.address, 300)],
        [t('delivery.landmark'), typed(receipt.delivery.landmark, 120)],
        [t('delivery.city'), typed(receipt.delivery.city, 60)],
        [t('delivery.zone'), typed(receipt.delivery.zone, 60)],
      ])
      y = Math.max(buyerEnd, deliveryEnd) + 14

      // ── Order lines ──
      const cols = { item: LEFT + 8, qty: LEFT + 290, unit: LEFT + 345, amount: LEFT + 420 }
      const numW = { qty: 45, unit: 70, amount: WIDTH - 420 - 8 }
      const headH = nepali ? 26 : 22
      doc.rect(LEFT, y, WIDTH, headH).fill('#f3f4f6')
      const head = { size: 8.5, bold: true, color: MUTED, wrap: false }
      const headY = y + (nepali ? 6 : 7)
      writer.draw(t('table.item'), cols.item, headY, { ...head, width: 270 })
      writer.draw(t('table.qty'), cols.qty, headY, { ...head, width: numW.qty, align: 'right' })
      writer.draw(t('table.unit'), cols.unit - 20, headY, { ...head, width: numW.unit + 20, align: 'right' })
      writer.draw(t('table.amount'), cols.amount, headY, { ...head, width: numW.amount, align: 'right' })
      y += headH + 8

      const cell = { size: 10, color: INK }
      const lineHeight = writer.draw(typed(receipt.line.description, 120), cols.item, y, { ...cell, width: 270 })
      writer.draw(String(Number(receipt.line.quantity) || 0), cols.qty, y, { ...cell, width: numW.qty, align: 'right' })
      writer.draw(receipt.line.unit_price === null ? '-' : receiptMoney(receipt.line.unit_price), cols.unit, y, { ...cell, width: numW.unit, align: 'right' })
      writer.draw(receiptMoney(receipt.line.amount), cols.amount, y, { ...cell, width: numW.amount, align: 'right' })
      y += lineHeight + 10
      rule(y)
      y += 10

      const totalsX = LEFT + 290
      const totalsLabelW = 125
      const sumRow = (name, value, bold = false) => {
        const size = bold ? 12 : 10
        const used = Math.max(
          writer.draw(name, totalsX, y, { size, bold, color: INK, width: totalsLabelW }),
          writer.draw(value, cols.amount - 40, y, { size, bold, color: INK, width: numW.amount + 40, align: 'right', wrap: false }),
        )
        y += Math.max(bold ? 20 : 16, used + 3)
      }
      const deliveryText = receipt.delivery_fee === null ? t('sum.deliveryIncluded') : receipt.delivery_fee === 0 ? t('sum.deliveryFree') : receiptMoney(receipt.delivery_fee)
      // Coupon and referral credit, when the order used them (order.receipt.js: `discounts`).
      for (const discount of Array.isArray(receipt.discounts) ? receipt.discounts : []) {
        sumRow(typed(discount.label, 40), `- ${receiptMoney(discount.amount)}`)
      }
      sumRow(t('sum.delivery'), deliveryText)
      y += 2
      doc.moveTo(totalsX, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(RULE).stroke()
      y += 8
      sumRow(t('sum.total'), receipt.total === null ? t('sum.notRecorded') : receiptMoney(receipt.total), true)
      y += 14

      // ── Payment ──
      rule(y)
      y += 14
      y += Math.max(14, writer.draw(label(t('payment.title')), LEFT, y, { size: 8, color: MUTED, characterSpacing: tracking }) + 3)
      const paidOn = receipt.paid_at ? date(receipt.paid_at) : null
      const statusLine = receipt.paid
        ? (receipt.total === 0
          ? (paidOn ? t('payment.nothingOn', { date: paidOn }) : t('payment.nothing'))
          : (paidOn ? t('payment.paidOn', { date: paidOn }) : t('payment.paid')))
        : t('payment.unpaid', { method: receipt.method })
      y += Math.max(18, writer.draw(statusLine, LEFT, y, { size: 12, bold: true, color: receipt.paid ? GREEN : RED, width: WIDTH }) + 4)
      y += Math.max(15, writer.draw(t('payment.method', { method: receipt.method }), LEFT, y, { size: 10, color: INK, width: WIDTH }) + 3)
      if (!receipt.paid) {
        y += Math.max(15, writer.draw(t('payment.due'), LEFT, y, { size: 10, color: MUTED, width: WIDTH }) + 3)
      }
      if (receipt.cancelled) {
        y += Math.max(15, writer.draw(t('payment.cancelled'), LEFT, y, { size: 10, bold: true, color: RED, width: WIDTH }) + 3)
      }

      // ── Footer ──
      const footerY = doc.page.height - 50 - (nepali ? 40 : 34)
      rule(footerY)
      const foot = { size: 8.5, color: MUTED, wrap: false }
      const first = writer.draw(t('footer.notInvoice'), LEFT, footerY + (nepali ? 8 : 10), foot)
      writer.draw(t('footer.line', { reference: receipt.reference, order: receipt.order_ref }), LEFT, footerY + (nepali ? 8 + first : 22), foot)

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

module.exports = { generateCardPDF, generatePrintPDF, generateReceiptPDF, decodePrintImage, decodePrintImages, PRINT, receiptText, receiptMoney, receiptDate, receiptLanguage, receiptValue }
