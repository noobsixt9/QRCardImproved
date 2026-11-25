// Run with: node --test src/lib/session.test.js
import test from "node:test"
import assert from "node:assert/strict"

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    clear: () => map.clear(),
    keys: () => [...map.keys()].sort(),
  }
}

globalThis.localStorage = fakeStorage()
globalThis.sessionStorage = fakeStorage()

const session = await import("./session.js")

const reset = (local = {}, tab = {}) => {
  globalThis.localStorage = fakeStorage(local)
  globalThis.sessionStorage = fakeStorage(tab)
}

const A = { id: "user-a", username: "asha", role: "USER" }
const B = { id: "user-b", username: "bikash", role: "USER" }

test("signing in stores the session and drops what was cached for the page before", () => {
  reset({ theme: "dark", "qrcard.lang": "ne" }, { qrc_me: "{}", qrc_profile: "{}" })
  assert.equal(session.storeSession({ token: "t1", user: A, role: "user" }), true)
  assert.equal(localStorage.getItem("token"), "t1")
  assert.equal(localStorage.getItem("userRole"), "user")
  assert.deepEqual(JSON.parse(localStorage.getItem("user")), A)
  assert.deepEqual(sessionStorage.keys(), [])
  // Preferences that belong to the browser, not the account, stay.
  assert.equal(localStorage.getItem("theme"), "dark")
  assert.equal(localStorage.getItem("qrcard.lang"), "ne")
  assert.equal(session.storeSession({ token: "", user: A }), false)
  assert.equal(session.storeSession({ token: "t", user: null }), false)
})

test("a second account on the same browser never inherits the first one's drafts or cache", () => {
  reset()
  session.storeSession({ token: "t1", user: A, role: "user" })
  localStorage.setItem("qrcard.design.v1", "A's unfinished card")
  localStorage.setItem("qrCardActiveDesign", "A's design")
  localStorage.setItem("qrcard.printedCard.dismissed", "sig")
  sessionStorage.setItem("qrc_orders", "A's orders")

  // A's session is ended by the server (drafts kept for A), then B signs in.
  session.clearSession({ keepDrafts: true })
  assert.equal(localStorage.getItem("token"), null)
  assert.equal(localStorage.getItem("qrcard.design.v1"), "A's unfinished card")
  session.storeSession({ token: "t2", user: B, role: "user" })
  for (const key of ["qrcard.design.v1", "qrCardActiveDesign", "qrcard.printedCard.dismissed"]) assert.equal(localStorage.getItem(key), null, key)
  assert.deepEqual(sessionStorage.keys(), [])
  assert.equal(JSON.parse(localStorage.getItem("user")).id, "user-b")
})

test("the same person signing in again keeps their unfinished work", () => {
  reset()
  session.storeSession({ token: "t1", user: A, role: "user" })
  localStorage.setItem("qrcard.design.v1", "A's unfinished card")
  session.clearSession({ keepDrafts: true })
  session.storeSession({ token: "t3", user: A, role: "user" })
  assert.equal(localStorage.getItem("qrcard.design.v1"), "A's unfinished card")
})

test("signing out by choice clears every session key and everything kept for the account", () => {
  reset({ theme: "light", "qrcard.vid": "visitor" }, { qrc_me: "{}" })
  session.storeSession({ token: "t1", user: A, role: "user" })
  localStorage.setItem("qrcard.design.v1", "draft")
  localStorage.setItem("pendingPhone", "9800000000")
  sessionStorage.setItem("qrc_profile", "{}")
  session.clearSession()
  assert.deepEqual(localStorage.keys(), ["qrcard.vid", "theme"])
  assert.deepEqual(sessionStorage.keys(), [])
})

test("a replacement token changes the token and nothing else", () => {
  reset()
  session.storeSession({ token: "t1", user: A, role: "user" })
  assert.equal(session.replaceToken("t2"), true)
  assert.equal(localStorage.getItem("token"), "t2")
  assert.equal(JSON.parse(localStorage.getItem("user")).id, "user-a")
  for (const bad of ["", null, undefined, 42, {}]) assert.equal(session.replaceToken(bad), false)
  assert.equal(localStorage.getItem("token"), "t2")
})

