/*
 * Where everything sits on the counter stand. Only arithmetic: no canvas and no DOM, so the
 * layout can be checked in Node with a made-up `measure`. The drawing is in counter-stand.js.
 *
 * All positions are in pixels of the print-resolution canvas. Sizes are written in "units":
 * one unit is 1 mm on A5, and A6 is the same design scaled down by its width.
 */

export const PRINT_DPI = 300

/** Printers cannot be trusted with the outer 3 mm of a sheet, so nothing is placed there. */
export const QUIET_MARGIN_MM = 3

/** Light modules a QR code needs on every side before anything else may start. */
export const QR_QUIET_MODULES = 4

export const PAPERS = [
  { id: "a5", name: "A5", widthMm: 148, heightMm: 210 },
  { id: "a6", name: "A6", widthMm: 105, heightMm: 148 },
]

const DESIGN_WIDTH = 148
const SAFE_INSET = 10
const GAP = 5
const FOOTER_HEIGHT = 7
const QR_MAX = 92
const QR_MIN = 40
const LATIN_LINE = 1.18
// Devanagari carries marks above and below the letters, so its lines are taller.
const NEPALI_LINE = 1.5

export function paperById(id) {
  return PAPERS.find((paper) => paper.id === id) || PAPERS[0]
}

/** The canvas size for a paper at print resolution: A5 is 1748 x 2480, A6 is 1240 x 1748. */
export function paperPixels(paper) {
  return {
    width: Math.round((paper.widthMm / 25.4) * PRINT_DPI),
    height: Math.round((paper.heightMm / 25.4) * PRINT_DPI),
  }
}

/** Text split into whole characters as a reader sees them, so a cut never lands inside a Devanagari cluster. */
function graphemes(text) {
  if (typeof Intl !== "undefined" && Intl.Segmenter) {
    return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (part) => part.segment)
  }
  return Array.from(text)
}

/** `text` cut short with "…" so it is no wider than `maxWidth`. `width(text)` measures. */
export function truncateToWidth(text, maxWidth, width) {
  if (width(text) <= maxWidth) return text
  const parts = graphemes(text)
  while (parts.length > 1) {
    parts.pop()
    const cut = `${parts.join("").trimEnd()}…`
    if (width(cut) <= maxWidth) return cut
  }
  return "…"
}

/** The best split of `words` into two lines: the one whose longer line is shortest. Null when no split fits. */
function twoLines(words, maxWidth, width) {
  let best = null
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")]
    const widest = Math.max(width(lines[0]), width(lines[1]))
    if (widest <= maxWidth && (!best || widest < best.widest)) best = { lines, widest }
  }
  return best ? best.lines : null
}

/**
 * Fits `text` into `maxWidth`: the largest size from `max` down to `min` at which it fits on
 * one line, or (once it has shrunk a little) on two. Text that fits at no size is set at
 * `min` and cut short with "…". Never returns a line wider than `maxWidth`.
 */
export function fitText(text, { maxWidth, max, min, maxLines = 1, measure, weight = 400 }) {
  const value = String(text || "").trim().replace(/\s+/g, " ")
  if (!value) return null
  const words = value.split(" ")
  const widthAt = (size) => (line) => measure(line, { size, weight })

  for (let size = max; size >= min - 0.001; size *= 0.96) {
    const width = widthAt(size)
    if (width(value) <= maxWidth) return { lines: [value], size, weight, truncated: false }
    // Two large lines read better than one small one, but one line wins while the text is still big.
    if (maxLines >= 2 && size <= max * 0.86 && words.length > 1) {
      const lines = twoLines(words, maxWidth, width)
      if (lines) return { lines, size, weight, truncated: false }
    }
  }

  const width = widthAt(min)
  if (maxLines < 2 || words.length < 2 || width(words[0]) > maxWidth) {
    return { lines: [truncateToWidth(value, maxWidth, width)], size: min, weight, truncated: true }
  }
  let count = 1
  while (count < words.length - 1 && width(words.slice(0, count + 1).join(" ")) <= maxWidth) count += 1
  return {
    lines: [words.slice(0, count).join(" "), truncateToWidth(words.slice(count).join(" "), maxWidth, width)],
    size: min,
    weight,
    truncated: true,
  }
}

/**
 * How a QR of `modules` x `modules` sits in a white square of `boxSize` pixels: every module
 * is a whole number of pixels (so edges print sharp) and at least the required quiet zone
 * is left on each side.
 */
