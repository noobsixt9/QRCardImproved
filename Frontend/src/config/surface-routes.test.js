// Run with: node --test src/config/surface-routes.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { resolveSurfaces } from "./surfaces.js"
import { ADMIN_PAGES, adminPath, adminPathOn, adminPageOfLegacyPath, kindOfPath, surfaceOfPath, surfaceDecision, homePathOn, loginPathOn, previewPathOn } from "./surface-routes.js"

const at = (address) => {
  const url = new URL(address)
  return { protocol: url.protocol, hostname: url.hostname, port: url.port, origin: url.origin }
}
const on = (address) => resolveSurfaces({ env: {}, location: at(address), dev: true })
const SITE = on("http://localhost:5173/")
const APP = on("http://app.localhost:5173/")
const ADMIN = on("http://admin.localhost:5173/")
const SINGLE = resolveSurfaces({ env: {}, location: at("https://qrcard.dev/"), dev: false })
const where = (pathname, search = "", hash = "") => ({ pathname, search, hash })

test("admin pages: /admin-… on a shared address, clean paths on the admin address", () => {
  const pages = Object.keys(ADMIN_PAGES)
  assert.deepEqual(pages, ["login", "dashboard", "analytics", "users", "teams", "plans", "orders", "payments", "vendors", "coupons", "blog", "messages", "settings", "audit-log"])
  assert.deepEqual(pages.map((page) => adminPathOn(SINGLE, page)), ["/admin", "/admin-dashboard", "/admin-analytics", "/admin-users", "/admin-teams", "/admin-plans", "/admin-orders", "/admin-payments", "/admin-vendors", "/admin-coupons", "/admin-blog", "/admin-messages", "/admin-settings", "/admin-audit-log"])
  assert.deepEqual(pages.map((page) => adminPathOn(ADMIN, page)), ["/login", "/dashboard", "/analytics", "/users", "/teams", "/plans", "/orders", "/payments", "/vendors", "/coupons", "/posts", "/messages", "/settings", "/audit-log"])
  // The blog admin page is /posts on the admin address: /blog is the public blog, a page of the site.
  assert.equal(kindOfPath("/blog"), "site")
  assert.equal(kindOfPath("/blog/qr-tips"), "site")
  assert.equal(kindOfPath("/admin-blog"), "admin")
  assert.deepEqual(surfaceDecision(ADMIN, { pathname: "/posts", search: "?post=new" }), { action: "stay" })
  assert.equal(surfaceDecision(APP, { pathname: "/blog/qr-tips" }).action, "leave")
  // The Contact page is the site's; its inbox is the admin panel's Messages page.
  assert.equal(kindOfPath("/contact"), "site")
  assert.equal(surfaceOfPath("/contact?topic=teams"), "site")
  assert.equal(kindOfPath("/admin-messages"), "admin")
  assert.deepEqual(surfaceDecision(SITE, where("/contact", "?topic=teams")), { action: "stay" })
  assert.equal(surfaceDecision(APP, where("/contact", "?topic=teams")).url, "http://localhost:5173/contact?topic=teams")
  assert.equal(surfaceDecision(ADMIN, where("/contact")).action, "leave")
  assert.deepEqual(surfaceDecision(ADMIN, where("/messages", "?message=1")), { action: "stay" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/admin-messages")), { action: "navigate", to: "/messages" })
  // From the site or the app the older path is used; the gate then moves it to the admin address.
  assert.equal(adminPathOn(SITE, "orders"), "/admin-orders")
  assert.equal(adminPathOn(APP, "orders", "?queue=to_send"), "/admin-orders?queue=to_send")
  assert.equal(adminPathOn(ADMIN, "orders", "?q=AB&order=AB"), "/orders?q=AB&order=AB")
  assert.equal(adminPathOn(ADMIN, "users", "?user=7#credit"), "/users?user=7#credit")
  assert.throws(() => adminPathOn(ADMIN, "secrets"), /Unknown admin page/)
  // Outside a browser (these tests): one address.
  assert.equal(adminPath("orders", "?status=cancelled"), "/admin-orders?status=cancelled")
})

test("older admin paths are recognised, with their two folded-in aliases", () => {
  assert.equal(adminPageOfLegacyPath("/admin"), "login")
  assert.equal(adminPageOfLegacyPath("/admin/"), "login")
  assert.equal(adminPageOfLegacyPath("/admin-orders"), "orders")
  assert.equal(adminPageOfLegacyPath("/admin-profiles"), "users")
  assert.equal(adminPageOfLegacyPath("/admin-design-requests"), "orders")
  for (const path of ["/orders", "/administrator", "/admin-", "/admin-orders/7", "/u/admin", "/"]) assert.equal(adminPageOfLegacyPath(path), null, path)
})

test("what kind of page a path is", () => {
  const kinds = { "/": "home", "/login": "app", "/register": "app", "/verify-otp": "app", "/check-email": "app", "/confirm-account": "app", "/dashboard": "app", "/orders": "app", "/payment/esewa/success/REF1": "app", "/preview": "app", "/team": "app",
    "/privacy": "site", "/terms": "site", "/verify-human": "site", "/u/asha": "site", "/s/asha": "site", "/n/asha": "site", "/v/asha": "site",
    "/team-invite/abc": "shared", "/admin": "admin", "/admin-users": "admin", "/users": "unknown", "/nothing-here": "unknown", "/u": "unknown" }
  for (const [path, kind] of Object.entries(kinds)) assert.equal(kindOfPath(path), kind, path)
})

test("one address: every path stays where it is", () => {
  for (const path of ["/", "/login", "/dashboard", "/admin", "/admin-orders", "/u/asha", "/privacy", "/nothing-here"]) {
    assert.deepEqual(surfaceDecision(SINGLE, where(path, "?x=1")), { action: "stay" }, path)
  }
  assert.deepEqual(surfaceDecision(null, where("/admin")), { action: "stay" })
})

test("on the site: sign-in and the user area go to the app, admin pages to the admin address", () => {
  for (const path of ["/", "/privacy", "/terms", "/u/asha", "/s/asha", "/verify-human", "/team-invite/tok", "/nothing-here"]) {
    assert.deepEqual(surfaceDecision(SITE, where(path)), { action: "stay" }, path)
  }
  assert.deepEqual(surfaceDecision(SITE, where("/login")), { action: "leave", url: "http://app.localhost:5173/login" })
  assert.deepEqual(surfaceDecision(SITE, where("/register", "?ref=AB12")), { action: "leave", url: "http://app.localhost:5173/register?ref=AB12" })
  assert.deepEqual(surfaceDecision(SITE, where("/settings", "?section=notifications", "#email")), { action: "leave", url: "http://app.localhost:5173/settings?section=notifications#email" })
  assert.deepEqual(surfaceDecision(SITE, where("/payment/khalti/success/REF1", "?pidx=abc")), { action: "leave", url: "http://app.localhost:5173/payment/khalti/success/REF1?pidx=abc" })
  assert.deepEqual(surfaceDecision(SITE, where("/admin")), { action: "leave", url: "http://admin.localhost:5173/login" })
  assert.deepEqual(surfaceDecision(SITE, where("/admin-orders", "?q=AB&order=AB")), { action: "leave", url: "http://admin.localhost:5173/orders?q=AB&order=AB" })
  assert.deepEqual(surfaceDecision(SITE, where("/admin-profiles", "?user=7")), { action: "leave", url: "http://admin.localhost:5173/users?user=7" })
})

test("on the app: public pages go to the site, admin pages to the admin address, its own pages stay", () => {
  for (const path of ["/", "/login", "/dashboard", "/orders", "/settings", "/preview", "/team-invite/tok", "/users", "/nothing-here"]) {
    assert.deepEqual(surfaceDecision(APP, where(path)), { action: "stay" }, path)
  }
  assert.deepEqual(surfaceDecision(APP, where("/u/asha", "?utm=x", "#links")), { action: "leave", url: "http://localhost:5173/u/asha?utm=x#links" })
  assert.deepEqual(surfaceDecision(APP, where("/s/asha")), { action: "leave", url: "http://localhost:5173/s/asha" })
  assert.deepEqual(surfaceDecision(APP, where("/privacy")), { action: "leave", url: "http://localhost:5173/privacy" })
  assert.deepEqual(surfaceDecision(APP, where("/admin-users", "?user=7")), { action: "leave", url: "http://admin.localhost:5173/users?user=7" })
  assert.deepEqual(surfaceDecision(APP, where("/admin-analytics", "?from=2026-01-01&to=2026-01-31")), { action: "leave", url: "http://admin.localhost:5173/analytics?from=2026-01-01&to=2026-01-31" })
})

test("on the admin address: older paths become clean ones here, public pages go to the site", () => {
  for (const path of ["/", "/login", "/dashboard", "/orders", "/users", "/settings", "/digital-profile", "/nothing-here"]) {
    assert.deepEqual(surfaceDecision(ADMIN, where(path)), { action: "stay" }, path)
  }
  assert.deepEqual(surfaceDecision(ADMIN, where("/admin")), { action: "navigate", to: "/login" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/admin-orders", "?queue=to_send")), { action: "navigate", to: "/orders?queue=to_send" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/admin-vendors", "?vendor=9", "#jobs")), { action: "navigate", to: "/vendors?vendor=9#jobs" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/admin-design-requests")), { action: "navigate", to: "/orders" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/u/asha")), { action: "leave", url: "http://localhost:5173/u/asha" })
  assert.deepEqual(surfaceDecision(ADMIN, where("/terms")), { action: "leave", url: "http://localhost:5173/terms" })
})

