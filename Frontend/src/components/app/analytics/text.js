/*
 * The Analytics page's dates, hours and labels in the reader's language. Pure: every
 * function takes `t` (the `analytics` namespace) and, where the format differs, `lang`.
 *
 * English keeps exactly what util.js writes ("12 Nov", "3 PM"), so the admin pages that
 * share the charts are unchanged. Nepali spells the month, names the part of the day, and
 * keeps Latin digits, as the rest of the app does.
 */
import { formatDay, formatHour } from "./util.js"

const NE = "ne"

/** "2026-11-12" → "12 Nov" / "12 नोभेम्बर"; with `long`, "Thu 12 Nov" / "बिही, 12 नोभेम्बर". "" for a bad date. */
export function dayText(iso, t, lang, long = false) {
  if (lang !== NE) return formatDay(iso, long)
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return ""
  const parts = { day: date.getDate(), month: t(`month.${date.getMonth() + 1}`), weekday: t(`weekday.${date.getDay()}`) }
  return t(long ? "date.weekdayDayMonth" : "date.dayMonth", parts)
}

/* Nepali says the part of the day where English says AM / PM. */
function periodKey(hour) {
  if (hour < 4) return "period.lateNight"
  if (hour < 12) return "period.morning"
  if (hour < 17) return "period.afternoon"
  if (hour < 20) return "period.evening"
  return "period.night"
}

/** 15 → "3 PM" / "दिउँसो 3 बजे". Any whole number of hours; wraps past midnight. */
export function hourText(hour, t, lang) {
  if (lang !== NE) return formatHour(hour)
  const h = ((hour % 24) + 24) % 24
  return t("hour.clock", { hour: h % 12 || 12, period: t(periodKey(h)) })
}

/** "9 AM to 10 AM" / "बिहान 9 बजे देखि बिहान 10 बजे सम्म": one hour of the day. */
export const hourRangeText = (hour, t, lang) => t("hours.range", { from: hourText(hour, t, lang), to: hourText(hour + 1, t, lang) })

/** "just now", "4 min ago", "3 h ago", "2 d ago". */
export function agoText(minutes, t) {
  if (minutes < 1) return t("ago.now")
  if (minutes < 60) return t("ago.minutes", { count: Math.round(minutes) })
  if (minutes < 1440) return t("ago.hours", { count: Math.round(minutes / 60) })
  return t("ago.days", { count: Math.round(minutes / 1440) })
}

/** A moment as "12 Nov, 14:05" / "12 नोभेम्बर, 14:05" (24-hour clock, the reader's own time zone). */
export function momentText(time, t) {
  const date = new Date(time)
  if (Number.isNaN(date.getTime())) return ""
  const clock = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`
  return t("date.dayMonthTime", { day: date.getDate(), month: t(`month.${date.getMonth() + 1}`), time: clock })
}

const SOURCE_KEYS = ["qr", "nfc", "link", "email-sig", "vcard", "unknown"]

/** The name of a visit source by the key the server stores; `fallback` (the server's own label) for one we do not know. */
export const sourceLabel = (key, t, fallback = "") => (SOURCE_KEYS.includes(key) ? t(`source.${key}`) : fallback || t("source.unknown"))

// The server names what happened in English: its four sentences → our keys.
const ACTION_KEYS = {
  "Viewed profile": "action.viewed",
  "Clicked link": "action.clicked",
  "Saved contact": "action.saved",
  "Exchanged contact": "action.exchanged",
}

/** What a visitor did, in the reader's language; the server's own words for anything new. */
export const actionLabel = (action, t) => (Object.hasOwn(ACTION_KEYS, action) ? t(ACTION_KEYS[action]) : String(action ?? ""))

/** iPhone and Android are names and stay; "Desktop" is a word. */
export const deviceLabel = (name, t) => (name === "Desktop" ? t("device.Desktop") : String(name ?? ""))

/** A city as the network reported it; the server's "Unknown" in the reader's language. */
export const cityLabel = (city, t) => (city === "Unknown" ? t("city.unknown") : String(city ?? ""))

/** "Showing 3 of the latest 20 events", with the right word for one. */
export const countText = (t, key, count, vars) => t(`${key}${count === 1 ? "One" : "Many"}`, { count, ...vars })
