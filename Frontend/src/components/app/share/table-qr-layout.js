/*
 * Table QR codes: the list of tables a restaurant manages, the address each table's code
 * holds, and where everything sits on a printed A4 sheet of table tents or stickers.
 * Only arithmetic and strings: no canvas and no DOM, so it can be checked in Node with a
 * made-up `measure` (table-qr-layout.test.js). The drawing is in table-qr-sheet.js; the
 * sheet grid, the text fitting and the QR rules are the event badges' and the counter stand's.
 */
import { paginate, qrBoxSize, sheetGrid, SHEET, SHEET_MARGIN_MM } from "./badge-layout.js"
import { PRINT_DPI, fitText } from "./counter-stand-layout.js"

export { SHEET, SHEET_MARGIN_MM, paginate, sheetGrid }

export const MAX_TABLES = 60
export const TABLE_LABEL_MAX = 20
export const TABLE_PARAM = "t"

/** The two sheet layouts: 6 tents a page (large, for a stand) or 12 stickers a page. */
export const TENT_SIZES = [
  { id: "6", perPage: 6, cols: 2, rows: 3, widthMm: 95, heightMm: 90 },
  { id: "12", perPage: 12, cols: 3, rows: 4, widthMm: 63, heightMm: 68 },
]

/** Nothing is printed this close to a cut line, so a cut that wanders does not clip a tent. */
export const TENT_INSET_MM = 4

/* The line under the code, in both languages. It is printed material: it does not follow the interface language. */
export const SCAN_LINE = {
  en: "Scan to see the menu and order",
  ne: "मेनु हेर्न र अर्डर गर्न स्क्यान गर्नुहोस्",
}

const LATIN_LINE = 1.18
// Devanagari carries marks above and below the letters, so its lines are taller.
const NEPALI_LINE = 1.5
const lineHeightOf = (text) => (/\p{Script=Devanagari}/u.test(text) ? NEPALI_LINE : LATIN_LINE)

export function tentSizeById(id) {
  return TENT_SIZES.find((size) => size.id === String(id)) || TENT_SIZES[0]
}

/** How many sheets `count` tables take at a size. */
export const tentSheetCount = (count, sizeId) => Math.ceil(count / tentSizeById(sizeId).perPage)

/* ---------- the list of tables ---------- */

const ID = /^[A-Za-z0-9_-]{1,24}$/
const ID_LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"
const clean = (value) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "")

/** The tables of a stored `business` object as [{ id, label }], leaving out anything unusable. */
export function readTables(business) {
  const seen = new Set()
  const out = []
  for (const entry of Array.isArray(business?.tables) ? business.tables : []) {
    const id = typeof entry?.id === "string" ? entry.id : ""
    const label = clean(entry?.label).slice(0, TABLE_LABEL_MAX)
    if (!ID.test(id) || !label || seen.has(id)) continue
    seen.add(id)
    out.push({ id, label })
    if (out.length >= MAX_TABLES) break
  }
  return out
}

/**
 * A short id for a new table: 4 letters and digits that are easy to tell apart, not used by
 * any table in `taken`. Short, because it is part of what the QR code has to hold.
 * `random()` returns a number in [0, 1).
 */
export function newTableId(taken = [], random = Math.random) {
  const used = new Set(taken)
  for (let attempt = 0; attempt < 500; attempt += 1) {
    let id = ""
    for (let i = 0; i < 4; i += 1) id += ID_LETTERS[Math.floor(random() * ID_LETTERS.length) % ID_LETTERS.length]
    if (!used.has(id)) return id
  }
  // 31^4 ids and at most 60 tables: only reached with a broken `random`.
  let n = 1
  while (used.has(`t${n}`)) n += 1
  return `t${n}`
}

/**
 * "Tables 1 to 12": adds the numbered tables from `from` to `to` (either order) with labels
 * like "Table 4". A label the list already has is not added twice, and the list never grows
 * past MAX_TABLES. Returns { tables, added, skipped, full } with the new list.
 */
export function addTableRange(tables, { prefix = "Table", from, to }, random = Math.random) {
  const start = Math.floor(Number(from))
  const end = Math.floor(Number(to))
  const list = [...tables]
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < 0 || Math.abs(end - start) > 999) {
    return { tables: list, added: 0, skipped: 0, full: false }
  }
  const word = clean(prefix)
  const have = new Set(list.map((table) => table.label.toLowerCase()))
  let added = 0
  let skipped = 0
  let full = false
  for (let n = Math.min(start, end); n <= Math.max(start, end); n += 1) {
    const label = `${word ? `${word} ` : ""}${n}`.slice(0, TABLE_LABEL_MAX)
    if (have.has(label.toLowerCase())) { skipped += 1; continue }
    if (list.length >= MAX_TABLES) { full = true; break }
    list.push({ id: newTableId(list.map((table) => table.id), random), label })
    have.add(label.toLowerCase())
    added += 1
  }
  return { tables: list, added, skipped, full }
}

/** Problems in a list being edited: { [id]: "empty" | "long" | "duplicate" }. Empty when all is well. */
export function tableProblems(tables) {
  const problems = {}
  const seen = new Map()
  for (const table of tables) {
    const label = clean(table.label)
    if (!label) problems[table.id] = "empty"
    else if (label.length > TABLE_LABEL_MAX) problems[table.id] = "long"
    else if (seen.has(label.toLowerCase())) problems[table.id] = "duplicate"
    else seen.set(label.toLowerCase(), table.id)
  }
  return problems
}

/** The list as it is sent to the server: labels tidied. */
export const cleanTables = (tables) => tables.map((table) => ({ id: table.id, label: clean(table.label) }))

