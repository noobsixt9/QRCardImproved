// Run with: node --test src/lib/id-code.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { cleanIdCodeInput, formatIdCode, formatIdDay, normalizeIdCode } from "./id-code.js"

test("a typed code is read forgivingly; anything else is not a code", () => {
  assert.equal(normalizeIdCode("abcde-12345"), "ABCDE12345")
  assert.equal(normalizeIdCode(" ABCDE 12345 "), "ABCDE12345")
  assert.equal(normalizeIdCode("OIL0112345"), "0110112345")
  for (const bad of ["", "ABCDE1234", "ABCDE123456", "ABCDE1234U", "<script>", "../../etc/passwd", "A".repeat(41), null, undefined, 5, {}]) assert.equal(normalizeIdCode(bad), "", String(bad))
  assert.equal(formatIdCode("abcde12345"), "ABCDE-12345")
  assert.equal(formatIdCode("nope"), "")
})

test("the box keeps only what a code can hold", () => {
  assert.equal(cleanIdCodeInput("abcde12345"), "ABCDE-12345")
  assert.equal(cleanIdCodeInput("abc"), "ABC")
  assert.equal(cleanIdCodeInput("ab-cd e1<2>345678"), "ABCDE-12345")
  assert.equal(cleanIdCodeInput(null), "")
})

test("a day is shown as a date, in the day it names", () => {
  assert.equal(formatIdDay("2027-04-13"), "13 April 2027")
  assert.ok(formatIdDay("2027-04-13", "ne").includes("2027"))
  for (const bad of ["", "13/04/2027", "2027-13-45", null, undefined, "<b>"]) assert.equal(formatIdDay(bad), "", String(bad))
})
