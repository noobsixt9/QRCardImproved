import { bsMonthName, isoToBs } from "../../../lib/bs-date.js"

/*
 * Opening hours, holiday closures, notices and how their dates are written.
 *
 * Everything here is pure: it takes "now" (a timestamp) and never reads the clock,
 * the browser's time zone or the language itself, so it runs under `node --test`.
 * A day is always the calendar day in Nepal, written "YYYY-MM-DD" (AD). A visitor
 * abroad therefore sees Nepal's day, not their own.
 */

/* ---------- Nepal's clock ---------- */

/* Nepal is UTC+5:45 all year (no daylight saving), so a fixed offset is exact. */
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_MS = 86400000
const ISO = /^(\d{4})-(\d{2})-(\d{2})$/

/** Nepal's date, day of the week (0 = Sunday) and minutes past midnight at `now`. */
export function nepalNow(now) {
  const shifted = new Date(Number(now) + NEPAL_OFFSET_MS)
  return {
    date: shifted.toISOString().slice(0, 10),
    day: shifted.getUTCDay(),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
  }
}

/** { year, month, day } for a real "YYYY-MM-DD", otherwise null. */
export function parseDay(iso) {
  const m = typeof iso === "string" ? ISO.exec(iso) : null
  if (!m) return null
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return { year, month, day }
}

export const isDay = (iso) => parseDay(iso) !== null

const dayMs = (iso) => {
  const p = parseDay(iso)
  return p ? Date.UTC(p.year, p.month - 1, p.day) : NaN
}

/** The day `count` days after `iso` (before it, when negative). */
export function addDays(iso, count) {
  return new Date(dayMs(iso) + count * DAY_MS).toISOString().slice(0, 10)
}

/** Day of the week of a date, 0 = Sunday. */
export const weekdayOf = (iso) => new Date(dayMs(iso)).getUTCDay()

/* "YYYY-MM-DD" text sorts the same way as the days it names, so < and > compare dates. */

/* ---------- opening hours ---------- */

const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "")

const toMinutes = (value) => {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text(value))
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/**
 * Cleans the owner's hours into rows ordered Sunday first. Rows with an
 * unusable day or time are dropped rather than guessed at.
 */
export function normalizeHours(hours) {
  if (!Array.isArray(hours)) return []
  return hours
    .map((row) => {
      const day = Number(row?.day)
      if (!Number.isInteger(day) || day < 0 || day > 6) return null
      if (row.closed) return { day, closed: true }
      const open = toMinutes(row.open)
      const close = toMinutes(row.close)
      if (open === null || close === null) return null
      const allDay = open === close
      return {
        day, closed: false, open, close, allDay,
        overnight: close < open,
      }
    })
    .filter(Boolean)
    .sort((a, b) => a.day - b.day)
}

/**
 * true / false for open or closed right now in Nepal, null when the hours do
 * not say (no row for today). Covers closing times after midnight. `clock` is
 * { day, minutes }. This looks at the weekly hours only; openState() adds closures.
 */
export function isOpenNow(rows, clock) {
  if (!clock || rows.length === 0) return null
  const today = rows.filter((r) => r.day === clock.day)
  const yesterday = rows.filter((r) => r.day === (clock.day + 6) % 7)
  const carriedOver = yesterday.some((r) => !r.closed && r.overnight && clock.minutes < r.close)
  if (carriedOver) return true
  if (today.length === 0) return null
  return today.some((r) => {
    if (r.closed) return false
    if (r.allDay) return true
    if (r.overnight) return clock.minutes >= r.open
    return clock.minutes >= r.open && clock.minutes < r.close
  })
}

/* ---------- holiday closures ---------- */

/** The usable closures ({ from, to, reason }), earliest first. Ranges may overlap. */
export function normalizeClosures(closures) {
  if (!Array.isArray(closures)) return []
  return closures
    .map((c) => ({ from: text(c?.from), to: text(c?.to), reason: text(c?.reason) }))
    .filter((c) => isDay(c.from) && isDay(c.to) && c.from <= c.to)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0))
}

/**
 * The closure that covers `date`, or null. When several overlap, one that gives a
 * reason is preferred. `list` comes from normalizeClosures().
 */
