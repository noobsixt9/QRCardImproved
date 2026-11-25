/*
 * Where everything sits on a sheet of event name badges. Only arithmetic: no canvas and no
 * DOM, so the layout can be checked in Node with a made-up `measure`. The drawing is in
 * badge-sheet.js; the text fitting and the QR rules are the counter stand's.
 *
 * A sheet is A4 portrait with the badges in a centred grid that touches edge to edge, so one
 * cut separates two badges. All positions are in pixels of the canvas, which is `dpi` dots
 * per inch (print resolution unless a smaller preview is asked for).
 */
import { PRINT_DPI, QR_QUIET_MODULES, fitText, truncateToWidth } from "./counter-stand-layout.js"

export const SHEET = { widthMm: 210, heightMm: 297 }

/** The two badge sizes. 90 x 65 mm fits the common name-badge holders. */
export const BADGE_SIZES = [
  { id: "8", perPage: 8, cols: 2, rows: 4, widthMm: 90, heightMm: 65 },
  { id: "6", perPage: 6, cols: 2, rows: 3, widthMm: 95, heightMm: 85 },
]

export const MAX_BADGES = 200
/** The printed code itself (without its white border) is never smaller than this. */
export const QR_MIN_MM = 25
/** Printers cannot be trusted with the outer edge of a sheet, so the grid keeps this far from it. */
export const SHEET_MARGIN_MM = 8
/** Nothing is printed this close to a cut line, so a cut that wanders does not clip a badge. */
export const BADGE_INSET_MM = 5

const BAND_INSET_MM = 3
const LATIN_LINE = 1.18
// Devanagari carries marks above and below the letters, so its lines are taller.
const NEPALI_LINE = 1.5

export function badgeSizeById(id) {
  return BADGE_SIZES.find((size) => size.id === String(id)) || BADGE_SIZES[0]
}

const lineHeightOf = (text) => (/\p{Script=Devanagari}/u.test(text) ? NEPALI_LINE : LATIN_LINE)

/** `people` cut into sheets of the size's badge count. */
export function paginate(people, size) {
  const pages = []
  for (let i = 0; i < people.length; i += size.perPage) pages.push(people.slice(i, i + size.perPage))
  return pages
}

/**
 * The sheet: its pixel size, one cell per badge (left to right, top to bottom) and the cut
 * guides, which are the grid's own lines including its outer edge.
 */
export function sheetGrid(size, dpi = PRINT_DPI) {
  const px = dpi / 25.4
  const width = Math.round(SHEET.widthMm * px)
  const height = Math.round(SHEET.heightMm * px)
  const left = (SHEET.widthMm - size.cols * size.widthMm) / 2
  const top = (SHEET.heightMm - size.rows * size.heightMm) / 2
  // Grid lines are rounded once, so neighbouring cells share exactly the same edge.
  const xs = Array.from({ length: size.cols + 1 }, (_, i) => Math.round((left + i * size.widthMm) * px))
  const ys = Array.from({ length: size.rows + 1 }, (_, i) => Math.round((top + i * size.heightMm) * px))

  const cells = []
  for (let row = 0; row < size.rows; row++) {
    for (let col = 0; col < size.cols; col++) {
      cells.push({ x: xs[col], y: ys[row], w: xs[col + 1] - xs[col], h: ys[row + 1] - ys[row] })
    }
  }
  const guides = [
    ...xs.map((x) => ({ x1: x, y1: ys[0], x2: x, y2: ys.at(-1) })),
    ...ys.map((y) => ({ x1: xs[0], y1: y, x2: xs.at(-1), y2: y })),
  ]
  return { width, height, pxPerMm: px, marginMm: { x: left, y: top }, cells, guides }
}

/**
 * The side of the white square a code of `modules` x `modules` is printed on: every module a
 * whole number of pixels, the full quiet zone on each side, the code itself at least
 * QR_MIN_MM across, and as close to `preferred` pixels as those rules allow.
 */
export function qrBoxSize(modules, preferred, dpi = PRINT_DPI) {
  const smallest = Math.ceil((QR_MIN_MM * dpi) / 25.4 / modules)
  const module = Math.max(smallest, Math.floor(preferred / (modules + QR_QUIET_MODULES * 2)))
  return module * (modules + QR_QUIET_MODULES * 2)
}

const blockHeight = (fit) => (fit ? fit.size * fit.lineHeight * fit.lines.length : 0)

/** The name and the line under it, fitted to `width` and, by shrinking, to `height`. */
function fitTexts({ name, title, width, height, nameMax, u, measure }) {
  const attempt = (scale, maxLines) => {
    const fitOne = (text, max, min, weight) => {
      const fit = fitText(text, { maxWidth: width, max: max * scale, min: min * Math.min(1, scale + 0.2), maxLines, weight, measure })
      return fit ? { ...fit, lineHeight: lineHeightOf(text) } : null
    }
    const nameFit = fitOne(name, nameMax, 3.8 * u, 700) || fitOne("QRCard", nameMax, 3.8 * u, 700)
    const titleFit = fitOne(title, 3.9 * u, 2.8 * u, 500)
    const gap = titleFit ? 1.4 * u : 0
    return { nameFit, titleFit, gap, height: blockHeight(nameFit) + gap + blockHeight(titleFit) }
  }
  let best = null
  for (const maxLines of [2, 1]) {
    for (const scale of [1, 0.88, 0.76, 0.64, 0.52]) {
      best = attempt(scale, maxLines)
      if (best.height <= height) return best
    }
  }
  return best
}

