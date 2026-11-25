/* Shared helpers for the analytics panels: ranges, labels, splitting totals, CSV. */

/**
 * The date ranges offered everywhere scans are charted. The labels here, and the source names,
 * notes and column headings below, are the English the admin pages show; the customer's
 * Analytics page says the same things from the `analytics` namespace (text.js), and
 * text.test.js holds the two to the same English wording.
 */
// english-ok-file: English defaults for the admin pages (see above)
export const RANGES = [
  { days: 7, label: "7 Days", short: "7D" },
  { days: 30, label: "30 Days", short: "30D" },
  { days: 90, label: "90 Days", short: "90D" },
]

export const isRange = (days) => RANGES.some((range) => range.days === days)

/**
 * Where a visit came from, in display order: the label used everywhere and one
 * sentence saying what lands in it. `key` is the value the server stores.
 */
export const SOURCES = [
  { key: "qr", label: "Printed Card QR", note: "Scans of your online QR code." },
  { key: "nfc", label: "NFC Tap", note: "Taps on an NFC card." },
  { key: "link", label: "Shared Link", note: "Your profile link opened directly. QR codes made before the tracking update land here too." },
  { key: "email-sig", label: "Email Signature", note: "Clicks on the link in your email signature." },
  { key: "vcard", label: "Offline Card Link", note: "Opened from the link inside your saved contact." },
  { key: "unknown", label: "Unclassified (Before Tracking Update)", note: "Recorded before visits were told apart by source." },
]

/** One sentence for each headline number, saying exactly what it counts. */
export const METRICS = {
  visits: "One visit is one person opening your profile. Reloads and repeat opens within 30 minutes count once, and your own views are never counted.",
  unique: "Different browsers that visited in this period, however many times each came back.",
  returning: "Visitors seen on more than one day in this period.",
  saves: "Save Contact, counted once per visitor per day, plus every Exchange Contact form sent.",
  clicks: "Clicks on your profile links, counted once per visitor per link every 30 minutes.",
}

/** Why the offline code has no number of its own. */
export const OFFLINE_NOTE =
  "Scans of the offline code cannot be counted, because that code works without the internet. Visits from the link inside the saved contact are counted as Offline Card Link."

/** The server's source rows ([{ key, visits }]) in display order with labels; rarely used sources only when they have visits. */
export function sourceRows(sources = []) {
  const counts = new Map(sources.map((row) => [row.key, row.visits || 0]))
  return SOURCES
    .map((source) => ({ ...source, visits: counts.get(source.key) || 0 }))
    .filter((source) => source.visits > 0 || !["nfc", "unknown"].includes(source.key))
}

const dayFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
const longDayFormat = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short" })

/** "2026-11-12" → "12 Nov" (or "Thu 12 Nov" with `long`). Read as a local date, not UTC. */
export function formatDay(iso, long = false) {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return ""
  return (long ? longDayFormat : dayFormat).format(date)
}

/** 0 → "12 AM", 15 → "3 PM". */
export function formatHour(hour) {
  const h = ((hour % 24) + 24) % 24
  return `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`
}

export const formatNumber = (n) => Number(n || 0).toLocaleString("en-US")

/** A whole-number percentage of `part` in `total`; 0 when there is no total. */
export const percent = (part, total) => (total ? Math.round((part / total) * 100) : 0)

/**
 * Splits `total` across `weights` in proportion, as whole numbers that add up
 * to exactly `total` (largest remainder), so every panel agrees with the headline.
 */
export function distribute(total, weights) {
  const sum = weights.reduce((n, w) => n + w, 0)
  if (!sum || total <= 0) return weights.map(() => 0)
  const exact = weights.map((w) => (w / sum) * total)
  const parts = exact.map(Math.floor)
  let left = total - parts.reduce((n, p) => n + p, 0)
  const order = exact.map((value, i) => [value - parts[i], i]).sort((a, b) => b[0] - a[0])
  for (let i = 0; left > 0 && i < order.length; i++, left--) parts[order[i][1]] += 1
  return parts
}

function csvCell(value) {
  if (value === null || value === undefined) return ""
  let text = String(value)
  // Spreadsheets run cells that start with these as formulas.
  if (typeof value === "string" && /^[=+\-@]/.test(text)) text = `'${text}`
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Builds CSV text. `columns` is a list of { key, label }. */
export function toCsv(columns, rows) {
  const lines = [columns.map((c) => csvCell(c.label)).join(",")]
  rows.forEach((row) => lines.push(columns.map((c) => csvCell(row[c.key])).join(",")))
  return lines.join("\r\n")
}

/** Saves rows as a .csv file from the browser. Returns the number of rows written. */
export function downloadCsv(filename, columns, rows) {
  const blob = new Blob(["﻿", toCsv(columns, rows)], { type: "text/csv;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return rows.length
}

/** Columns of the recent-activity CSV. */
export const SCAN_COLUMNS = [
  { key: "time", label: "Time" },
  { key: "action", label: "Action" },
  { key: "device", label: "Device" },
  { key: "city", label: "City" },
  { key: "via", label: "Source" },
]

/** Recent activity as CSV rows, with `minutesAgo` turned into a timestamp. */
export function scanRows(scans, now = Date.now()) {
  return scans.map((scan) => ({ ...scan, time: new Date(now - scan.minutesAgo * 6e4).toISOString() }))
}
