/*
 * The date range of the admin Platform Analytics page: the quick ranges (7 / 30 / 90 days)
 * or a custom From–To pair of Nepal calendar days. Everything here is plain data in and
 * out, so it can be tested without a browser (analytics-range.test.js).
 *
 * The server has the final say on the rules (Backend admin.analytics.range.js) and sends
 * them back as `limits`; FALLBACK_LIMITS is the same set for the first paint.
 */

export const QUICK_RANGES = [7, 30, 90]
export const DEFAULT_RANGE = 30
export const FALLBACK_LIMITS = { min_from: "2020-01-01", max_days: 366 }

const DAY_MS = 86400000
const dayNumber = (iso) => {
  const [year, month, day] = iso.split("-").map(Number)
  return Date.UTC(year, month - 1, day)
}
const dayLabel = (ms) => new Date(ms).toISOString().slice(0, 10)

/** True for a real calendar day written as YYYY-MM-DD. */
export function isRealDay(text) {
  if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && dayLabel(date.getTime()) === text
}

/** Today's date in Nepal as YYYY-MM-DD, wherever the browser is. */
export function nepalToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now)
  const get = (type) => parts.find((p) => p.type === type)?.value
  return `${get("year")}-${get("month")}-${get("day")}`
}

export const shiftDay = (iso, count) => dayLabel(dayNumber(iso) + count * DAY_MS)

/** How many days From..To covers, both included. */
export const daysBetween = (from, to) => Math.round((dayNumber(to) - dayNumber(from)) / DAY_MS) + 1

/** What the Custom control starts with: the 30 days before today, up to today. */
export const defaultCustom = (today) => ({ from: shiftDay(today, -30), to: today })