export const sameTables = (a, b) => JSON.stringify(cleanTables(a)) === JSON.stringify(cleanTables(b))

/**
 * The address a table's code holds: the profile's short scan address with the table
 * attached, <site>/s/<username>?t=<id>. Opening it is counted as a scan of the printed QR,
 * and the profile then shows "You are at <label>".
 */
export function tableScanUrl(scanUrl, tableId) {
  return `${scanUrl}${scanUrl.includes("?") ? "&" : "?"}${TABLE_PARAM}=${encodeURIComponent(tableId)}`
}

/* ---------- one tent on the sheet ---------- */

const blockHeight = (fit) => (fit ? fit.size * fit.lineHeight * fit.lines.length : 0)

function place(id, fit, top, centerX, measure) {
  const line = fit.size * fit.lineHeight
  const width = Math.max(...fit.lines.map((text) => measure(text, { size: fit.size, weight: fit.weight })))
  return {
    id,
    lines: fit.lines,
    size: fit.size,
    weight: fit.weight,
    truncated: fit.truncated,
    x: centerX,
    lineYs: fit.lines.map((_, index) => top + line * (index + 0.5)),
    box: { x: centerX - width / 2, y: top, w: width, h: line * fit.lines.length },
  }
}

/**
 * One table tent inside its `cell`, everything centred and stacked: the business name
 * (small), the table label (large: it is what staff and guests look for), the QR code, and
 * the scan line in English with Nepali under it.
 *
 * `modules` is the side of the QR symbol in modules. `measure(text, { size, weight })`
 * returns a width in pixels. The texts shrink in steps until the code still gets its full
 * size (never under 25 mm across, with its quiet zone) inside the cell.
 *
 * Returns pixel positions for every part, plus `safe` (the area content may use), `boxes`
 * (the outline of each part) and `fits`, which the checks use to prove nothing overlaps,
 * leaves the cell or nears a cut.
 */
export function layoutTent({ cell, businessName = "", label, captionEn = SCAN_LINE.en, captionNe = SCAN_LINE.ne, modules, measure, dpi = PRINT_DPI }) {
  const u = dpi / 25.4
  const inset = TENT_INSET_MM * u
  const safe = { x: cell.x + inset, y: cell.y + inset, w: cell.w - inset * 2, h: cell.h - inset * 2 }
  const large = cell.w / u > 80
  const centerX = cell.x + cell.w / 2
  const smallestQr = qrBoxSize(modules, 0, dpi)
  const gaps = { afterName: 1 * u, afterLabel: (large ? 3 : 1.6) * u, afterQr: (large ? 3 : 1.6) * u, betweenCaptions: 0.4 * u }

  const attempt = (scale) => {
    const fitOne = (text, max, min, weight, maxLines = 1) => {
      const fit = fitText(text, { maxWidth: safe.w, max: max * scale, min: Math.min(min, max * scale), maxLines, weight, measure })
      return fit ? { ...fit, lineHeight: lineHeightOf(text) } : null
    }
    const name = fitOne(businessName, (large ? 4.4 : 3.1) * u, (large ? 2.8 : 2.2) * u, 600)
    const tableLabel = fitOne(label, (large ? 15 : 9.6) * u, (large ? 6 : 4.2) * u, 700) || fitOne("?", 9 * u, 4 * u, 700)
    const en = fitOne(captionEn, (large ? 3.6 : 2.5) * u, (large ? 2.6 : 1.9) * u, 600, 2)
    const ne = fitOne(captionNe, (large ? 3.4 : 2.4) * u, (large ? 2.5 : 1.85) * u, 500, 2)
    const height = blockHeight(name) + (name ? gaps.afterName : 0)
      + blockHeight(tableLabel) + gaps.afterLabel
      + gaps.afterQr + blockHeight(en) + (en && ne ? gaps.betweenCaptions : 0) + blockHeight(ne)
    return { name, tableLabel, en, ne, height }
  }

  let texts = null
  for (const scale of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) {
    texts = attempt(scale)
    if (texts.height + smallestQr <= safe.h) break
  }

  const size = qrBoxSize(modules, Math.min(safe.w, safe.h - texts.height, (large ? 50 : 34) * u), dpi)
  let y = safe.y + Math.max(0, (safe.h - texts.height - size) / 2)
  const boxes = []
  let nameBlock = null
  if (texts.name) {
    nameBlock = place("name", texts.name, y, centerX, measure)
    boxes.push({ id: "name", ...nameBlock.box })
    y += blockHeight(texts.name) + gaps.afterName
  }
  const labelBlock = place("label", texts.tableLabel, y, centerX, measure)
  boxes.push({ id: "label", ...labelBlock.box })
  y += blockHeight(texts.tableLabel) + gaps.afterLabel

  const qr = { x: Math.round(centerX - size / 2), y: Math.round(y), size, radius: 1.4 * u }
  boxes.push({ id: "qr", x: qr.x, y: qr.y, w: size, h: size })
  y = qr.y + size + gaps.afterQr

  let enBlock = null
  let neBlock = null
  if (texts.en) {
    enBlock = place("captionEn", texts.en, y, centerX, measure)
    boxes.push({ id: "captionEn", ...enBlock.box })
    y += blockHeight(texts.en) + (texts.ne ? gaps.betweenCaptions : 0)
  }
  if (texts.ne) {
    neBlock = place("captionNe", texts.ne, y, centerX, measure)
    boxes.push({ id: "captionNe", ...neBlock.box })
    y += blockHeight(texts.ne)
  }

  return { cell, safe, large, name: nameBlock, label: labelBlock, qr, captionEn: enBlock, captionNe: neBlock, boxes, fits: y <= safe.y + safe.h + 0.5 }
}
