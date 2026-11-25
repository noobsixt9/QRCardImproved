/* Run with: node --test src/lib/legal-sections.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import en from "../i18n/legal.en.js"
import ne from "../i18n/legal.ne.js"
import { LEGAL_CONTACT_EMAIL, LEGAL_PAGES, legalKeys, legalOutline } from "./legal-sections.js"

const DEVANAGARI = /[ऀ-ॿ]/
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(",")
/** The section ids a dictionary actually has text for, in the order its keys are written. */
function sectionsIn(dictionary, page) {
  const ids = []
  for (const key of Object.keys(dictionary)) {
    const match = new RegExp(`^${page}\\.(\\w+)\\.heading$`).exec(key)
    if (match) ids.push(match[1])
  }
  return ids
}
/** How many numbered lines a dictionary has for one section. */
const linesIn = (dictionary, page, id) => Object.keys(dictionary).filter((key) => new RegExp(`^${page}\\.${id}\\.\\d+$`).test(key)).length

test("both languages have the same sections, in the same order, as the page renders", () => {
  for (const page of Object.keys(LEGAL_PAGES)) {
    const rendered = legalOutline(page).map((section) => section.id)
    assert.deepEqual(sectionsIn(en, page), rendered, `${page}: English sections`)
    assert.deepEqual(sectionsIn(ne, page), rendered, `${page}: Nepali sections`)
    assert.equal(new Set(rendered).size, rendered.length, `${page}: a section id is used twice`)
  }
})

test("every section has the same number of lines in both languages, all of them rendered", () => {
  for (const [page, sections] of Object.entries(LEGAL_PAGES)) {
    for (const section of sections) {
      assert.equal(linesIn(en, page, section.id), section.lines, `${page}.${section.id}: English lines`)
      assert.equal(linesIn(ne, page, section.id), section.lines, `${page}.${section.id}: Nepali lines`)
    }
  }
})

test("the dictionaries hold exactly the keys the pages use: nothing missing, nothing extra", () => {
  const needed = legalKeys().slice().sort()
  assert.deepEqual(Object.keys(en).slice().sort(), needed, "legal.en.js")
  assert.deepEqual(Object.keys(ne).slice().sort(), needed, "legal.ne.js")
  // And in the same written order, so a reviewer can read the two files side by side.
  assert.deepEqual(Object.keys(ne), Object.keys(en))
})

test("every line is real text with the same {placeholders}; the Nepali is Nepali", () => {
  for (const key of legalKeys()) {
    assert.ok(en[key].trim().length > 0, `empty English: ${key}`)
    assert.ok(ne[key].trim().length > 0, `empty Nepali: ${key}`)
    assert.equal(placeholders(ne[key]), placeholders(en[key]), `placeholders differ: ${key}`)
    assert.ok(DEVANAGARI.test(ne[key]), `not translated: ${key}`)
    assert.ok(!DEVANAGARI.test(en[key]), `Devanagari in English: ${key}`)
    assert.ok(!/[०-९]/.test(ne[key]), `Devanagari digit: ${key}`)
    assert.ok(!/[ऀ-ॿ]\.\s*$/.test(ne[key]), `a Nepali sentence ends with a full stop: ${key}`)
  }
})

test("the Nepali page says the English version is the one that counts", () => {
  assert.match(ne["notice.translation"], /अनुवाद/)
  assert.match(ne["notice.translation"], /अङ्ग्रेजी संस्करण नै मान्य हुन्छ।$/)
})

test("facts that must not drift are the same in both languages", () => {
  // The companies data is shared with, the public address and the governing law.
  for (const name of ["Render", "Netlify", "Supabase", "Cloudflare R2", "Resend", "Groq", "Google", "reCAPTCHA"]) {
    const where = Object.keys(en).filter((key) => en[key].includes(name))
    assert.ok(where.length > 0, name)
    for (const key of where) assert.ok(ne[key].includes(name), `${name} is missing from the Nepali ${key}`)
    assert.deepEqual(Object.keys(ne).filter((key) => ne[key].includes(name)), where, `${name} appears in different lines`)
  }
  assert.ok(en["privacy.public.1"].includes("qrcard.dev/u/your-username") && ne["privacy.public.1"].includes("qrcard.dev/u/your-username"))
  assert.match(en["terms.changes.2"], /laws of Nepal/)
  assert.match(ne["terms.changes.2"], /नेपालको कानुन/)
  assert.equal(ne.updatedDate.replace(/[^\d ]/g, "").trim().replace(/\s+/g, " "), en.updatedDate.replace(/[^\d ]/g, "").trim().replace(/\s+/g, " "), "the two pages carry the same date")
  // Negative commitments keep their negation.
  for (const key of ["privacy.use.3", "privacy.collect.3"]) assert.match(ne[key], /दैनौँ/, key)
})

test("the contact lines carry the address and end with the link", () => {
  for (const page of Object.keys(LEGAL_PAGES)) {
    const contact = legalOutline(page).flatMap((section) => section.lines).filter((line) => line.after)
    assert.equal(contact.length, 1, `${page} has exactly one contact line`)
    for (const dictionary of [en, ne]) {
      assert.ok(dictionary[contact[0].key].includes("{email}"))
      assert.ok(dictionary[contact[0].after].length > 0)
    }
  }
  assert.match(LEGAL_CONTACT_EMAIL, /^[a-z]+@qrcard\.com$/)
})
