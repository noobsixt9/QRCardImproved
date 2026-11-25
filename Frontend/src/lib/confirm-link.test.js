// Run with: node --test src/lib/confirm-link.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { RESEND_SECONDS, confirmProblem, readConfirmParams, resendSeconds, withoutConfirmParams } from "./confirm-link.js"

const TOKEN = "IdRrOZegs95luC0vm545YsaHSFGmc7erdRsUUIFTadM"

test("the token is read from the link only when it can be one", () => {
  assert.equal(TOKEN.length, 43)
  assert.deepEqual(readConfirmParams(`?token=${TOKEN}`), { token: TOKEN, ref: null })
  assert.deepEqual(readConfirmParams(`?lang=ne&token=${TOKEN}&ref=abc123xy`), { token: TOKEN, ref: "ABC123XY" })
  for (const search of ["", "?", "?token=", "?token=123456", `?token=${TOKEN}A`, `?token=${TOKEN.slice(1)}`, `?token=${TOKEN.slice(0, 42)}%2B`, "?code=123456", null, undefined]) {
    assert.equal(readConfirmParams(search).token, null, String(search))
  }
  for (const ref of ["", "ab", "has space", "<script>", "waytoolongreferral"]) {
    assert.equal(readConfirmParams(`?token=${TOKEN}&ref=${encodeURIComponent(ref)}`).ref, null, ref)
  }
})

test("the address is left without the token and the referral code, and with everything else", () => {
  assert.equal(withoutConfirmParams("/confirm-account", `?token=${TOKEN}`), "/confirm-account")
  assert.equal(withoutConfirmParams("/confirm-account", `?token=${TOKEN}&ref=ABC12345`), "/confirm-account")
  assert.equal(withoutConfirmParams("/confirm-account", `?lang=ne&token=${TOKEN}&theme=dark`, "#top"), "/confirm-account?lang=ne&theme=dark#top")
  assert.equal(withoutConfirmParams("/confirm-account", ""), "/confirm-account")
  assert.equal(withoutConfirmParams("/confirm-account", `?token=${TOKEN}&token=again`), "/confirm-account")
  assert.ok(!withoutConfirmParams("/confirm-account", `?a=1&token=${TOKEN}`).includes(TOKEN))
})

test("a refusal is read by its code", () => {
  const refused = (status, code) => ({ status, body: code ? { code } : {} })
  assert.equal(confirmProblem(refused(400, "LINK_EXPIRED")), "expired")
  assert.equal(confirmProblem(refused(400, "LINK_INVALID")), "invalid")
  assert.equal(confirmProblem(refused(400)), "invalid", "a body the server would not take is a link that does not work")
  assert.equal(confirmProblem(refused(409, "USERNAME_TAKEN")), "usernameTaken")
  assert.equal(confirmProblem(refused(409, "EMAIL_TAKEN")), "emailTaken")
  assert.equal(confirmProblem(refused(429)), "limited")
  assert.equal(confirmProblem(refused(429, "TOO_MANY_LINKS")), "limited")
  assert.equal(confirmProblem(refused(500)), "failed")
  assert.equal(confirmProblem(new TypeError("Failed to fetch")), "failed")
  assert.equal(confirmProblem(null), "failed")
})

test("the pause before another email comes from the server, within bounds", () => {
  assert.equal(RESEND_SECONDS, 60)
  assert.equal(resendSeconds(60), 60)
  assert.equal(resendSeconds(12.2), 13)
  assert.equal(resendSeconds(999999), 3600)
  for (const odd of [undefined, null, 0, -5, "soon", NaN]) assert.equal(resendSeconds(odd), 60, String(odd))
})
