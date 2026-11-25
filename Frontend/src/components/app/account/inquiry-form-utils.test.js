/* Run with: node --test src/components/app/account/inquiry-form-utils.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import {
  TEMPLATE_KEYS, blankField, cleanFormSettings, inquiryFormProblems, loadTemplate, moveField, newFieldId, readFormSettings,
} from "./inquiry-form-utils.js"
import { TEMPLATES } from "./inquiry-templates.js"
import {
  CHOICE_TYPES, FIELD_TYPES, MAX_FIELDS, MAX_HELP, MAX_INTRO, MAX_LABEL, MAX_OPTION, MAX_OPTIONS, MAX_TITLE, readInquiryForm,
} from "../public/inquiry-utils.js"

test("the editor reads any stored value into a complete shape", () => {
  for (const value of [null, undefined, "x", [], {}, { inquiry_form: "x" }]) {
    assert.deepEqual(readFormSettings(value), {
      inquiry_form: { enabled: false, title: "", intro: "", submit_label: "", fields: [] },
      testimonials_enabled: false,
      testimonials_average: false,
    })
  }
  const read = readFormSettings({
    testimonials_enabled: true,
    testimonials_average: "yes",
    inquiry_form: { enabled: true, title: "Ask", fields: [{ id: "a", label: "A", type: "choice", required: true, options: ["x", "y"] }, { id: "a", label: "dup" }, { id: "bad id" }, { id: "b", type: "weird" }] },
  })
  assert.equal(read.testimonials_enabled, true)
  assert.equal(read.testimonials_average, false)
  assert.deepEqual(read.inquiry_form.fields, [
    { id: "a", label: "A", type: "choice", required: true, options: ["x", "y"], help: "" },
    { id: "b", label: "", type: "text", required: false, options: [], help: "" },
  ])
})

test("what is saved is trimmed, and options exist only on choice questions", () => {
  const clean = cleanFormSettings({
    testimonials_enabled: false,
    testimonials_average: true,
    inquiry_form: {
      enabled: true, title: "  Ask   Us ", intro: " Hi ", submit_label: "",
      fields: [
        { id: "a", label: " Country ", type: "choice", required: true, options: [" Nepal ", "", "India"], help: " pick " },
        { id: "b", label: "Name of school", type: "text", required: false, options: ["left over"], help: "" },
      ],
    },
  })
  assert.deepEqual(clean.inquiry_form, {
    enabled: true, title: "Ask Us", intro: "Hi", submit_label: "",
    fields: [
      { id: "a", label: "Country", type: "choice", required: true, options: ["Nepal", "India"], help: "pick" },
      { id: "b", label: "Name of school", type: "text", required: false, help: "" },
    ],
  })
  // The average line is never kept on while the section itself is off.
  assert.equal(clean.testimonials_average, false)
  assert.equal(cleanFormSettings({ testimonials_enabled: true, testimonials_average: true, inquiry_form: { fields: [] } }).testimonials_average, true)
})

test("problems are found per question, and a switched-on form needs a question", () => {
  const form = (fields, enabled = true) => ({ inquiry_form: { enabled, fields } })
  assert.equal(inquiryFormProblems(form([{ id: "a", label: "Fine", type: "text", options: [] }])), null)
  assert.equal(inquiryFormProblems(form([], false)), null)
  assert.deepEqual(inquiryFormProblems(form([])), { form: "noFields" })
  assert.deepEqual(inquiryFormProblems(form([
    { id: "a", label: "  ", type: "text", options: [] },
    { id: "b", label: "Pick", type: "choice", options: ["One", " "] },
    { id: "c", label: "Pick", type: "multi_choice", options: ["Buy", "buy"] },
    { id: "d", label: "Fine", type: "choice", options: ["Buy", "Rent"] },
  ])), { fields: { 0: { label: "missing" }, 1: { options: "tooFew" }, 2: { options: "duplicate" } } })
  assert.equal(inquiryFormProblems(null), null)
})

test("questions move up and down, and new ids never clash", () => {
  const fields = [{ id: "a" }, { id: "b" }, { id: "c" }]
  assert.deepEqual(moveField(fields, 0, 1).map((f) => f.id), ["b", "a", "c"])
  assert.deepEqual(moveField(fields, 2, -1).map((f) => f.id), ["a", "c", "b"])
  assert.equal(moveField(fields, 0, -1), fields)
  assert.equal(moveField(fields, 2, 1), fields)
  assert.equal(fields[0].id, "a", "the original list is not changed")
  let calls = 0
  const id = newFieldId([{ id: "q000000" }], () => (calls++ === 0 ? 0 : 0.5))
  assert.notEqual(id, "q000000")
  assert.match(id, /^q[a-z0-9]{6}$/)
  assert.match(blankField([]).id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/)
})

test("every starter template is a valid form in both languages, within every limit", () => {
  assert.deepEqual(TEMPLATE_KEYS, ["studyAbroad", "property", "admission", "clinic", "general"])
  assert.deepEqual(TEMPLATES.ne.map((t) => t.key), TEMPLATE_KEYS)
  for (const lang of ["en", "ne"]) {
    for (const key of TEMPLATE_KEYS) {
      const template = loadTemplate(key, lang)
      const label = `${lang}/${key}`
      assert.ok(template.title.length > 0 && template.title.length <= MAX_TITLE, `${label} title`)
      assert.ok(template.intro.length <= MAX_INTRO, `${label} intro`)
      assert.ok(template.fields.length >= 3 && template.fields.length <= MAX_FIELDS, `${label} field count`)
      assert.equal(new Set(template.fields.map((f) => f.id)).size, template.fields.length, `${label} ids`)
      for (const field of template.fields) {
        assert.ok(FIELD_TYPES.includes(field.type), `${label} ${field.id} type`)
        assert.ok(field.label.length > 0 && field.label.length <= MAX_LABEL, `${label} ${field.id} label`)
        assert.ok(field.help.length <= MAX_HELP, `${label} ${field.id} help`)
        if (CHOICE_TYPES.includes(field.type)) {
          assert.ok(field.options.length >= 2 && field.options.length <= MAX_OPTIONS, `${label} ${field.id} options`)
          for (const option of field.options) assert.ok(option.length > 0 && option.length <= MAX_OPTION, `${label} ${field.id} option`)
        } else {
          assert.deepEqual(field.options, [])
        }
      }
      // Loaded, cleaned and switched on, it has no problems and reads back as a usable form.
      const business = cleanFormSettings({ inquiry_form: { ...template, enabled: true } })
      assert.equal(inquiryFormProblems(business), null, label)
      const read = readInquiryForm(business)
      assert.equal(read.enabled, true, label)
      assert.equal(read.fields.length, template.fields.length, label)
    }
    // The two languages ask the same questions, in the same order, with the same kinds.
    for (const key of TEMPLATE_KEYS) {
      const shape = (l) => loadTemplate(key, l).fields.map((f) => [f.id, f.type, f.required, f.options.length])
      assert.deepEqual(shape("ne"), shape("en"), key)
    }
  }
  assert.equal(loadTemplate("nothing"), null)
  assert.equal(loadTemplate("general", "fr").title, "Send an Inquiry")
  // The study-abroad form offers the countries Nepali students ask about most.
  assert.deepEqual(loadTemplate("studyAbroad").fields[0].options, ["Australia", "Canada", "UK", "USA", "Japan", "Other"])
  // Loading gives a copy: editing it does not change the template.
  loadTemplate("general").fields[2].options.push("Night")
  assert.equal(loadTemplate("general").fields[2].options.length, 3)
})
