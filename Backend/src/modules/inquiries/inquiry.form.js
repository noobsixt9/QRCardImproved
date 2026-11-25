/*
 * Custom inquiry forms: the rules. Everything here is pure (no database, no clock unless
 * passed in) and is covered by inquiry.form.test.js.
 *
 * A business writes its own questions (Profile.business.inquiry_form); a visitor answers
 * them from the public card. The visitor's name and their phone or email are ALWAYS asked
 * and are not part of the definition, so the owner can always reply.
 *
 *   inquiry_form = { enabled, title, intro, submit_label, fields: [ up to 10 ] }
 *   field        = { id, label, type, required, options (choice types only), help }
 *
 * A submission is checked against the PUBLISHED definition: answers to questions that are
 * not in it are dropped, and each answer is stored with the question's label as it read on
 * that day, because the owner may reword or remove the question later.
 */
const { z } = require('zod')

const FIELD_TYPES = ['text', 'long_text', 'number', 'choice', 'multi_choice', 'date', 'yes_no']
const CHOICE_TYPES = ['choice', 'multi_choice']
const STATUSES = ['NEW', 'CONTACTED', 'CLOSED']

const MAX_FIELDS = 10
const MAX_OPTIONS = 10
const MAX_TITLE = 60
const MAX_INTRO = 200
const MAX_SUBMIT_LABEL = 30
const MAX_LABEL = 60
const MAX_OPTION = 40
const MAX_HELP = 100
// The whole definition as JSON: a guard on top of the per-part limits above.
const MAX_FORM_JSON = 6000

const MAX_NAME = 80
const MAX_CONTACT = 120
const MAX_TEXT_ANSWER = 200
const MAX_LONG_ANSWER = 1000
const MAX_NUMBER = 1e12
const MIN_YEAR = 1900
const MAX_YEAR = 2100
// Everything one visitor's answers may take up as JSON once checked.
const MAX_ANSWERS_JSON = 8000
// How many keys an `answers` object may carry before it is refused outright.
const MAX_ANSWER_KEYS = 40
const MAX_OWNER_NOTE = 1000
const MAX_INQUIRIES_PER_PROFILE = 2000
// The same visitor sending the same answers again within this time is told it already arrived.
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000

const DEFAULT_TITLE = 'Send an Inquiry'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** One line of plain text: control characters and runs of spaces become one space. */
function oneLine(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** Text that may keep its line breaks; other control characters go. */
function manyLines(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/* ── The definition (validated when the profile or its draft is saved) ───── */

const line = (max, label) =>
  z.string({ invalid_type_error: `${label} must be text` })
    .transform(oneLine)
    .refine((v) => v.length <= max, { message: `${label} must be ${max} characters or fewer` })

const optionalLine = (max, label) => z.union([line(max, label), z.null()]).optional().transform((v) => v || '')

const fieldSchema = z
  .object({
    id: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/, 'A question id may use letters, digits, - and _ (up to 24)'),
    label: line(MAX_LABEL, 'A question').refine((v) => v.length > 0, { message: 'Every question needs its text' }),
    type: z.enum(FIELD_TYPES, { errorMap: () => ({ message: `A question type must be one of: ${FIELD_TYPES.join(', ')}` }) }),
    required: z.boolean().optional().default(false),
    options: z
      .array(line(MAX_OPTION, 'An option').refine((v) => v.length > 0, { message: 'An option cannot be empty' }))
      .max(MAX_OPTIONS, `A question can have up to ${MAX_OPTIONS} options`)
      .nullable()
      .optional()
      .transform((v) => v || []),
    help: optionalLine(MAX_HELP, 'A hint'),
  })
  .strict()
  .superRefine((field, ctx) => {
    if (!CHOICE_TYPES.includes(field.type)) return
    if (field.options.length < 2) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'A choice question needs at least 2 options' })
    }
    if (new Set(field.options.map((o) => o.toLowerCase())).size !== field.options.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Each option can only be listed once' })
    }
  })
  // Options mean something for the choice types only; a hint is stored only when written.
  .transform(({ id, label, type, required, options, help }) => ({
    id,
    label,
    type,
    required,
    ...(CHOICE_TYPES.includes(type) ? { options } : {}),
    ...(help ? { help } : {}),
  }))

