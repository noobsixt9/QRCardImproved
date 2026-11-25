import test from "node:test"
import assert from "node:assert/strict"
import { accountContact, describeError, formatPhone, isNepaliMobile, maskPhone, nationalDigits, numberProblem, toE164 } from "./phone-format.js"

test("the field keeps ten digits, and a pasted full number loses its country code", () => {
  assert.equal(nationalDigits("9812345678"), "9812345678")
  assert.equal(nationalDigits("+977 981-234-5678"), "9812345678")
  assert.equal(nationalDigits("9779812345678"), "9812345678")
  assert.equal(nationalDigits("009779812345678"), "9812345678")
  assert.equal(nationalDigits("09812345678"), "9812345678")
  assert.equal(nationalDigits("98 12 34"), "981234")
  assert.equal(nationalDigits("98123456789999"), "9812345678")
  assert.equal(nationalDigits("abc"), "")
  assert.equal(nationalDigits(null), "")
  // A number that merely starts with 977 while being typed is left alone.
  assert.equal(nationalDigits("9771234567"), "9771234567")
})

test("what is wrong with a number, in the words of the page", () => {
  assert.equal(numberProblem(""), "number.empty")
  assert.equal(numberProblem("9812345678"), null)
  assert.equal(numberProblem("9741234567"), null)
  assert.equal(numberProblem("9611234567"), null)
  assert.equal(numberProblem("981234567"), "number.invalid")
  assert.equal(numberProblem("9512345678"), "number.invalid")
  assert.equal(numberProblem("014123456"), "number.landline")
  assert.equal(numberProblem("4123456"), "number.landline")
  assert.equal(isNepaliMobile("9812345678"), true)
  assert.equal(isNepaliMobile("+9779812345678"), false)
  assert.equal(toE164("9812345678"), "+9779812345678")
})

test("a stored number is shown spaced, or masked in the middle", () => {
  assert.equal(formatPhone("+9779812345678"), "+977 9812345678")
  assert.equal(formatPhone("something else"), "something else")
  assert.equal(formatPhone(null), "")
  assert.equal(maskPhone("+9779812345678"), "+977 98•••••678")
  assert.ok(!maskPhone("+9779812345678").includes("12345"))
  assert.equal(maskPhone("9812345678"), "")
  assert.equal(maskPhone(undefined), "")
})

test("where the app showed an email it shows the number of an account that has none", () => {
  assert.equal(accountContact({ email: "a@b.co", phone: "+9779812345678" }), "a@b.co")
  assert.equal(accountContact({ email: null, phone: "+9779812345678" }), "+977 9812345678")
  assert.equal(accountContact({ email: "", account_phone: "+9779812345678", phone: "01-4123456" }), "+977 9812345678", "the sign-in number, not the one on the card")
  assert.equal(accountContact({ email: null }), "")
  assert.equal(accountContact(null), "")
})

test("refusals are worded from their code, with the wait when there is one", () => {
  const refusal = (status, body) => ({ status, message: body.message, body })
  assert.deepEqual(describeError(refusal(400, { code: "CODE_INVALID", message: "Invalid or expired code" })), { key: "error.codeInvalid", vars: {}, retryAfter: 0 })
  assert.deepEqual(describeError(refusal(429, { code: "SMS_LIMIT", retry_after: 42 })), { key: "error.cooldown", vars: { seconds: 42 }, retryAfter: 42 })
  assert.equal(describeError(refusal(429, { code: "SMS_LIMIT", retry_after: 1800 })).key, "error.limitHour")
  assert.equal(describeError(refusal(429, { code: "SMS_LIMIT", retry_after: 40000 })).key, "error.limitDay")
  assert.equal(describeError(refusal(429, { message: "Too many attempts" })).key, "error.rate")
  assert.equal(describeError(refusal(503, { code: "SMS_UNAVAILABLE" })).key, "error.smsUnavailable")
  assert.equal(describeError(refusal(409, { code: "USERNAME_TAKEN" })).key, "signup.usernameTaken")
  assert.equal(describeError(refusal(409, { code: "LAST_SIGN_IN_METHOD" })).key, "error.lastMethod")
  // Something this page has no words for: the server's own sentence (a validation message first).
  assert.deepEqual(describeError(refusal(400, { message: "Validation failed", errors: [{ message: "Only Nepali mobile numbers (+977) can be used for now." }] })), { message: "Only Nepali mobile numbers (+977) can be used for now.", retryAfter: 0 })
  assert.equal(describeError(new Error("Failed to fetch")).message, "Failed to fetch")
  assert.equal(describeError(null).key, "error.generic")
})
