/* Run with: node --test src/components/app/public/inquiry-utils.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import {
  answerProblem, answerSummary, answerText, contactLink, inquiryPayload, inquiryProblems, isRealDate, readAnswers,
  readInquiryForm, serverProblems,
} from "./inquiry-utils.js"

const EVIL = "<img src=x onerror=alert(1)>"
const business = {
  inquiry_form: {
    enabled: true,
    title: " Study  Abroad ",
    fields: [
      { id: "country", label: "Preferred Country", type: "choice", required: true, options: ["Australia", "Canada"] },
      { id: "score", label: "IELTS/PTE Score", type: "text" },
      { id: "about", label: "More", type: "long_text" },
      { id: "budget", label: "Budget", type: "number" },
      { id: "intake", label: "Intake", type: "multi_choice", options: ["February", "July"] },
      { id: "visit", label: "Date", type: "date" },
      { id: "first", label: "First Visit?", type: "yes_no", required: true },
      { id: "bad id", label: "Dropped", type: "text" },
      { id: "country", label: "Same id", type: "text" },
      { id: "one", label: "One option", type: "choice", options: ["A"] },
      { id: "kind", label: "Unknown kind", type: "file" },
    ],
  },
}
const form = readInquiryForm(business)

test("a form is read tolerantly: only well-formed questions, switched on only with something to ask", () => {
  assert.equal(form.enabled, true)
  assert.equal(form.title, "Study Abroad")
  assert.deepEqual(form.fields.map((f) => f.id), ["country", "score", "about", "budget", "intake", "visit", "first"])
  for (const value of [null, undefined, "x", [], {}, { inquiry_form: { enabled: true, fields: [] } }, { inquiry_form: { enabled: "true", fields: business.inquiry_form.fields } }]) {
    assert.equal(readInquiryForm(value).enabled, false)
  }
  assert.equal(readInquiryForm({ inquiry_form: { enabled: true, fields: [{ id: "__proto__", label: "x", type: "text" }] } }).enabled, false)
})

test("each kind of answer is checked the way the server checks it", () => {
  const field = (id) => form.fields.find((f) => f.id === id)
  assert.equal(answerProblem(field("country"), ""), "required")
  assert.equal(answerProblem(field("country"), "Nepal"), "option")
  assert.equal(answerProblem(field("country"), "Canada"), "")
  assert.equal(answerProblem(field("score"), ""), "")
  assert.equal(answerProblem(field("score"), "x".repeat(201)), "tooLong")
  assert.equal(answerProblem(field("score"), EVIL), "")
  assert.equal(answerProblem(field("about"), "x".repeat(1000)), "")
  assert.equal(answerProblem(field("about"), "x".repeat(1001)), "tooLong")
  assert.equal(answerProblem(field("budget"), "15,00,000"), "")
  for (const value of ["abc", "1e5", "9".repeat(20)]) assert.equal(answerProblem(field("budget"), value), "number")
  assert.equal(answerProblem(field("intake"), []), "")
  assert.equal(answerProblem(field("intake"), ["July"]), "")
  assert.equal(answerProblem(field("intake"), ["May"]), "option")
  assert.equal(answerProblem(field("visit"), "2026-02-30"), "date")
  assert.equal(answerProblem(field("visit"), "2026-12-01"), "")
  assert.equal(answerProblem(field("first"), ""), "required")
  assert.equal(answerProblem(field("first"), "maybe"), "yesNo")
  assert.equal(answerProblem(field("first"), "no"), "")
  assert.equal(isRealDate("2028-02-29"), true)
  assert.equal(isRealDate("2027-02-29"), false)
})

test("the whole dialog: name and a phone or email always; blanks are not sent", () => {
  assert.deepEqual(inquiryProblems(form, { name: "", contact: "", answers: {} }), { name: "required", contact: "required", country: "required", first: "required" })
  assert.equal(inquiryProblems(form, { name: "x".repeat(81), contact: "call me", answers: {} }).name, "tooLong")
  assert.equal(inquiryProblems(form, { name: "M", contact: "call me", answers: {} }).contact, "contact")
  const values = { name: "  Maya  Gurung ", contact: " 9812345678 ", answers: { country: "Canada", first: "yes", score: "  ", intake: [], about: " Hello\nthere ", budget: " 5000 " } }
  assert.deepEqual(inquiryProblems(form, values), {})
  assert.deepEqual(inquiryPayload(form, values), { name: "Maya Gurung", contact: "9812345678", answers: { country: "Canada", about: "Hello\nthere", budget: "5000", first: "yes" } })
  assert.deepEqual(inquiryProblems(form, { ...values, contact: "maya@example.com" }), {})
})

test("the server's refusals are mapped to the dialog's own codes", () => {
  assert.deepEqual(serverProblems({ errors: { country: { code: "option" }, score: { code: "too_long" }, first: { code: "yes_no" }, contact: { code: "contact" }, x: { code: "strange" }, _form: { code: "too_large" } } }),
    { country: "option", score: "tooLong", first: "yesNo", contact: "contact", x: "invalid" })
  assert.deepEqual(serverProblems(null), {})
  assert.deepEqual(serverProblems({ errors: "x" }), {})
})

test("stored answers: plain values only, put into words, summarised", () => {
  const stored = [
    { id: "a", label: "Country", value: "Canada" },
    { id: "b", label: "Intake", value: ["July", "November"] },
    { id: "c", label: "First Visit?", value: false },
    { id: "d", label: "Budget", value: 5000 },
    { id: "e", label: "Object", value: { html: EVIL } },
    { id: "f", value: "no label" },
    null,
  ]
  assert.deepEqual(readAnswers(stored).map((a) => a.id), ["a", "b", "c", "d"])
  assert.deepEqual(readAnswers("x"), [])
  assert.equal(answerText(true), "Yes")
  assert.equal(answerText(false, { yes: "छ", no: "छैन" }), "छैन")
  assert.equal(answerText(["July", "November"]), "July, November")
  assert.equal(answerText(0), "0")
  assert.deepEqual(answerSummary(stored, undefined, 2), [{ label: "Country", text: "Canada" }, { label: "Intake", text: "July, November" }])
  assert.equal(answerSummary([{ id: "x", label: "L", value: "y".repeat(300) }])[0].text.length, 90)
})

test("a contact becomes a tel: or mailto: link, or nothing", () => {
  assert.deepEqual(contactLink("maya@example.com"), { kind: "email", href: "mailto:maya@example.com" })
  assert.deepEqual(contactLink("+977 981-2345678"), { kind: "phone", href: "tel:+9779812345678" })
  assert.deepEqual(contactLink("javascript:alert(1)"), { kind: "", href: "" })
  assert.deepEqual(contactLink(null), { kind: "", href: "" })
})
