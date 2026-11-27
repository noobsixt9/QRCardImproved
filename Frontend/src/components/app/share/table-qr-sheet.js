import QRCode from "qrcode"
import { PRINT_DPI, qrPlacement } from "./counter-stand-layout.js"
import { imagesPdf } from "./pdf-image.js"
import { SCAN_LINE, SHEET, layoutTent, paginate, sheetGrid, tableScanUrl, tentSizeById } from "./table-qr-layout.js"
import { styledQrImage } from "./qr-design"

/*
 * Table tents and stickers: A4 sheets of 6 or 12, each with the business name, the table's
 * label in large type, the table's own QR code and "Scan to see the menu and order" in
 * English and Nepali. Drawn on a canvas at print resolution one sheet at a time, like the
 * event badges, and written out as one PDF with a page per sheet.
 * A tent is white with dark text whatever the app's theme is: it is printed material.
 *
 * Nothing here imports the app (only the layout maths, the PDF writer and the QR library),
 * and the canvas comes from the caller, so the same code draws in a browser and in Node.
 * Fonts must be ready before drawing: the tab awaits them (counter-stand.js loadFonts).
 */

const FONT = '"Geist Variable", "Noto Sans Devanagari Variable", "Mukta", sans-serif'
const INK = "#121a16"
const MUTED = "#55605a"
const QR_INK = "#0b0f0d"
const BORDER = "rgba(18,26,22,0.16)"
const GUIDE = "#c4cbc7"
const JPEG_QUALITY = 0.92
/** Sharper than a phone needs, small enough to redraw at once. */
export const PREVIEW_DPI = 110

const fontOf = (size, weight) => `${weight} ${size}px ${FONT}`

/** Every word the sheets print, for waiting on the fonts. */
export function tentText(tables, businessName = "") {
  return [businessName, SCAN_LINE.en, SCAN_LINE.ne, ...tables.map((table) => table.label)].filter(Boolean).join(" ")
}

/**
 * The QR for one address. Level Q survives a scuffed or wiped-down print; an unusually long
 * address would make that code too dense for a sticker, so it falls back to level M.
 */
export function tableQrModules(url) {
  const sturdy = QRCode.create(url, { errorCorrectionLevel: "Q" }).modules
  return sturdy.size <= 45 ? sturdy : QRCode.create(url, { errorCorrectionLevel: "M" }).modules
}

function drawBlock(ctx, block, color) {
  ctx.fillStyle = color
  ctx.font = fontOf(block.size, block.weight)
  block.lines.forEach((line, index) => ctx.fillText(line, block.x, block.lineYs[index]))
}

function roundedRect(ctx, x, y, w, h, radius) {
  ctx.beginPath()
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius)
  else ctx.rect(x, y, w, h)
}

function drawTent(ctx, cell, table, { businessName, scanUrl, dpi, qrImages = null }) {
  const modules = tableQrModules(tableScanUrl(scanUrl, table.id))
  const styledImg = qrImages ? qrImages[table.id] : null
  const measure = (text, { size, weight }) => {
    ctx.font = fontOf(size, weight)
    return ctx.measureText(text).width
  }
  const layout = layoutTent({ cell, businessName, label: table.label, modules: modules.size, measure, dpi })

  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  if (layout.name) drawBlock(ctx, layout.name, MUTED)
  drawBlock(ctx, layout.label, INK)

  /* The QR on its own white square with a hairline border. The square is the code's quiet zone. */
  const { qr } = layout
  ctx.fillStyle = "#ffffff"
  roundedRect(ctx, qr.x, qr.y, qr.size, qr.size, qr.radius)
  ctx.fill()
  ctx.strokeStyle = BORDER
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

  if (layout.captionEn) drawBlock(ctx, layout.captionEn, INK)
  if (layout.captionNe) drawBlock(ctx, layout.captionNe, MUTED)
}

/**
 * Draws one sheet onto `canvas`, resizing it to A4 at `dpi`. `tables` are the tents of this
 * sheet (at most the size's count), each { id, label }. Empty places are left blank.
 * `scanUrl` is the profile's short scan address (<site>/s/<username>).
 */
export function drawTableSheet(canvas, { tables, sizeId, businessName = "", scanUrl, dpi = PRINT_DPI, qrImages = null }) {
  const size = tentSizeById(sizeId)
  const grid = sheetGrid(size, dpi)
  // Resizing clears the canvas and resets its state.
  canvas.width = grid.width
  canvas.height = grid.height
  const ctx = canvas.getContext("2d")
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, grid.width, grid.height)

  /* Light dashed cut guides along every line of the grid, its outer edge included. */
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

  tables.slice(0, size.perPage).forEach((table, index) => {
    drawTent(ctx, grid.cells[index], table, { businessName, scanUrl, dpi, qrImages })
  })
}

/**
 * The styled code for every table, keyed by table id, for drawing in the account's saved style.
 * Returns null without a design (the sheet then draws the plain modules). A code that fails to
 * render is left out, so that one tent falls back to the plain modules.
 */
export async function tableQrImages({ tables, scanUrl, design, size = 500 }) {
  if (!design) return null
  const entries = await Promise.all(
    tables.map(async (table) => {
      try { return [table.id, await styledQrImage(design, tableScanUrl(scanUrl, table.id), { size })] }
      catch { return null }
    }),
  )
  return Object.fromEntries(entries.filter(Boolean))
}

const browserCanvas = () => document.createElement("canvas")

/** A canvas as JPEG bytes, in a browser. */
async function browserJpeg(canvas) {
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((made) => (made ? resolve(made) : reject(new Error("Could not make the image."))), "image/jpeg", JPEG_QUALITY)
  })
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * The whole set as the bytes of one PDF, a page per sheet, each exactly A4 so it prints at
 * true size. One canvas is reused: a sheet is drawn, turned into JPEG bytes and the next is
 * drawn over it. `onProgress(done, total)` is called after every sheet.
 * `makeCanvas` and `toJpeg` exist so the same code runs outside a browser.
 */
export async function tablesPdfBytes({
  tables, sizeId, businessName = "", scanUrl, title = "", design = null, onProgress = () => {}, makeCanvas = browserCanvas, toJpeg = browserJpeg,
}) {
  const sheets = paginate(tables, tentSizeById(sizeId))
  if (sheets.length === 0) throw new Error("There are no tables to print.")
  const canvas = makeCanvas()
  const pages = []
  // One styled image per table, made once for the whole document.
  const qrImages = await tableQrImages({ tables, scanUrl, design })
  try {
    for (const sheet of sheets) {
      drawTableSheet(canvas, { tables: sheet, sizeId, businessName, scanUrl, qrImages })
      pages.push({ jpeg: await toJpeg(canvas), widthMm: SHEET.widthMm, heightMm: SHEET.heightMm })
      onProgress(pages.length, sheets.length)
      // Lets the page repaint (the progress text) before the next sheet.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  } finally {
    // Frees the sheet-sized bitmap at once instead of waiting for it to be collected.
    canvas.width = 0
    canvas.height = 0
  }
  return imagesPdf({ pages, title })
}
