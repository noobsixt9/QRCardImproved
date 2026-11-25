/* Run with: node --test src/components/app/notifications/notification-links.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import { resolveSurfaces } from "../../../config/surfaces.js"
import { ADMIN_PAGES } from "../../../config/surface-routes.js"
import { adminLinkParts, adminNotificationPathOn, appPath, notificationPathOn } from "./notification-links.js"

const SPLIT_ENV = { VITE_SITE_URL: "http://localhost:5173", VITE_APP_URL: "http://app.localhost:5173", VITE_ADMIN_URL: "http://admin.localhost:5173" }
const at = (href) => { const url = new URL(href); return { origin: url.origin, hostname: url.hostname, protocol: url.protocol } }
const ADMIN = resolveSurfaces({ env: SPLIT_ENV, location: at("http://admin.localhost:5173/"), dev: true })
const SINGLE = resolveSurfaces({ env: {}, location: at("https://qrcard.dev/"), dev: false })
const ID = "0b6f2c1e-1111-4222-8333-444455556666"

test("the two address modes this file is tested on really are different", () => {
  assert.equal(ADMIN.current, "admin")
  assert.notEqual(SINGLE.current, "admin")
})

test("an admin link opens the page's own path on each kind of address, query string kept", () => {
  assert.equal(adminNotificationPathOn(SINGLE, "/_admin/orders"), "/admin-orders")
  assert.equal(adminNotificationPathOn(ADMIN, "/_admin/orders"), "/orders")
  assert.equal(adminNotificationPathOn(SINGLE, "/_admin/orders?queue=proofs"), "/admin-orders?queue=proofs")
  assert.equal(adminNotificationPathOn(ADMIN, `/_admin/orders?q=${ID}&order=${ID}`), `/orders?q=${ID}&order=${ID}`)
  assert.equal(adminNotificationPathOn(SINGLE, `/_admin/messages?message=${ID}`), `/admin-messages?message=${ID}`)
  assert.equal(adminNotificationPathOn(ADMIN, `/_admin/messages?message=${ID}`), `/messages?message=${ID}`)
  assert.equal(adminNotificationPathOn(ADMIN, "/_admin/plans"), "/plans")
  assert.equal(adminNotificationPathOn(SINGLE, "/_admin/payments"), "/admin-payments")
  assert.equal(adminNotificationPathOn(ADMIN, "/_admin/settings#notifications"), "/settings#notifications")
  assert.equal(adminNotificationPathOn(SINGLE, "/_admin/audit-log"), "/admin-audit-log")
  assert.deepEqual(adminLinkParts("/_admin/users?user=7#credit"), { page: "users", suffix: "?user=7#credit" })
})

test("every admin page but the sign-in page can be named", () => {
  for (const page of Object.keys(ADMIN_PAGES)) {
    const expected = page === "login" ? null : ADMIN_PAGES[page][1]
    assert.equal(adminNotificationPathOn(ADMIN, `/_admin/${page}`), expected, page)
  }
})

test("an unknown page, or anything that is not an admin link, opens nothing", () => {
  for (const link of [
    "/_admin/secrets", "/_admin/", "/_admin", "/_admin/orders/extra", "/_admin/orders/../users", "/_admin/Orders",
    "/_admin/__proto__", "/_admin/constructor", "/_admin/toString", "/_admin/login", "/_admin/login?next=/x",
    "/_admin/orders?q=a b", "/_admin/orders?q=a\\b", "/_admin/orders\n", " /_admin/orders",
    "//evil.example/_admin/orders", "/\\evil.example", "https://evil.example/_admin/orders", "javascript:alert(1)",
    "/orders", "/admin-orders", "/contacts", "", null, undefined, 7, {}, ["/_admin/orders"],
  ]) {
    assert.equal(adminNotificationPathOn(ADMIN, link), null, String(link))
    assert.equal(adminNotificationPathOn(SINGLE, link), null, String(link))
    assert.equal(adminLinkParts(link), null, String(link))
  }
})

test("the admin bell follows only admin links; the app's bell follows only its own paths", () => {
  assert.equal(notificationPathOn(ADMIN, "/_admin/orders?queue=proofs", { admin: true }), "/orders?queue=proofs")
  assert.equal(notificationPathOn(SINGLE, "/_admin/orders?queue=proofs", { admin: true }), "/admin-orders?queue=proofs")
  assert.equal(notificationPathOn(ADMIN, "/contacts", { admin: true }), null)
  assert.equal(notificationPathOn(ADMIN, "/orders", { admin: true }), null, "a customer's /orders is not the admin's Orders page")

  // The app's bell, unchanged: any path inside the app, nothing that leaves it.
  assert.equal(notificationPathOn(SINGLE, "/contacts"), "/contacts")
  assert.equal(notificationPathOn(SINGLE, "/settings?section=notifications"), "/settings?section=notifications")
  assert.equal(notificationPathOn(SINGLE, "/orders", { admin: false }), "/orders")
  assert.equal(notificationPathOn(SINGLE, "//evil.example"), null)
  assert.equal(notificationPathOn(SINGLE, "https://evil.example"), null)
  assert.equal(notificationPathOn(SINGLE, null), null)
  // An admin link never opens from the app's bell.
  assert.equal(notificationPathOn(SINGLE, "/_admin/orders"), null)
  assert.equal(notificationPathOn(SINGLE, "/_admin"), null)
})

test("appPath is what it always was", () => {
  assert.equal(appPath("/contacts"), "/contacts")
  assert.equal(appPath("/orders?x=1#y"), "/orders?x=1#y")
  for (const link of ["//x", "/\\x", "x", "/a b", "/a\\b", "", null, 5]) assert.equal(appPath(link), null, String(link))
})
