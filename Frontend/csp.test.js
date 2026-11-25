// Run with: node --test csp.test.js
import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { contentSecurityPolicy, cspDirectives, cspText, inlineScriptHashes, originOf, withCspMeta } from "./csp.js"

const index = readFileSync(new URL("./index.html", import.meta.url), "utf8")
// What a build turns the entry into: the module script becomes a hashed file, a stylesheet is added.
const built = index
  .replace('<script type="module" src="/src/main.jsx"></script>', "")
  .replace("</head>", '  <script type="module" crossorigin src="/assets/index-abc123.js"></script>\n    <link rel="stylesheet" crossorigin href="/assets/index-def456.css">\n  </head>')

const directive = (text, name) => text.split("; ").find((part) => part.startsWith(`${name} `))?.split(" ").slice(1) || null

test("scripts: own files, the hashed theme script, Google sign-in and reCAPTCHA, and nothing inline or eval'd", () => {
  const html = withCspMeta(built, { apiOrigin: "https://api.example.np" })
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1].replace(/&quot;/g, '"')
  const scripts = directive(policy, "script-src")
  assert.ok(scripts.includes("'self'"))
  assert.ok(!scripts.includes("'unsafe-inline'"))
  assert.ok(!scripts.includes("'unsafe-eval'"))
  assert.ok(!scripts.some((source) => ["*", "https:", "http:", "data:", "blob:"].includes(source)))
  assert.ok(scripts.includes("https://accounts.google.com/gsi/client"))
  assert.ok(scripts.includes("https://www.google.com/recaptcha/"))
  assert.ok(scripts.includes("https://www.gstatic.com/recaptcha/"))

  // The one inline script index.html has (the theme before first paint) is allowed by its hash.
  const inline = /<script>([\s\S]*?)<\/script>/.exec(built)[1]
  const hash = `'sha256-${createHash("sha256").update(inline, "utf8").digest("base64")}'`
  assert.deepEqual(inlineScriptHashes(built), [hash])
  assert.ok(scripts.includes(hash))
  // Change one character of that script and the hash no longer covers it.
  assert.notDeepEqual(inlineScriptHashes(built.replace('"theme"', '"themes"')), [hash])
})

test("the rest of the policy", () => {
  const policy = cspText({ apiOrigin: "http://localhost:5001" })
  assert.deepEqual(directive(policy, "default-src"), ["'self'"])
  assert.deepEqual(directive(policy, "object-src"), ["'none'"])
  assert.deepEqual(directive(policy, "base-uri"), ["'self'"])
  assert.deepEqual(directive(policy, "frame-src"), ["https://accounts.google.com/gsi/", "https://www.google.com/recaptcha/", "https://recaptcha.google.com/recaptcha/"])
  assert.ok(directive(policy, "form-action").includes("https://*.esewa.com.np"))
  assert.ok(directive(policy, "img-src").includes("data:") && directive(policy, "img-src").includes("blob:"))
  // An API on another origin (here a local one over http) is named in full.
  assert.ok(directive(policy, "connect-src").includes("http://localhost:5001"))
  assert.ok(directive(policy, "img-src").includes("http://localhost:5001"))
  // No directive is a bare wildcard, and none is repeated.
  const names = cspDirectives().map(([name]) => name)
  assert.equal(new Set(names).size, names.length)
  for (const [name, sources] of cspDirectives()) assert.ok(!sources.includes("*"), name)
})

test("the meta tag goes right after the charset, before any script, exactly once", () => {
  const html = withCspMeta(built)
  assert.equal(html.match(/Content-Security-Policy/g).length, 1)
  assert.ok(html.indexOf("Content-Security-Policy") > html.indexOf('<meta charset="UTF-8" />'))
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<script"))
  assert.ok(html.indexOf("Content-Security-Policy") < html.indexOf("<link"))
  // Everything else of the page is untouched.
  assert.equal(html.replace(/\n {4}<meta http-equiv="Content-Security-Policy"[^>]*>/, ""), built)
})

test("the API origin is read from an absolute address only", () => {
  assert.equal(originOf("https://api.qrcard.dev/api"), "https://api.qrcard.dev")
  assert.equal(originOf("http://localhost:5001/api"), "http://localhost:5001")
  for (const relative of ["/api", "", undefined, "api", "javascript:alert(1)"]) assert.equal(originOf(relative), "")
})

test("the plugin runs on builds only and can be switched off", () => {
  const plugin = contentSecurityPolicy({ VITE_API_URL: "/api" })
  assert.equal(plugin.apply, "build")
  assert.equal(plugin.transformIndexHtml.order, "post")
  assert.match(plugin.transformIndexHtml.handler(built), /Content-Security-Policy/)
  assert.equal(contentSecurityPolicy({ VITE_CSP: "off" }).transformIndexHtml.handler(built), built)
  assert.equal(contentSecurityPolicy({ VITE_CSP: "OFF" }).transformIndexHtml.handler(built), built)
})
