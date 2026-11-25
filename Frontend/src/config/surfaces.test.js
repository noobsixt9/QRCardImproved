// Run with: node --test src/config/surfaces.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { resolveSurfaces, urlFor, linkFor, handoffParams, readHandoff, cleanOrigin, surfaces, surfaceUrl, surfaceLink, publicProfileUrl } from "./surfaces.js"

const at = (address) => {
  const url = new URL(address)
  return { protocol: url.protocol, hostname: url.hostname, port: url.port, origin: url.origin }
}
const PROD = { VITE_SITE_URL: "https://qrcard.dev", VITE_APP_URL: "https://app.qrcard.dev/", VITE_ADMIN_URL: "https://admin.qrcard.dev" }

test("production build with nothing set: one address, the page's own", () => {
  const config = resolveSurfaces({ env: {}, location: at("https://qrcard.onrender.com/login"), dev: false })
  assert.deepEqual(config, { split: false, current: "all", urls: { site: "https://qrcard.onrender.com", app: "https://qrcard.onrender.com", admin: "https://qrcard.onrender.com" }, problem: "" })
  // Even on a host called localhost: only the dev server works the three addresses out.
  assert.equal(resolveSurfaces({ env: {}, location: at("http://app.localhost:4173/"), dev: false }).split, false)
})

test("all three set to the same address is one address", () => {
  const same = { VITE_SITE_URL: "https://qrcard.dev", VITE_APP_URL: "https://qrcard.dev/", VITE_ADMIN_URL: "https://qrcard.dev" }
  const config = resolveSurfaces({ env: same, location: at("https://qrcard.dev/admin-orders") })
  assert.equal(config.split, false)
  assert.equal(config.current, "all")
  assert.equal(config.problem, "")
})

test("three addresses: the hostname decides the surface", () => {
  for (const [address, surface] of [["https://qrcard.dev/", "site"], ["https://app.qrcard.dev/orders", "app"], ["https://admin.qrcard.dev/orders", "admin"]]) {
    const config = resolveSurfaces({ env: PROD, location: at(address) })
    assert.equal(config.split, true)
    assert.equal(config.current, surface)
    assert.deepEqual(config.urls, { site: "https://qrcard.dev", app: "https://app.qrcard.dev", admin: "https://admin.qrcard.dev" })
  }
})

test("an unknown host is one address, even when three are configured", () => {
  for (const address of ["https://abc.ngrok-free.app/", "https://deploy-preview-4--qrcard.netlify.app/", "https://www.qrcard.dev/", "https://admin.qrcard.dev.evil.example/", "http://qrcard.dev/"]) {
    const config = resolveSurfaces({ env: PROD, location: at(address) })
    assert.equal(config.split, false, address)
    assert.equal(config.current, "all")
    assert.equal(config.urls.admin, new URL(address).origin)
  }
})

test("a half-filled or doubled configuration is ignored and says why", () => {
  const half = resolveSurfaces({ env: { VITE_SITE_URL: "https://qrcard.dev", VITE_ADMIN_URL: "https://admin.qrcard.dev" }, location: at("https://admin.qrcard.dev/") })
  assert.equal(half.split, false)
  assert.match(half.problem, /must be set together/)
  const doubled = resolveSurfaces({ env: { ...PROD, VITE_APP_URL: "https://qrcard.dev" }, location: at("https://qrcard.dev/") })
  assert.equal(doubled.split, false)
  assert.match(doubled.problem, /the same while the third differs/)
  const junk = resolveSurfaces({ env: { VITE_SITE_URL: "qrcard.dev", VITE_APP_URL: "javascript:alert(1)", VITE_ADMIN_URL: "" }, location: at("https://qrcard.dev/") })
  assert.equal(junk.split, false)
})

test("dev server with nothing set: the three local addresses come from the address bar", () => {
  for (const [address, surface] of [["http://localhost:5173/", "site"], ["http://app.localhost:5173/login", "app"], ["http://admin.localhost:5173/orders", "admin"]]) {
    const config = resolveSurfaces({ env: {}, location: at(address), dev: true })
    assert.equal(config.split, true)
    assert.equal(config.current, surface)
    assert.deepEqual(config.urls, { site: "http://localhost:5173", app: "http://app.localhost:5173", admin: "http://admin.localhost:5173" })
  }
  // Another port follows the address bar.
  assert.equal(resolveSurfaces({ env: {}, location: at("http://localhost:5174/"), dev: true }).urls.admin, "http://admin.localhost:5174")
  // A tunnel, an IP address or an unknown .localhost name: one address.
  for (const address of ["https://abc.ngrok-free.app/", "http://127.0.0.1:5173/", "http://other.localhost:5173/", "http://192.168.1.4:5173/"]) {
    assert.equal(resolveSurfaces({ env: {}, location: at(address), dev: true }).split, false, address)
  }
  // Explicit values win over the derivation, also in development.
  const forced = { VITE_SITE_URL: "http://localhost:5173", VITE_APP_URL: "http://localhost:5173", VITE_ADMIN_URL: "http://localhost:5173" }
  assert.equal(resolveSurfaces({ env: forced, location: at("http://localhost:5173/"), dev: true }).split, false)
})

