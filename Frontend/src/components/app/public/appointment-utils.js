/*
 * Shared by the visitor's side (the public profile) and the owner's Requests page:
 * the appointment settings, Nepal-time dates, the rules a request is checked against
 * before it is sent, the token kept in the visitor's browser, WhatsApp and calendar files.
 * The server applies the same rules again (Backend modules/appointments/appointment.rules.js).
 */

export const MAX_SERVICES = 8
export const MAX_SERVICE_LENGTH = 60
export const MAX_SETTING_NOTE = 160
export const MAX_DAYS_AHEAD = 60
export const MAX_REQUEST_NOTE = 300
export const MAX_OWNER_NOTE = 160
export const MAX_FEEDBACK_COMMENT = 500

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const text = (value) => (typeof value === "string" ? value.trim() : "")
const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {})

/* ---------- settings inside Profile.business ---------- */

/** { enabled, services, note } from a business object in any shape. */
export function readAppointmentSettings(business) {
  const raw = plain(plain(business).appointments)
  const seen = new Set()
  const services = (Array.isArray(raw.services) ? raw.services : [])
    .map((name) => text(name).slice(0, MAX_SERVICE_LENGTH))
    .filter((name) => {
      const key = name.toLowerCase()
      if (!name || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_SERVICES)
  return { enabled: raw.enabled === true, services, note: text(raw.note).slice(0, MAX_SETTING_NOTE) }
}

export const feedbackEnabled = (business) => plain(business).feedback_enabled === true

/* ---------- phone numbers ---------- */

/**
 * True for something that reads as a phone number: the same lenient rule as the exchange
 * form, so Nepali mobiles (98XXXXXXXX), landlines (01-4XXXXXX) and numbers with a country
 * code all pass.
 */
export function isPhone(value) {
  const raw = text(value)
  const digits = raw.replace(/\D/g, "")
  return /^\+?[\d\s().-]+$/.test(raw) && digits.length >= 7 && digits.length <= 15
}

export const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(value))

/**
 * The digits WhatsApp needs for a visitor's number, or "" when it cannot be a WhatsApp
 * number. A Nepali mobile typed without its country code gains 977; a landline has no WhatsApp.
 */
export function whatsappDigits(phone) {
  const raw = text(phone)
  const digits = raw.replace(/\D/g, "")
  if (/^9[78]\d{8}$/.test(digits)) return `977${digits}`
  if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) return digits
  if (/^9779[78]\d{8}$/.test(digits)) return digits
  return ""
}

/** A wa.me link to the visitor with the message filled in, or null without a usable number. */
export function whatsappLink(phone, message) {
  const digits = whatsappDigits(phone)
  return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null
}

/** A tel: link, or null. */
export function telLink(phone) {
  const value = text(phone).replace(/[^\d+]/g, "")
  return value.replace(/\D/g, "").length >= 7 ? `tel:${value}` : null
}

/* ---------- Nepal time (UTC+5:45, no daylight saving) ---------- */

/** The calendar parts of an instant as a clock in Kathmandu shows it, or null. */
export function nepalParts(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const local = new Date(date.getTime() + NEPAL_OFFSET_MS)
  return {
    year: local.getUTCFullYear(),
    month: local.getUTCMonth() + 1,
    day: local.getUTCDate(),
    weekday: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
  }
}

const pad = (n) => String(n).padStart(2, "0")

/** Today's date in Nepal as "YYYY-MM-DD", for a date input. */
export function nepalDateKey(now = Date.now()) {
  const p = nepalParts(now)
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`
}

/** The day `days` after a "YYYY-MM-DD" key. */
export function addDays(key, days) {
  return new Date(Date.parse(`${key}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** A date ("YYYY-MM-DD") and time ("HH:MM") picked as Nepal time → what the API takes. "" when incomplete. */
export function toNepalIso(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "") || !/^\d{2}:\d{2}$/.test(time || "")) return ""
  const iso = `${date}T${time}:00+05:45`
  return Number.isNaN(Date.parse(iso)) ? "" : iso
}