export function closureOn(list, date) {
  const covering = list.filter((c) => c.from <= date && date <= c.to)
  return covering.find((c) => c.reason) || covering[0] || null
}

/**
 * Closures that begin after today and within the next `days` days, earliest first.
 * One that has already begun is not listed here: it is today's closure.
 */
export function upcomingClosures(list, today, days = 14) {
  const last = addDays(today, days)
  return list.filter((c) => c.from > today && c.from <= last)
}

/**
 * Open or closed right now, with closures applied.
 * `{ open: true | false | null, closure }`: `closure` is the one covering today (the
 * business is then closed whatever the weekly hours say), `open` is null when there
 * are no hours for today and no closure.
 *
 * A closed day is closed from midnight to midnight in Nepal: hours that run past
 * midnight from the evening before do not carry into it, and a closed day's own
 * evening does not carry into the next morning.
 */
export function openState(rows, closures, now) {
  const clock = nepalNow(now)
  const list = normalizeClosures(closures)
  const closure = closureOn(list, clock.date)
  if (closure) return { open: false, closure }
  if (closureOn(list, addDays(clock.date, -1))) {
    // Yesterday was closed, so nothing carries over from it.
    const withoutYesterday = rows.filter((r) => r.day !== (clock.day + 6) % 7 || !r.overnight)
    return { open: isOpenNow(withoutYesterday, clock), closure: null }
  }
  return { open: isOpenNow(rows, clock), closure: null }
}

/* How far ahead to look for the next opening: longer than any closure can sensibly run. */
const LOOK_AHEAD_DAYS = 400

/**
 * When the business next opens its doors, skipping closed weekdays and closures:
 * `{ date, offset, day, minutes }` (offset 0 = later today, 1 = tomorrow; `day` is the
 * day of the week; `minutes` past midnight), or null when the hours never open.
 * Meant for when the business is closed now; an opening already under way is not "next".
 */
export function nextOpen(rows, closures, now) {
  const clock = nepalNow(now)
  const list = normalizeClosures(closures)
  if (!rows.some((r) => !r.closed)) return null
  for (let offset = 0; offset <= LOOK_AHEAD_DAYS; offset += 1) {
    const date = addDays(clock.date, offset)
    if (closureOn(list, date)) continue
    const day = (clock.day + offset) % 7
    const starts = rows
      .filter((r) => r.day === day && !r.closed)
      .map((r) => (r.allDay ? 0 : r.open))
      .filter((minutes) => offset > 0 || minutes > clock.minutes)
    if (starts.length) return { date, offset, day, minutes: Math.min(...starts) }
  }
  return null
}

/* ---------- offers and notices ---------- */

/**
 * "active", "scheduled" (its first day is still ahead), "ended", or "incomplete" when
 * it has no usable end date. `today` is Nepal's date.
 */
export function noticeStatus(notice, today) {
  const ends = text(notice?.ends_on)
  const starts = text(notice?.starts_on)
  if (!isDay(ends)) return "incomplete"
  if (ends < today) return "ended"
  if (isDay(starts) && starts > today) return "scheduled"
  return "active"
}

/** "ended" once its last day has passed, "active" while today is inside it, otherwise "scheduled". */
export function closureStatus(closure, today) {
  const from = text(closure?.from)
  const to = text(closure?.to)
  if (!isDay(from) || !isDay(to)) return "incomplete"
  if (to < today) return "ended"
  return from <= today ? "active" : "scheduled"
}

/** The notices to show a visitor at `now`: running today in Nepal, and with a title. Offers come first. */
export function activeNotices(notices, now) {
  if (!Array.isArray(notices)) return []
  const today = nepalNow(now).date
  return notices
    .map((n) => ({
      id: text(n?.id), kind: n?.kind === "OFFER" ? "OFFER" : "NOTICE", title: text(n?.title), text: text(n?.text),
      starts_on: text(n?.starts_on), ends_on: text(n?.ends_on),
    }))
    .filter((n) => n.title && noticeStatus(n, today) === "active")
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "OFFER" ? -1 : 1))
}

/**
 * True when the business has something of this kind to show at `now`: a running notice,
 * a branch, or a closure that covers today or begins within the next 14 days.
 */
