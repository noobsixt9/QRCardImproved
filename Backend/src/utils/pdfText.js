/*
 * Text in a PDF that may mix Latin and Devanagari (Nepali).
 *
 * The PDF's built-in fonts (Helvetica) draw Latin-1 only. Devanagari needs an embedded font
 * with the OpenType tables that join its letters: conjuncts (क्ष, त्र), matras that move in
 * front of their consonant (कि), the reph (र्क). PDFKit does that shaping through fontkit when
 * it is given such a font, and assets/fonts holds one (Mukta, Devanagari subset, OFL).
 * That font has no Latin letters or digits, so a line is cut into runs by script: Devanagari
 * runs are drawn with Mukta, everything else with Helvetica, on one shared baseline.
 *
 * If the font files are not there, `devanagariFonts()` is null and callers stay in English:
 * Nepali is never drawn with a font that cannot shape it.
 *
 *   const writer = createWriter(doc)             // registers the fonts on this document
 *   writer.draw('भुक्तानीको रसिद RCT-AB12', x, y, { size: 12, bold: true, width, align })
 *   writer.height(text, { size, width })          // how tall draw() will be
 */
const fs = require('fs')
const path = require('path')

const FONT_DIR = path.join(__dirname, '..', '..', 'assets', 'fonts')
const FONT_FILES = { regular: 'Mukta-Devanagari-Regular.woff', bold: 'Mukta-Devanagari-Bold.woff' }

// Devanagari, the Vedic and extended blocks, and the joiners that control its conjuncts.
const DEVANAGARI_CHAR = /[ऀ-ॿ꣠-ꣿ᳐-᳿‌‍]/
// What Helvetica can draw: printable Latin-1, and the few typographic marks PDFKit maps for it.
const LATIN_CHAR = /[\x20-\x7e\xa0-\xff–—‘’“”•…]/

let cached

/** The two font files as buffers, read once: { regular, bold }, or null when either is missing. */
function devanagariFonts(dir = FONT_DIR) {
  if (dir === FONT_DIR && cached !== undefined) return cached
  let fonts = null
  try {
    fonts = { regular: fs.readFileSync(path.join(dir, FONT_FILES.regular)), bold: fs.readFileSync(path.join(dir, FONT_FILES.bold)) }
  } catch {
    fonts = null
  }
  if (dir === FONT_DIR) cached = fonts
  return fonts
}

/** True when Nepali can be drawn properly on this server. */
const canDrawDevanagari = (dir) => Boolean(devanagariFonts(dir))

/**
 * One line of text made drawable: collapses white space and drops every character neither
 * font has (other scripts, emoji, control characters). With `devanagari: false` Devanagari is
 * dropped too. Capped at `max` characters.
 */
function drawable(value, { devanagari = true, max = 400 } = {}) {
  const raw = String(value ?? '').replace(/\s+/g, ' ').trim()
  let out = ''
  for (const char of raw) {
    if (LATIN_CHAR.test(char) || (devanagari && DEVANAGARI_CHAR.test(char))) out += char
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max)
}

/**
 * Cuts text into runs by script: [{ text, devanagari }]. A space belongs to the run before it
 * (both fonts have one), so a run never starts with a space except at the very start.
 */
function splitRuns(text) {
  const runs = []
  for (const char of String(text ?? '')) {
    const last = runs[runs.length - 1]
    const devanagari = char === ' ' ? (last ? last.devanagari : false) : DEVANAGARI_CHAR.test(char)
    if (last && last.devanagari === devanagari) last.text += char
    else runs.push({ text: char, devanagari })
  }
  return runs
}

const hasDevanagari = (text) => DEVANAGARI_CHAR.test(String(text ?? ''))

/**
 * A writer for one PDFKit document. `fonts` is { regular, bold } buffers for Devanagari
 * (default: the files in assets/fonts) or null to draw Latin only.
 */