/** The shortcuts inside the Custom control, worked out from today's date in Nepal. */
export function presets(today) {
  const [year, month] = today.split("-").map(Number)
  const firstOfMonth = dayLabel(Date.UTC(year, month - 1, 1))
  return [
    { key: "this-month", label: "This Month", from: firstOfMonth, to: today },
    { key: "last-month", label: "Last Month", from: dayLabel(Date.UTC(year, month - 2, 1)), to: shiftDay(firstOfMonth, -1) },
    { key: "this-year", label: "This Year", from: `${year}-01-01`, to: today },
    // The day after this date last year, so the range is one full year ending today.
    { key: "last-12-months", label: "Last 12 Months", from: shiftDay(dayLabel(Date.UTC(year - 1, month - 1, Number(today.slice(8)))), 1), to: today },
  ]
}

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`

/**
 * Checks a From–To pair before anything is asked of the server. Returns null when it is
 * fine, or { from?, to? } with a sentence under the field that is wrong.
 */
export function validateRange({ from, to }, today, limits = FALLBACK_LIMITS) {
  const minFrom = limits?.min_from || FALLBACK_LIMITS.min_from
  const maxDays = limits?.max_days || FALLBACK_LIMITS.max_days
  const errors = {}
  if (!from) errors.from = "Choose a From date."
  else if (!isRealDay(from)) errors.from = "The From date is not a real date."
  if (!to) errors.to = "Choose a To date."
  else if (!isRealDay(to)) errors.to = "The To date is not a real date."
  if (errors.from || errors.to) return errors
  if (from > to) return { from: "The From date must be on or before the To date." }
  if (to > today) return { to: `The To date cannot be in the future (today is ${formatDate(today)} in Nepal).` }
  if (from < minFrom) return { from: `The From date cannot be before ${formatDate(minFrom)}.` }
  const span = daysBetween(from, to)
  if (span > maxDays) return { to: `That is ${plural(span, "day")}. A custom range can cover at most ${maxDays} days.` }
  return null
}

/**
 * The range the address bar asks for: `?range=30` or `?from=…&to=…` (the dates win when
 * both are there, as on the server). With neither, `fallback` (the range used last time).
 * Dates that fail the rules give the default range and say why in `problem`.
 */
export function readSelection(params, today, fallback = DEFAULT_RANGE) {
  const from = params.get("from")
  const to = params.get("to")
  const quick = (value) => ({ kind: "range", range: QUICK_RANGES.includes(Number(value)) ? Number(value) : DEFAULT_RANGE })
  if (from !== null || to !== null) {
    const pair = { from: from || "", to: to || "" }
    const errors = validateRange(pair, today)
    if (!errors) return { kind: "custom", ...pair }
    return { ...quick(DEFAULT_RANGE), problem: errors.from || errors.to }
  }
  return quick(params.get("range") === null ? fallback : params.get("range"))
}

/** The query string for a selection: { range: "30" } or { from, to }. */
export const selectionParams = (selection) =>
  selection.kind === "custom" ? { from: selection.from, to: selection.to } : { range: String(selection.range) }

export const selectionKey = (selection) =>
  selection.kind === "custom" ? `${selection.from}_${selection.to}` : `range-${selection.range}`

// Written out, because browsers disagree on short month names ("Sep" or "Sept").
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** "2026-10-01" → "1 Oct 2026" (or "1 Oct" with `year` false). */
export function formatDate(iso, year = true) {
  if (!isRealDay(iso)) return ""
  const [y, month, day] = iso.split("-").map(Number)
  return `${day} ${MONTHS[month - 1]}${year ? ` ${y}` : ""}`
}

/** "1 Oct 2026 – 31 Oct 2026", or one date when both ends are the same day. */
export function formatSpan(from, to, year = true) {
  return from === to ? formatDate(from, year) : `${formatDate(from, year)} – ${formatDate(to, year)}`
}

/**
 * Every piece of wording that depends on the range, from the `window` the server sent with
 * the numbers (so the words always describe the numbers on screen):
 *
 *   headline  "1 Oct 2026 – 31 Oct 2026 · 31 days, compared with 31 Aug – 30 Sep"
 *             "Last 30 days · 25 Oct 2026 – 23 Nov 2026, compared with 25 Sep – 24 Oct"
 *   phrase    ends a sentence: "in the last 30 days" / "from 1 Oct 2026 to 31 Oct 2026" / "on 1 Oct 2026"
 *   short     a menu label: "Last 30 Days" / "1 Oct 2026 – 31 Oct 2026"
 *   versus    under a change figure: "vs previous 30 days" / "vs 31 Aug – 30 Sep"
 *   file      a file name part: "30d" / "2026-10-01-to-2026-10-31"
 */
export function describeWindow(window) {
  if (!window?.from || !window?.to) return { headline: "", phrase: "in this period", short: "This Period", versus: "vs previous period", file: "period", weekly: false }
  const { from, to, days, custom } = window
  const span = formatSpan(from, to)
  // The comparison's year is only worth the space when it is not the range's own.
  const sameYear = window.previous_from?.slice(0, 4) === to.slice(0, 4)
  const previous = formatSpan(window.previous_from, window.previous_to, !sameYear)
  const weekly = window.chart === "week"
  if (!custom) {
    return {
      headline: `Last ${days} days · ${span}, compared with ${previous}`,
      phrase: `in the last ${days} days`,
      short: `Last ${days} Days`,
      versus: `vs previous ${days} days`,
      file: `${days}d`,
      weekly,
    }
  }
  return {
    headline: `${span} · ${plural(days, "day")}, compared with ${previous}`,
    phrase: from === to ? `on ${span}` : `from ${formatDate(from)} to ${formatDate(to)}`,
    short: span,
    versus: `vs ${previous}`,
    file: from === to ? from : `${from}-to-${to}`,
    weekly,
  }
}

/**
 * The window the numbers in `data` cover. A server from before custom ranges sends none (and
 * ignores from/to), so it is read off the daily rows: the words then still match the numbers.
 */
export function windowOf(data) {
  if (data?.window?.from) return data.window
  const series = data?.series || []
  if (!series.length || !isRealDay(series[0].date)) return null
  const from = series[0].date
  return {
    custom: false, from, to: series[series.length - 1].date, days: series.length,
    previous_from: shiftDay(from, -series.length), previous_to: shiftDay(from, -1), up_to_now: true, chart: "day",
  }
}

/** Columns of the daily CSV. Revenue is in rupees; the server sends paisa. */
export const DAILY_COLUMNS = [
  { key: "date", label: "Date" },
  { key: "scans", label: "Visits" },
  { key: "unique", label: "Estimated Unique Visitors" },
  { key: "clicks", label: "Link Clicks" },
  { key: "saves", label: "Contacts Saved" },
  { key: "signups", label: "Sign-ups" },
  { key: "orders", label: "Orders" },
  { key: "revenue_npr", label: "Revenue (Rs.)" },
]

/** One CSV row per day of the range, zeros included. */
export const dailyRows = (series = []) =>
  series.map((row) => ({ ...row, revenue_npr: ((row.revenue || 0) / 100).toFixed(2) }))

/** What the traffic chart draws: 7-day buckets for a long range, days otherwise. */
export function chartRows(data) {
  const weekly = data?.window?.chart === "week" && Array.isArray(data?.series_weekly)
  return { weekly, rows: (weekly ? data.series_weekly : data?.series) || [] }
}

/** The tooltip heading of a 7-day bucket: "1 Oct – 7 Oct 2026". */
export const weekLabel = (row) =>
  row?.end_date && row.end_date !== row.date ? `${formatDate(row.date, false)} – ${formatDate(row.end_date)}` : formatDate(row?.date || "")
