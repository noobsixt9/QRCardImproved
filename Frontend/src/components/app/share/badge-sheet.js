import QRCode from "qrcode"
import { readableOn } from "@/data/theme"
import { BADGE_SIZES, SHEET, badgeSizeById, layoutBadge, paginate, sheetGrid } from "./badge-layout"
import { STAND_STYLES, canvasBlob, loadFonts } from "./counter-stand"
import { PRINT_DPI, qrPlacement } from "./counter-stand-layout"
import { imagesPdf } from "./pdf-image"
import { styledQrImage } from "./qr-design"

/*
 * Event name badges: A4 sheets of 8 or 6 badges, each with a person's name, the line under
 * it and a QR to their card. Drawn on a canvas at print resolution like the counter stand,
 * one sheet at a time, and written out as one PDF with a page per sheet.
 * The badge is white with dark text whatever the app's theme is: it is printed material.
 */

const FONT = '"Geist Variable", "Noto Sans Devanagari Variable", "Mukta", sans-serif'
const QR_INK = "#0b0f0d"
const JPEG_QUALITY = 0.92
const PAPER = STAND_STYLES[0]
const GUIDE = "#c4cbc7"
/** Sharper than a phone needs, small enough to redraw on every keystroke. */
export const PREVIEW_DPI = 110

/* Accent colours offered for the band. The first is the default. */
export const BADGE_ACCENTS = [PAPER.accent, "#121a16", "#4f46e5", "#0ea5e9", "#d97706", "#e11d48"]

export { BADGE_SIZES }

const fontOf = (size, weight) => `${weight} ${size}px ${FONT}`
const accentOf = (value) => (/^#[0-9a-f]{6}$/i.test(String(value || "")) ? value : BADGE_ACCENTS[0])

/**
 * The QR for one address. Level Q survives a scuffed print; a long pasted address would
 * make that code too dense for a badge, so it falls back to level M.
 */
function qrModules(url) {
  const sturdy = QRCode.create(url, { errorCorrectionLevel: "Q" }).modules
  return sturdy.size <= 45 ? sturdy : QRCode.create(url, { errorCorrectionLevel: "M" }).modules
}

function drawText(ctx, block, color) {
  ctx.fillStyle = color
  ctx.font = fontOf(block.size, block.weight)
  ctx.textAlign = block.align
  block.lines.forEach((line, index) => ctx.fillText(line, block.x, block.lineYs[index]))
}

function drawBadge(ctx, cell, person, { eventName, accent, dpi, qrImages = null }) {
  const modules = qrModules(person.url)
  const styledImg = qrImages ? qrImages[person.url] : null
  const measure = (text, { size, weight }) => {
    ctx.font = fontOf(size, weight)
    return ctx.measureText(text).width
  }
  const layout = layoutBadge({ cell, name: person.name, title: person.title, eventName, modules: modules.size, measure, dpi })

  const { band, qr } = layout
  ctx.fillStyle = accent
  ctx.beginPath()
  ctx.roundRect(band.x, band.y, band.w, band.h, band.radius)
  ctx.fill()
  ctx.textBaseline = "middle"
  if (band.text) {
    ctx.fillStyle = readableOn(accent)
    ctx.font = fontOf(band.text.size, band.text.weight)
    ctx.textAlign = "center"
    ctx.fillText(band.text.text, band.text.x, band.text.y)
  }

  drawText(ctx, layout.name, PAPER.ink)
  if (layout.title) drawText(ctx, layout.title, PAPER.muted)

  /* The QR on its own white square with a hairline border. The square is the code's quiet zone. */
  ctx.fillStyle = "#ffffff"
  ctx.beginPath()
  ctx.roundRect(qr.x, qr.y, qr.size, qr.size, qr.radius)
  ctx.fill()
  ctx.strokeStyle = PAPER.panelBorder
  ctx.lineWidth = Math.max(1, dpi / 250)
  ctx.stroke()
  if (styledImg) {
    // The styled code carries its own quiet margin, so it fills the white panel.
    ctx.drawImage(styledImg, qr.x, qr.y, qr.size, qr.size)
  } else {
    const placed = qrPlacement(qr.size, modules.size)
    ctx.fillStyle = QR_INK
    for (let row = 0; row < modules.size; row++) {
      for (let col = 0; col < modules.size; col++) {
        if (modules.get(row, col)) {
          ctx.fillRect(qr.x + placed.offset + col * placed.module, qr.y + placed.offset + row * placed.module, placed.module, placed.module)
        }
      }
    }
  }
}

/**
 * Draws one sheet onto `canvas`, resizing it to A4 at `dpi`. `people` are the badges of this
 * sheet (at most the size's count), each { name, title, url }. Empty places are left blank.
 * Fonts must already be loaded (see `loadBadgeFonts`).
 */
export function drawBadgeSheet(canvas, { people, sizeId, eventName = "", accent, dpi = PRINT_DPI, qrImages = null }) {
  const size = badgeSizeById(sizeId)
  const grid = sheetGrid(size, dpi)
  // Resizing clears the canvas and resets its state.
  canvas.width = grid.width
  canvas.height = grid.height
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, grid.width, grid.height)

  /* Light cut guides along every edge of the grid. */
  ctx.strokeStyle = GUIDE
  ctx.lineWidth = Math.max(1, Math.round(dpi / 150))
  ctx.setLineDash([dpi / 12, dpi / 16])
  for (const line of grid.guides) {
    ctx.beginPath()
    ctx.moveTo(line.x1, line.y1)
    ctx.lineTo(line.x2, line.y2)
    ctx.stroke()
  }
  ctx.setLineDash([])

  people.slice(0, size.perPage).forEach((person, index) => {
    drawBadge(ctx, grid.cells[index], person, { eventName, accent: accentOf(accent), dpi, qrImages })
  })
}

