// Run with: node --test src/components/app/cards/card-utils.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { SHOW_KEYS, MAX_CARDS, cardPayload, cardState, contentOf, deleteBlocker, formValues, previewPayload, qrFileName, suggestUsername, validateCard } from "./card-utils.js"

const base = () => formValues(null, { name: "Asha Rai", title: "Engineer", company: "Himal Tech", theme: "paper" }, "#0f8a5f")

test("a new card starts from the primary card, showing everything and overriding nothing", () => {
  const values = base()
  assert.deepEqual([values.name, values.title, values.company, values.theme, values.label, values.username], ["Asha Rai", "Engineer", "Himal Tech", "paper", "", ""])
  assert.deepEqual(Object.keys(values.show), SHOW_KEYS)
  assert.ok(Object.values(values.show).every((shown) => shown === true))
  assert.equal(values.link_ids, null)
  assert.deepEqual(contentOf(values), {})
  assert.equal(MAX_CARDS, 10)
})

test("an existing card's content is read back into the form", () => {
  const values = formValues({ label: "Photo", name: "Asha", title: "", company: "", username: "asha_photo", theme: "rose", accent: "#e11d48", content: { bio: "Hi", phone: "", show: { phone: false, email: true }, link_ids: ["a"] } })
  assert.deepEqual([values.bio, values.phone, values.show.phone, values.show.email, values.show.links], ["Hi", "", false, true, true])
  assert.deepEqual(values.link_ids, ["a"])
  assert.deepEqual(contentOf(values), { bio: "Hi", show: { phone: false }, link_ids: ["a"] })
})

test("the address suggestion is always a name the rules accept, or nothing", () => {
  assert.equal(suggestUsername("asha", "Work"), "asha_work")
  assert.equal(suggestUsername("asha", "Weekend Photos!"), "asha_weekend_photos")
  assert.equal(suggestUsername("a_very_long_username", "Personal"), "a_very_long_personal")
  assert.equal(suggestUsername("asha", ""), "")
  assert.equal(suggestUsername("asha", "काम"), "")
  assert.equal(suggestUsername("", "Work"), "work")
  assert.equal(suggestUsername("", "12"), "")
  for (const [name, label] of [["asha", "Work"], ["x".repeat(20), "y".repeat(30)], ["a_b", "c d e"]]) assert.ok(suggestUsername(name, label).length <= 20)
})

test("the form says what is wrong before anything is sent", () => {
  assert.deepEqual(validateCard({ ...base(), label: "Work", username: "asha_work" }), {})
  assert.deepEqual(validateCard(base()), { label: "validate.label", username: "validate.username" })
  const bad = validateCard({ ...base(), label: "x".repeat(31), name: " ", title: "x".repeat(101), username: "a-b", bio: "x".repeat(501), phone: "call me", email: "nope", website: "javascript:alert(1)", address: "x".repeat(201) })
  assert.deepEqual(bad, { label: "validate.tooLong", name: "validate.name", title: "validate.tooLong", username: "username.characters", bio: "validate.tooLong", phone: "validate.phone", email: "validate.email", website: "validate.website", address: "validate.tooLong" })
  for (const [username, key] of [["ab", "username.too_short"], ["_ab", "username.underscores"], ["12345", "username.digits"]]) assert.equal(validateCard({ ...base(), label: "W", username }).username, key)
  assert.deepEqual(validateCard({ ...base(), label: "W", username: "asha_w", phone: "+977 98-00000000", email: "a@b.co", website: "https://a.example/x" }), {})
  // The primary card: only its label is checked.
  assert.deepEqual(validateCard({ ...base(), label: "Main", username: "" }, { primary: true }), {})
  assert.deepEqual(validateCard({ ...base(), label: "" }, { primary: true }), { label: "validate.label" })
})

test("what is sent holds only the card's own fields, trimmed", () => {
  const values = { ...base(), label: " Work ", name: " Asha Rai ", username: "asha_work", bio: " Short ", show: { ...base().show, website: false }, link_ids: [] }
  assert.deepEqual(cardPayload(values), {
    label: "Work", name: "Asha Rai", title: "Engineer", company: "Himal Tech", username: "asha_work", theme: "paper", accent: values.accent,
    content: { bio: "Short", show: { website: false }, link_ids: [] },
  })
  assert.deepEqual(cardPayload(values, { primary: true }), { label: "Work" })
  // The preview never sends the label (private) or the address, and waits while a field is invalid.
  assert.deepEqual(Object.keys(previewPayload(values)).sort(), ["accent", "company", "content", "name", "theme", "title"])
  assert.ok(previewPayload({ ...values, label: "", username: "" }))
  assert.equal(previewPayload({ ...values, website: "nope" }), null)
  assert.equal(previewPayload({ ...values, name: "" }), null)
})

test("a card's state, what blocks deleting it, and a safe file name", () => {
  assert.equal(cardState({ primary: true, enabled: true, live: true }), "primary")
  assert.equal(cardState({ enabled: false, live: false }), "off")
  assert.equal(cardState({ enabled: true, live: true }), "on")
  assert.equal(cardState({ enabled: true, live: false }), "notShowing")
  assert.equal(deleteBlocker({ primary: true }), "card.primaryNote")
  assert.equal(deleteBlocker({ primary: false }), null)
  assert.equal(qrFileName("asha_work", "online"), "qrcard-asha_work-profile.png")
  assert.equal(qrFileName("../../etc/passwd", "offline"), "qrcard-etcpasswd-contact.png")
  assert.equal(qrFileName("", "online"), "qrcard-card-profile.png")
})
