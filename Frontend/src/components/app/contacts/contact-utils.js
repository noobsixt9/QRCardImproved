import { BookmarkCheck, Camera, Keyboard, Link2, QrCode, Repeat2 } from "lucide-react"
import { dayLabel } from "@/data/sample"
import contactsEnglish from "@/i18n/contacts.en"
import { LANG_NE } from "@/i18n/language"
import { dateText, followUpState, formatShortDayText, metLine, toDateInput } from "./follow-up"

/**
 * Where a contact can come from. "Added manually" is for ones the user types in;
 * "Paper card" is for ones read from a photo of someone's paper visiting card.
 */
export const SOURCES = ["Printed card", "Shared link", "Exchange form", "Paper card", "Added manually"]
export const MANUAL_SOURCE = "Added manually"
export const PAPER_SOURCE = "Paper card"

/** A card kept with "Save to My QRCard". Set by the server only, so it is not offered in SOURCES. */
export const SAVED_SOURCE = "Saved card"

export const SOURCE_ICONS = {
  "Printed card": QrCode, "Shared link": Link2, "Exchange form": Repeat2, "Paper card": Camera, "Added manually": Keyboard,
  [SAVED_SOURCE]: BookmarkCheck,
}

/** Table header and filter wording for a source, in Title Case. */
export const sourceLabel = (source) => source.replace(/\b[a-z]/g, (c) => c.toUpperCase())

/*
 * Translated labels. The stored value never changes; it is looked up here to find the
 * key for the label on screen. `t` comes from useContactsText().
 */
export const SOURCE_KEYS = {
  "Printed card": "source.printedCard",
  "Shared link": "source.sharedLink",
  "Exchange form": "source.exchangeForm",
  "Paper card": "source.paperCard",
  "Added manually": "source.addedManually",
  [SAVED_SOURCE]: "source.savedCard",
}

/** The label for a stored source. A source this list does not know is shown as stored. */
export const sourceText = (source, t) => (SOURCE_KEYS[source] ? t(SOURCE_KEYS[source]) : sourceLabel(String(source ?? "")))

export const TAG_KEYS = { Lead: "tag.lead", Client: "tag.client", Partner: "tag.partner" }

/** The label for a stored tag. A tag this list does not know is shown as stored. */
export const tagText = (tag, t) => (TAG_KEYS[tag] ? t(TAG_KEYS[tag]) : tag)

const DAY = 864e5
const startOfDay = (value) => { const d = new Date(value); d.setHours(0, 0, 0, 0); return d.getTime() }

/**
 * Whole days since the contact arrived. Sample contacts carry `daysAgo`;
 * ones added in the app carry `addedAt` (a timestamp), so they age properly.
 */
export function daysSince(contact) {
  if (contact.addedAt) return Math.max(0, Math.round((startOfDay(Date.now()) - startOfDay(contact.addedAt)) / DAY))
  return contact.daysAgo ?? 0
}

/** The date the contact arrived, as a Date. */
export function addedDate(contact) {
  return contact.addedAt ? new Date(contact.addedAt) : new Date(startOfDay(Date.now()) - (contact.daysAgo ?? 0) * DAY)
}

export function initialsOf(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return "?"
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase()
}

/** "Brand Strategist at Himal Creative", or whichever half exists. */
export function roleLine(contact) {
  if (contact.role && contact.company) return `${contact.role} at ${contact.company}`
  return contact.role || contact.company || ""
}

/** roleLine() with the joining word translated. */
export function roleLineText(contact, t) {
  if (contact.role && contact.company) return t("contact.roleAt", { role: contact.role, company: contact.company })
  return contact.role || contact.company || ""
}

const fullDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" })

/** When the contact arrived: "Today", "Yesterday", or the day and month. */
export function addedText(contact, t, lang) {
  const days = daysSince(contact)
  if (days === 0) return t("date.today")
  if (days === 1) return t("date.yesterday")
  return lang === LANG_NE ? formatShortDayText(addedDate(contact), t, lang) : dayLabel(days)
}

/** The full date the contact arrived, "20 November 2026". */
export const addedDateText = (contact, t, lang) => dateText(addedDate(contact), t, lang, fullDate)

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[\d\s().-]+$/

