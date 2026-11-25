/*
 * The inquiry form editor (My Profile → Details → Business): the editable shape of
 * Profile.business.inquiry_form, what is saved, what is wrong with it, and the starter
 * templates. The server validates the same definition again
 * (Backend modules/inquiries/inquiry.form.js).
 */
import {
  CHOICE_TYPES, FIELD_TYPES, MAX_FIELDS, MAX_HELP, MAX_INTRO, MAX_LABEL, MAX_OPTION, MAX_OPTIONS, MAX_SUBMIT_LABEL, MAX_TITLE,
} from "../public/inquiry-utils.js"
import { TEMPLATES } from "./inquiry-templates.js"

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {})
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v))
const line = (v) => str(v).replace(/\s+/g, " ").trim()

/** A short id no other question in `fields` has. Ids are never shown; they tie an answer to its question. */
export function newFieldId(fields, random = Math.random) {
  const taken = new Set(fields.map((f) => String(f.id).toLowerCase()))
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const id = `q${Math.floor(random() * 36 ** 6).toString(36).padStart(6, "0")}`
    if (!taken.has(id)) return id
  }
  return `q${Date.now().toString(36)}`
}

export const blankField = (fields) => ({ id: newFieldId(fields), label: "", type: "text", required: false, options: [], help: "" })

/** The editor's copy of the form: every key present, whatever was stored. */
export function readFormSettings(business) {
  const b = obj(business)
  const raw = obj(b.inquiry_form)
  const seen = new Set()
  const fields = []
  for (const item of Array.isArray(raw.fields) ? raw.fields : []) {
    const f = obj(item)
    const id = str(f.id)
    if (!ID.test(id) || seen.has(id.toLowerCase())) continue
    seen.add(id.toLowerCase())
    fields.push({
      id,
      label: str(f.label),
      type: FIELD_TYPES.includes(f.type) ? f.type : "text",
      required: f.required === true,
      options: (Array.isArray(f.options) ? f.options : []).map(str).slice(0, MAX_OPTIONS),
      help: str(f.help),
    })
    if (fields.length >= MAX_FIELDS) break
  }
  return {
    inquiry_form: { enabled: raw.enabled === true, title: str(raw.title), intro: str(raw.intro), submit_label: str(raw.submit_label), fields },
    testimonials_enabled: b.testimonials_enabled === true,
    testimonials_average: b.testimonials_average === true,
  }
}

/** What is sent to the server: text trimmed, options only on choice questions, empty options dropped. */
export function cleanFormSettings(business) {
  const b = obj(business)
  const form = obj(b.inquiry_form)
  return {
    inquiry_form: {
      enabled: form.enabled === true,
      title: line(form.title).slice(0, MAX_TITLE),
      intro: line(form.intro).slice(0, MAX_INTRO),
      submit_label: line(form.submit_label).slice(0, MAX_SUBMIT_LABEL),
      fields: (Array.isArray(form.fields) ? form.fields : []).slice(0, MAX_FIELDS).map((f) => ({
        id: f.id,
        label: line(f.label).slice(0, MAX_LABEL),
        type: f.type,
        required: f.required === true,
        ...(CHOICE_TYPES.includes(f.type) ? { options: f.options.map((o) => line(o).slice(0, MAX_OPTION)).filter(Boolean) } : {}),
        help: line(f.help).slice(0, MAX_HELP),
      })),
    },
    testimonials_enabled: b.testimonials_enabled === true,
    // The average line is part of the section: it is not kept on when the section is off.
    testimonials_average: b.testimonials_enabled === true && b.testimonials_average === true,
  }
}

/**
 * What stops the form from being saved, as codes the editor puts into words:
 * { form?: "noFields", fields?: { [index]: { label?: "missing", options?: "tooFew" | "duplicate" } } }
 * or null when there is nothing wrong.
 */
export function inquiryFormProblems(business) {
  const form = obj(obj(business).inquiry_form)
  const list = Array.isArray(form.fields) ? form.fields : []
  const problems = {}
  const fields = {}
  list.forEach((field, index) => {
    const problem = {}
    if (!line(field.label)) problem.label = "missing"
    if (CHOICE_TYPES.includes(field.type)) {
      const options = field.options.map(line).filter(Boolean)
      if (options.length < 2) problem.options = "tooFew"
      else if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) problem.options = "duplicate"
    }
    if (Object.keys(problem).length) fields[index] = problem
  })
  if (Object.keys(fields).length) problems.fields = fields
  if (form.enabled === true && list.length === 0) problems.form = "noFields"
  return Object.keys(problems).length ? problems : null
}

/** The list with the question at `index` moved one place up (-1) or down (+1). */
export function moveField(fields, index, step) {
  const target = index + step
  if (index < 0 || index >= fields.length || target < 0 || target >= fields.length) return fields
  const next = [...fields]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}

export const TEMPLATE_KEYS = TEMPLATES.en.map((template) => template.key)

/**
 * A starter form in the owner's interface language ("en" or "ne"), ready for the editor:
 * { title, intro, submit_label, fields }. The owner edits it freely afterwards; it is their
 * content from then on and is stored in the one language it was loaded in. Null for an unknown key.
 */
export function loadTemplate(key, lang = "en") {
  const template = (TEMPLATES[lang] || TEMPLATES.en).find((entry) => entry.key === key) || TEMPLATES.en.find((entry) => entry.key === key)
  if (!template) return null
  return {
    title: template.title,
    intro: template.intro,
    submit_label: template.submit_label || "",
    fields: template.fields.map((field) => ({
      id: field.id,
      label: field.label,
      type: field.type,
      required: field.required === true,
      options: CHOICE_TYPES.includes(field.type) ? [...field.options] : [],
      help: field.help || "",
    })),
  }
}