/**
 * The styled code for every badge, keyed by its profile URL, for drawing in the account's saved
 * style. Returns null without a design. A code that fails is left out so that badge falls back
 * to the plain modules.
 */
export async function badgeQrImages({ people, design, size = 500 }) {
  if (!design) return null
  const urls = [...new Set(people.map((person) => person.url).filter(Boolean))]
  const entries = await Promise.all(
    urls.map(async (url) => {
      try { return [url, await styledQrImage(design, url, { size })] }
      catch { return null }
    }),
  )
  return Object.fromEntries(entries.filter(Boolean))
}

/** Waits for the bundled faces for exactly the words these badges print, Devanagari included. */
export function loadBadgeFonts(people, eventName = "") {
  return loadFonts([eventName, ...people.flatMap((person) => [person.name, person.title])].filter(Boolean).join(" "))
}

/** How many sheets `count` badges take at a size. */
export const sheetCount = (count, sizeId) => Math.ceil(count / badgeSizeById(sizeId).perPage)

/**
 * The whole set as one PDF, a page per sheet, each exactly A4 so it prints at true size.
 *
 * One canvas is reused: a sheet is drawn, turned into JPEG bytes and the next is drawn over
 * it, so memory holds one full-size sheet and the finished pages' compressed bytes, never a
 * canvas per page. `onProgress(done, total)` is called after every sheet. `isCancelled()` is
 * asked between sheets; when it says yes the work stops and null is returned.
 */
export async function badgesPdf({ people, sizeId, eventName = "", accent, title = "", design = null, onProgress = () => {}, isCancelled = () => false }) {
  const size = badgeSizeById(sizeId)
  const sheets = paginate(people, size)
  if (sheets.length === 0) throw new Error("There is nobody to print a badge for.")
  await loadBadgeFonts(people, eventName)
  if (isCancelled()) return null
  // One styled image per person, made once for the whole document.
  const qrImages = await badgeQrImages({ people, design })

  const canvas = document.createElement("canvas")
  const pages = []
  try {
    for (const sheet of sheets) {
      drawBadgeSheet(canvas, { people: sheet, sizeId, eventName, accent, qrImages })
      const image = await canvasBlob(canvas, "image/jpeg", JPEG_QUALITY)
      pages.push({ jpeg: new Uint8Array(await image.arrayBuffer()), widthMm: SHEET.widthMm, heightMm: SHEET.heightMm })
      onProgress(pages.length, sheets.length)
      // Lets the page repaint (the progress bar, the Cancel button) before the next sheet.
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (isCancelled()) return null
    }
  } finally {
    // Frees the sheet-sized bitmap at once instead of waiting for it to be collected.
    canvas.width = 0
    canvas.height = 0
  }
  return new Blob([imagesPdf({ pages, title })], { type: "application/pdf" })
}