/** A fitted block placed with its top at `top`; `anchorX` is its left edge or its middle. */
function place(id, fit, { top, anchorX, align, measure }) {
  const line = fit.size * fit.lineHeight
  const width = Math.max(...fit.lines.map((text) => measure(text, { size: fit.size, weight: fit.weight })))
  return {
    id,
    lines: fit.lines,
    size: fit.size,
    weight: fit.weight,
    truncated: fit.truncated,
    align,
    x: anchorX,
    lineYs: fit.lines.map((_, index) => top + line * (index + 0.5)),
    box: { x: align === "center" ? anchorX - width / 2 : anchorX, y: top, w: width, h: line * fit.lines.length },
  }
}

/**
 * One badge inside its `cell`.
 *
 * A wide badge (the 90 x 65 one) puts the name and the line under it on the left and the
 * code on the right; a taller one stacks them, name on top. A band along the top carries the
 * event name; without one it is a thin stripe of the accent colour.
 * `modules` is the side of the QR symbol in modules. `measure(text, { size, weight })`
 * returns a width in pixels.
 *
 * Returns pixel positions for every part, plus `safe` (the area content may use) and `boxes`
 * (the outline of each part), which the checks use to prove nothing overlaps or nears a cut.
 */
export function layoutBadge({ cell, name, title = "", eventName = "", modules, measure, dpi = PRINT_DPI }) {
  const u = dpi / 25.4
  const inset = BADGE_INSET_MM * u
  const bandInset = BAND_INSET_MM * u
  const event = String(eventName || "").trim().replace(/\s+/g, " ")

  const band = {
    x: cell.x + bandInset,
    y: cell.y + bandInset,
    w: cell.w - bandInset * 2,
    h: (event ? 9 : 1.6) * u,
    radius: (event ? 1.6 : 0.8) * u,
    text: null,
  }
  if (event) {
    const size = 3.5 * u
    const weight = 600
    const maxWidth = band.w - 6 * u
    const fit = fitText(event, { maxWidth, max: size, min: 2.5 * u, weight, measure })
    band.text = {
      text: truncateToWidth(fit.lines[0], maxWidth, (text) => measure(text, { size: fit.size, weight })),
      size: fit.size,
      weight,
      x: cell.x + cell.w / 2,
      y: band.y + band.h / 2,
    }
  }

  const top = band.y + band.h + 3 * u
  const safe = { x: cell.x + inset, y: top, w: cell.w - inset * 2, h: cell.y + cell.h - inset - top }
  const gap = 4 * u
  const smallestQr = qrBoxSize(modules, 0, dpi)
  const boxes = [{ id: "band", x: band.x, y: band.y, w: band.w, h: band.h }]
  const wide = cell.w / cell.h > 1.25
  let nameBlock
  let titleBlock = null
  let qr

  if (wide) {
    const size = qrBoxSize(modules, Math.min(safe.h, 34 * u), dpi)
    const textW = safe.w - size - gap
    const texts = fitTexts({ name, title, width: textW, height: safe.h, nameMax: 7.4 * u, u, measure })
    let y = safe.y + (safe.h - texts.height) / 2
    nameBlock = place("name", texts.nameFit, { top: y, anchorX: safe.x, align: "left", measure })
    y += blockHeight(texts.nameFit) + texts.gap
    if (texts.titleFit) titleBlock = place("title", texts.titleFit, { top: y, anchorX: safe.x, align: "left", measure })
    qr = { x: Math.round(safe.x + safe.w - size), y: Math.round(safe.y + (safe.h - size) / 2), size }
  } else {
    const texts = fitTexts({ name, title, width: safe.w, height: safe.h - smallestQr - gap, nameMax: 8.4 * u, u, measure })
    const size = qrBoxSize(modules, Math.min(safe.w, safe.h - texts.height - gap, 42 * u), dpi)
    const centerX = cell.x + cell.w / 2
    let y = safe.y + (safe.h - texts.height - gap - size) / 2
    nameBlock = place("name", texts.nameFit, { top: y, anchorX: centerX, align: "center", measure })
    y += blockHeight(texts.nameFit) + texts.gap
    if (texts.titleFit) {
      titleBlock = place("title", texts.titleFit, { top: y, anchorX: centerX, align: "center", measure })
      y += blockHeight(texts.titleFit)
    }
    qr = { x: Math.round(centerX - size / 2), y: Math.round(y + gap), size }
  }

  boxes.push({ id: "name", ...nameBlock.box })
  if (titleBlock) boxes.push({ id: "title", ...titleBlock.box })
  boxes.push({ id: "qr", x: qr.x, y: qr.y, w: qr.size, h: qr.size })
  qr.radius = 1.6 * u

  return { cell, safe, wide, band, name: nameBlock, title: titleBlock, qr, boxes }
}
