/* global process */
// Dates are shown in the reader's own clock; these tests read them as someone in Nepal.
process.env.TZ = "Asia/Kathmandu"
import test from "node:test"
import assert from "node:assert/strict"
import en from "../../../i18n/timeline.en.js"
import ne from "../../../i18n/timeline.ne.js"
import { translate } from "../../../i18n/language.js"
import { eventWhen, historyKey, historyLine, KNOWN_CODES, lineTone, sortedHistory } from "./order-history.js"

const DICTS = { en, ne }
const t = (lang) => (key, vars) => translate(DICTS, lang, key, vars)
const line = (event, lang = "en") => historyLine({ id: "e", at: "2026-11-23T08:20:00Z", by: "QRCARD", data: {}, note: null, ...event }, t(lang))

test("every code the server can send to a customer has words in both languages", () => {
  for (const code of KNOWN_CODES) {
    for (const lang of ["en", "ne"]) {
      const { title } = line({ code }, lang)
      assert.ok(title && !title.startsWith("line."), `${code} has no ${lang} title: ${title}`)
    }
  }
  for (const status of ["PENDING", "CONFIRMED", "PROCESSING", "DELIVERED", "COMPLETED"]) {
    assert.ok(en[`line.STATUS.${status}`] && ne[`line.STATUS.${status}`], status)
  }
  // No sentence leaks a key or an unfilled placeholder.
  for (const lang of ["en", "ne"]) {
    for (const event of [
      { code: "PAYMENT_RECEIVED", data: { provider: "ESEWA", amount: 150050 } },
      { code: "PAYMENT_STARTED", data: { provider: "KHALTI" } },
      { code: "PAYMENT_FAILED", data: { reason: "EXPIRED" } },
      { code: "REFUND_RECORDED", data: { amount: 90000 } },
      { code: "TRACKING_ADDED", data: { courier_name: "Nepal Can Move", tracking_number: "NCM-1" } },
      { code: "PROOF_UPLOADED", data: { replaced: true } },
      { code: "PROOF_REJECTED" },
      { code: "PAYMENT_NOT_NEEDED" },
    ]) {
      const shown = line(event, lang)
      assert.doesNotMatch(`${shown.title} ${shown.detail}`, /\{|\}|detail\.|line\.|method\./, `${event.code} (${lang})`)
    }
  }
})

test("a line in words: what happened, the allowed facts, and who", () => {
  assert.deepEqual(line({ code: "ORDER_PLACED", by: "YOU" }), { title: "Order placed", detail: "", note: "", by: "You" })
  assert.deepEqual(line({ code: "STATUS_CHANGED", status: "CONFIRMED" }), { title: "Order confirmed", detail: "", note: "", by: "QRCard" })
  assert.equal(line({ code: "STATUS_CHANGED", status: "PROCESSING" }, "ne").title, "अर्डर तयार हुन थाल्यो")
  assert.equal(line({ code: "STATUS_CHANGED", status: "SOMETHING_NEW" }).title, "Order updated")
  assert.equal(line({ code: "PAYMENT_RECEIVED", data: { provider: "ESEWA", amount: 150050 } }).detail, "Rs. 1,500.50 · eSewa")
  assert.equal(line({ code: "PAYMENT_RECEIVED", data: { provider: "COD", amount: 90000 } }, "ne").detail, "Rs. 900 · क्यास अन डेलिभरी")
  assert.equal(line({ code: "PAYMENT_RECEIVED", data: { amount: 90000 } }).detail, "Rs. 900")
  assert.equal(line({ code: "PAYMENT_RECEIVED", data: {} }).detail, "")
  assert.equal(line({ code: "PAYMENT_STARTED", data: { provider: "KHALTI" } }).detail, "With Khalti")
  assert.equal(line({ code: "PAYMENT_FAILED", data: { reason: "CANCELLED" } }).detail, "You can pay again.")
  assert.equal(line({ code: "PAYMENT_FAILED", data: { reason: "<script>" } }).detail, "You can pay again.")
  assert.equal(line({ code: "PROOF_UPLOADED", by: "YOU", data: { replaced: true } }).title, "Transfer slip replaced")
  assert.equal(line({ code: "REFUND_RECORDED", data: { amount: 90000 } }).detail, "Rs. 900 was sent back to you.")
  assert.equal(line({ code: "TRACKING_ADDED", data: { courier_name: "Nepal Can Move", tracking_number: "NCM-1" } }).detail, "Nepal Can Move · Tracking number NCM-1")
  assert.equal(line({ code: "TRACKING_ADDED", data: { courier_name: "Nepal Can Move" } }).detail, "Courier: Nepal Can Move")
  assert.equal(line({ code: "TRACKING_ADDED", data: {} }).detail, "")

  // QRCard's own words to the customer are passed through as plain text.
  const rejected = line({ code: "PROOF_REJECTED", note: " The amount is cut off " })
  assert.deepEqual(rejected, { title: "A new transfer slip is needed", detail: "", note: "The amount is cut off", by: "QRCard" })
  assert.match(line({ code: "PROOF_REJECTED" }).detail, /clear photo/)
  assert.equal(line({ code: "NOTE", note: "<b>Hello</b>" }).note, "<b>Hello</b>")
})

