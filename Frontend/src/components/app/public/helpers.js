import { readableOn } from "@/data/theme"
import { API_URL } from "@/config/api"

/** Devanagari face for Nepali text; pair it with lang="ne". */
export const NE_FONT = { fontFamily: '"Noto Sans Devanagari Variable", "Mukta", sans-serif' }

const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "")

/** A trimmed string, or "" for anything that is not text. */
export const clean = text

/** Untrusted links are only followed when they are plain web addresses. */
export function safeHttpUrl(url) {
  const value = text(url)
  return /^https?:\/\//i.test(value) ? value : null
}

const GOOGLE_DOMAIN = /^google\.(com|[a-z]{2}|com?\.[a-z]{2})$/

/**
 * True for a link to a place on one of Google's own hosts: a Maps share link or a
 * "write a review" link. Used for a map link pasted as the address and for the
 * review link. Keep in step with isGooglePlaceUrl() in the API's profile.schema.js.
 */
export function isGooglePlaceUrl(value) {
  let url
  try { url = new URL(text(value)) } catch { return false }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false
  if (url.username || url.password) return false
  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  const path = url.pathname
  if (host === "g.page" || host === "maps.app.goo.gl") return path.length > 1
  if (host === "g.co") return path.startsWith("/kgs/")
  if (host === "goo.gl") return path.startsWith("/maps/")
  if (host === "search.google.com") return path.startsWith("/local/writereview") || path.startsWith("/local/reviews")
  if (host.startsWith("maps.") && GOOGLE_DOMAIN.test(host.slice(5))) return true
  if (!GOOGLE_DOMAIN.test(host)) return false
  if (path === "/maps" || path.startsWith("/maps/")) return true
  // A search result only counts when it names something to find.
  return path === "/search" && ["q", "kgmid", "ludocid"].some((key) => url.searchParams.get(key))
}

/** The business's review link, or null unless it is a Google link. */
export function reviewLink(business) {
  const url = safeHttpUrl(business?.review_url)
  return url && isGooglePlaceUrl(url) ? url : null
}

/** Guest Wi-Fi as { ssid, password }, or null when no network name was given. */
export function guestWifi(business) {
  const ssid = text(business?.wifi?.ssid)
  return ssid ? { ssid, password: text(business.wifi.password) } : null
}

/**
 * Where tapping the address goes, and what the row reads. In order: the exact pin a
 * business set, a Google Maps link pasted as the address, otherwise a map search for
 * the address as written. Null when there is no address. `mapLabel` is the visitor's
 * wording for "View on Map".
 */
