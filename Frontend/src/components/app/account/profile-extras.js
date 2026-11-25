import { isGooglePlaceUrl } from "@/components/app/public/helpers"
import { API_URL } from "@/config/api"
import { profileEnglish } from "@/i18n/use-profile-text"
import { FILE_RULES } from "@/lib/file-check"
import { businessInfoProblems, cleanBusinessInfo, readBusinessInfo } from "./business-info"
import { cleanBusinessMedia, readBusinessMedia } from "./business-media"
import { cleanTables, readTables } from "@/components/app/share/table-qr-layout"
import { cleanFormSettings, inquiryFormProblems, readFormSettings } from "./inquiry-form-utils"

/* Shapes, limits, loading and validation for the profile type, Nepali details,
   privacy, business and student sections. See docs/feature-contract.md.
   Functions that return a message take an optional `t` (from useProfileText) as their
   last argument; without it the message is in English. */

export const PROFILE_TYPES = ["PERSONAL", "BUSINESS", "STUDENT"]
export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
export const ITEM_TITLES = ["Menu", "Price List", "Services"]
/* Dictionary keys (profile namespace) for the day names, Sunday first, and for each list title. */
export const DAY_KEYS = ["day.sunday", "day.monday", "day.tuesday", "day.wednesday", "day.thursday", "day.friday", "day.saturday"]
export const ITEM_TITLE_KEYS = { Menu: "items.title.menu", "Price List": "items.title.priceList", Services: "items.title.services" }
export const MAX_ITEMS = 40
export const MAX_SKILLS = 20
export const MAX_PROJECTS = 8
export const MAX_SKILL_LENGTH = 40
/* A network name is at most 32 characters and a WPA password at most 63. */
export const MAX_WIFI_NAME = 32
export const MAX_WIFI_PASSWORD = 63
/* Services a visitor can pick from when asking for an appointment. */
export const MAX_APPOINTMENT_SERVICES = 8

export const NE_FONT = { fontFamily: '"Noto Sans Devanagari Variable", "Mukta", sans-serif' }

/* What each uploaded profile file may be: a rule from lib/file-check.js and its size cap.
   checkFile() reads both; the server checks again. */
export const PAYMENT_QR_FILE = { rule: FILE_RULES.image, maxBytes: 2 * 1024 * 1024 }
export const AVATAR_FILE = { rule: FILE_RULES.image, maxBytes: 2 * 1024 * 1024 }
export const CV_FILE = { rule: FILE_RULES.pdf, maxBytes: 5 * 1024 * 1024 }

/** Uploaded files may come back as a path on the API host; make them loadable from the app. */
export function assetUrl(url) {
  if (!url) return ""
  if (/^(https?:|data:|blob:)/i.test(url)) return url
  const origin = API_URL.replace(/\/api\/?$/, "")
  return `${origin}${url.startsWith("/") ? "" : "/"}${url}`
}

export function fileNameFromUrl(url, fallback) {
  if (!url) return fallback
  try {
    const last = decodeURIComponent(new URL(assetUrl(url), window.location.href).pathname.split("/").pop() || "")
    return last || fallback
  } catch {
    return fallback
  }
}

export function isHttpUrl(value) {
  try {
    const url = new URL(value)
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".")
  } catch {
    return false
  }
}

/** "example.com/x" becomes "https://example.com/x"; anything with a scheme is left alone. */
export function withHttps(value) {
  const t = (value || "").trim()
  if (!t || /^[a-z][a-z0-9+.-]*:/i.test(t)) return t
  return `https://${t}`
}

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v))
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const defaultHours = () => DAYS.map((_, day) => ({ day, closed: day === 6, open: "10:00", close: "18:00" }))

function readPrivacy(raw) {
  const p = obj(raw)
  const pick = (v, allowed) => (allowed.includes(v) ? v : "public")
  return {
    phone: pick(p.phone, ["public", "request", "hidden"]),
    public_email: pick(p.public_email, ["public", "hidden"]),
    website: pick(p.website, ["public", "hidden"]),
    address: pick(p.address, ["public", "hidden"]),
  }
}

/* Appointment requests and private feedback: { appointments: { enabled, services, note }, feedback_enabled }. */
function readRequestSettings(b) {
  const a = obj(b.appointments)
  return {
    appointments: {
      enabled: a.enabled === true,
      services: (Array.isArray(a.services) ? a.services : []).map(str).filter(Boolean).slice(0, MAX_APPOINTMENT_SERVICES),
      note: str(a.note),
    },
    feedback_enabled: b.feedback_enabled === true,
  }
}