/** Checks the add / edit form. Returns { field: key } for each problem; the keys are in the contacts dictionary. */
function contactProblems(values, contacts, editingId) {
  const errors = {}
  const name = values.name.trim()
  const email = values.email.trim()
  const phone = values.phone.trim()

  if (!name) errors.name = "validation.nameRequired"
  else if (name.length > 80) errors.name = "validation.nameLong"

  if (email && !EMAIL.test(email)) errors.email = "validation.emailInvalid"
  else if (email && contacts.some((c) => c.id !== editingId && c.email?.toLowerCase() === email.toLowerCase())) {
    errors.email = "validation.emailTaken"
  }

  if (phone && (!PHONE.test(phone) || phone.replace(/\D/g, "").length < 7)) {
    errors.phone = "validation.phoneInvalid"
  }

  if (!email && !phone) {
    errors.email = errors.email || "validation.emailOrPhone"
    errors.phone = errors.phone || "validation.emailOrPhone"
  }

  if (values.note.length > 500) errors.note = "validation.noteLong"
  if ((values.metAt || "").trim().length > 120) errors.metAt = "validation.metAtLong"
  return errors
}

const withText = (problems, text) => Object.fromEntries(Object.entries(problems).map(([field, key]) => [field, text(key)]))

/** Checks the add / edit form. Returns { field: message } for each problem, in English. */
export function validateContact(values, contacts, editingId) {
  return withText(contactProblems(values, contacts, editingId), (key) => contactsEnglish[key])
}

/** validateContact() with the messages in the reader's language. */
export function validateContactText(values, contacts, editingId, t) {
  return withText(contactProblems(values, contacts, editingId), t)
}

/* ---------- files ---------- */

function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fileSlug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "contact"

/**
 * One CSV cell. Quotes are doubled, and text that a spreadsheet would run
 * as a formula (these details are typed in by strangers) is made plain text.
 * Phone numbers such as "+977 981…" are left alone.
 */
function csvCell(value) {
  let text = String(value ?? "")
  if (/^[=+\-@\t\r]/.test(text) && !PHONE.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

const FOLLOW_UP_STATUS = { none: "", done: "Done", due: "Due", upcoming: "Upcoming" }

export function contactsToCsv(contacts) {
  const header = [
    "Name", "Role", "Company", "Email", "Phone", "Source", "Tags", "Added", "Met At", "Met On", "Follow Up On", "Follow-Up Status", "Note",
  ]
  const rows = contacts.map((c) => [
    c.name, c.role, c.company, c.email, c.phone, c.source, (c.tags || []).join("; "),
    localIsoDate(addedDate(c)), c.metAt, toDateInput(c.metOn), toDateInput(c.followUpAt), FOLLOW_UP_STATUS[followUpState(c)], c.note,
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n"
}

function localIsoDate(date) {
  const pad = (n) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Downloads the given contacts as a spreadsheet file. The BOM makes Excel read it as UTF-8. */
export function downloadCsv(contacts) {
  download(`qrcard-contacts-${localIsoDate(new Date())}.csv`, "\uFEFF" + contactsToCsv(contacts), "text/csv;charset=utf-8")
}

const vEscape = (text) => String(text ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1")

/** A vCard 3.0, the format phones use for "add to contacts". */
export function contactToVCard(contact) {
  const parts = contact.name.trim().split(/\s+/)
  const family = parts.length > 1 ? parts[parts.length - 1] : ""
  const given = parts.length > 1 ? parts.slice(0, -1).join(" ") : parts[0] || ""
  // Phones have no "where we met" field, so it travels at the top of the note.
  const note = [metLine(contact), contact.note].filter(Boolean).join("\n")
  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${vEscape(family)};${vEscape(given)};;;`,
    `FN:${vEscape(contact.name.trim())}`,
    contact.company && `ORG:${vEscape(contact.company)}`,
    contact.role && `TITLE:${vEscape(contact.role)}`,
    contact.phone && `TEL;TYPE=CELL:${contact.phone.replace(/[^\d+]/g, "")}`,
    contact.email && `EMAIL;TYPE=INTERNET:${vEscape(contact.email)}`,
    note && `NOTE:${vEscape(note)}`,
    "END:VCARD",
  ]
  return lines.filter(Boolean).join("\r\n") + "\r\n"
}

export function downloadVCard(contact) {
  download(`${fileSlug(contact.name)}.vcf`, contactToVCard(contact), "text/vcard;charset=utf-8")
}

/** Copies text; resolves to true when it worked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
