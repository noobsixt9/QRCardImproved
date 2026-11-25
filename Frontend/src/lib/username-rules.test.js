import test from "node:test"
import assert from "node:assert/strict"
import { cleanEmailInput, cleanUsernameInput, refusalReason, usernameCheckState, usernameProblem, EMAIL_REASONS, USERNAME_REASONS } from "./username-rules.js"
import en from "../i18n/identity.en.js"
import ne from "../i18n/identity.ne.js"

test("the username box lower-cases and drops what a username cannot hold", () => {
  assert.equal(cleanUsernameInput("Aarav_Shrestha"), "aarav_shrestha")
  assert.equal(cleanUsernameInput("ADMIN"), "admin")
  assert.equal(cleanUsernameInput("ram thapa-99!"), "ramthapa99")
  assert.equal(cleanUsernameInput("ａｄｍｉｎ"), "", "full-width letters are dropped, never turned into ASCII ones")
  assert.equal(cleanUsernameInput("аdmin"), "dmin", "a Cyrillic а is dropped")
  assert.equal(cleanUsernameInput("ad‍min"), "admin")
  assert.equal(cleanUsernameInput("x".repeat(40)).length, 20)
  assert.equal(cleanUsernameInput(null), "")
})

test("reasons a username is refused before it is sent", () => {
  assert.equal(usernameProblem(""), "empty")
  assert.equal(usernameProblem(undefined), "empty")
  assert.equal(usernameProblem("ab"), "too_short")
  assert.equal(usernameProblem("a".repeat(21)), "too_long")
  for (const value of ["ram thapa", "ram-thapa", "ram.thapa", "राम", "ａｄｍｉｎ", "аdmin", "ad‍min"]) assert.equal(usernameProblem(value), "characters", value)
  for (const value of ["_ram", "ram_", "ram__thapa"]) assert.equal(usernameProblem(value), "underscores", value)
  for (const value of ["123", "9800000000"]) assert.equal(usernameProblem(value), "digits", value)
  for (const value of ["aarav", "sita_sharma", "ram2024", "Aarav"]) assert.equal(usernameProblem(value), null, value)
  // Reserved names are the server's to refuse: locally they are only a valid shape.
  assert.equal(usernameProblem("admin"), null)
})

test("an email address is sent trimmed and in lower case", () => {
  assert.equal(cleanEmailInput("  Ram.Thapa@Gmail.COM \n"), "ram.thapa@gmail.com")
  assert.equal(cleanEmailInput(null), "")
})

test("a refusal is placed on its field by reason", () => {
  assert.equal(refusalReason({ errors: [{ field: "username", message: "x", reason: "reserved" }] }, "username"), "reserved")
  assert.equal(refusalReason({ errors: [{ field: "email", message: "x", reason: "non_ascii" }] }, "email"), "non_ascii")
  assert.equal(refusalReason({ errors: [{ field: "email", reason: "format" }] }, "username"), "")
  assert.equal(refusalReason({ code: "USERNAME_TAKEN" }, "username"), "taken")
  assert.equal(refusalReason({ code: "USERNAME_RESERVED" }, "username"), "taken")
  assert.equal(refusalReason({ code: "EMAIL_TAKEN" }, "email"), "taken")
  assert.equal(refusalReason({ message: "Username already taken" }, "username"), "taken")
  assert.equal(refusalReason({ message: "Email already taken" }, "email"), "taken")
  assert.equal(refusalReason({ message: "Email already taken" }, "username"), "")
  assert.equal(refusalReason(undefined, "email"), "")
})

test("every reason has its sentence in both languages", () => {
  for (const dict of [en, ne]) {
    for (const reason of USERNAME_REASONS) assert.ok(dict[`username.${reason}`], `username.${reason}`)
    for (const reason of EMAIL_REASONS) assert.ok(dict[`email.${reason}`], `email.${reason}`)
  }
})

test("what the username box says: its own rules first, then the server's answer for exactly that value", () => {
  assert.deepEqual(usernameCheckState("", null), { state: "empty" })
  assert.deepEqual(usernameCheckState("ab", null), { state: "invalid", reason: "too_short", quiet: true })
  assert.deepEqual(usernameCheckState("12345", { username: "12345", available: true }), { state: "invalid", reason: "digits", quiet: false })
  assert.deepEqual(usernameCheckState("aarav", null), { state: "checking" })
  assert.deepEqual(usernameCheckState("aarav", { username: "aara", available: true }), { state: "checking" }, "an answer for an earlier value is not this value's")
  assert.deepEqual(usernameCheckState("aarav", { username: "aarav", available: true }), { state: "available" })
  assert.deepEqual(usernameCheckState("aarav", { username: "aarav", available: false, reason: "taken" }), { state: "unavailable", reason: "taken" })
  assert.deepEqual(usernameCheckState("admin", { username: "admin", available: false, reason: "reserved" }), { state: "unavailable", reason: "reserved" })
  assert.deepEqual(usernameCheckState("aarav", { username: "aarav", failed: true }), { state: "unknown" })
})