/** An instant → { date, time } as Nepal time, for filling the two inputs. */
export function splitNepal(value) {
  const p = nepalParts(value)
  if (!p) return { date: "", time: "" }
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` }
}

/* English reads these as AM / PM; Nepali names the part of the day. */
const periodKey = (hour) => {
  if (hour < 4) return "period.lateNight"
  if (hour < 12) return "period.morning"
  if (hour < 17) return "period.afternoon"
  if (hour < 20) return "period.evening"
  return "period.night"
}

/**
 * "Sun, 22 Nov, 2:30 PM" (Nepali: "आइतबार, नोभेम्बर 22, दिउँसो 2:30"), always as Nepal time.
 * The year is added when it is not this year. `t` is from useRequestsText. Digits stay Latin.
 */
export function formatNepalDateTime(value, t, now = Date.now()) {
  const p = nepalParts(value)
  if (!p) return ""
  const time = t("time.clock", { time: `${p.hour % 12 || 12}:${pad(p.minute)}`, period: t(periodKey(p.hour)) })
  const vars = { weekday: t(`weekday.${p.weekday}`), month: t(`month.${p.month}`), day: p.day, year: p.year, time }
  return t(p.year === nepalParts(now).year ? "date.full" : "date.fullYear", vars)
}

/** "22 Nov" / "22 Nov 2025": a day without the time, for when something was sent. */
export function formatNepalDay(value, t, now = Date.now()) {
  const p = nepalParts(value)
  if (!p) return ""
  const vars = { month: t(`month.${p.month}`), day: p.day, year: p.year }
  return t(p.year === nepalParts(now).year ? "date.day" : "date.dayYear", vars)
}

/* ---------- the time a visitor may ask for ---------- */

/**
 * Why a picked date and time cannot be sent: "missing", "past" or "tooFar"; "" when fine.
 * The same window as the server: not in the past, within the next 60 days.
 */
export function timeProblem(date, time, now = Date.now()) {
  const iso = toNepalIso(date, time)
  if (!iso) return "missing"
  const at = Date.parse(iso)
  if (at < now) return "past"
  if (at > now + MAX_DAYS_AHEAD * DAY_MS) return "tooFar"
  return ""
}

/**
 * Whether a picked time falls outside the business's opening hours: "closedDay",
 * "outsideHours", or "" when it is inside them or the hours do not say. Only a warning:
 * the request can still be sent. `rows` and `isOpen` are normalizeHours(business.hours)
 * and isOpenNow from ./helpers, the same ones the opening-hours panel uses.
 */
export function hoursWarning(rows, date, time, isOpen) {
  if (!toNepalIso(date, time) || !Array.isArray(rows) || rows.length === 0) return ""
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  const [hour, minute] = time.split(":").map(Number)
  if (isOpen(rows, { day, minutes: hour * 60 + minute }) !== false) return ""
  const today = rows.filter((row) => row.day === day)
  return today.length > 0 && today.every((row) => row.closed) ? "closedDay" : "outsideHours"
}

/* ---------- the visitor's token ---------- */

const TOKEN = /^[a-f0-9]{32,128}$/
const tokenKey = (username) => `qrcard.appointment.${username}`

export const isAppointmentToken = (value) => typeof value === "string" && TOKEN.test(value)

/**
 * The token of this visitor's request at this profile. A link from an email
 * (?appointment=<token>) is remembered too, so the request can be followed on another device.
 */
export function readAppointmentToken(username) {
  try {
    const fromLink = new URLSearchParams(window.location.search).get("appointment")
    if (isAppointmentToken(fromLink)) {
      saveAppointmentToken(username, fromLink)
      // Taken out of the address, so a link copied from this page does not carry the request with it.
      const url = new URL(window.location.href)
      url.searchParams.delete("appointment")
      window.history.replaceState(window.history.state, "", url)
      return fromLink
    }
  } catch { /* no address to read */ }
  try {
    const stored = localStorage.getItem(tokenKey(username)) || ""
    return isAppointmentToken(stored) ? stored : ""
  } catch { return "" }
}

export function saveAppointmentToken(username, token) {
  try { localStorage.setItem(tokenKey(username), token) } catch { /* private mode: the request still went through */ }
}

export function clearAppointmentToken(username) {
  try { localStorage.removeItem(tokenKey(username)) } catch { /* nothing stored */ }
}

/** Whether a request still has something ahead of it for the visitor. */
export function isLiveRequest(request, now = Date.now()) {
  if (!request) return false
  const ahead = (value) => Boolean(value) && new Date(value).getTime() >= now
  if (request.status === "PENDING" || request.status === "CONFIRMED") return ahead(request.preferred_at)
  if (request.status === "PROPOSED") return ahead(request.proposed_at)
  return false
}

/* ---------- calendar file (.ics, RFC 5545) ---------- */

const icsEscape = (value) =>
  String(value ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[;,]/g, "\\$&")
const icsStamp = (date) => new Date(date).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z")

/** Lines longer than 75 bytes are folded, as the format asks. */
function foldLine(line) {
  const bytes = new TextEncoder()
  const out = []
  let current = ""
  for (const char of line) {
    if (bytes.encode(current + char).length > (out.length ? 74 : 75)) {
      out.push(current)
      current = char
    } else {
      current += char
    }
  }
  out.push(current)
  return out.join("\r\n ")
}

/**
 * A one-event calendar file for a confirmed appointment. The request carries no length,
 * so the event is given `minutes` (30 by default) for the owner to adjust in their calendar.
 */
export function buildIcs({ id, start, summary, description = "", location = "", minutes = 30, now = Date.now() }) {
  const begins = new Date(start)
  if (Number.isNaN(begins.getTime())) return ""
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//QRCard//Appointment Requests//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${icsEscape(id)}@qrcard`,
    `DTSTAMP:${icsStamp(now)}`,
    `DTSTART:${icsStamp(begins)}`,
    `DTEND:${icsStamp(begins.getTime() + minutes * 60000)}`,
    `SUMMARY:${icsEscape(summary)}`,
    description ? `DESCRIPTION:${icsEscape(description)}` : "",
    location ? `LOCATION:${icsEscape(location)}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean)
  return `${lines.map(foldLine).join("\r\n")}\r\n`
}

/** Saves text as a file from the browser. */
export function downloadTextFile(name, content, type) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
