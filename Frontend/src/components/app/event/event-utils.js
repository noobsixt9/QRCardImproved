import { profileEnglish } from "@/i18n/use-profile-text"

/* Helpers for Event Mode: the `event_mode` object on the profile is { name, label, url, ends_at }.
   Functions that return a message take an optional `t` (from useProfileText) as their last
   argument; without it the message is in English. */

export const DEFAULT_LABEL = "Open Link"
export const NAME_LIMIT = 80
export const LABEL_LIMIT = 40

const HOUR = 36e5
const pad = (n) => String(n).padStart(2, "0")

/** Quick choices for when the event ends. "custom" shows a date and time field instead. `key` is the label's dictionary key. */
export const END_CHOICES = [
  { value: "4h", label: "4 Hours", key: "event.end.4h" },
  { value: "today", label: "End of Today", key: "event.end.today" },
  { value: "2d", label: "2 Days", key: "event.end.2d" },
  { value: "1w", label: "1 Week", key: "event.end.1w" },
  { value: "custom", label: "Custom", key: "event.end.custom" },
]

/** The stored event when it is usable (has a name and a readable end time), otherwise null. */
export function readEvent(profile) {
  const event = profile?.event_mode
  if (!event || typeof event !== "object" || !String(event.name || "").trim()) return null
  const ends = new Date(event.ends_at).getTime()
  if (Number.isNaN(ends)) return null
  return { name: String(event.name).trim(), label: event.label || "", url: event.url || "", ends_at: event.ends_at }
}

/** Active means it exists and its end time is still ahead. */
export const isActive = (event, now) => Boolean(event) && new Date(event.ends_at).getTime() > now

/** ISO timestamp → "YYYY-MM-DDTHH:mm" in local time, for a datetime-local input. */
export function toLocalInput(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The end time for a quick choice, counted from `now`. For "custom", `custom` is a datetime-local value. null when unreadable. */
export function resolveEnd(choice, custom, now = Date.now()) {
  if (choice === "4h") return new Date(now + 4 * HOUR)
  if (choice === "2d") return new Date(now + 48 * HOUR)
  if (choice === "1w") return new Date(now + 7 * 24 * HOUR)
  if (choice === "today") {
    const d = new Date(now)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 0)
  }
  // A datetime-local value has no zone, so the browser reads it as local time, which is what was picked.
  const d = new Date(custom || "")
  return Number.isNaN(d.getTime()) ? null : d
}

/** Adds https:// when the scheme was left off. Returns "" for empty text and null for something that is not a web address. */
export function normalizeUrl(text) {
  const raw = String(text || "").trim()
  if (!raw) return ""
  const withScheme = /^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`
  try {
    const url = new URL(withScheme)
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null
    return url.href
  } catch {
    return null
  }
}

/** Checks the form. Returns { field: message } for each problem. */
export function validateEvent(values, now = Date.now(), t = profileEnglish) {
  const errors = {}
  const name = values.name.trim()
  if (!name) errors.name = t("event.error.name")
  else if (name.length > NAME_LIMIT) errors.name = t("event.error.nameLong", { max: NAME_LIMIT })

  if (normalizeUrl(values.url) === null) errors.url = t("event.error.url")
  if (values.label.trim().length > LABEL_LIMIT) errors.label = t("event.error.labelLong", { max: LABEL_LIMIT })

  const end = resolveEnd(values.end, values.custom, now)
  if (!end) errors.custom = t("event.error.end")
  else if (end.getTime() <= now) errors.custom = t(values.end === "custom" ? "event.error.future" : "event.error.todayOver")
  return errors
}

const endFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })

/** "Fri, 20 Nov, 6:30 pm" in the reader's own locale. */
export function formatEnd(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : endFormat.format(d)
}

/** Splits the time left into whole days, hours, minutes and seconds. */
export function countdownParts(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  }
}

/** A short spoken form of the time left: "2 days 4 hours", "12 minutes", "less than a minute". */
export function countdownText(ms, t = profileEnglish) {
  const { days, hours, minutes } = countdownParts(ms)
  const unit = (n, word) => t(`countdown.${word}${n === 1 ? "" : "s"}`, { n })
  const pair = (first, second) => t("countdown.pair", { first, second })
  if (days) return hours ? pair(unit(days, "day"), unit(hours, "hour")) : unit(days, "day")
  if (hours) return minutes ? pair(unit(hours, "hour"), unit(minutes, "minute")) : unit(hours, "hour")
  return minutes ? unit(minutes, "minute") : t("countdown.lessThanMinute")
}

/** The signed-in user's username, as the app shell reads it. */
export function readUsername() {
  try { return JSON.parse(localStorage.getItem("user") || "null")?.username || "" } catch { return "" }
}

/** The link's host and path without the scheme, for display. */
export function displayUrl(url) {
  return String(url || "").replace(/^https?:\/\//i, "").replace(/\/$/, "")
}
