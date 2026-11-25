// Run with: node --test src/lib/sw-routing.test.js
//
// The service worker's routing rules. public/sw-routing.js is a plain script (the worker
// loads it with importScripts); it is run here exactly as it is, in a sandbox, so the rules
// under test are the ones the worker uses.
import test from "node:test"
import assert from "node:assert/strict"
import vm from "node:vm"
import { readFileSync } from "node:fs"
import { kindOfPath, ADMIN_PAGES } from "../config/surface-routes.js"
import { SNAPSHOT_CACHE, SNAPSHOT_URL } from "./offline-card.js"

const file = (name) => readFileSync(new URL(`../../public/${name}`, import.meta.url), "utf8")
const sandbox = { URL, self: {} }
vm.runInNewContext(file("sw-routing.js"), sandbox)
const SW = sandbox.self.QRCardSW

const ORIGIN = "https://app.qrcard.dev"
const APP = { origin: ORIGIN, surface: "app" }
const ALL = { origin: "https://qrcard.dev", surface: "all" }
const req = (path, extra = {}) => ({ method: "GET", url: path.startsWith("http") ? path : `${extra.origin || ORIGIN}${path}`, mode: "navigate", hasAuthorization: false, ...extra })
// Copied into this realm's own objects: the script ran in its own sandbox.
const decide = (request, context) => { const verdict = SW.decide(request, context); return { action: verdict.action, reason: verdict.reason } }
const action = (request, context = APP) => decide(request, context).action
const reason = (request, context = APP) => decide(request, context).reason

test("HARD RULE: /api is never handled, with or without a session, on any surface", () => {
  for (const path of ["/api", "/api/", "/api/profile", "/api/profile/public/asha", "/api/cards/1/qr", "/API/auth/me", "/api/teams/verify/ABCDE12345"]) {
    for (const mode of ["cors", "same-origin", "navigate", "no-cors"]) {
      for (const context of [APP, ALL]) {
        const verdict = decide(req(path, { mode, origin: context.origin }), context)
        assert.equal(verdict.action, "passthrough", `${path} ${mode}`)
      }
    }
  }
  assert.equal(reason(req("/api/profile", { mode: "cors" })), "api")
})

test("HARD RULE: a request with an Authorization header is never handled, whatever it asks for", () => {
  for (const path of ["/api/auth/me", "/dashboard", "/offline-card.html", SW.SNAPSHOT_URL, "/assets/index-abc.js", "/"]) {
    assert.deepEqual(decide(req(path, { hasAuthorization: true }), APP), { action: "passthrough", reason: "authorization" }, path)
  }
})

test("only GET, only this origin", () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "", undefined]) assert.equal(action(req("/dashboard", { method })), "passthrough", String(method))
  assert.equal(reason(req("https://api.qrcard.dev/api/profile")), "cross-origin")
  assert.equal(reason(req("https://admin.qrcard.dev/orders")), "cross-origin")
  assert.equal(reason(req("https://cdn.example/avatar.jpg", { mode: "no-cors" })), "cross-origin")
  assert.equal(reason({ method: "GET", url: "not a url", mode: "navigate" }), "bad-url")
  assert.equal(action(null), "passthrough")
  assert.equal(action(req("/dashboard"), null), "passthrough")
})

test("HARD RULE: the admin panel is never handled: not on its own address, not on a shared one", () => {
  // Its own address (split mode): the worker does nothing at all there.
  for (const path of ["/", "/login", "/dashboard", "/orders", "/users", "/offline-card.html", SW.SNAPSHOT_URL]) {
    assert.deepEqual(decide(req(path, { origin: "https://admin.qrcard.dev" }), { origin: "https://admin.qrcard.dev", surface: "admin" }), { action: "passthrough", reason: "surface" }, path)
  }
  // A shared address: every admin path of the real route table.
  for (const [legacy] of Object.values(ADMIN_PAGES)) {
    assert.equal(kindOfPath(legacy), "admin")
    assert.deepEqual(decide(req(legacy, { origin: ALL.origin }), ALL), { action: "passthrough", reason: "admin" }, legacy)
    assert.equal(SW.isAdminPath(`${legacy}/`), true)
  }
  for (const path of ["/admin-profiles", "/admin-design-requests", "/admin/anything", "/ADMIN-orders"]) assert.equal(action(req(path, { origin: ALL.origin }), ALL), "passthrough", path)
  // Never one of the app pages the worker handles.
  for (const page of SW.APP_PAGES) assert.equal(SW.isAdminPath(page), false, page)
})

test("the site address is not handled either", () => {
  assert.deepEqual(decide(req("/u/asha", { origin: "https://qrcard.dev" }), { origin: "https://qrcard.dev", surface: "site" }), { action: "passthrough", reason: "surface" })
})

test("HARD RULE: pages that carry a token or confirm something are never handled", () => {
  for (const path of [
    "/login", "/register", "/verify-otp", "/check-email", "/confirm-account", "/confirm-account?x=1", "/welcome", "/preview", "/verify-human",
    "/team-invite/0123456789abcdef", "/payment/esewa/return", "/payment/khalti/return?pidx=1", "/save-card/asha", "/queue-display/1", "/verify-id", "/verify-id/ABCDE12345",
  ]) {
    for (const context of [APP, ALL]) assert.equal(action(req(path, { origin: context.origin }), context), "passthrough", path)
  }
  assert.equal(reason(req("/confirm-account")), "sensitive")
  for (const page of SW.APP_PAGES) assert.equal(SW.isSensitivePath(page), false, page)
})