test("what a refused answer means for the session", () => {
  const base = { sentToken: "t1", currentToken: "t1" }
  for (const code of ["SESSION_INVALID", "SESSION_EXPIRED", "SESSION_REVOKED", "SESSION_ROLE_CHANGED"]) {
    assert.equal(session.refusalMeaning({ ...base, status: 401, body: { code } }), "ended", code)
  }
  assert.equal(session.refusalMeaning({ ...base, status: 403, body: { code: "ACCOUNT_DEACTIVATED" } }), "deactivated")
  assert.equal(session.refusalMeaning({ ...base, status: 403, body: { message: "Account has been deactivated" } }), "deactivated")
  // An older server says it in words only.
  assert.equal(session.refusalMeaning({ ...base, status: 401, body: { message: "Invalid token" } }), "ended")
  assert.equal(session.refusalMeaning({ ...base, status: 401, body: { message: "Token has expired" } }), "ended")

  // Not about the session: a wrong password on a confirm step, a missing permission, a plan limit.
  assert.equal(session.refusalMeaning({ ...base, status: 401, body: { code: "PASSWORD_INCORRECT", message: "Current password is incorrect." } }), null)
  assert.equal(session.refusalMeaning({ ...base, status: 401, body: { message: "Invalid email/username or password" } }), null)
  assert.equal(session.refusalMeaning({ ...base, status: 403, body: { message: "Forbidden" } }), null)
  assert.equal(session.refusalMeaning({ ...base, status: 403, body: { code: "PLAN_LIMIT" } }), null)
  assert.equal(session.refusalMeaning({ ...base, status: 400, body: { code: "SESSION_REVOKED" } }), null)
  assert.equal(session.refusalMeaning({ ...base, status: 401, body: null }), null)

  // A request that carried no token, or a late answer to a token since replaced, changes nothing.
  assert.equal(session.refusalMeaning({ status: 401, body: { code: "SESSION_REVOKED" }, sentToken: null, currentToken: "t1" }), null)
  assert.equal(session.refusalMeaning({ status: 401, body: { code: "SESSION_REVOKED" }, sentToken: "old", currentToken: "new" }), null)
  assert.equal(session.refusalMeaning({ status: 401, body: { code: "SESSION_REVOKED" }, sentToken: "t1", currentToken: null }), null)
})

test("the sign-in page is told why with a flag, never with a token", () => {
  assert.equal(session.signInAddress("/dashboard"), "/login?session=ended")
  assert.equal(session.signInAddress("/settings", "deactivated"), "/login?session=deactivated")
  assert.equal(session.signInAddress("/admin-users"), "/admin?session=ended")
  assert.equal(session.signInAddress("/admin-dashboard", "something<script>"), "/admin?session=ended")
  assert.equal(session.sessionEndReason("?session=ended"), "ended")
  assert.equal(session.sessionEndReason("?session=deactivated&x=1"), "deactivated")
  for (const other of ["", "?session=", "?session=eyJhbGciOi", "?token=abc", null, undefined]) assert.equal(session.sessionEndReason(other), null)
})

test("a refused session opens the sign-in page once, and only from a signed-in page", () => {
  const visits = []
  const at = (pathname) => { globalThis.window = { location: { pathname, replace: (to) => visits.push(to), assign: (to) => visits.push(to) } } }

  // On a public page the session is forgotten and nobody is moved.
  reset()
  session.storeSession({ token: "t1", user: A, role: "user" })
  at("/u/someone")
  session.endSession("ended")
  assert.equal(localStorage.getItem("token"), null)
  assert.deepEqual(visits, [])

  // On a signed-in page: one redirect, however many refusals arrive together.
  session.storeSession({ token: "t2", user: A, role: "user" })
  localStorage.setItem("qrcard.design.v1", "draft")
  at("/contacts")
  session.endSession("ended")
  session.endSession("ended")
  session.endSession("deactivated")
  assert.deepEqual(visits, ["/login?session=ended"])
  assert.equal(localStorage.getItem("token"), null)
  assert.equal(localStorage.getItem("user"), null)
  assert.equal(localStorage.getItem("userRole"), null)
  // Their unfinished work waits for them.
  assert.equal(localStorage.getItem("qrcard.design.v1"), "draft")
  delete globalThis.window
})
