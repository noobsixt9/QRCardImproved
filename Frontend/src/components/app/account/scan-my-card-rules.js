/*
 * "Fill From My Paper Card": turning what was read from the owner's own visiting card into
 * values for the profile editor. Pure, so it can be tested without a browser.
 */

const text = (value) => (typeof value === "string" ? value.trim() : "")
const DEVANAGARI = /[ऀ-ॿ]/
const DEVANAGARI_DIGITS = /[०-९]/g
const asciiDigits = (value) => value.replace(DEVANAGARI_DIGITS, (d) => String(d.charCodeAt(0) - 0x0966))

/** The Full Name box takes Latin letters only; everything else is dropped, as it is when typing. */
const latinName = (value) => value.replace(/[^a-zA-Z\s.'-]/g, "").replace(/\s+/g, " ").trim()

/** The Phone box takes digits only. A Nepali country code in front of a 10-digit mobile is removed. */
function phoneDigits(value) {
  const digits = asciiDigits(value).replace(/\D/g, "")
  if (digits.length === 13 && digits.startsWith("977")) return digits.slice(3)
  return digits
}

function website(value) {
  const site = text(value).replace(/\s+/g, "")
  if (!site) return ""
  return /^https?:\/\//i.test(site) ? site : `https://${site}`
}

/** The profile fields a card can fill, in the order they are shown. `group` is the editor section. */
export const SCAN_FIELDS = [
  { key: "fullName", group: "basic", labelKey: "scanMine.field.fullName" },
  { key: "fullNameNe", group: "ne", labelKey: "scanMine.field.fullNameNe" },
  { key: "jobTitle", group: "basic", labelKey: "scanMine.field.jobTitle" },
  { key: "jobTitleNe", group: "ne", labelKey: "scanMine.field.jobTitleNe" },
  { key: "company", group: "basic", labelKey: "scanMine.field.company" },
  { key: "companyNe", group: "ne", labelKey: "scanMine.field.companyNe" },
  { key: "phone", group: "contact", labelKey: "scanMine.field.phone" },
  { key: "email", group: "contact", labelKey: "scanMine.field.email" },
  { key: "website", group: "contact", labelKey: "scanMine.field.website" },
  { key: "address", group: "contact", labelKey: "scanMine.field.address" },
]

/**
 * What the server read (`card`) as profile values. A role printed in Nepali goes to the
 * Nepali job title; a name printed only in Nepali fills only the Nepali name.
 */
export function cardToProfile(card) {
  const role = text(card?.role)
  const roleIsNepali = DEVANAGARI.test(role)
  return {
    fullName: latinName(text(card?.name)),
    fullNameNe: text(card?.name_ne),
    jobTitle: roleIsNepali ? "" : role,
    jobTitleNe: roleIsNepali ? role : "",
    company: text(card?.company),
    companyNe: text(card?.company_ne),
    phone: phoneDigits(text(card?.phone)),
    email: text(card?.email).toLowerCase(),
    website: website(card?.website),
    address: text(card?.address),
  }
}

/**
 * The rows of the review step: one per field the card gave a value for that differs from
 * the profile's. `locked` lists keys the owner cannot change (a company set by their team).
 * A row starts ticked when the profile's field is empty; replacing something already there
 * is the owner's choice, so those start unticked.
 */
export function scanRows(found, current, locked = []) {
  return SCAN_FIELDS
    .map((field) => ({ ...field, value: found[field.key] || "", before: text(current?.[field.key]) }))
    .filter((row) => row.value && row.value !== row.before && !locked.includes(row.key))
    .map((row) => ({ ...row, replaces: Boolean(row.before), ticked: !row.before }))
}

/** The chosen rows as { basic, contact, ne } patches for the editor's three pieces of state. */
export function scanPatch(rows, ticked) {
  const patch = { basic: {}, contact: {}, ne: {} }
  for (const row of rows) {
    if (!ticked[row.key]) continue
    // The Nepali section's own keys have no "Ne" suffix.
    const key = row.group === "ne" ? row.key.replace(/Ne$/, "") : row.key
    patch[row.group][key] = row.value
  }
  return patch
}
