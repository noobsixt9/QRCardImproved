/*
 * The code on a staff or student ID, as it is typed and shown. A small mirror of the server's
 * rules (Backend/src/modules/teams/team.verify.rules.js); the server decides. Pure.
 */

const CODE = /^[0-9A-HJKMNP-TV-Z]{10}$/

/** A typed or scanned code in its plain form ("ABCDE12345"), or "" when it cannot be one. */
export function normalizeIdCode(input) {
  if (typeof input !== "string" || input.length > 40) return ""
  const code = input.toUpperCase().replace(/[\s-]+/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
  return CODE.test(code) ? code : ""
}

/** "ABCDE-12345", or "" for anything that is not a code. */
export function formatIdCode(code) {
  const plain = normalizeIdCode(code)
  return plain ? `${plain.slice(0, 5)}-${plain.slice(5)}` : ""
}

/** What the code box holds after each keystroke: capitals, digits and one hyphen, at most 11 characters. */
export function cleanIdCodeInput(value) {
  const plain = String(value ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 10)
  return plain.length > 5 ? `${plain.slice(0, 5)}-${plain.slice(5)}` : plain
}

/** "2027-04-13" as a date in the reader's language ("13 April 2027"), or "" when it is not a day. */
export function formatIdDay(day, lang = "en") {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return ""
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat(lang === "ne" ? "ne-NP-u-nu-latn" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date)
}
