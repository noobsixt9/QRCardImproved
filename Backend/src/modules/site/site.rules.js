/*
 * The Contact page's rules, with no database and no request in them (tested in
 * site.rules.test.js): what a visitor may send to QRCard itself, how the text is cleaned,
 * what counts as a contact (an email address or a phone number), and what an admin may ask
 * of the inbox.
 *
 * Everything a visitor sends is text and stays text: it is stored as typed (minus control
 * characters), shown as text in the admin panel and escaped by the email template.
 */
const { z } = require('zod')
const { normalisePhone } = require('../../utils/phone')
const { cleanRecipients } = require('../../utils/mailService')
const { searchText } = require('../admin/admin.orders.rules')

const TOPICS = ['GENERAL', 'SALES', 'TEAMS', 'SUPPORT', 'PRINTING', 'PARTNERSHIP']
const STATUSES = ['NEW', 'REPLIED', 'CLOSED']
// Our own wording for a topic, used in the email to the team (never a visitor's text).
const TOPIC_LABELS = {
  GENERAL: 'General Question',
  SALES: 'Sales',
  TEAMS: 'Teams and Companies',
  SUPPORT: 'Support',
  PRINTING: 'Printed Cards',
  PARTNERSHIP: 'Partnership',
}

const NAME_MIN = 2
const NAME_MAX = 80
const CONTACT_MAX = 120
const MESSAGE_MIN = 10
const MESSAGE_MAX = 2000
const NOTE_MAX = 1000
const PAGE_SIZE = 20
const EXCERPT_MAX = 240
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000
// The form's hidden field. A person never sees it; a script that fills every field does.
const HONEYPOT_FIELD = 'website'
// The action a reCAPTCHA v3 token must have been made for (Frontend config/recaptcha.js).
const RECAPTCHA_ACTION = 'CONTACT'

// Control characters, the Unicode line and paragraph separators, and the invisible
// direction and zero-width marks that can make text read as something it is not.
// The zero-width joiner and non-joiner (\u200d, \u200c) are NOT here: Nepali spelling needs them.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g

