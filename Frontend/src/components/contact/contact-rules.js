/*
 * The Contact page's rules on the visitor's side: plain functions, tested in
 * contact-rules.test.js. They mirror the server (Backend/src/modules/site/site.rules.js), which
 * checks everything again and has the last word.
 */

export const TOPICS = ["GENERAL", "SALES", "TEAMS", "SUPPORT", "PRINTING", "PARTNERSHIP"]
export const DEFAULT_TOPIC = "GENERAL"
export const NAME_MIN = 2
export const NAME_MAX = 80
export const CONTACT_MAX = 120
export const MESSAGE_MIN = 10
export const MESSAGE_MAX = 2000
/** The hidden field a person never fills in. The server answers a filled one as if it were accepted. */
export const HONEYPOT_FIELD = "website"
/** The address the page shows, the same one the footer and the legal pages give. */
export const CONTACT_EMAIL = "hello@qrcard.com"

export const EMPTY_FORM = { name: "", contact: "", topic: DEFAULT_TOPIC, message: "", [HONEYPOT_FIELD]: "" }

/** The topic a link asked for (/contact?topic=teams), or the general one. */
export function topicFromParam(value) {
  const wanted = String(value ?? "").trim().toUpperCase()
  return TOPICS.includes(wanted) ? wanted : DEFAULT_TOPIC
}

const oneLine = (value) => String(value ?? "").replace(/\s+/g, " ").trim()
/** A message as the server will count it: line endings as one character, no space around it. */
export const messageText = (value) => String(value ?? "").replace(/\r\n?/g, "\n").trim()

const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]{2,}$/

/** "email" | "phone" for a contact the server will accept, or null. */
export function contactKind(value) {
  const text = oneLine(value)
  if (!text || text.length > CONTACT_MAX) return null
  if (text.includes("@")) return EMAIL.test(text) ? "email" : null
  if (!/^\(?\+?[\d\s().-]+$/.test(text)) return null
  const international = /^\(?\+/.test(text) || text.replace(/\D/g, "").startsWith("00")
  let digits = text.replace(/\D/g, "").replace(/^00/, "")
  // A Nepali mobile number: ten digits starting 96, 97 or 98, with or without 977 or one leading 0.
  let national = digits
  if (national.startsWith("977") && national.length > 10) national = national.slice(3)
  if (national.length === 11 && national.startsWith("0")) national = national.slice(1)
  if (/^9[678]\d{8}$/.test(national) && (!international || digits.startsWith("977"))) return "phone"
  // Any other number needs its country code first.
  if (!international || /^9779[678]/.test(digits)) return null
  return /^[1-9]\d{7,14}$/.test(digits) ? "phone" : null
}

/**
 * Checks the form. `errors` maps a field to the key of its message in the `contact`
 * namespace (with `vars` for the ones that carry a number); `payload` is what is sent when
 * there are none.
 */
export function validateContact(form) {
  const errors = {}
  const name = oneLine(form?.name)
  const contact = oneLine(form?.contact)
  const message = messageText(form?.message)
  const topic = TOPICS.includes(form?.topic) ? form.topic : ""

  if (name.length < NAME_MIN || name.length > NAME_MAX) errors.name = { key: "error.name" }
  if (!contactKind(contact)) errors.contact = { key: "error.contact" }
  if (!topic) errors.topic = { key: "error.topic" }
  if (message.length < MESSAGE_MIN) errors.message = { key: "error.messageShort", vars: { min: MESSAGE_MIN } }
  else if (message.length > MESSAGE_MAX) errors.message = { key: "error.messageLong", vars: { max: MESSAGE_MAX.toLocaleString("en-US") } }

  if (Object.keys(errors).length) return { errors, payload: null }
  return { errors: null, payload: { name, contact, topic, message, [HONEYPOT_FIELD]: String(form?.[HONEYPOT_FIELD] ?? "") } }
}

const SERVER_FIELDS = ["name", "contact", "topic", "message"]

/**
 * What to say when sending failed. `error` is what the request threw: `status` and `body`
 * from the server, or neither when the server could not be reached.
 * Returns { key, fields }: the message's key, and for a 400 the fields the server named.
 */
export function failureOf(error) {
  const status = error?.status
  if (!status) return { key: "error.network", fields: [] }
  if (status === 429) return { key: "error.tooMany", fields: [] }
  const text = String(error?.body?.message || error?.message || "")
  if (/recaptcha/i.test(text)) {
    if (status === 403) return { key: "error.robotRefused", fields: [] }
    if (status === 502) return { key: "error.robotDown", fields: [] }
    return { key: "error.robotMissing", fields: [] }
  }
  if (status === 400) {
    const named = Array.isArray(error?.body?.errors) ? error.body.errors.map((entry) => entry?.field).filter((field) => SERVER_FIELDS.includes(field)) : []
    return { key: named.length ? "error.fields" : "error.rejected", fields: [...new Set(named)] }
  }
  return { key: "error.server", fields: [] }
}

/** The key of the plain message for a field the server refused. */
export const FIELD_ERROR_KEYS = { name: "error.name", contact: "error.contact", topic: "error.topic", message: "error.messageShort" }