function cleanRequestSettings(b) {
  const a = obj(b.appointments)
  return {
    appointments: {
      enabled: a.enabled === true,
      services: (Array.isArray(a.services) ? a.services : [])
        .map((s) => str(s).trim().slice(0, 60))
        .filter(Boolean)
        .slice(0, MAX_APPOINTMENT_SERVICES),
      note: str(a.note).trim().slice(0, 160),
    },
    feedback_enabled: b.feedback_enabled === true,
  }
}

function readBusiness(raw) {
  const b = obj(raw)
  const savedHours = Array.isArray(b.hours) ? b.hours : []
  return {
    hours: defaultHours().map((fallback) => {
      const h = savedHours.find((x) => Number(x?.day) === fallback.day)
      if (!h) return fallback
      return {
        day: fallback.day,
        closed: Boolean(h.closed),
        open: TIME.test(h.open) ? h.open : "",
        close: TIME.test(h.close) ? h.close : "",
      }
    }),
    map_url: str(b.map_url),
    review_url: str(b.review_url),
    wifi: { ssid: str(obj(b.wifi).ssid), password: str(obj(b.wifi).password) },
    items_title: ITEM_TITLES.includes(b.items_title) ? b.items_title : ITEM_TITLES[0],
    items: (Array.isArray(b.items) ? b.items : [])
      .slice(0, MAX_ITEMS)
      .map((i) => ({ name: str(i?.name), price: str(i?.price), note: str(i?.note), image_url: str(i?.image_url) })),
    payment_label: str(b.payment_label),
    ...readRequestSettings(b),
    ...readFormSettings(b),
    ...readBusinessMedia(b),
    // Table QR codes are managed in QR & Share; the editor carries the list through untouched.
    tables: readTables(b),
    ...readBusinessInfo(b),
  }
}

function readStudent(raw) {
  const s = obj(raw)
  return {
    institution: str(s.institution),
    program: str(s.program),
    graduation_year: str(s.graduation_year),
    skills: (Array.isArray(s.skills) ? s.skills : []).map(str).filter(Boolean).slice(0, MAX_SKILLS),
    projects: (Array.isArray(s.projects) ? s.projects : [])
      .slice(0, MAX_PROJECTS)
      .map((p) => ({ title: str(p?.title), url: str(p?.url), description: str(p?.description) })),
  }
}

/** The editable extras from a profile row. Every field tolerates being absent. */
export function readExtras(profile) {
  const p = obj(profile)
  return {
    type: PROFILE_TYPES.includes(p.profile_type) ? p.profile_type : "PERSONAL",
    ne: { fullName: str(p.full_name_ne), jobTitle: str(p.job_title_ne), company: str(p.company_ne) },
    privacy: readPrivacy(p.privacy),
    business: readBusiness(p.business),
    student: readStudent(p.student),
  }
}

export const EMPTY_EXTRAS = readExtras({})

/** The profile row from a PUT, upload or delete response, whichever envelope it used. */
export const profileFrom = (data) => obj(data?.profile || data)

export const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/* ── Nepali details ─────────────────────────────────── */

export function cleanNe(ne) {
  return { fullName: ne.fullName.trim(), jobTitle: ne.jobTitle.trim(), company: ne.company.trim() }
}

export function validateNe(ne, t = profileEnglish) {
  const errors = {}
  for (const key of ["fullName", "jobTitle", "company"]) {
    if (ne[key].trim().length > 100) errors[key] = t("ne.tooLong")
  }
  return errors
}

/* ── Business ───────────────────────────────────────── */

const blankItem = (i) => !i.name.trim() && !i.price.trim() && !i.note.trim() && !i.image_url

export function cleanBusiness(b) {
  return {
    hours: b.hours.map((h) => ({ day: h.day, closed: h.closed, open: h.open, close: h.close })),
    map_url: withHttps(b.map_url),
    review_url: withHttps(b.review_url),
    // A password means nothing without its network, so it goes when the name is empty.
    wifi: { ssid: b.wifi.ssid.trim(), password: b.wifi.ssid.trim() ? b.wifi.password.trim() : "" },
    items_title: b.items_title,
    items: b.items
      .filter((i) => !blankItem(i))
      .map((i) => ({ name: i.name.trim(), price: i.price.trim(), note: i.note.trim(), image_url: i.image_url || "" })),
    payment_label: b.payment_label.trim(),
    ...cleanRequestSettings(b),
    ...cleanFormSettings(b),
    ...cleanBusinessMedia(b),
    tables: cleanTables(b.tables || []),
    ...cleanBusinessInfo(b),
  }
}