test("leaving for another address carries language and theme, once, when not the defaults", () => {
  assert.deepEqual(surfaceDecision(SITE, where("/login"), { lang: "ne", theme: "dark" }), { action: "leave", url: "http://app.localhost:5173/login?lang=ne&theme=dark" })
  assert.deepEqual(surfaceDecision(SITE, where("/register", "?ref=AB12"), { lang: "ne", theme: "light" }), { action: "leave", url: "http://app.localhost:5173/register?ref=AB12&lang=ne" })
  assert.deepEqual(surfaceDecision(SITE, where("/login"), { lang: "xx", theme: "pink" }), { action: "leave", url: "http://app.localhost:5173/login" })
})

test("where an account lands, where it signs in, and where its preview is", () => {
  assert.equal(homePathOn(SINGLE, "ADMIN"), "/admin-dashboard")
  assert.equal(homePathOn(SINGLE, "admin"), "/admin-dashboard")
  assert.equal(homePathOn(SINGLE, "USER"), "/dashboard")
  // In split mode an admin signing in on the app is there for their own card.
  assert.equal(homePathOn(APP, "ADMIN"), "/dashboard")
  assert.equal(homePathOn(APP, "USER"), "/dashboard")
  assert.equal(homePathOn(ADMIN, "ADMIN"), "/dashboard")

  assert.equal(loginPathOn(SINGLE, "/admin-users"), "/admin")
  assert.equal(loginPathOn(SINGLE, "/orders"), "/login")
  assert.equal(loginPathOn(APP, "/orders"), "/login")
  assert.equal(loginPathOn(ADMIN, "/orders"), "/login")

  assert.equal(previewPathOn(SINGLE, "asha"), "/u/asha?preview=1")
  assert.equal(previewPathOn(APP, "asha"), "/preview")
})