export function hasBusinessInfo(business, now) {
  if (!business || typeof business !== "object") return false
  if (activeNotices(business.notices, now).length > 0) return true
  if (Array.isArray(business.branches) && business.branches.some((b) => text(b?.name))) return true
  const today = nepalNow(now).date
  const closures = normalizeClosures(business.closures)
  return Boolean(closureOn(closures, today)) || upcomingClosures(closures, today).length > 0
}

/* ---------- writing a date: AD, Bikram Sambat or both ---------- */

export const DATE_STYLES = ["AD", "BS", "BOTH"]
export const DEFAULT_DATE_STYLE = "BOTH"
export const readDateStyle = (value) => (DATE_STYLES.includes(value) ? value : DEFAULT_DATE_STYLE)

/*
 * `t` is the text function of the `bizinfo` namespace and `lang` is "en" or "ne".
 * English writes an AD date day first ("22 Oct") and a BS date month first ("Kartik 5");
 * the patterns live in the dictionary. Digits are Latin in both languages.
 */

const adMonth = (month, t) => t(`ad.month.${month}`)

function adText(p, dayText, withYear, t) {
  const date = t("date.ad", { day: dayText, month: adMonth(p.month, t) })
  return withYear ? t("date.adYear", { date, year: p.year }) : date
}

function bsText(p, dayText, withYear, t, lang) {
  const date = t("date.bs", { day: dayText, month: bsMonthName(p.month, lang) })
  return withYear ? t("date.bsYear", { date, year: p.year }) : date
}

/** One calendar's text for a day or a range: "1–3 Nov", "30 Oct – 2 Nov", "Kartik 15–17". */
function spanText(a, b, write, withYear, t) {
  if (a.year === b.year && a.month === b.month) {
    return write(a, a.day === b.day ? String(a.day) : `${a.day}–${b.day}`, withYear)
  }
  return t("date.range", { from: write(a, String(a.day), withYear), to: write(b, String(b.day), withYear) })
}

/**
 * How a day, or a range of days, reads in the business's chosen style:
 * `{ text, title }`. `title` is the same date in full with its year (and, for a BS
 * date, in AD), for a tooltip or secondary text. The year is written in `text` only
 * when it is not this year. Where the BS table does not reach, the AD date is shown
 * alone whatever the style, never a guessed BS date. Null for an unusable date.
 *
 * options: { style: "AD" | "BS" | "BOTH", lang, t, today: Nepal's date "YYYY-MM-DD" }
 */
export function describeDays(from, to, { style, lang, t, today }) {
  const a = parseDay(from)
  const b = parseDay(to || from)
  if (!a || !b) return null
  const bsA = isoToBs(from)
  const bsB = isoToBs(to || from)
  const hasBs = Boolean(bsA && bsB)
  const now = parseDay(today)
  const nowBs = isoToBs(today)

  const ad = (withYear) => spanText(a, b, (p, d, y) => adText(p, d, y, t), withYear, t)
  const bs = (withYear) => spanText(bsA, bsB, (p, d, y) => bsText(p, d, y, t, lang), withYear, t)

  const adYear = Boolean(now) && (a.year !== now.year || b.year !== now.year)
  const bsYear = hasBs && Boolean(nowBs) && (bsA.year !== nowBs.year || bsB.year !== nowBs.year)
  const chosen = hasBs ? readDateStyle(style) : "AD"

  if (chosen === "AD") return { text: ad(adYear), title: hasBs ? bs(true) : ad(true), calendar: "AD" }
  if (chosen === "BS") return { text: bs(bsYear), title: ad(true), calendar: "BS" }
  return { text: t("date.both", { bs: bs(bsYear), ad: ad(adYear) }), title: t("date.both", { bs: bs(true), ad: ad(true) }), calendar: "BOTH" }
}

/** describeDays() for a single day. */
export const describeDay = (iso, options) => describeDays(iso, iso, options)

/**
 * The BS date beside a native AD date input: "Kartik 5, 2083", or "" when there is
 * no date yet or the table does not reach it.
 */
export function bsHint(iso, lang, t) {
  const bs = isoToBs(iso)
  return bs ? bsText(bs, String(bs.day), true, t, lang) : ""
}