const inquiryFormSchema = z
  .object({
    enabled: z.boolean().nullable().optional().transform((v) => v === true),
    title: optionalLine(MAX_TITLE, 'The form title'),
    intro: optionalLine(MAX_INTRO, 'The introduction'),
    submit_label: optionalLine(MAX_SUBMIT_LABEL, 'The button label'),
    fields: z.array(fieldSchema).max(MAX_FIELDS, `A form can have up to ${MAX_FIELDS} questions`).nullable().optional().transform((v) => v || []),
  })
  .strict()
  .superRefine((form, ctx) => {
    if (new Set(form.fields.map((f) => f.id.toLowerCase())).size !== form.fields.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fields'], message: 'Each question needs its own id' })
    }
    if (form.enabled && form.fields.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fields'], message: 'Add at least one question before switching the inquiry form on' })
    }
    if (JSON.stringify(form).length > MAX_FORM_JSON) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'The inquiry form is too large. Shorten or remove some questions' })
    }
  })
  .nullable()
  .optional()

/** The keys this feature adds to the `business` object of a profile (profile.schema.js spreads them in). */
const formsShape = {
  inquiry_form: inquiryFormSchema,
  // Testimonials (appointments/feedback.testimonials.js): the section, and the average line above it.
  testimonials_enabled: z.boolean().nullable().optional(),
  testimonials_average: z.boolean().nullable().optional(),
}

/** Stored only when used, so a business that uses none of it keeps the JSON it had. */
function storeForms({ inquiry_form, testimonials_enabled, testimonials_average, ...rest }) {
  const out = { ...rest }
  if (inquiry_form && (inquiry_form.enabled || inquiry_form.fields.length || inquiry_form.title || inquiry_form.intro || inquiry_form.submit_label)) {
    const { enabled, title, intro, submit_label, fields } = inquiry_form
    out.inquiry_form = { enabled, ...(title ? { title } : {}), ...(intro ? { intro } : {}), ...(submit_label ? { submit_label } : {}), fields }
  }
  if (testimonials_enabled === true) out.testimonials_enabled = true
  if (testimonials_average === true) out.testimonials_average = true
  return out
}

/* ── Reading a stored definition ─────────────────────────────────────────── */

/**
 * The form as it is used: only well-formed questions, at most MAX_FIELDS, with the default
 * title filled in. Tolerates anything in the JSON column. `enabled` is true only for an
 * exact `true` with at least one usable question.
 */
function readForm(business) {
  const raw = plainObject(plainObject(business).inquiry_form)
  const seen = new Set()
  const fields = []
  for (const item of Array.isArray(raw.fields) ? raw.fields : []) {
    const f = plainObject(item)
    const id = typeof f.id === 'string' ? f.id : ''
    const label = oneLine(f.label).slice(0, MAX_LABEL)
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/.test(id) || !label || !FIELD_TYPES.includes(f.type) || seen.has(id.toLowerCase())) continue
    const options = CHOICE_TYPES.includes(f.type)
      ? [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => oneLine(o).slice(0, MAX_OPTION)).filter(Boolean))].slice(0, MAX_OPTIONS)
      : []
    if (CHOICE_TYPES.includes(f.type) && options.length < 2) continue
    seen.add(id.toLowerCase())
    fields.push({ id, label, type: f.type, required: f.required === true, options, help: oneLine(f.help).slice(0, MAX_HELP) })
    if (fields.length >= MAX_FIELDS) break
  }
  return {
    enabled: raw.enabled === true && fields.length > 0,
    title: oneLine(raw.title).slice(0, MAX_TITLE) || DEFAULT_TITLE,
    intro: oneLine(raw.intro).slice(0, MAX_INTRO),
    submit_label: oneLine(raw.submit_label).slice(0, MAX_SUBMIT_LABEL),
    fields,
  }
}

/** Whether this profile takes inquiries right now: a Business profile with a published, switched-on form. */
function acceptsInquiries(profile) {
  return profile?.profile_type === 'BUSINESS' && readForm(profile.business).enabled
}

/* ── A visitor's submission ──────────────────────────────────────────────── */

/** A phone number (7 to 15 digits, optional +) or an email address, as it is stored; null when it is neither. */
function normalizeContact(value) {
  const raw = oneLine(value)
  if (!raw || raw.length > MAX_CONTACT) return null
  if (EMAIL.test(raw)) return raw
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return `${raw.startsWith('+') ? '+' : ''}${digits}`
}