function createWriter(doc, { fonts = devanagariFonts(), latin = 'Helvetica', latinBold = 'Helvetica-Bold' } = {}) {
  const devanagari = Boolean(fonts)
  if (devanagari) {
    doc.registerFont('QR-Devanagari', fonts.regular)
    doc.registerFont('QR-Devanagari-Bold', fonts.bold)
  }
  const fontFor = (run, bold) => (run.devanagari ? (bold ? 'QR-Devanagari-Bold' : 'QR-Devanagari') : (bold ? latinBold : latin))
  const clean = (text) => drawable(text, { devanagari, max: 2000 })

  /** The width of one line of text at `size`. */
  function width(text, { size = 10, bold = false, characterSpacing = 0 } = {}) {
    let total = 0
    for (const run of splitRuns(clean(text))) {
      doc.font(fontFor(run, bold)).fontSize(size)
      // Letter-spacing is for Latin capitals only: it pulls Devanagari clusters apart.
      total += doc.widthOfString(run.text, { characterSpacing: run.devanagari ? 0 : characterSpacing })
    }
    return total
  }

  /** The text as lines no wider than `maxWidth` (word wrap; a single long word is left whole). */
  function lines(text, { size = 10, bold = false, width: maxWidth, characterSpacing = 0 } = {}) {
    const value = clean(text)
    if (!value) return []
    if (!maxWidth) return [value]
    const out = []
    let line = ''
    for (const word of value.split(' ')) {
      const candidate = line ? `${line} ${word}` : word
      if (line && width(candidate, { size, bold, characterSpacing }) > maxWidth) {
        out.push(line)
        line = word
      } else {
        line = candidate
      }
    }
    if (line) out.push(line)
    return out
  }

  /** Line height: Helvetica's own for a Latin line, roomier when the line has Devanagari marks above and below. */
  const lineHeight = (text, size) => size * (hasDevanagari(text) ? 1.5 : 1.156)

  /** How tall `draw` will make this text. */
  function height(text, options = {}) {
    const size = options.size || 10
    return lines(text, options).reduce((sum, line) => sum + lineHeight(line, size), 0)
  }

  /**
   * Draws text with its top at `y` (as doc.text does). Options: size, bold, color, width
   * (wraps, and is what `align` is measured in), align ('left' | 'right' | 'center'),
   * characterSpacing (Latin runs only), wrap (false keeps one line). Returns the height used.
   */
  function draw(text, x, y, { size = 10, bold = false, color, width: maxWidth, align = 'left', characterSpacing = 0, wrap = true } = {}) {
    const all = wrap ? lines(text, { size, bold, width: maxWidth, characterSpacing }) : [clean(text)].filter(Boolean)
    let top = y
    for (const line of all) {
      const lineWidth = width(line, { size, bold, characterSpacing })
      let cursor = x
      if (maxWidth && align === 'right') cursor = x + maxWidth - lineWidth
      else if (maxWidth && align === 'center') cursor = x + (maxWidth - lineWidth) / 2
      // Every run sits on the baseline Helvetica would use for this line, whatever its font.
      doc.font(bold ? latinBold : latin).fontSize(size)
      const pad = hasDevanagari(line) ? size * 0.2 : 0
      const baseline = top + pad + (doc._font.ascender / 1000) * size
      for (const run of splitRuns(line)) {
        doc.font(fontFor(run, bold)).fontSize(size)
        if (color) doc.fillColor(color)
        const spacing = run.devanagari ? 0 : characterSpacing
        doc.text(run.text, cursor, baseline, { lineBreak: false, baseline: 'alphabetic', characterSpacing: spacing })
        cursor += doc.widthOfString(run.text, { characterSpacing: spacing })
      }
      top += lineHeight(line, size)
    }
    return top - y
  }

  return { devanagari, width, lines, height, draw }
}

module.exports = { createWriter, devanagariFonts, canDrawDevanagari, drawable, splitRuns, hasDevanagari, FONT_DIR, FONT_FILES }
