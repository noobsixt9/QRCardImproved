/* Run with: node --test src/components/app/account/scan-my-card-rules.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import { cardToProfile, scanPatch, scanRows } from "./scan-my-card-rules.js"

const CARD = {
  name: "Aarav Shrestha", role: "Product Designer", company: "Himal Studio Pvt. Ltd.", email: "Aarav@Himal.Example",
  phone: "+977 98०००००००१", website: "www.himal.example", address: "Jhamsikhel, Lalitpur", name_ne: "आरव श्रेष्ठ", company_ne: null,
}

test("a card becomes profile values the editor's fields accept", () => {
  const found = cardToProfile(CARD)
  assert.equal(found.fullName, "Aarav Shrestha")
  assert.equal(found.fullNameNe, "आरव श्रेष्ठ")
  assert.equal(found.phone, "9800000001") // Devanagari digits read, country code removed
  assert.equal(found.email, "aarav@himal.example")
  assert.equal(found.website, "https://www.himal.example")
  assert.equal(found.companyNe, "")
})

test("a role printed in Nepali goes to the Nepali job title, and a Nepali-only name leaves the Latin name alone", () => {
  const found = cardToProfile({ name: "", name_ne: "आरव श्रेष्ठ", role: "प्रबन्धक" })
  assert.equal(found.fullName, "")
  assert.equal(found.fullNameNe, "आरव श्रेष्ठ")
  assert.equal(found.jobTitle, "")
  assert.equal(found.jobTitleNe, "प्रबन्धक")
})

test("hostile or odd input stays harmless text", () => {
  const found = cardToProfile({ name: "<script>alert(1)</script> O'Brien-Smith 3rd", website: "java script:alert(1)", phone: "call 98-0000 0002 now" })
  assert.equal(found.fullName, "scriptalertscript O'Brien-Smith rd")
  assert.equal(found.phone, "9800000002")
  assert.ok(found.website.startsWith("https://"))
  assert.deepEqual(cardToProfile(null).fullName, "")
})

test("only new or different values are offered; empty fields start ticked, replacements do not", () => {
  const current = { fullName: "Aarav Shrestha", jobTitle: "Designer", company: "", phone: "", email: "aarav@himal.example" }
  const rows = scanRows(cardToProfile(CARD), current)
  const keys = rows.map((row) => row.key)
  assert.ok(!keys.includes("fullName"), "the same name is not offered")
  assert.ok(!keys.includes("email"), "the same email is not offered")
  assert.equal(rows.find((row) => row.key === "jobTitle").ticked, false)
  assert.equal(rows.find((row) => row.key === "jobTitle").replaces, true)
  assert.equal(rows.find((row) => row.key === "company").ticked, true)
  assert.equal(rows.find((row) => row.key === "phone").ticked, true)
})

test("a field the team sets is never offered", () => {
  const rows = scanRows(cardToProfile(CARD), {}, ["company", "companyNe"])
  assert.ok(!rows.some((row) => row.key === "company"))
})

test("the patch holds only ticked rows, grouped for the editor", () => {
  const rows = scanRows(cardToProfile(CARD), {})
  const ticked = Object.fromEntries(rows.map((row) => [row.key, row.key !== "address"]))
  const patch = scanPatch(rows, ticked)
  assert.equal(patch.basic.fullName, "Aarav Shrestha")
  assert.equal(patch.contact.phone, "9800000001")
  assert.equal(patch.contact.address, undefined)
  assert.equal(patch.ne.fullName, "आरव श्रेष्ठ") // the Nepali section's key has no suffix
})
