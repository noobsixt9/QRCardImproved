// Run with: node --test src/components/app/admin/message-admin.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { contactLinks, formatWhen, handlerName, listQuery, messagePath, REPLY_SUBJECT, statusActions, statusLabel, STATUS_FILTERS, topicLabel, TOPICS } from "./message-admin.js"

test("six topics and three statuses, each with a label", () => {
  assert.deepEqual(TOPICS, ["GENERAL", "SALES", "TEAMS", "SUPPORT", "PRINTING", "PARTNERSHIP"])
  assert.equal(topicLabel("TEAMS"), "Teams")
  assert.equal(topicLabel("???"), "General")
  assert.equal(statusLabel("REPLIED"), "Replied")
  assert.deepEqual(STATUS_FILTERS.map((filter) => filter.value), ["", "NEW", "REPLIED", "CLOSED"])
})

test("status changes are explicit: what each status offers", () => {
  assert.deepEqual(statusActions("NEW").map((action) => action.label), ["Mark Replied", "Close"])
  assert.deepEqual(statusActions("REPLIED").map((action) => [action.to, action.label]), [["CLOSED", "Close"], ["NEW", "Reopen"]])
  assert.deepEqual(statusActions("CLOSED").map((action) => [action.to, action.label]), [["NEW", "Reopen"]])
  // No action leads to the status the message already has.
  for (const status of ["NEW", "REPLIED", "CLOSED"]) assert.ok(statusActions(status).every((action) => action.to !== status))
})

test("reply links: email gets a prefilled subject and no body; phones get Call, Nepali mobiles also WhatsApp", () => {
  assert.equal(REPLY_SUBJECT, "Re: your message to QRCard")
  assert.deepEqual(contactLinks("sita@example.com", { kind: "email", nepali_mobile: false }), {
    mail: "mailto:sita@example.com?subject=Re%3A%20your%20message%20to%20QRCard", tel: "", whatsapp: "",
  })
  assert.deepEqual(contactLinks("+9779812345678", { kind: "phone", nepali_mobile: true }), { mail: "", tel: "tel:+9779812345678", whatsapp: "https://wa.me/9779812345678" })
  assert.deepEqual(contactLinks("+14155550123", { kind: "phone", nepali_mobile: false }), { mail: "", tel: "tel:+14155550123", whatsapp: "" })
  // WhatsApp only for a whole Nepali mobile number, whatever the server's flag says.
  assert.deepEqual(contactLinks("+977981234", { kind: "phone", nepali_mobile: true }), { mail: "", tel: "tel:+977981234", whatsapp: "" })
  // Anything that could add to the link (a second recipient, a body, another header) gets no link.
  const none = { mail: "", tel: "", whatsapp: "" }
  for (const [contact, kind] of [
    ["a@b.co?bcc=evil@example.com", { kind: "email" }], ["a@b.co,evil@example.com", { kind: "email" }], ["a@b.co&body=x", { kind: "email" }],
    ["a@b.co\nBcc: evil@example.com", { kind: "email" }], ["a@b.co%0Abcc:evil@example.com", { kind: "email" }], ["javascript:alert(1)", { kind: "email" }],
    ["9812345678", { kind: "phone", nepali_mobile: true }], ["+1415555<script>", { kind: "phone" }],
    ["sita@example.com", { kind: "other" }], ["sita@example.com", undefined], [null, { kind: "email" }],
  ]) {
    assert.deepEqual(contactLinks(contact, kind), none, String(contact))
  }
})

test("small helpers", () => {
  assert.equal(formatWhen(""), "")
  assert.equal(formatWhen("not a date"), "")
  assert.match(formatWhen("2026-11-23T08:20:00Z"), /23 Nov 2026/)
  assert.equal(handlerName({ username: "rajan", email: "r@x.co" }), "rajan")
  assert.equal(handlerName({ username: null, email: null }), "An admin whose account no longer exists")
  assert.equal(messagePath("abc"), "/admin-messages?message=abc")
  assert.deepEqual(listQuery({ status: "NEW", topic: "TEAMS", q: "sita", page: 2 }), { status: "NEW", topic: "TEAMS", q: "sita", page: 2 })
  assert.deepEqual(listQuery({ status: "", topic: "OTHER", q: "", page: 1 }), {})
})
