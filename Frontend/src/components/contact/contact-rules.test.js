// Run with: node --test src/components/contact/contact-rules.test.js
import test from "node:test"
import assert from "node:assert/strict"
import en from "../../i18n/contact.en.js"
import ne from "../../i18n/contact.ne.js"
import { contactKind, failureOf, FIELD_ERROR_KEYS, HONEYPOT_FIELD, messageText, TOPICS, topicFromParam, validateContact } from "./contact-rules.js"

const GOOD = { name: "Sita Sharma", contact: "sita@example.com", topic: "SALES", message: "We would like cards for twelve people.", [HONEYPOT_FIELD]: "" }

test("the topic a link asks for is pre-selected; anything else is the general one", () => {
  assert.equal(topicFromParam("teams"), "TEAMS")
  assert.equal(topicFromParam(" Sales "), "SALES")
  for (const topic of TOPICS) assert.equal(topicFromParam(topic.toLowerCase()), topic)
  for (const other of ["", null, undefined, "other", "<script>", "teams,sales"]) assert.equal(topicFromParam(other), "GENERAL")
})

test("every topic and every message key has text in both languages", () => {
  for (const topic of TOPICS) {
    assert.ok(en[`topic.${topic}`], topic)
    assert.ok(ne[`topic.${topic}`], topic)
  }
  for (const key of [...Object.values(FIELD_ERROR_KEYS), "error.messageLong", "error.fields", "error.rejected", "error.tooMany", "error.robotMissing", "error.robotRefused", "error.robotDown", "error.network", "error.server"]) {
    assert.ok(en[key], key)
    assert.ok(ne[key], key)
  }
})

test("contact: an email address, a Nepali mobile number, or a number with its country code", () => {
  for (const email of ["a@b.co", "first.last+tag@sub.example.com.np", " Sita@Example.com "]) assert.equal(contactKind(email), "email", email)
  for (const phone of ["9812345678", "98-1234-5678", "+977 9812345678", "009779812345678", "09812345678", "+1 (415) 555-0123", "0044 20 7946 0958", "+977 1 4123456"]) assert.equal(contactKind(phone), "phone", phone)
  for (const bad of ["", "   ", "a@b", "not-an-address", "a@b.co, c@d.np", "Name <a@b.co>", "a b@c.co", "12345", "4155550123", "01-4123456", "+977 98123", "+12", "+1234567890123456", "call me", "a".repeat(121) + "@b.co"]) {
    assert.equal(contactKind(bad), null, bad)
  }
})

test("validation mirrors the server: each field, and the payload that is sent", () => {
  assert.deepEqual(validateContact({ ...GOOD, name: "  Sita   Sharma ", message: "  Hello there,\r\nplease call.  " }), {
    errors: null,
    payload: { name: "Sita Sharma", contact: "sita@example.com", topic: "SALES", message: "Hello there,\nplease call.", [HONEYPOT_FIELD]: "" },
  })
  const problems = (change) => validateContact({ ...GOOD, ...change }).errors
  assert.deepEqual(problems({ name: "A" }), { name: { key: "error.name" } })
  assert.deepEqual(problems({ name: "a".repeat(81) }), { name: { key: "error.name" } })
  assert.deepEqual(problems({ contact: "nope" }), { contact: { key: "error.contact" } })
  assert.deepEqual(problems({ topic: "OTHER" }), { topic: { key: "error.topic" } })
  assert.deepEqual(problems({ message: "short" }), { message: { key: "error.messageShort", vars: { min: 10 } } })
  assert.deepEqual(problems({ message: "a".repeat(2001) }), { message: { key: "error.messageLong", vars: { max: "2,000" } } })
  assert.equal(problems({ message: "a".repeat(2000) }), null)
  assert.deepEqual(Object.keys(validateContact({}).errors), ["name", "contact", "topic", "message"])
  assert.deepEqual(Object.keys(validateContact(null).errors), ["name", "contact", "topic", "message"])
  // The hidden field is sent as it is: the server decides what a filled one means.
  assert.equal(validateContact({ ...GOOD, [HONEYPOT_FIELD]: "x" }).payload[HONEYPOT_FIELD], "x")
  assert.equal(messageText("a\r\nb\rc"), "a\nb\nc")
})

test("each kind of failure has its own message", () => {
  assert.deepEqual(failureOf(new TypeError("Failed to fetch")), { key: "error.network", fields: [] })
  assert.deepEqual(failureOf({ status: 429, body: { message: "Too many messages" } }), { key: "error.tooMany", fields: [] })
  assert.deepEqual(failureOf({ status: 403, body: { message: "reCAPTCHA verification failed" } }), { key: "error.robotRefused", fields: [] })
  assert.deepEqual(failureOf({ status: 400, body: { message: "reCAPTCHA verification is required" } }), { key: "error.robotMissing", fields: [] })
  assert.deepEqual(failureOf({ status: 502, body: { message: "reCAPTCHA verification unavailable" } }), { key: "error.robotDown", fields: [] })
  assert.deepEqual(failureOf({ status: 400, body: { message: "Enter your name.", errors: [{ field: "name", message: "x" }, { field: "name", message: "y" }, { field: "contact", message: "z" }] } }), { key: "error.fields", fields: ["name", "contact"] })
  assert.deepEqual(failureOf({ status: 400, body: { message: "Unknown field", errors: [{ field: "body", message: "Unknown field" }] } }), { key: "error.rejected", fields: [] })
  assert.deepEqual(failureOf({ status: 403, body: { message: "This origin is not allowed to call the API" } }), { key: "error.server", fields: [] })
  assert.deepEqual(failureOf({ status: 500 }), { key: "error.server", fields: [] })
})
