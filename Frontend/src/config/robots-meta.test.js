import test from "node:test"
import assert from "node:assert/strict"
import { robotsForPage } from "./robots-meta.js"

const ALL = { split: false, current: "all" }
const SITE = { split: true, current: "site" }
const APP = { split: true, current: "app" }
const ADMIN = { split: true, current: "admin" }
const at = (pathname, search = "") => ({ pathname, search })

test("public pages are indexable on a shared address and on the site address", () => {
  for (const config of [ALL, SITE]) {
    for (const path of ["/", "/blog", "/blog/qr-tips", "/u/aarav", "/s/aarav", "/n/aarav", "/v/aarav", "/privacy", "/terms", "/contact", "/blog/"]) {
      assert.equal(robotsForPage(config, at(path)), "", `${path} on ${config.current}`)
    }
  }
  assert.equal(robotsForPage(ALL, at("/u/aarav", "?src=qr")), "")
})

test("the app, the admin panel, sign-in, one-time links, previews and unknown addresses are noindex", () => {
  for (const config of [ALL, SITE]) {
    for (const path of [
      "/login", "/register", "/verify-otp", "/check-email", "/confirm-account", "/dashboard", "/orders", "/settings", "/plans", "/welcome", "/cards",
      "/admin", "/admin-dashboard", "/admin-users", "/admin-audit-log", "/team-invite/abc123", "/payment/esewa/success/QRC-1", "/save-card/aarav",
      "/queue-display/7", "/verify-human", "/verify-human/", "/preview", "/no-such-page", "/u",
    ]) {
      assert.equal(robotsForPage(config, at(path)), "noindex", `${path} on ${config.current}`)
    }
  }
  // The owner's preview of unpublished changes.
  assert.equal(robotsForPage(ALL, at("/u/aarav", "?preview=1")), "noindex")
  assert.equal(robotsForPage(ALL, at("/u/aarav", "?src=qr&preview=1")), "noindex")
})

test("everything on the app address and the admin address is noindex, public-looking paths included", () => {
  for (const config of [APP, ADMIN]) {
    for (const path of ["/", "/dashboard", "/orders", "/users", "/audit-log", "/login", "/u/aarav", "/blog", "/anything"]) {
      assert.equal(robotsForPage(config, at(path)), "noindex", `${path} on ${config.current}`)
    }
  }
  assert.equal(robotsForPage(null, null), "")
})
