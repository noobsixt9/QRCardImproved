// Run with: node --test src/lib/after-signup.test.js
import test from "node:test"
import assert from "node:assert/strict"

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
  }
}
const reset = (local = {}, tab = {}) => {
  globalThis.localStorage = fakeStorage(local)
  globalThis.sessionStorage = fakeStorage(tab)
}
reset()

const {
  WELCOME_PATH, afterPlanChoice, forgetPlanChoice, forgetSignupEmail, landingAfterSignIn, needsPlanChoice, peekNext, readSignupEmail,
  rememberNext, rememberSignupDetails, rememberSignupEmail, safeNext, signupDetailsFor, takeNext, takeSignupDetails,
} = await import("./after-signup.js")

const NEW = { id: "u1", role: "USER", email: "ram@example.com", needs_plan_choice: true }
const OLD = { ...NEW, needs_plan_choice: false }
const ADMIN = { id: "a1", role: "ADMIN", email: "boss@example.com", needs_plan_choice: true }

test("only the server's flag sends an account to the plan chooser, and never an admin", () => {
  assert.equal(needsPlanChoice(NEW), true)
  assert.equal(needsPlanChoice(OLD), false)
  assert.equal(needsPlanChoice({ id: "u2", role: "USER" }), false, "an older server that sends no flag sends nobody there")
  assert.equal(needsPlanChoice({ ...NEW, needs_plan_choice: "true" }), false)
  assert.equal(needsPlanChoice(ADMIN), false)
  assert.equal(needsPlanChoice({ ...ADMIN, role: "admin" }), false)
  assert.equal(needsPlanChoice(null), false)
})

test("first sign-in lands on the plan chooser; afterwards on the dashboard", () => {
  assert.deepEqual(landingAfterSignIn({ user: NEW }), { to: WELCOME_PATH, keepNext: false, planChosen: false })
  assert.deepEqual(landingAfterSignIn({ user: OLD }), { to: "/dashboard", keepNext: false, planChosen: false })
  assert.deepEqual(landingAfterSignIn({ user: OLD, home: "/admin-dashboard" }), { to: "/admin-dashboard", keepNext: false, planChosen: false })
})

test("a remembered destination is kept through the plan chooser, and used directly once it is answered", () => {
  const invite = "/team-invite/abc123"
  assert.deepEqual(landingAfterSignIn({ user: NEW, next: invite }), { to: WELCOME_PATH, keepNext: true, planChosen: false })
  assert.equal(afterPlanChoice(invite), invite)
  assert.deepEqual(landingAfterSignIn({ user: OLD, next: invite }), { to: invite, keepNext: false, planChosen: false })
  assert.equal(afterPlanChoice(null), "/dashboard")
  assert.equal(afterPlanChoice("https://evil.example"), "/dashboard")
})

test("on the way to pay for a plan picked on the pricing page: straight there, and that is the answer", () => {
  for (const next of ["/plans?plan=PRO", "/plans", "/plans#billing"]) {
    assert.deepEqual(landingAfterSignIn({ user: NEW, next }), { to: next, keepNext: false, planChosen: true }, next)
  }
  assert.deepEqual(landingAfterSignIn({ user: OLD, next: "/plans?plan=PRO" }), { to: "/plans?plan=PRO", keepNext: false, planChosen: false })
  // Not the plans page: only its name starts the same.
  assert.equal(landingAfterSignIn({ user: NEW, next: "/plans-and-more" }).to, WELCOME_PATH)
})

test("an admin, and anyone on the admin address, never sees the plan chooser", () => {
  assert.deepEqual(landingAfterSignIn({ user: ADMIN, home: "/admin-dashboard" }), { to: "/admin-dashboard", keepNext: false, planChosen: false })
  assert.deepEqual(landingAfterSignIn({ user: NEW, home: "/dashboard", adminSurface: true }), { to: "/dashboard", keepNext: false, planChosen: false })
  assert.deepEqual(landingAfterSignIn({ user: ADMIN, next: "/card-design", home: "/admin-dashboard" }), { to: "/card-design", keepNext: false, planChosen: false })
})