export function qrPlacement(boxSize, modules) {
  const module = Math.max(1, Math.floor(boxSize / (modules + QR_QUIET_MODULES * 2)))
  const size = module * modules
  return { module, size, offset: Math.floor((boxSize - size) / 2) }
}

/** A fitted text block placed at `top`; returns it with its box and the y of each line's middle. */
function placeText(id, fit, { top, centerX, lineHeight, measure }) {
  const line = fit.size * lineHeight
  const width = Math.max(...fit.lines.map((text) => measure(text, { size: fit.size, weight: fit.weight })))
  return {
    id,
    ...fit,
    centerX,
    lineYs: fit.lines.map((_, index) => top + line * (index + 0.5)),
    box: { x: centerX - width / 2, y: top, w: width, h: line * fit.lines.length },
  }
}

const blockHeight = (fit, lineHeight) => (fit ? fit.size * lineHeight * fit.lines.length : 0)

/**
 * The whole stand.
 *
 * `paper` is one of PAPERS. `name` is required; `nameNe`, `headline` and `headlineNe` may be
 * empty. `badges` is a list of { id, label, labelNe } (labelNe may be empty). `address` is the
 * small text in the footer and `mark` the brand word beside it.
 * `measure(text, { size, weight })` returns the width of `text` in pixels.
 *
 * Returns pixel positions for every part, plus `boxes`: the outline of each part, top to
 * bottom, which the checks use to prove nothing overlaps or leaves the safe area.
 */