test("outside a browser (tests, tooling) there is one address and links are relative", () => {
  assert.equal(surfaces.split, false)
  assert.equal(surfaces.current, "all")
  assert.equal(surfaceUrl("site", "/u/asha"), "/u/asha")
  assert.deepEqual(surfaceLink("app", "/register"), { external: false, href: "/register" })
  assert.equal(publicProfileUrl("asha kc"), "/u/asha%20kc")
})

test("urlFor: a full address on the right surface, never carrying anything extra", () => {
  const split = resolveSurfaces({ env: PROD, location: at("https://app.qrcard.dev/dashboard") })
  assert.equal(urlFor(split, "site", "/u/asha"), "https://qrcard.dev/u/asha")
  assert.equal(urlFor(split, "app", "/register?ref=AB12"), "https://app.qrcard.dev/register?ref=AB12")
  assert.equal(urlFor(split, "admin", "/orders"), "https://admin.qrcard.dev/orders")
  const single = resolveSurfaces({ env: {}, location: at("https://qrcard.dev/dashboard") })
  assert.equal(urlFor(single, "site", "/u/asha"), "https://qrcard.dev/u/asha")
  assert.equal(urlFor(single, "app", "/register?ref=AB12"), "https://qrcard.dev/register?ref=AB12")
  for (const path of ["//evil.example", "https://evil.example", "/\\evil.example", "", null]) assert.equal(urlFor(split, "site", path), "https://qrcard.dev/", String(path))
  assert.throws(() => urlFor(split, "vendor", "/"), /Unknown surface/)
})

test("linkFor: a router path on the same address, a full address (with language and theme) across", () => {
  const onSite = resolveSurfaces({ env: PROD, location: at("https://qrcard.dev/") })
  assert.deepEqual(linkFor(onSite, "site", "/privacy"), { external: false, href: "/privacy" })
  assert.deepEqual(linkFor(onSite, "app", "/register"), { external: true, href: "https://app.qrcard.dev/register" })
  assert.deepEqual(linkFor(onSite, "app", "/register?ref=AB12#top", { lang: "ne", theme: "dark" }), { external: true, href: "https://app.qrcard.dev/register?ref=AB12&lang=ne&theme=dark#top" })
  // Defaults and unknown values are not carried.
  assert.deepEqual(linkFor(onSite, "app", "/login", { lang: "en", theme: "light" }), { external: true, href: "https://app.qrcard.dev/login" })
  assert.deepEqual(linkFor(onSite, "app", "/login", { lang: "fr", theme: "<script>" }), { external: true, href: "https://app.qrcard.dev/login" })
  // One address: always a router path, whatever the surface.
  const single = resolveSurfaces({ env: {}, location: at("https://qrcard.dev/") })
  for (const surface of ["site", "app", "admin"]) assert.deepEqual(linkFor(single, surface, "/register", { lang: "ne", theme: "dark" }), { external: false, href: "/register" })
})

test("language and theme hand-off: strict values, both parameters always removed", () => {
  assert.deepEqual(handoffParams({ lang: "ne", theme: "dark" }), { lang: "ne", theme: "dark" })
  assert.deepEqual(handoffParams({ lang: "en", theme: "light" }), {})
  assert.deepEqual(handoffParams({ lang: "NE", theme: "Dark" }), {})
  assert.deepEqual(handoffParams({ lang: null, theme: undefined }), {})
  assert.deepEqual(handoffParams(), {})

  assert.deepEqual(readHandoff("?lang=ne&theme=dark"), { lang: "ne", theme: "dark", had: true, search: "" })
  assert.deepEqual(readHandoff("?order=7&lang=ne&queue=to_send&theme=light"), { lang: "ne", theme: "light", had: true, search: "?order=7&queue=to_send" })
  // Anything else is dropped, and still taken out of the address.
  assert.deepEqual(readHandoff("?lang=<script>alert(1)</script>&theme=javascript:x&q=a"), { lang: null, theme: null, had: true, search: "?q=a" })
  assert.deepEqual(readHandoff("?lang=ne&lang=xx"), { lang: "ne", theme: null, had: true, search: "" })
  assert.deepEqual(readHandoff("?q=a%20b"), { lang: null, theme: null, had: false, search: "?q=a+b" })
  assert.deepEqual(readHandoff(""), { lang: null, theme: null, had: false, search: "" })
  assert.deepEqual(readHandoff(undefined), { lang: null, theme: null, had: false, search: "" })
})

test("cleanOrigin", () => {
  assert.equal(cleanOrigin(" https://QRCard.dev/path?x=1 "), "https://qrcard.dev")
  for (const value of ["", "qrcard.dev", "ftp://qrcard.dev", null, undefined, 3]) assert.equal(cleanOrigin(value), "")
})