/** What two spellings of one contact have in common (+977 98… and 98… are one person; email case does not matter). */
function contactKey(value) {
  const raw = String(value ?? '').trim().toLowerCase()
  if (raw.includes('@')) return raw
  const digits = raw.replace(/\D/g, '')
  return digits.length > 10 && digits.startsWith('977') ? digits.slice(3) : digits
}

/** A real calendar day written YYYY-MM-DD, within a sane range. */
function isRealDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  if (y < MIN_YEAR || y > MAX_YEAR) return false
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

const isBlank = (value) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0)

const fail = (code, message) => ({ error: { code, message } })

/** One answer against its question: { value } or { error: { code, message } }. `raw` is never blank here. */
function checkAnswer(field, raw) {
  switch (field.type) {
    case 'text':
    case 'long_text': {
      if (typeof raw !== 'string' && typeof raw !== 'number') return fail('invalid', 'Enter text')
      const max = field.type === 'text' ? MAX_TEXT_ANSWER : MAX_LONG_ANSWER
      const value = field.type === 'text' ? oneLine(raw) : manyLines(raw)
      if (value.length > max) return fail('too_long', `Keep it under ${max} characters`)
      return { value }
    }
    case 'number': {
      const text = typeof raw === 'number' ? String(raw) : typeof raw === 'string' ? raw.trim().replace(/,/g, '') : ''
      if (!/^-?\d+(\.\d+)?$/.test(text)) return fail('number', 'Enter a number')
      const value = Number(text)
      if (!Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) return fail('number', 'Enter a smaller number')
      return { value }
    }
    case 'choice': {
      if (typeof raw !== 'string' || !field.options.includes(raw)) return fail('option', 'Choose one of the options')
      return { value: raw }
    }
    case 'multi_choice': {
      if (!Array.isArray(raw) || raw.length > MAX_OPTIONS || raw.some((v) => typeof v !== 'string' || !field.options.includes(v))) {
        return fail('option', 'Choose from the options')
      }
      // In the order the business listed them, each once.
      return { value: field.options.filter((option) => raw.includes(option)) }
    }
    case 'date':
      return isRealDate(raw) ? { value: raw } : fail('date', 'Enter a valid date')
    case 'yes_no': {
      if (raw === true || raw === 'yes') return { value: true }
      if (raw === false || raw === 'no') return { value: false }
      return fail('yes_no', 'Choose Yes or No')
    }
    default:
      return fail('invalid', 'This question cannot be answered')
  }
}

/**
 * Checks what a visitor sent against the published form.
 * `input` is { name, contact, answers: { [field id]: value } }.
 * Returns { ok: true, data: { name, contact, answers: [{ id, label, value }] } }
 *      or { ok: false, errors: { name?, contact?, [field id]?: { code, message }, _form? } }.
 * Answers to ids that are not in the form are dropped without an error.
 */
function checkSubmission(form, input) {
  const body = plainObject(input)
  const errors = {}

  const name = oneLine(body.name)
  if (!name) errors.name = { code: 'required', message: 'Your name is required' }
  else if (name.length > MAX_NAME) errors.name = { code: 'too_long', message: `Keep your name under ${MAX_NAME} characters` }

  let contact = null
  if (isBlank(body.contact)) errors.contact = { code: 'required', message: 'Enter your phone number or email' }
  else {
    contact = typeof body.contact === 'string' || typeof body.contact === 'number' ? normalizeContact(body.contact) : null
    if (!contact) errors.contact = { code: 'contact', message: 'Enter a valid phone number or email address' }
  }

  const given = plainObject(body.answers)
  const answers = []
  for (const field of form.fields) {
    const raw = Object.hasOwn(given, field.id) ? given[field.id] : undefined
    if (isBlank(raw)) {
      if (field.required) errors[field.id] = { code: 'required', message: 'This question needs an answer' }
      continue
    }
    const result = checkAnswer(field, raw)
    if (result.error) { errors[field.id] = result.error; continue }
    // An optional text answer that was only spaces or control characters is no answer.
    if (result.value === '') {
      if (field.required) errors[field.id] = { code: 'required', message: 'This question needs an answer' }
      continue
    }
    answers.push({ id: field.id, label: field.label, value: result.value })
  }

  if (!Object.keys(errors).length && JSON.stringify(answers).length > MAX_ANSWERS_JSON) {
    errors._form = { code: 'too_large', message: 'Your answers are too long. Please shorten them' }
  }
  if (Object.keys(errors).length) return { ok: false, errors }
  return { ok: true, data: { name, contact, answers } }
}