export function addressLink(profile, mapLabel) {
  const address = text(profile?.address)
  if (!address) return null
  const first = address.split(/\s+/)[0]
  const pasted = isGooglePlaceUrl(first) ? safeHttpUrl(first) : null
  const pin = profile.profile_type === "BUSINESS" ? safeHttpUrl(profile.business?.map_url) : null
  return {
    href: pin || pasted || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`,
    // A bare map link is not something to read, so the row says what it does instead.
    text: pasted ? mapLabel : address,
  }
}

/**
 * Uploaded files come back either absolute or relative to the API host
 * ("/uploads/..."). Anything with another scheme is refused.
 */
export function resolveUploadUrl(url) {
  const value = text(url)
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  if (value.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(value)) return null
  const host = API_URL.replace(/\/api\/?$/, "")
  return `${host}${value.startsWith("/") ? "" : "/"}${value}`
}

export function getInitials(name) {
  if (!name) return "QR"
  return name.split(/\s+/).filter(Boolean).map((w) => Array.from(w)[0]).join("").slice(0, 2).toUpperCase() || "QR"
}

/**
 * Inline styles for an owner-chosen theme. Every entry is undefined when the
 * profile uses the default theme, so the Tailwind classes apply instead.
 */
export function buildTone(theme) {
  if (!theme) return {}
  const accentFg = readableOn(theme.accent)
  const line = `${theme.text}18`
  return {
    themed: true,
    accent: theme.accent,
    accentFg,
    muted: { color: theme.muted },
    line: { borderColor: line },
    separator: { backgroundColor: line },
    panel: { backgroundColor: theme.background, borderColor: line },
    accentText: { color: theme.accent },
    primaryButton: { backgroundColor: theme.accent, color: accentFg },
    secondaryButton: { backgroundColor: theme.background, color: theme.text, border: `1px solid ${line}` },
    badge: { backgroundColor: theme.background, color: theme.text, borderColor: `${theme.text}20` },
    accentBadge: { backgroundColor: theme.accent, color: accentFg, borderColor: theme.accent },
    highlight: { backgroundColor: `${theme.accent}1f` },
    feature: { backgroundColor: `${theme.accent}1a`, borderColor: `${theme.accent}59` },
  }
}

/* ---------- WhatsApp and Viber ---------- */

/** The digits of a stored number (country code included), or "" when it cannot be a phone number. */
const messengerDigits = (number) => {
  const digits = text(number).replace(/\D/g, "")
  return digits.length >= 7 && digits.length <= 15 ? digits : ""
}

/** A wa.me chat link with an optional prefilled message, or null without a usable number. */
export function whatsappUrl(number, message = "") {
  const digits = messengerDigits(number)
  if (!digits) return null
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`
}

/** A Viber chat link. It only does anything on a device with Viber installed. */
export function viberUrl(number) {
  const digits = messengerDigits(number)
  return digits ? `viber://chat?number=%2B${digits}` : null
}

/* ---------- vCard 3.0 (RFC 2426) ---------- */

const vEscape = (value) =>
  text(value).replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/[;,]/g, "\\$&")

/**
 * Builds the downloadable contact card from only the values the API returned.
 * `profileUrl` is the link back to the profile kept inside the saved contact; it is
 * the /v/ address, so opening it later is counted as "Offline Card Link".
 */