test("a destination is a path inside the app: never another site, never a sign-in page", () => {
  for (const good of ["/dashboard", "/team-invite/abc", "/save-card/ram?x=1", "/plans?plan=PRO", "/card-design#top"]) assert.equal(safeNext(good), good)
  for (const bad of [null, undefined, "", 42, "dashboard", "//evil.example", "https://evil.example", "/\\evil.example", "javascript:alert(1)",
    "/login", "/login?session=ended", "/register", "/register?ref=ABC", "/check-email", "/confirm-account?token=x", "/welcome", "/welcome#x"]) {
    assert.equal(safeNext(bad), null, String(bad))
  }
})

test("the remembered destination: looked at, taken once, and only a safe path is remembered", () => {
  reset({ afterLoginRedirect: "/team-invite/abc" })
  assert.equal(peekNext(), "/team-invite/abc")
  assert.equal(peekNext(), "/team-invite/abc")
  assert.equal(takeNext(), "/team-invite/abc")
  assert.equal(takeNext(), null)
  rememberNext("https://evil.example")
  assert.equal(peekNext(), null)
  rememberNext("/qr-codes")
  assert.equal(takeNext(), "/qr-codes")
})

test("answering the plan chooser clears the flag on the user kept in this browser, and nothing else", () => {
  reset({ user: JSON.stringify(NEW), token: "t" })
  forgetPlanChoice()
  assert.deepEqual(JSON.parse(localStorage.getItem("user")), OLD)
  assert.equal(localStorage.getItem("token"), "t")
  reset({ user: "not json" })
  forgetPlanChoice()
  assert.equal(localStorage.getItem("user"), "not json")
  reset()
  forgetPlanChoice()
  assert.equal(localStorage.getItem("user"), null)
})

test("the name and phone from the Register form go only to the address that typed them, once, within two days", () => {
  const NOW = 1_800_000_000_000
  const stored = { email: "ram@example.com", fullName: " Ram Thapa ", phone: "9800000000", at: NOW }
  assert.deepEqual(signupDetailsFor(stored, "ram@example.com", NOW), { full_name: "Ram Thapa", phone: "9800000000" })
  assert.deepEqual(signupDetailsFor(stored, " RAM@Example.com ", NOW), { full_name: "Ram Thapa", phone: "9800000000" })
  assert.equal(signupDetailsFor(stored, "sita@example.com", NOW), null)
  assert.equal(signupDetailsFor(stored, null, NOW), null, "an account with no address gets nobody's details")
  assert.equal(signupDetailsFor({ ...stored, email: "" }, "", NOW), null)
  assert.equal(signupDetailsFor(stored, "ram@example.com", NOW + 2 * 24 * 3600 * 1000 + 1), null)
  assert.deepEqual(signupDetailsFor({ ...stored, phone: "" }, "ram@example.com", NOW), { full_name: "Ram Thapa" })
  assert.equal(signupDetailsFor({ ...stored, fullName: "", phone: " " }, "ram@example.com", NOW), null)
  assert.equal(signupDetailsFor("x", "ram@example.com", NOW), null)

  reset()
  rememberSignupDetails({ email: "ram@example.com", fullName: "Ram Thapa", phone: "" })
  assert.equal(takeSignupDetails("sita@example.com"), null)
  assert.ok(localStorage.getItem("qrcard.signup.details"), "someone else signing in leaves them for their owner")
  assert.deepEqual(takeSignupDetails("ram@example.com"), { full_name: "Ram Thapa" })
  assert.equal(takeSignupDetails("ram@example.com"), null, "handed over once")
  assert.equal(localStorage.getItem("qrcard.signup.details"), null)

  reset({ "qrcard.signup.details": JSON.stringify({ ...stored, at: 1 }) })
  assert.equal(takeSignupDetails("sita@example.com"), null)
  assert.equal(localStorage.getItem("qrcard.signup.details"), null, "stale details are cleared whoever signs in")
})

test("the address on the Check Your Email screen lives in the tab only", () => {
  reset()
  assert.equal(readSignupEmail(), "")
  rememberSignupEmail("ram@example.com")
  assert.equal(readSignupEmail(), "ram@example.com")
  assert.equal(localStorage.getItem("qrcard.signup.email"), null)
  forgetSignupEmail()
  assert.equal(readSignupEmail(), "")
})