/** { hours: { [day]: message }, map_url, review_url, wifi_ssid, wifi_password, items: { [index]: message } }; only keys with a problem are present. */
export function validateBusiness(b, t = profileEnglish) {
  const errors = {}

  const hours = {}
  b.hours.forEach((h) => {
    if (h.closed) return
    if (!TIME.test(h.open) || !TIME.test(h.close)) hours[h.day] = t("hours.errorTimes")
    else if (h.open === h.close) hours[h.day] = t("hours.errorSame")
  })
  if (Object.keys(hours).length) errors.hours = hours

  const map = withHttps(b.map_url)
  if (map && !isHttpUrl(map)) errors.map_url = t("link.invalidFull")

  const review = withHttps(b.review_url)
  if (review && !isHttpUrl(review)) errors.review_url = t("link.invalidFull")
  else if (review && !isGooglePlaceUrl(review)) errors.review_url = t("review.notGoogle")

  const ssid = b.wifi.ssid.trim()
  const password = b.wifi.password.trim()
  if (ssid.length > MAX_WIFI_NAME) errors.wifi_ssid = t("wifi.nameTooLong", { max: MAX_WIFI_NAME })
  else if (!ssid && password) errors.wifi_ssid = t("wifi.nameMissing")
  if (password.length > MAX_WIFI_PASSWORD) errors.wifi_password = t("wifi.passwordTooLong", { max: MAX_WIFI_PASSWORD })

  const items = {}
  b.items.forEach((item, index) => {
    if (!blankItem(item) && !item.name.trim()) items[index] = t("items.errorName")
  })
  if (Object.keys(items).length) errors.items = items
  if (b.items.filter((i) => !blankItem(i)).length > MAX_ITEMS) errors.itemsCount = t("items.errorMax", { max: MAX_ITEMS })

  // Notices, closures and branches: codes that their own editors put into words (business-info.js).
  const info = businessInfoProblems(b)
  if (info) errors.info = info

  // The custom inquiry form: codes that its own editor puts into words (inquiry-form-utils.js).
  const inquiryForm = inquiryFormProblems(b)
  if (inquiryForm) errors.inquiry_form = inquiryForm

  return errors
}

/* ── Student ────────────────────────────────────────── */

const blankProject = (p) => !p.title.trim() && !p.url.trim() && !p.description.trim()

export function cleanStudent(s) {
  return {
    institution: s.institution.trim(),
    program: s.program.trim(),
    graduation_year: s.graduation_year.trim(),
    skills: s.skills,
    projects: s.projects
      .filter((p) => !blankProject(p))
      .map((p) => ({ title: p.title.trim(), url: withHttps(p.url), description: p.description.trim() })),
  }
}

/** { graduation_year, projects: { [index]: { title, url } } }; only keys with a problem are present. */
export function validateStudent(s, t = profileEnglish) {
  const errors = {}

  const year = s.graduation_year.trim()
  if (year) {
    const latest = new Date().getFullYear() + 10
    const n = Number(year)
    if (!/^\d{4}$/.test(year) || n < 1950 || n > latest) errors.graduation_year = t("student.yearInvalid", { latest })
  }

  const projects = {}
  s.projects.forEach((project, index) => {
    if (blankProject(project)) return
    const problem = {}
    if (!project.title.trim()) problem.title = t("projects.errorTitle")
    const url = withHttps(project.url)
    if (url && !isHttpUrl(url)) problem.url = t("link.invalidFull")
    if (Object.keys(problem).length) projects[index] = problem
  })
  if (Object.keys(projects).length) errors.projects = projects

  return errors
}

/** Adds a skill to the list. Returns { skills, error }. */
export function addSkill(skills, raw, t = profileEnglish) {
  const skill = raw.trim().replace(/\s+/g, " ")
  if (!skill) return { skills, error: "" }
  if (skill.length > MAX_SKILL_LENGTH) return { skills, error: t("skills.tooLong", { max: MAX_SKILL_LENGTH }) }
  if (skills.length >= MAX_SKILLS) return { skills, error: t("skills.max", { max: MAX_SKILLS }) }
  if (skills.some((s) => s.toLowerCase() === skill.toLowerCase())) return { skills, error: t("skills.duplicate") }
  return { skills: [...skills, skill], error: "" }
}

/* ---------- WhatsApp and Viber numbers ---------- */

/**
 * A WhatsApp or Viber number the way the server stores it: spaces, dashes and
 * brackets go, and a Nepali mobile typed without its country code gains +977.
 * "" when empty, null when it is not a phone number (7 to 15 digits).
 */
export function normalizeMessengerNumber(value) {
  const t = String(value ?? "").replace(/[\s\-().]/g, "")
  if (!t) return ""
  if (!/^\+?\d{7,15}$/.test(t)) return null
  if (t.startsWith("+")) return t
  if (/^9[78]\d{8}$/.test(t)) return `+977${t}`
  if (/^9779[78]\d{8}$/.test(t)) return `+${t}`
  return t
}
