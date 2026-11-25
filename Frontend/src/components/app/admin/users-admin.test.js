/*
 * Run with: node --test src/components/app/admin/users-admin.test.js
 * The admin Users page's own checks, and how the public profile reads a verification.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { checkNewUser, newUserErrorField, newUserErrorText, rupeesToPaisa, signInLabel } from "./users-admin.js"
import { activeVerifications } from "../public/verification-utils.js"
import { adjustmentNote, historyLabel } from "../rewards/rewards.js"

const form = (changes = {}) => ({ username: "john_doe", email: "john@example.com", password: "longenough", role: "USER", ...changes })

test("Add User follows the sign-up rules", () => {
  assert.equal(checkNewUser(form()), null)
  assert.ok(checkNewUser(form({ username: "ab" })).username)
  assert.ok(checkNewUser(form({ username: "a".repeat(21) })).username)
  assert.ok(checkNewUser(form({ username: "john.doe" })).username)
  assert.ok(checkNewUser(form({ username: "john doe" })).username)
  assert.ok(checkNewUser(form({ email: "john@" })).email)
  assert.ok(checkNewUser(form({ password: "1234567" })).password, "seven characters is too short")
  assert.equal(checkNewUser(form({ password: "12345678" })), null)
  assert.ok(checkNewUser(form({ role: "OWNER" })).role)
})

test("a refusal from the server lands under the field it is about", () => {
  assert.equal(newUserErrorField({ body: { errors: [{ field: "password", message: "x" }] } }), "password")
  assert.equal(newUserErrorField({ body: { code: "EMAIL_TAKEN" } }), "email")
  assert.equal(newUserErrorField({ body: { code: "USERNAME_RESERVED" } }), "username")
  assert.equal(newUserErrorField({ body: { code: "USERNAME_TAKEN" } }), "username")
  assert.equal(newUserErrorField(new Error("network")), "")
})

test("Add User: the username rules of sign-up, and the server's reason in plain English", () => {
  for (const username of ["_john", "john_", "john__doe", "12345"]) assert.ok(checkNewUser(form({ username })).username, username)
  assert.equal(checkNewUser(form({ email: "  John@Example.COM " })), null, "sent trimmed and in lower case")
  const refused = (body, message = "Validation failed") => Object.assign(new Error(message), { body })
  assert.equal(newUserErrorField(refused({ code: "USERNAME_INVALID" })), "username")
  assert.match(newUserErrorText(refused({ errors: [{ field: "username", message: "x", reason: "reserved" }] })), /not available/)
  assert.match(newUserErrorText(refused({ errors: [{ field: "email", message: "x", reason: "non_ascii" }] })), /plain English letters/)
  assert.match(newUserErrorText(refused({ code: "USERNAME_TAKEN" })), /already taken/)
  assert.equal(newUserErrorText(refused({ code: "EMAIL_TAKEN" }, "An account with this email address already exists.")), "An account with this email address already exists.")
  assert.equal(newUserErrorText(refused({ code: "USERNAME_RESERVED" }, "This username is reserved: it is the card address of a team member. Choose another.")), "This username is reserved: it is the card address of a team member. Choose another.")
})

test("rupees typed by the admin become whole paisa", () => {
  assert.equal(rupeesToPaisa("500"), 50000)
  assert.equal(rupeesToPaisa(" 1,250.5 "), 125050)
  assert.equal(rupeesToPaisa("0.01"), 1)
  assert.equal(rupeesToPaisa("19.99"), 1999)
  for (const bad of ["", "0", "0.00", "-5", "5.123", "abc", "1e3", "5.", ".5", null, undefined]) assert.equal(rupeesToPaisa(bad), null, String(bad))
})

test("sign-in method", () => {
  assert.equal(signInLabel({ password: true, google: false }), "Password")
  assert.equal(signInLabel({ password: false, google: true }), "Google Only")
  assert.equal(signInLabel({ password: true, google: true }), "Password and Google")
  assert.equal(signInLabel({}), "None Set")
})

test("public verifications: an email one needs its domain, a manual one only what was checked", () => {
  const items = activeVerifications({
    work: { method: "ADMIN", checked: "PAN", at: "2026-03-05T08:00:00.000Z", organisation: "Acme Nepal Pvt. Ltd.", note: "secret", by: "admin" },
    student: { domain: "student.ku.edu.np", at: "2026-01-01T10:00:00.000Z", organisation: "Kathmandu University" },
  })
  assert.deepEqual(items, [
    { kind: "work", method: "ADMIN", organisation: "Acme Nepal Pvt. Ltd.", checked: "PAN", at: "2026-03-05T08:00:00.000Z" },
    { kind: "student", method: "EMAIL", organisation: "Kathmandu University", domain: "student.ku.edu.np", at: "2026-01-01T10:00:00.000Z" },
  ])
  // Even if a note ever arrived, it is not carried into what is drawn.
  assert.ok(!JSON.stringify(items).includes("secret"))
  assert.equal(activeVerifications({ work: { method: "ADMIN", checked: "PASSPORT 123", organisation: "Acme" } })[0].checked, "OTHER")
  assert.deepEqual(activeVerifications({ work: { method: "ADMIN", checked: "PAN" } }), [])
  assert.deepEqual(activeVerifications({ work: { method: "EMAIL", organisation: "Acme" } }), [])
  assert.deepEqual(activeVerifications({ work: { method: "OTHER", domain: "acme.com.np", organisation: "Acme" } }), [])
  assert.deepEqual(activeVerifications(null), [])
})

test("credit history: an adjustment by QRCard is worded by its direction and shows its note", () => {
  assert.deepEqual(historyLabel({ reason: "ADMIN", amount: 50000 }), { key: "refer.reason.ADMIN", vars: { order: "" } })
  assert.deepEqual(historyLabel({ reason: "ADMIN", amount: -2000 }), { key: "refer.reason.ADMIN.deducted" })
  assert.equal(adjustmentNote({ reason: "ADMIN", note: " Compensation for delayed order #AB12CD34 " }), "Compensation for delayed order #AB12CD34")
  assert.equal(adjustmentNote({ reason: "REFERRAL_EARNED", note: "Referral reward" }), "")
  assert.equal(adjustmentNote({ reason: "ADMIN", note: null }), "")
})