test("public pages and unknown paths are left to the browser", () => {
  for (const path of ["/u/asha", "/s/asha", "/n/asha", "/v/asha", "/blog", "/blog/a-post", "/privacy", "/terms", "/contact", "/nothing-here"]) {
    assert.equal(reason(req(path, { origin: ALL.origin }), ALL), "other-page", path)
  }
  // "/" is the landing page on a shared address, and the app's own start on the app address.
  assert.equal(action(req("/", { origin: ALL.origin }), ALL), "passthrough")
  assert.equal(action(req("/"), APP), "page")
})

test("a signed-in app page: the network first, the offline page only when it fails; every one is a real app page", () => {
  for (const page of SW.APP_PAGES) {
    assert.equal(kindOfPath(page), "app", `${page} is in the app's route table`)
    assert.deepEqual(decide(req(page), APP), { action: "page", reason: "app-page" }, page)
    assert.equal(action(req(`${page}/?tab=device`), APP), "page")
    assert.equal(action(req(page, { origin: ALL.origin }), ALL), "page")
  }
  // The same paths asked for as data (not a page load) are not handled.
  assert.equal(action(req("/dashboard", { mode: "cors" })), "passthrough")
})

test("scripts, styles, images and fonts are never handled: nothing of a deployment is kept", () => {
  for (const path of ["/assets/index-4f2a.js", "/assets/index-91bc.css", "/assets/font.woff2", "/og.png", "/icons.svg", "/src/main.jsx", "/index.html", "/sw.js", "/sw-routing.js"]) {
    for (const mode of ["no-cors", "cors", "same-origin"]) assert.deepEqual(decide(req(path, { mode }), APP), { action: "passthrough", reason: "asset" }, path)
  }
})

test("the offline page's own files come from the precache, and the saved card only from Cache Storage", () => {
  for (const path of SW.PRECACHE) assert.equal(action(req(path, { mode: "no-cors" })), "precached", path)
  assert.equal(action(req(SW.OFFLINE_PAGE)), "precached")
  assert.deepEqual(decide(req(SW.SNAPSHOT_URL, { mode: "cors" }), APP), { action: "snapshot", reason: "offline-card" })
  assert.ok(SW.PRECACHE.includes(SW.OFFLINE_PAGE))
  // Every precached file exists in public/, so the worker installs.
  for (const path of SW.PRECACHE) assert.ok(file(path.slice(1)).length > 0, path)
  assert.ok(SW.PRECACHE.every((path) => !/index\.html$|^\/$|\/assets\/|\/api\//.test(path)), "no page of the app and no API answer is precached")
})

test("the page and the worker agree on where the saved card lives", () => {
  assert.equal(SW.SNAPSHOT_CACHE, SNAPSHOT_CACHE)
  assert.equal(SW.SNAPSHOT_URL, SNAPSHOT_URL)
  const offlinePage = file("offline-card.js")
  assert.ok(offlinePage.includes(`'${SNAPSHOT_CACHE}'`) && offlinePage.includes(`'${SNAPSHOT_URL}'`))
})

test("versioned caches: old shells are deleted, the saved card is kept, and the kill switch takes everything", () => {
  const names = [SW.SHELL_CACHE, "qrcard-shell-v0", "qrcard-shell-old", SW.SNAPSHOT_CACHE, "another-app", 5, null]
  assert.deepEqual([...SW.staleCaches(names)], ["qrcard-shell-v0", "qrcard-shell-old"])
  assert.deepEqual([...SW.ownCaches(names)], [SW.SHELL_CACHE, "qrcard-shell-v0", "qrcard-shell-old", SW.SNAPSHOT_CACHE])
  assert.deepEqual([...SW.staleCaches(undefined)], [])
  assert.ok(SW.SHELL_CACHE.endsWith(SW.VERSION))
})

test("the worker's surface comes from its own address; anything unknown is the shared-address rules", () => {
  assert.equal(SW.surfaceOf("https://app.qrcard.dev/sw.js?surface=app"), "app")
  assert.equal(SW.surfaceOf("https://qrcard.dev/sw.js?surface=all"), "all")
  assert.equal(SW.surfaceOf("https://admin.qrcard.dev/sw.js?surface=admin"), "admin")
  for (const url of ["https://qrcard.dev/sw.js", "https://qrcard.dev/sw.js?surface=root", "nonsense"]) assert.equal(SW.surfaceOf(url), "all", url)
})

test("the worker itself: carries out decide(), and never puts a network answer into a cache", () => {
  const worker = file("sw.js")
  assert.ok(worker.includes("importScripts('/sw-routing.js')"))
  assert.ok(worker.includes("request.headers.has('Authorization')"))
  // The only cache write in the worker is the precache list.
  assert.equal((worker.match(/cache\.put\(/g) || []).length, 1)
  assert.equal(/cache\.add(All)?\(/.test(worker), false)
  assert.ok(worker.includes("if (verdict.action === 'passthrough') return"))
  // The kill switch file removes caches and the registration and intercepts nothing.
  const kill = file("sw-kill.js")
  assert.ok(kill.includes("registration.unregister()") && kill.includes("caches.delete"))
  assert.equal(/addEventListener\('fetch'/.test(kill), false)
})

test("the offline page puts nothing on the page as HTML", () => {
  const page = file("offline-card.js")
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(page), false)
  const html = file("offline-card.html")
  assert.ok(html.includes("Content-Security-Policy") && html.includes("script-src 'self'") && !html.includes("unsafe-inline"))
  assert.equal(/<script(?![^>]*\ssrc=)[^>]*>/.test(html), false, "no inline script")
})