export function layoutStand({ paper, name, nameNe = "", headline = "", headlineNe = "", badges = [], address = "", mark = "QRCard", measure }) {
  const { width, height } = paperPixels(paper)
  const u = width / DESIGN_WIDTH
  const inset = SAFE_INSET * u
  const safe = { x: inset, y: inset, w: width - inset * 2, h: height - inset * 2 }
  const centerX = width / 2

  const nameFit = fitText(name, { maxWidth: safe.w, max: 12 * u, min: 7 * u, maxLines: 2, weight: 700, measure })
    || fitText("QRCard", { maxWidth: safe.w, max: 12 * u, min: 7 * u, weight: 700, measure })
  const nameNeFit = fitText(nameNe, { maxWidth: safe.w, max: 7 * u, min: 4.6 * u, maxLines: 2, weight: 600, measure })
  const headlineFit = fitText(headline, { maxWidth: safe.w, max: 8 * u, min: 5 * u, maxLines: 2, weight: 700, measure })
  const headlineNeFit = fitText(headlineNe, { maxWidth: safe.w, max: 5.4 * u, min: 3.8 * u, maxLines: 2, weight: 500, measure })

  /* Badges: equal cells in one centred row, all labels at one size. */
  let badgeRow = null
  if (badges.length > 0) {
    const cellGap = 2 * u
    const cellW = Math.min(30 * u, (safe.w - cellGap * (badges.length - 1)) / badges.length)
    const sizeFor = (texts, max, min, weight) => {
      let size = max
      while (size > min && texts.some((text) => measure(text, { size, weight }) > cellW)) size = Math.max(min, size * 0.96)
      return size
    }
    const labelSize = sizeFor(badges.map((badge) => badge.label), 3.3 * u, 2.5 * u, 600)
    const neLabels = badges.map((badge) => badge.labelNe || "")
    const hasNe = neLabels.some(Boolean)
    const labelNeSize = sizeFor(neLabels, 3.1 * u, 2.4 * u, 500)
    const icon = 11 * u
    const labelLine = labelSize * 1.3
    const labelNeLine = hasNe ? labelNeSize * NEPALI_LINE : 0
    badgeRow = {
      cellW,
      cellGap,
      icon,
      labelSize,
      labelNeSize,
      labelGap: 1.6 * u,
      labelLine,
      labelNeLine,
      height: icon + 1.6 * u + labelLine + labelNeLine,
      rowW: cellW * badges.length + cellGap * (badges.length - 1),
      items: badges.map((badge) => ({
        id: badge.id,
        label: truncateToWidth(badge.label, cellW, (text) => measure(text, { size: labelSize, weight: 600 })),
        labelNe: badge.labelNe
          ? truncateToWidth(badge.labelNe, cellW, (text) => measure(text, { size: labelNeSize, weight: 500 }))
          : "",
      })),
    }
  }

  /* Heights of everything but the QR, which takes what is left. */
  const nameGap = nameNeFit ? 0.6 * u : 0
  const headGap = headlineFit && headlineNeFit ? 0.4 * u : 0
  const titleH = blockHeight(nameFit, LATIN_LINE) + nameGap + blockHeight(nameNeFit, NEPALI_LINE)
  const headH = blockHeight(headlineFit, LATIN_LINE) + headGap + blockHeight(headlineNeFit, NEPALI_LINE)
  const footerH = FOOTER_HEIGHT * u
  // Gaps: title to QR, QR to headline (when there is one), headline to badges (when there are any), and above the footer.
  const gapCount = 2 + (headH > 0 ? 1 : 0) + (badgeRow ? 1 : 0)
  const fixed = titleH + headH + (badgeRow ? badgeRow.height : 0) + footerH + gapCount * GAP * u
  const qrSize = Math.floor(Math.max(QR_MIN * u, Math.min(QR_MAX * u, safe.w, safe.h - fixed)))
  // Whatever is still free is shared between the top, the gaps and the space above the footer.
  const spare = Math.max(0, safe.h - fixed - qrSize)
  const gap = GAP * u + spare / (gapCount + 1)

  const boxes = []
  let y = safe.y + spare / (gapCount + 1)

  const nameBlock = placeText("name", nameFit, { top: y, centerX, lineHeight: LATIN_LINE, measure })
  boxes.push({ id: "name", ...nameBlock.box })
  y += blockHeight(nameFit, LATIN_LINE)

  let nameNeBlock = null
  if (nameNeFit) {
    y += nameGap
    nameNeBlock = placeText("nameNe", nameNeFit, { top: y, centerX, lineHeight: NEPALI_LINE, measure })
    boxes.push({ id: "nameNe", ...nameNeBlock.box })
    y += blockHeight(nameNeFit, NEPALI_LINE)
  }

  y += gap
  const qr = { x: Math.round(centerX - qrSize / 2), y: Math.round(y), size: qrSize, radius: 4 * u }
  boxes.push({ id: "qr", x: qr.x, y: qr.y, w: qrSize, h: qrSize })
  y = qr.y + qrSize

  let headlineBlock = null
  let headlineNeBlock = null
  if (headH > 0) {
    y += gap
    if (headlineFit) {
      headlineBlock = placeText("headline", headlineFit, { top: y, centerX, lineHeight: LATIN_LINE, measure })
      boxes.push({ id: "headline", ...headlineBlock.box })
      y += blockHeight(headlineFit, LATIN_LINE) + headGap
    }
    if (headlineNeFit) {
      headlineNeBlock = placeText("headlineNe", headlineNeFit, { top: y, centerX, lineHeight: NEPALI_LINE, measure })
      boxes.push({ id: "headlineNe", ...headlineNeBlock.box })
      y += blockHeight(headlineNeFit, NEPALI_LINE)
    }
  }

  if (badgeRow) {
    y += gap
    const left = centerX - badgeRow.rowW / 2
    badgeRow.y = y
    badgeRow.items = badgeRow.items.map((item, index) => {
      const cx = left + badgeRow.cellW * (index + 0.5) + badgeRow.cellGap * index
      const labelY = y + badgeRow.icon + badgeRow.labelGap + badgeRow.labelLine / 2
      return {
        ...item,
        cx,
        iconY: y + badgeRow.icon / 2,
        labelY,
        labelNeY: labelY + badgeRow.labelLine / 2 + badgeRow.labelNeLine / 2,
      }
    })
    boxes.push({ id: "badges", x: left, y, w: badgeRow.rowW, h: badgeRow.height })
    y += badgeRow.height
  }

  /* Footer: pinned to the bottom of the safe area. The address gives way to the brand word. */
  const footerTop = safe.y + safe.h - footerH
  const markSize = 3.2 * u
  const markW = measure(mark, { size: markSize, weight: 700 })
  const addressFit = fitText(address, { maxWidth: safe.w - markW - 4 * u, max: 3.2 * u, min: 2.4 * u, weight: 500, measure })
  const footer = {
    ruleY: footerTop,
    textY: footerTop + 4.4 * u,
    left: safe.x,
    right: safe.x + safe.w,
    address: addressFit ? { text: addressFit.lines[0], size: addressFit.size, weight: 500 } : null,
    mark: { text: mark, size: markSize, weight: 700 },
  }
  boxes.push({ id: "footer", x: safe.x, y: footerTop, w: safe.w, h: footerH })

  return {
    width,
    height,
    unit: u,
    safe,
    name: nameBlock,
    nameNe: nameNeBlock,
    qr,
    headline: headlineBlock,
    headlineNe: headlineNeBlock,
    badges: badgeRow,
    footer,
    boxes,
  }
}