export function buildVCard(profile, username, profileUrl = "") {
  const fullName = text(profile.full_name)
  const nepaliName = text(profile.full_name_ne)
  const displayName = fullName || nepaliName || username
  const parts = displayName.split(/\s+/)
  const family = parts.length > 1 ? parts[parts.length - 1] : ""
  const given = parts.length > 1 ? parts.slice(0, -1).join(" ") : displayName
  const phone = text(profile.phone)
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${vEscape(family)};${vEscape(given)};;;`,
    `FN:${vEscape(displayName)}`,
    text(profile.company) ? `ORG:${vEscape(profile.company)}` : "",
    text(profile.job_title) ? `TITLE:${vEscape(profile.job_title)}` : "",
    phone ? `TEL;TYPE=CELL:${phone.replace(/[\r\n]/g, "")}` : "",
    text(profile.public_email) ? `EMAIL;TYPE=INTERNET:${vEscape(profile.public_email)}` : "",
    text(profile.website) ? `URL:${text(profile.website).replace(/[\r\n]/g, "")}` : "",
    text(profileUrl) ? `URL:${text(profileUrl).replace(/[\r\n]/g, "")}` : "",
    // The Nepali name rides along as a plain NOTE, the only 3.0 field that is safe for it.
    fullName && nepaliName ? `NOTE:${vEscape(nepaliName)}` : "",
    "END:VCARD",
  ].filter(Boolean)
  return `${lines.join("\r\n")}\r\n`
}

/* ---------- phone number on request ---------- */

const accessKey = (username) => `qrcard.access.${username}`

export function readAccessToken(username) {
  try { return localStorage.getItem(accessKey(username)) || "" } catch { return "" }
}

export function saveAccessToken(username, token) {
  try { localStorage.setItem(accessKey(username), token) } catch { /* private mode: the request still went through */ }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** True for something that reads as an email address or a phone number. */
export function isPhoneOrEmail(value) {
  const v = text(value)
  if (EMAIL_RE.test(v)) return true
  const digits = v.replace(/\D/g, "")
  return /^\+?[\d\s().-]+$/.test(v) && digits.length >= 7 && digits.length <= 15
}

/* ---------- event mode ---------- */

/** The event when it is still running, otherwise null. `fallbackLabel` names the button when the owner gave none. */
export function activeEvent(event, now, fallbackLabel) {
  if (!event || typeof event !== "object") return null
  const name = text(event.name)
  const endsAt = new Date(event.ends_at).getTime()
  if (!name || Number.isNaN(endsAt) || endsAt <= now) return null
  return { name, endsAt, url: safeHttpUrl(event.url), label: text(event.label) || fallbackLabel }
}

/**
 * "6:00 PM" when it ends today, "Nov 22, 6:00 PM" otherwise, in the visitor's locale.
 * In Nepali the words are translated and the digits stay Latin: "नोभेम्बर 22, बेलुका 6:00".
 */
export function formatUntil(endsAt, now, t, lang) {
  const end = new Date(endsAt)
  const sameDay = end.toDateString() === new Date(now).toDateString()
  if (lang === "ne") {
    const time = formatClock(end.getHours() * 60 + end.getMinutes(), t)
    if (sameDay) return time
    const date = t("date.monthDay", { month: t(`month.${end.getMonth() + 1}`), day: end.getDate() })
    return t("date.dateTime", { date, time })
  }
  const options = sameDay
    ? { hour: "numeric", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
  try { return new Intl.DateTimeFormat(undefined, options).format(end) } catch { return end.toLocaleString() }
}

/* ---------- opening hours (always Nepal time) ---------- */

/** Dictionary keys for the day names, Sunday first. */
export const DAY_KEYS = ["day.sunday", "day.monday", "day.tuesday", "day.wednesday", "day.thursday", "day.friday", "day.saturday"]
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
const NEPAL_ZONE = "Asia/Kathmandu"

/** Day of the week (0 = Sunday) and minutes past midnight in Nepal, or null if the zone is unavailable. */
export function nepalClock(now) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: NEPAL_ZONE, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(now))
    const get = (type) => parts.find((p) => p.type === type)?.value
    const day = SHORT_DAYS.indexOf(get("weekday"))
    const hour = Number(get("hour")) % 24
    const minute = Number(get("minute"))
    if (day < 0 || Number.isNaN(hour) || Number.isNaN(minute)) return null
    return { day, minutes: hour * 60 + minute }
  } catch {
    return null
  }
}

/** False when the visitor's own clock is not on Nepal time. */
export function visitorIsOnNepalTime() {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone
    return zone === NEPAL_ZONE || zone === "Asia/Katmandu"
  } catch {
    return true
  }
}

/* English reads these as AM / PM; Nepali names the part of the day (बिहान, दिउँसो, बेलुका, राति). */
const periodKey = (hour) => {
  if (hour < 4) return "time.lateNight"
  if (hour < 12) return "time.morning"
  if (hour < 17) return "time.afternoon"
  if (hour < 20) return "time.evening"
  return "time.night"
}

/** "6:00 PM" from minutes past midnight. The digits are always Latin. */
export function formatClock(minutes, t) {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return t("time.clock", { time: `${h % 12 || 12}:${String(m).padStart(2, "0")}`, period: t(periodKey(h)) })
}

/** What an opening-hours row reads: "Closed", "Open 24 Hours" or "10:00 AM – 6:00 PM". */
export function hoursLabel(row, t) {
  if (row.closed) return t("hours.closed")
  if (row.allDay) return t("hours.allDay")
  return t("hours.range", { from: formatClock(row.open, t), to: formatClock(row.close, t) })
}

/*
 * The hours themselves (cleaning them, open or closed, holiday closures, the next
 * opening) are worked out in business-days.js, which has no imports from the app and
 * so can be unit tested. The two below are passed on for the code that reads them here.
 */
export { isOpenNow, normalizeHours } from "./business-days.js"

/* ---------- price list ---------- */

/** Shows the price as the owner typed it; a bare number gets "Rs." in front. */
export function formatPrice(price, t) {
  const value = text(price)
  if (!value) return ""
  return /^\d[\d,]*(\.\d+)?$/.test(value) ? t("price.rupees", { amount: value }) : value
}
