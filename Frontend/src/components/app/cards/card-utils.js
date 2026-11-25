import { cleanUsernameInput, usernameProblem } from "../../../lib/username-rules.js"

/*
 * Additional cards: the form's own logic. Pure, tested in card-utils.test.js. The server
 * checks everything again (Backend/src/modules/cards/card.rules.js); this only lets the form
 * say what is wrong before anything is sent.
 */

export const PUBLIC_HOST = "qrcard.dev/u/"
/** The most cards one account may keep, the primary included (the server's MAX_CARDS). */
export const MAX_CARDS = 10
/** The parts of the profile a card can hide (the server's SHOW_KEYS, in the order the form lists them). */
export const SHOW_KEYS = ["phone", "email", "website", "address", "whatsapp", "viber", "social", "links", "avatar", "details"]
export const OVERRIDE_KEYS = ["bio", "phone", "email", "website", "address"]

/** An address suggested from the account's username and the card's label: "asha" + "Work" → "asha_work". */
export function suggestUsername(base, label) {
  const tail = String(label || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")
  if (!tail) return ""
  const head = cleanUsernameInput(String(base || "").replace(/_+$/, "")).slice(0, 19 - Math.min(tail.length, 9))
  const name = `${head}${head ? "_" : ""}${tail}`.slice(0, 20).replace(/_+$/, "")
  return usernameProblem(name) ? "" : name
}

const showAll = () => Object.fromEntries(SHOW_KEYS.map((key) => [key, true]))

/**
 * The form's values for a card being edited, or for a new one started from `template` (the
 * primary card) with `fallbackAccent` as its colour.
 */
export function formValues(card, template, fallbackAccent = "#34d399") {
  const content = card?.content || {}
  return {
    label: card?.label || "",
    name: card?.name ?? template?.name ?? "",
    title: card?.title ?? template?.title ?? "",
    company: card?.company ?? template?.company ?? "",
    username: card?.username || "",
    theme: card?.theme || template?.theme || "graphite",
    accent: card?.accent || fallbackAccent,
    bio: content.bio || "",
    phone: content.phone || "",
    email: content.email || "",
    website: content.website || "",
    address: content.address || "",
    show: { ...showAll(), ...(content.show || {}) },
    // null: every link; an array: only these.
    link_ids: Array.isArray(content.link_ids) ? content.link_ids : null,
  }
}

const PHONE = /^\+?[0-9][0-9 ()-]{4,28}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isWebAddress(value) {
  try {
    const url = new URL(value)
    return (url.protocol === "https:" || url.protocol === "http:") && !/\s/.test(value)
  } catch {
    return false
  }
}

/**
 * Checks the form. Returns { field: textKey } for each problem; a username problem is
 * `username.<reason>` in the identity text, everything else a `validate.*` key of the cards text.
 */
export function validateCard(values, { primary = false } = {}) {
  const errors = {}
  const label = values.label.trim()
  if (!label) errors.label = "validate.label"
  else if (label.length > 30) errors.label = "validate.tooLong"
  if (primary) return errors

  const name = values.name.trim()
  if (!name) errors.name = "validate.name"
  else if (name.length > 100) errors.name = "validate.tooLong"
  if (values.title.trim().length > 100) errors.title = "validate.tooLong"
  if (values.company.trim().length > 100) errors.company = "validate.tooLong"

  const problem = usernameProblem(values.username)
  if (problem === "empty") errors.username = "validate.username"
  else if (problem) errors.username = `username.${problem}`

  if (values.bio.trim().length > 500) errors.bio = "validate.tooLong"
  if (values.phone.trim() && !PHONE.test(values.phone.trim())) errors.phone = "validate.phone"
  if (values.email.trim() && (!EMAIL.test(values.email.trim()) || values.email.trim().length > 254)) errors.email = "validate.email"
  if (values.website.trim() && (!isWebAddress(values.website.trim()) || values.website.trim().length > 200)) errors.website = "validate.website"
  if (values.address.trim().length > 200) errors.address = "validate.tooLong"
  return errors
}

/** The `content` a card stores: only what differs from "use the profile's" and "show everything". */
export function contentOf(values) {
  const content = {}
  for (const key of OVERRIDE_KEYS) {
    const value = String(values[key] || "").trim()
    if (value) content[key] = value
  }
  const hidden = Object.fromEntries(SHOW_KEYS.filter((key) => values.show?.[key] === false).map((key) => [key, false]))
  if (Object.keys(hidden).length) content.show = hidden
  if (Array.isArray(values.link_ids)) content.link_ids = values.link_ids
  return content
}

/** The request body for creating or saving a card. The primary card only has a label of its own. */
export function cardPayload(values, { primary = false } = {}) {
  if (primary) return { label: values.label.trim() }
  return {
    label: values.label.trim(),
    name: values.name.trim(),
    title: values.title.trim(),
    company: values.company.trim(),
    username: values.username.trim(),
    theme: values.theme,
    accent: values.accent,
    content: contentOf(values),
  }
}

/**
 * The body for the live preview, or null while the form holds something the server would
 * refuse (the preview then keeps showing the last good one).
 */
export function previewPayload(values) {
  const errors = validateCard(values)
  delete errors.label
  delete errors.username
  if (Object.keys(errors).length) return null
  // The label is the owner's own note and the address is not part of the page's content.
  const body = cardPayload(values)
  delete body.label
  delete body.username
  return body
}

/** Why a card cannot be deleted, as a text key, or null when it can. */
export function deleteBlocker(card) {
  return card?.primary ? "card.primaryNote" : null
}

/** A card's public state for its badge: "primary" | "on" | "off" | "notShowing". */
export function cardState(card) {
  if (card?.primary) return "primary"
  if (!card?.enabled) return "off"
  return card.live ? "on" : "notShowing"
}

/** A safe file name for a downloaded code: "qrcard-asha_work-profile.png". */
export function qrFileName(username, kind) {
  const name = cleanUsernameInput(username) || "card"
  return `qrcard-${name}-${kind === "offline" ? "contact" : "profile"}.png`
}