/** One line of plain text: every control character or line break becomes a space. */
function cleanLine(value) {
  return String(value ?? '').replace(UNSAFE, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * A message of several lines: line breaks are kept (at most one blank line in a row), tabs
 * become spaces, every other control character is removed.
 */
function cleanMessage(value) {
  return String(value ?? '')
    .replace(/\r\n?|\u2028|\u2029/g, '\n')
    .replace(/\t/g, ' ')
    .split('\n')
    .map((line) => line.replace(UNSAFE, '').replace(/[^\S\n]+/g, ' ').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const CONTACT_PROBLEM = 'Enter an email address, or a phone number (with the country code if it is not a Nepali mobile number).'

/**
 * What a typed contact is: an email address or a phone number, in the form it is stored.
 *   { ok: true, kind: 'email', value }                       lower-cased, one plain address
 *   { ok: true, kind: 'phone', value, nepali_mobile }        E.164: +9779812345678, +14155550123
 *   { ok: false, message }
 * A Nepali mobile number may be written the usual ways (utils/phone.js). Any other number
 * needs its country code, "+" or "00" first, and 8 to 15 digits in all.
 */
function parseContact(input) {
  const text = cleanLine(input)
  if (!text || text.length > CONTACT_MAX) return { ok: false, message: CONTACT_PROBLEM }

  if (text.includes('@')) {
    // The same single-address rule the mailer applies to a recipient: no display name, no
    // list, nothing that could become a second address or a header.
    const plain = cleanRecipients(text)
    if (!plain || !z.string().email().safeParse(text).success) return { ok: false, message: CONTACT_PROBLEM }
    return { ok: true, kind: 'email', value: text.toLowerCase() }
  }

  const nepali = normalisePhone(text)
  if (nepali.ok) return { ok: true, kind: 'phone', value: nepali.phone, nepali_mobile: true }

  // Another country's number (or a Nepali landline written with +977): digits and the usual
  // spacing only, the country code first.
  if (!/^\(?(?:\+|00)[\d\s().-]+$/.test(text)) return { ok: false, message: CONTACT_PROBLEM }
  const digits = text.replace(/\D/g, '').replace(/^00/, '')
  if (!/^[1-9]\d{7,14}$/.test(digits)) return { ok: false, message: CONTACT_PROBLEM }
  // A +977 number with a mobile prefix that utils/phone.js refused is a mistyped mobile number.
  if (/^9779[678]/.test(digits)) return { ok: false, message: CONTACT_PROBLEM }
  return { ok: true, kind: 'phone', value: `+${digits}`, nepali_mobile: false }
}

/** How a stored contact can be answered: { kind: 'email' | 'phone' | 'other', nepali_mobile }. */
function contactKind(stored) {
  const parsed = parseContact(stored)
  if (!parsed.ok) return { kind: 'other', nepali_mobile: false }
  return { kind: parsed.kind, nepali_mobile: Boolean(parsed.nepali_mobile) }
}

/** The address a reply should go to: the contact itself when it is one plain email address, else ''. */
function replyToOf(contact) {
  const parsed = parseContact(contact)
  return parsed.ok && parsed.kind === 'email' ? parsed.value : ''
}

const upperEnum = (values, message) => z.preprocess((value) => (typeof value === 'string' ? value.trim().toUpperCase() : value), z.enum(values, { errorMap: () => ({ message }) }))

/**
 * POST /api/site/contact. Strict: an unknown field is refused. The hidden field is handled
 * before this (site.routes.js), so here it may only be absent or empty.
 */
const contactSchema = z.object({
  name: z.string({ required_error: 'Enter your name.', invalid_type_error: 'Enter your name.' })
    .max(400, `Name can be up to ${NAME_MAX} characters.`)
    .transform(cleanLine)
    .pipe(z.string().min(NAME_MIN, 'Enter your name.').max(NAME_MAX, `Name can be up to ${NAME_MAX} characters.`)),
  contact: z.string({ required_error: CONTACT_PROBLEM, invalid_type_error: CONTACT_PROBLEM })
    .max(400, CONTACT_PROBLEM)
    .transform((value, ctx) => {
      const parsed = parseContact(value)
      if (!parsed.ok) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message })
        return z.NEVER
      }
      return parsed.value
    }),
  topic: upperEnum(TOPICS, 'Choose a topic.').default('GENERAL'),
  message: z.string({ required_error: 'Write your message.', invalid_type_error: 'Write your message.' })
    .max(MESSAGE_MAX * 3, `A message can be up to ${MESSAGE_MAX.toLocaleString('en-US')} characters.`)
    .transform(cleanMessage)
    .pipe(z.string()
      .min(MESSAGE_MIN, `Write at least ${MESSAGE_MIN} characters.`)
      .max(MESSAGE_MAX, `A message can be up to ${MESSAGE_MAX.toLocaleString('en-US')} characters.`)),
  [HONEYPOT_FIELD]: z.literal('').optional(),
}).strict()

/** True when the hidden field carries anything at all: the sender is not a person using the form. */
function honeypotFilled(body) {
  const value = body && typeof body === 'object' ? body[HONEYPOT_FIELD] : undefined
  if (value === undefined || value === null) return false
  return typeof value === 'string' ? value.trim() !== '' : true
}

/* ── Admin ────────────────────────────────────────────────────────────────────────────────── */

const blankToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value)
const optionalEnum = (values, message) => z.preprocess(
  (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim().toUpperCase() : undefined),
  z.enum(values, { errorMap: () => ({ message }) }).optional(),
)

const adminListSchema = z.object({
  status: optionalEnum(STATUSES, 'Unknown status'),
  topic: optionalEnum(TOPICS, 'Unknown topic'),
  q: searchText,
  page: z.preprocess(blankToUndefined, z.coerce.number().int('Invalid page').min(1, 'Invalid page').max(100000, 'Invalid page').optional()),
}).strict()

/** PATCH: the status, the internal note, or both. An empty note clears it. */
const adminUpdateSchema = z.object({
  status: upperEnum(STATUSES, 'Unknown status').optional(),
  admin_note: z.union([z.null(), z.string().max(NOTE_MAX * 3, `A note can be up to ${NOTE_MAX.toLocaleString('en-US')} characters.`)])
    .transform((value) => (value === null ? null : cleanMessage(value) || null))
    .pipe(z.union([z.null(), z.string().max(NOTE_MAX, `A note can be up to ${NOTE_MAX.toLocaleString('en-US')} characters.`)]))
    .optional(),
}).strict().refine((value) => value.status !== undefined || value.admin_note !== undefined, { message: 'Nothing to change' })

/** The Prisma filter for the inbox list. */
function messagesWhere({ status, topic, q } = {}) {
  const where = {}
  if (status) where.status = status
  if (topic) where.topic = topic
  if (q) {
    // The database reads % and _ in a search as wildcards: they are escaped, so they are found as typed.
    const literal = q.replace(/[\\%_]/g, '\\$&')
    where.OR = ['name', 'contact', 'message'].map((field) => ({ [field]: { contains: literal, mode: 'insensitive' } }))
  }
  return where
}

/** The first lines of a message for the list: one line, cut at a word where possible. */
function excerptOf(message, max = EXCERPT_MAX) {
  const line = cleanLine(message)
  if (line.length <= max) return line
  const cut = line.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`
}

/**
 * CONTACT_INBOX_EMAIL as one plain address, or '' when it is unset or is not one (a list, a
 * display name): then no email is sent and messages are only stored.
 */
function inboxAddress(env = process.env) {
  const raw = String(env.CONTACT_INBOX_EMAIL ?? '').trim()
  if (!raw) return ''
  const plain = cleanRecipients(raw)
  return plain && plain.length === 1 ? plain[0] : ''
}

module.exports = {
  TOPICS, STATUSES, TOPIC_LABELS, NAME_MIN, NAME_MAX, CONTACT_MAX, MESSAGE_MIN, MESSAGE_MAX, NOTE_MAX, PAGE_SIZE, EXCERPT_MAX,
  DUPLICATE_WINDOW_MS, HONEYPOT_FIELD, RECAPTCHA_ACTION, CONTACT_PROBLEM,
  cleanLine, cleanMessage, parseContact, contactKind, replyToOf, contactSchema, honeypotFilled,
  adminListSchema, adminUpdateSchema, messagesWhere, excerptOf, inboxAddress,
}
