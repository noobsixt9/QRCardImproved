// Run with: node --test src/lib/pwa.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { pwaPlan, installState } from "./pwa.js"

const PROD = { PROD: true }

test("the worker is registered only in a production build, on the app or a shared address", () => {
  assert.deepEqual(pwaPlan({ env: PROD, surface: "app", hasServiceWorker: true }), { action: "register", url: "/sw.js?surface=app" })
  assert.deepEqual(pwaPlan({ env: PROD, surface: "all", hasServiceWorker: true }), { action: "register", url: "/sw.js?surface=all" })
  // The dev server: nothing, so hot reload is left alone.
  assert.deepEqual(pwaPlan({ env: { PROD: false, DEV: true }, surface: "app", hasServiceWorker: true }), { action: "none" })
  assert.deepEqual(pwaPlan({ env: {}, surface: "all", hasServiceWorker: true }), { action: "none" })
  assert.deepEqual(pwaPlan({ env: PROD, surface: "app", hasServiceWorker: true, secure: false }), { action: "none" })
  assert.deepEqual(pwaPlan({ env: PROD, surface: "app", hasServiceWorker: false }), { action: "none" })
  assert.deepEqual(pwaPlan({ env: PROD, surface: "nonsense", hasServiceWorker: true }), { action: "none" })
  assert.deepEqual(pwaPlan(), { action: "none" })
})

test("never on the admin address or the site address: one found there is removed", () => {
  for (const surface of ["admin", "site"]) {
    assert.deepEqual(pwaPlan({ env: PROD, surface, hasServiceWorker: true }), { action: "unregister" })
    assert.deepEqual(pwaPlan({ env: { PROD: false }, surface, hasServiceWorker: true }), { action: "unregister" })
  }
})

test("the kill switch: VITE_PWA=off removes the worker everywhere", () => {
  for (const value of ["off", "OFF", " Off "]) {
    for (const surface of ["app", "all", "admin", "site"]) {
      assert.deepEqual(pwaPlan({ env: { PROD: true, VITE_PWA: value }, surface, hasServiceWorker: true }), { action: "unregister" }, `${value} ${surface}`)
    }
  }
  assert.equal(pwaPlan({ env: { PROD: true, VITE_PWA: "on" }, surface: "app", hasServiceWorker: true }).action, "register")
})

test("how the app can be installed is told apart honestly", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"
  const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36"
  assert.equal(installState({ navigator: { userAgent: ANDROID }, hasPrompt: true }), "prompt")
  assert.equal(installState({ navigator: { userAgent: ANDROID } }), "manual")
  assert.equal(installState({ navigator: { userAgent: IPHONE } }), "ios")
  assert.equal(installState({ navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 } }), "ios")
  assert.equal(installState({ navigator: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 } }), "manual")
  assert.equal(installState({ navigator: { userAgent: IPHONE, standalone: true } }), "installed")
  assert.equal(installState({ navigator: { userAgent: ANDROID }, standalone: true, hasPrompt: true }), "installed")
  assert.equal(installState(), "manual")
})

test("the manifest: a name, a start page inside its scope, and icons that exist, one maskable", () => {
  const manifest = JSON.parse(readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8"))
  assert.equal(manifest.name, "QRCard")
  assert.equal(manifest.display, "standalone")
  assert.equal(manifest.scope, "/")
  assert.ok(manifest.start_url.startsWith("/") && !manifest.start_url.startsWith("//"))
  assert.ok(!/admin/i.test(JSON.stringify(manifest)), "nothing of the admin panel")
  const sizes = manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)
  for (const wanted of ["192x192 any", "512x512 any", "192x192 maskable", "512x512 maskable"]) assert.ok(sizes.includes(wanted), wanted)
  for (const icon of manifest.icons) {
    const file = new URL(`../../public${icon.src}`, import.meta.url)
    assert.ok(existsSync(file), icon.src)
    // A real PNG of the size it claims (width and height are at bytes 16..23 of the header).
    const bytes = readFileSync(file)
    assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG")
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, icon.sizes)
  }
})
