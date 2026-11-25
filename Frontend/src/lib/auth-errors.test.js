/* Run with: node --test src/lib/auth-errors.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import en from "../i18n/auth.en.js"
import ne from "../i18n/auth.ne.js"
import { authErrorKey, authErrorText } from "./auth-errors.js"

const t = (dictionary) => (key) => dictionary[key] || key

test("the server's fixed sentences are said in the page's language", () => {
  assert.equal(authErrorKey({ message: "Invalid email/username or password" }), "server.invalidLogin")
  assert.equal(authErrorText({ message: "Invalid email/username or password" }, t(ne)), ne["server.invalidLogin"])
  assert.equal(authErrorText({ message: "Invalid email/username or password" }, t(en)), "Invalid email/username or password")
  assert.equal(authErrorText({ message: "Invalid OTP code" }, t(ne)), ne["server.invalidCode"])
  assert.equal(authErrorText({ message: "  Account has been deactivated " }, t(ne)), ne["server.deactivated"])
})

test("the English wording of a known answer is exactly what the server says", () => {
  // If these drift apart, an English reader would see different words depending on the path taken.
  for (const sentence of ["Invalid email/username or password", "Account has been deactivated", "Invalid OTP code", "OTP has expired. Please request a new one.", "Invalid or expired reset token", "Too many attempts. Please wait 15 minutes and try again."]) {
    assert.equal(en[authErrorKey({ message: sentence })], sentence)
  }
})

test("a validation message is read before the general one", () => {
  assert.equal(authErrorKey({ errors: [{ message: "Invalid OTP code" }], message: "Validation failed" }), "server.invalidCode")
})

test("anything not known is shown as the server put it, never guessed", () => {
  for (const body of [
    { message: "Invalid email or password!!" },
    { message: "invalid otp code" },
    { message: "Something new the server says" },
    { code: "SOMETHING_NEW", message: "Something new the server says" },
    { code: "constructor", message: "x" },
    { code: "__proto__", message: "x" },
    { message: "toString" },
  ]) {
    assert.equal(authErrorKey(body), "", JSON.stringify(body))
    assert.equal(authErrorText(body, t(ne), "fallback"), body.message)
  }
  assert.equal(authErrorText({ errors: [{ message: "Password is too common" }], message: "Validation failed" }, t(ne), "fallback"), "Password is too common")
})

test("no usable answer falls back to the page's own sentence", () => {
  for (const body of [null, undefined, {}, { message: "" }, { message: 5 }, { errors: "x" }, { errors: [{}] }, "text", 7]) {
    assert.equal(authErrorKey(body), "")
    assert.equal(authErrorText(body, t(ne), "fallback"), "fallback")
  }
})

test("every key the mapping can answer exists in both dictionaries", () => {
  const sentences = [
    "Invalid email/username or password", "Account has been deactivated", "Invalid OTP code", "OTP has expired. Please request a new one.",
    "No pending verification found for this email", "Invalid or expired reset token", "reCAPTCHA verification failed", "reCAPTCHA verification is required",
    "reCAPTCHA verification unavailable", "Invalid Google credential token", "Google account must have an email address",
    "Too many attempts. Please wait 15 minutes and try again.", "Too many authentication attempts, please try again later",
    "Too many codes requested. Please wait 15 minutes and try again.", "Too many wrong codes for this email address. Please wait 15 minutes and request a new code.",
  ]
  for (const sentence of sentences) {
    const key = authErrorKey({ message: sentence })
    assert.ok(key, sentence)
    assert.ok(en[key] && ne[key], key)
  }
})