/* ── Showing stored answers ──────────────────────────────────────────────── */

/** Stored answers as they are trusted on the way out: a list of { id, label, value } with plain values only. */
function readAnswers(stored) {
  const out = []
  for (const item of Array.isArray(stored) ? stored : []) {
    const a = plainObject(item)
    const value = a.value
    const plain = typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
      || (Array.isArray(value) && value.every((v) => typeof v === 'string'))
    if (typeof a.id !== 'string' || typeof a.label !== 'string' || !plain) continue
    out.push({ id: a.id, label: a.label, value })
  }
  return out
}

/** An answer as one piece of text (English): Yes/No, options joined with commas. */
function answerText(value) {
  if (value === true) return 'Yes'
  if (value === false) return 'No'
  if (Array.isArray(value)) return value.join(', ')
  return String(value ?? '')
}

/* ── CSV export ──────────────────────────────────────────────────────────── */

const PHONE = /^\+?[\d\s().-]+$/

/**
 * One CSV cell. Quotes are doubled, and text a spreadsheet would run as a formula (all of
 * this is typed by strangers) is made plain text with a leading apostrophe. A phone number
 * such as "+977 981…" is left as it is.
 */
function csvCell(value) {
  let text = String(value ?? '')
  if (/^[=+\-@\t\r]/.test(text) && !PHONE.test(text)) text = `'${text}`
  return `"${text.replace(/"/g, '""')}"`
}

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const two = (n) => String(n).padStart(2, '0')

/** "2026-11-23 14:05" in Nepal time. */
function nepalStamp(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() + NEPAL_OFFSET_MS)
  return `${local.getUTCFullYear()}-${two(local.getUTCMonth() + 1)}-${two(local.getUTCDate())} ${two(local.getUTCHours())}:${two(local.getUTCMinutes())}`
}

const STATUS_LABELS = { NEW: 'New', CONTACTED: 'Contacted', CLOSED: 'Closed' }

/**
 * Every inquiry as one CSV file: the fixed columns, then one column per question label in
 * the order the labels were first seen (a question that was reworded has a column for each
 * wording). Starts with a byte order mark so Excel reads Nepali text as UTF-8.
 */
function inquiriesCsv(rows) {
  const labels = []
  const seen = new Set()
  const parsed = rows.map((row) => ({ row, answers: readAnswers(row.answers) }))
  for (const { answers } of parsed) {
    for (const answer of answers) {
      if (!seen.has(answer.label)) { seen.add(answer.label); labels.push(answer.label) }
    }
  }
  const header = ['Received (Nepal Time)', 'Name', 'Contact', 'Status', 'Note', ...labels]
  const lines = parsed.map(({ row, answers }) => {
    const byLabel = new Map()
    for (const answer of answers) if (!byLabel.has(answer.label)) byLabel.set(answer.label, answerText(answer.value))
    return [nepalStamp(row.created_at), row.name, row.contact, STATUS_LABELS[row.status] || row.status, row.owner_note || '', ...labels.map((label) => byLabel.get(label) ?? '')]
  })
  return `﻿${[header, ...lines].map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`
}

module.exports = {
  FIELD_TYPES, CHOICE_TYPES, STATUSES, DEFAULT_TITLE,
  MAX_FIELDS, MAX_OPTIONS, MAX_TITLE, MAX_INTRO, MAX_SUBMIT_LABEL, MAX_LABEL, MAX_OPTION, MAX_HELP, MAX_FORM_JSON,
  MAX_NAME, MAX_CONTACT, MAX_TEXT_ANSWER, MAX_LONG_ANSWER, MAX_NUMBER, MAX_ANSWERS_JSON, MAX_ANSWER_KEYS, MAX_OWNER_NOTE,
  MAX_INQUIRIES_PER_PROFILE, DUPLICATE_WINDOW_MS,
  oneLine, manyLines,
  inquiryFormSchema, formsShape, storeForms,
  readForm, acceptsInquiries,
  normalizeContact, contactKey, isRealDate, checkSubmission,
  readAnswers, answerText, csvCell, nepalStamp, inquiriesCsv,
}
