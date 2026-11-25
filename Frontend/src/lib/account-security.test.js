import test from "node:test"
import assert from "node:assert/strict"
import {
  accountErrorKey, codeKind, digitsOnly, exportFilename, formatSecret, isCodeReady,
  readLinkToken, recoveryCodesText, waitMinutes, withoutToken,
} from "./account-security.js"
import en from "../i18n/account.en.js"
import ne from "../i18n/account.ne.js"

test("codeKind: six digits, a recovery code, or nothing", () => {
  assert.equal(codeKind("123456"), "totp")
  assert.equal(codeKind(" 123 456 "), "totp")
  assert.equal(codeKind("abcde-fghjk"), "recovery")
  assert.equal(codeKind("ABCDE FGHJK"), "recovery")
  for (const bad of ["", "12345", "1234567", "abcde-fghio", "abcdefghi", null, undefined, 123456, "x".repeat(41)]) assert.equal(codeKind(bad), null)
  assert.equal(isCodeReady("123456"), true)
  assert.equal(isCodeReady("12345a"), false)
})

test("digitsOnly and formatSecret", () => {
  assert.equal(digitsOnly("12 34-56 78"), "123456")
  assert.equal(digitsOnly(null), "")
  assert.equal(formatSecret("gezdgnbvgy3tqojq"), "GEZD GNBV GY3T QOJQ")
  assert.equal(formatSecret(""), "")
})

test("recoveryCodesText: plain text, one code a line, nothing injected from the account name", () => {
  const text = recoveryCodesText(["abcde-fghjk", "mnpqr-stuvw", 42], { account: "ram\nBcc: x", date: new Date("2026-01-31T10:00:00Z") })
  const lines = text.split("\n")
  assert.equal(lines[0], "QRCard recovery codes")
  assert.equal(lines[1], "Account: ram Bcc: x")
  assert.equal(lines[2], "Made on: 2026-01-31")
  assert.ok(lines.includes("abcde-fghjk") && lines.includes("mnpqr-stuvw"))
  assert.ok(!text.includes("42"))
  assert.equal(recoveryCodesText(null).includes("Account:"), false)
})

test("exportFilename has a fixed shape", () => {
  assert.equal(exportFilename(new Date("2026-01-31T10:00:00Z")), "qrcard-data-20260131.json")
})

test("accountErrorKey: every code has text in both languages; unknown codes keep the server's words", () => {
  const codes = ["PASSWORD_INCORRECT", "PASSWORD_REQUIRED", "PASSWORD_NOT_SET", "TWO_STEP_CODE_REQUIRED", "TWO_STEP_INVALID", "TWO_STEP_CHALLENGE_INVALID", "TWO_STEP_ALREADY_ON", "TWO_STEP_NOT_ON", "TWO_STEP_NOT_STARTED", "TOO_MANY_ATTEMPTS", "RATE_LIMIT", "TOO_MANY_LINKS", "RESEND_COOLDOWN", "SAME_EMAIL", "NO_PENDING_CHANGE", "EXPORT_LIMIT", "LINK_INVALID", "LINK_EXPIRED", "EMAIL_TAKEN"]
  for (const code of codes) {
    const key = accountErrorKey({ status: 400, body: { code } })
    assert.ok(key, code)
    assert.ok(en[key], `${key} missing in English`)
    assert.ok(ne[key], `${key} missing in Nepali`)
  }
  assert.equal(accountErrorKey({ status: 400, body: { code: "SOMETHING_ELSE" } }), null)
  assert.equal(accountErrorKey({ status: 429, body: {} }), "error.rateLimit")
  assert.equal(accountErrorKey(new Error("offline")), "error.network")
  assert.ok(en["error.network"] && ne["error.network"])
})

test("waitMinutes", () => {
  assert.equal(waitMinutes({ body: { retry_after: 30 } }), 1)
  assert.equal(waitMinutes({ body: { retry_after: 900 } }), 15)
  assert.equal(waitMinutes({}), 1)
})

test("the link's token is read once and taken out of the address", () => {
  const token = "A".repeat(43)
  assert.equal(readLinkToken(`?token=${token}`), token)
  assert.equal(readLinkToken("?token=short"), null)
  assert.equal(readLinkToken(""), null)
  assert.equal(withoutToken("/confirm-email", `?token=${token}&x=1`, "#a"), "/confirm-email?x=1#a")
  assert.equal(withoutToken("/confirm-email", `?token=${token}`), "/confirm-email")
})
