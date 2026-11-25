/*
 * Dates for "where we met" and follow-up reminders.
 *
 * The API stores full ISO timestamps, but people pick whole days. A picked day
 * is saved as noon local time, and always read back with local date parts, so
 * 20 Nov stays 20 Nov in every time zone the owner is likely to be in.
 */

import { LANG_NE } from "@/i18n/language"

const DAY = 864e5
const pad = (n) => String(n).padStart(2, "0")

const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" })
const shortDayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" })

function parse(iso) {
  if (!iso) return null
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** ISO timestamp → "YYYY-MM-DD" for a date input, in local time. "" when unset. */
export function toDateInput(iso) {
  const date = parse(iso)
  return date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : ""
}

/** "YYYY-MM-DD" from a date input → ISO timestamp at noon local time. null when empty or invalid. */
export function fromDateInput(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "")
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Today plus `days`, as an ISO timestamp at noon local time. */
export function daysFromToday(days) {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12).toISOString()
}

/** "20 Nov 2026" in the reader's own locale. "" when unset. */
export function formatDay(iso) {
  const date = parse(iso)
  return date ? dayFormat.format(date) : ""
}

/** "20 Nov" in the reader's own locale. "" when unset. */
export function formatShortDay(iso) {
  const date = parse(iso)
  return date ? shortDayFormat.format(date) : ""
}

/** Whole calendar days from today to the date: 0 today, negative when it has passed. null when unset. */
export function daysUntil(iso) {
  const date = parse(iso)
  return date ? Math.round((startOfDay(date) - startOfDay(new Date())) / DAY) : null
}

/**
 * Where a contact's follow-up stands: "none" | "done" | "due" | "upcoming".
 * Worked out by calendar day, so a follow-up dated today is due all day.
 */
export function followUpState(contact) {
  const left = daysUntil(contact?.followUpAt)
  if (left === null) return "none"
  if (contact.followUpDone) return "done"
  return left <= 0 ? "due" : "upcoming"
}

export const isFollowUpDue = (contact) => followUpState(contact) === "due"

/** "Due in 2 days", "Due tomorrow", "Due today", "1 day overdue". "" when unset. */
export function followUpPhrase(iso) {
  const left = daysUntil(iso)
  if (left === null) return ""
  if (left === 0) return "Due today"
  if (left === 1) return "Due tomorrow"
  if (left > 1) return `Due in ${left} days`
  return `${-left} ${left === -1 ? "day" : "days"} overdue`
}

/** followUpPhrase() in the reader's language. `t` comes from useContactsText(). */
export function followUpPhraseText(iso, t) {
  const left = daysUntil(iso)
  if (left === null) return ""
  if (left === 0) return t("followUp.dueToday")
  if (left === 1) return t("followUp.dueTomorrow")
  if (left > 1) return t("followUp.dueIn", { n: left })
  return t(left === -1 ? "followUp.overdue.one" : "followUp.overdue.other", { n: -left })
}

/** Pushes a follow-up back: `days` after its date, or after today when it is already overdue. */
export function snoozedDate(iso, days = 3) {
  return daysFromToday(Math.max(0, daysUntil(iso) ?? 0) + days)
}

/** "Met at FNCCI Expo on 20 Nov 2026", or whichever half exists. "" when neither does. */
export function metLine(contact) {
  const place = (contact?.metAt || "").trim()
  const day = formatDay(contact?.metOn)
  if (place && day) return `Met at ${place} on ${day}`
  if (place) return `Met at ${place}`
  return day ? `Met on ${day}` : ""
}

/*
 * Dates in the reader's language. English keeps the browser's own formats, exactly as the
 * functions above; Nepali dates are built from the dictionary's month names, with Latin digits.
 */

function nepaliDay(date, t, withYear) {
  return t(withYear ? "date.dayMonthYear" : "date.dayMonth", {
    day: date.getDate(), month: t(`month.${date.getMonth() + 1}`), year: date.getFullYear(),
  })
}

/* English reads the time as AM / PM; Nepali names the part of the day (बिहान, दिउँसो, बेलुका, राति). */
const periodKey = (hour) => {
  if (hour < 4) return "time.lateNight"
  if (hour < 12) return "time.morning"
  if (hour < 17) return "time.afternoon"
  if (hour < 20) return "time.evening"
  return "time.night"
}

/** A Date or ISO timestamp as a day. `english` is the Intl format used for English. "" when unset. */
export function dateText(value, t, lang, english = dayFormat) {
  const date = parse(value)
  if (!date) return ""
  return lang === LANG_NE ? nepaliDay(date, t, true) : english.format(date)
}

/** formatDay() in the reader's language. */
export const formatDayText = (iso, t, lang) => dateText(iso, t, lang, dayFormat)

/** formatShortDay() in the reader's language. */
export function formatShortDayText(iso, t, lang) {
  const date = parse(iso)
  if (!date) return ""
  return lang === LANG_NE ? nepaliDay(date, t, false) : shortDayFormat.format(date)
}

/** A day and time. `english` is the Intl format used for English. "" when unset. */
export function dateTimeText(value, t, lang, english) {
  const date = parse(value)
  if (!date) return ""
  if (lang !== LANG_NE) return english.format(date)
  const hour = date.getHours()
  const time = t("time.clock", { time: `${hour % 12 || 12}:${pad(date.getMinutes())}`, period: t(periodKey(hour)) })
  return t("date.dateTime", { date: nepaliDay(date, t, true), time })
}

/** The distinct places contacts were met, most used first: [{ name, count }]. */
export function metPlaces(contacts) {
  const counts = new Map()
  for (const contact of contacts) {
    const name = (contact.metAt || "").trim()
    if (name) counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}
