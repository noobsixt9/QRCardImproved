/*
 * Custom inquiry forms, shared by the visitor's dialog, the owner's Inquiries tab and the
 * form editor: reading a form definition out of Profile.business, checking answers before
 * they are sent, and putting stored answers into words.
 * The server applies the same rules again (Backend modules/inquiries/inquiry.form.js).
 */
import { isEmail, isPhone } from "./appointment-utils.js"

export const FIELD_TYPES = ["text", "long_text", "number", "choice", "multi_choice", "date", "yes_no"]
export const CHOICE_TYPES = ["choice", "multi_choice"]
export const STATUSES = ["NEW", "CONTACTED", "CLOSED"]

export const MAX_FIELDS = 10
export const MAX_OPTIONS = 10
export const MAX_TITLE = 60
export const MAX_INTRO = 200
export const MAX_SUBMIT_LABEL = 30
export const MAX_LABEL = 60
export const MAX_OPTION = 40
export const MAX_HELP = 100
export const MAX_NAME = 80
export const MAX_CONTACT = 120
export const MAX_TEXT_ANSWER = 200
export const MAX_LONG_ANSWER = 1000
export const MAX_NUMBER = 1e12
export const MAX_OWNER_NOTE = 1000

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/
const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {})
const line = (value) => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim() : "")

/**
 * The published form as the visitor's dialog uses it: only well-formed questions.
 * `title` is "" when the owner wrote none (the dialog then shows its own default).
 */
export function readInquiryForm(business) {
  const raw = plain(plain(business).inquiry_form)
  const seen = new Set()
  const fields = []
  for (const item of Array.isArray(raw.fields) ? raw.fields : []) {
    const f = plain(item)
    const id = typeof f.id === "string" ? f.id : ""
    const label = line(f.label).slice(0, MAX_LABEL)
    if (!ID.test(id) || !label || !FIELD_TYPES.includes(f.type) || seen.has(id.toLowerCase())) continue
    const options = CHOICE_TYPES.includes(f.type)
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => line(o).slice(0, MAX_OPTION)).filter(Boolean))].slice(0, MAX_OPTIONS)
      : []
    if (CHOICE_TYPES.includes(f.type) && options.length < 2) continue
    seen.add(id.toLowerCase())
    fields.push({ id, label, type: f.type, required: f.required === true, options, help: line(f.help).slice(0, MAX_HELP) })
    if (fields.length >= MAX_FIELDS) break
  }
  return {
    enabled: raw.enabled === true && fields.length > 0,
    title: line(raw.title).slice(0, MAX_TITLE),
    intro: line(raw.intro).slice(0, MAX_INTRO),
    submit_label: line(raw.submit_label).slice(0, MAX_SUBMIT_LABEL),
    fields,
  }
}

/** A real calendar day written YYYY-MM-DD, in the range the server takes. */
export function isRealDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split("-").map(Number)
  if (y < 1900 || y > 2100) return false
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

/** What an untouched answer is for each kind of question. */
export function emptyAnswer(field) {
  return field.type === "multi_choice" ? [] : ""
}

const isBlank = (value) => (Array.isArray(value) ? value.length === 0 : String(value ?? "").trim() === "")

/**
 * Why one answer cannot be sent: "required", "tooLong", "number", "option", "date", "yesNo";
 * "" when it is fine. `value` is what the dialog holds: a string, or a list for multi-choice.
 */
export function answerProblem(field, value) {
  if (isBlank(value)) return field.required ? "required" : ""
  switch (field.type) {
    case "text":
      return String(value).trim().length > MAX_TEXT_ANSWER ? "tooLong" : ""
    case "long_text":
      return String(value).trim().length > MAX_LONG_ANSWER ? "tooLong" : ""
    case "number": {
      const text = String(value).trim().replace(/,/g, "")
      return /^-?\d+(\.\d+)?$/.test(text) && Math.abs(Number(text)) <= MAX_NUMBER ? "" : "number"
    }
    case "choice":
      return field.options.includes(value) ? "" : "option"
    case "multi_choice":
      return Array.isArray(value) && value.every((v) => field.options.includes(v)) ? "" : "option"
    case "date":
      return isRealDate(value) ? "" : "date"
    case "yes_no":
      return value === "yes" || value === "no" ? "" : "yesNo"
    default:
      return ""
  }
}

/**
 * Checks the whole dialog: `values` is { name, contact, answers: { [id]: value } }.
 * Returns { name?, contact?, [field id]?: code }; empty when everything can be sent.
 */
export function inquiryProblems(form, values) {
  const problems = {}
  const name = line(values.name)
  if (!name) problems.name = "required"
  else if (name.length > MAX_NAME) problems.name = "tooLong"
  const contact = line(values.contact)
  if (!contact) problems.contact = "required"
  else if (contact.length > MAX_CONTACT || (!isPhone(contact) && !isEmail(contact))) problems.contact = "contact"
  for (const field of form.fields) {
    const problem = answerProblem(field, plain(values.answers)[field.id])
    if (problem) problems[field.id] = problem
  }
  return problems
}

/** What is sent to the server: blanks left out, text trimmed. */
export function inquiryPayload(form, values) {
  const answers = {}
  for (const field of form.fields) {
    const value = plain(values.answers)[field.id]
    if (isBlank(value)) continue
    answers[field.id] = Array.isArray(value) ? value : String(value).trim()
  }
  return { name: line(values.name), contact: line(values.contact), answers }
}

/** The server's refusal code for one answer → the code the dialog words. */
const SERVER_CODES = { required: "required", too_long: "tooLong", number: "number", option: "option", date: "date", yes_no: "yesNo", contact: "contact", invalid: "invalid" }

/** { [field id | name | contact]: code } from a refused submission's `errors`, or {} when it carried none. */
export function serverProblems(body) {
  const out = {}
  for (const [key, problem] of Object.entries(plain(plain(body).errors))) {
    if (key === "_form") continue
    out[key] = SERVER_CODES[plain(problem).code] || "invalid"
  }
  return out
}

/* ---------- stored answers ---------- */

/** Stored answers as a list of { id, label, value } with plain values only. */
export function readAnswers(stored) {
  const out = []
  for (const item of Array.isArray(stored) ? stored : []) {
    const a = plain(item)
    const value = a.value
    const ok = typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      || (Array.isArray(value) && value.every((v) => typeof v === "string"))
    if (typeof a.label === "string" && ok) out.push({ id: String(a.id ?? ""), label: a.label, value })
  }
  return out
}

/** An answer as one piece of text. `words` is { yes, no } in the reader's language. */
export function answerText(value, words = { yes: "Yes", no: "No" }) {
  if (value === true) return words.yes
  if (value === false) return words.no
  if (Array.isArray(value)) return value.join(", ")
  return String(value ?? "")
}

/** The first few answers as "Label: value" lines, for a card in the list. */
export function answerSummary(answers, words, count = 2) {
  return readAnswers(answers).slice(0, count).map((a) => {
    const text = answerText(a.value, words).replace(/\s+/g, " ").trim()
    return { label: a.label, text: text.length > 90 ? `${text.slice(0, 89)}…` : text }
  })
}

/** How to reach a visitor from what they left: { kind: "email" | "phone" | "", href } */
export function contactLink(contact) {
  const value = line(contact)
  if (isEmail(value)) return { kind: "email", href: `mailto:${value}` }
  if (isPhone(value)) return { kind: "phone", href: `tel:${value.replace(/[^\d+]/g, "")}` }
  return { kind: "", href: "" }
}