test("nobody at QRCard is ever named, and nothing unexpected is shown", () => {
  // Whatever the server (or anyone) puts in a line, only the allowed parts become text.
  const shown = line({ code: "NOTE", by: "rajan_admin", actor_name: "rajan_admin", summary: "Private note", data: { vendor_name: "Print House", admin_note: "secret", amount: "lots" }, note: "Visible" })
  assert.deepEqual(shown, { title: "Note from QRCard", detail: "", note: "Visible", by: "QRCard" })
  assert.equal(line({ code: "VENDOR_ASSIGNED", data: { vendor_name: "Print House" } }).title, "Order updated")
  assert.equal(line({ code: "VENDOR_ASSIGNED", data: { vendor_name: "Print House" } }).detail, "")
  assert.equal(historyLine(null, t("en")).title, "Order updated")
  assert.equal(line({ code: "REFUND_RECORDED", data: { amount: -5 } }).detail, "")
})

test("dates in the reader's language: AD in English, Bikram Sambat in Nepali, Latin digits", () => {
  // 2026-11-23 08:20 UTC is 14:05 in Nepal.
  assert.equal(eventWhen("2026-11-23T08:20:00Z", "en"), "23 Nov 2026, 14:05")
  assert.equal(eventWhen("2026-11-23T08:20:00Z", "ne"), "मंसिर 7, 2083, 14:05")
  // Late evening UTC is already the next day in Nepal.
  assert.equal(eventWhen("2026-11-23T19:00:00Z", "en"), "24 Nov 2026, 00:45")
  assert.equal(eventWhen("2026-11-23T19:00:00Z", "ne"), "मंसिर 8, 2083, 00:45")
  assert.doesNotMatch(eventWhen("2026-11-23T08:20:00Z", "ne"), /[०-९]/)
  // Outside the BS table the AD date is shown rather than nothing.
  assert.equal(eventWhen("1900-01-01T06:00:00Z", "ne").includes("1900"), true)
  assert.equal(eventWhen("", "ne"), "")
  assert.equal(eventWhen("nonsense"), "")
})

test("newest last, whatever order the lines arrive in; bad rows are dropped", () => {
  const rows = [
    { id: "c", at: "2026-11-23T10:00:00Z" },
    { id: "a", at: "2026-11-21T10:00:00Z" },
    null,
    { id: "x", at: "nonsense" },
    { at: "2026-11-22T10:00:00Z" },
    { id: "b1", at: "2026-11-22T10:00:00Z" },
    { id: "b2", at: "2026-11-22T10:00:00Z" },
  ]
  assert.deepEqual(sortedHistory(rows).map((row) => row.id), ["a", "b1", "b2", "c"])
  assert.deepEqual(sortedHistory(null), [])
  assert.deepEqual(sortedHistory({ data: [] }), [])
})

test("tone, and when to load the history again", () => {
  assert.equal(lineTone({ code: "ORDER_CANCELLED" }), "bad")
  assert.equal(lineTone({ code: "PAYMENT_FAILED" }), "bad")
  assert.equal(lineTone({ code: "PAYMENT_RECEIVED" }), "good")
  assert.equal(lineTone({ code: "STATUS_CHANGED", status: "DELIVERED" }), "good")
  assert.equal(lineTone({ code: "STATUS_CHANGED", status: "CONFIRMED" }), "plain")
  assert.equal(lineTone({ code: "NOTE" }), "note")
  assert.equal(lineTone(null), "plain")

  const order = { id: "o1", status: "PENDING", payment_status: "UNPAID", updated_at: "t1" }
  assert.equal(historyKey(null), "")
  assert.equal(historyKey(order), historyKey({ ...order }))
  assert.notEqual(historyKey(order), historyKey({ ...order, status: "CONFIRMED" }))
  assert.notEqual(historyKey(order), historyKey({ ...order, payment_status: "PAID" }))
  assert.notEqual(historyKey(order), historyKey({ ...order, has_payment_proof: true }))
})
