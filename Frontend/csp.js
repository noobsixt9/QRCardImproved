/*
 * The Content-Security-Policy of the built site, added to index.html as a <meta> tag by the
 * Vite plugin at the bottom (production builds only; the dev server needs inline scripts and
 * eval for hot reload, so it gets none).
 *
 * Why: the sign-in token is kept in localStorage, where any script running on the page can
 * read it. The policy's job is to stop a script that is not ours from running at all:
 * scripts load only from this site's own files and the two Google services the sign-in pages
 * use, and inline scripts and eval() are refused.
 *
 * Three addresses (split mode, src/config/surfaces.js): the same policy serves the site, the
 * app and the admin panel. Moving between them is ordinary navigation (links and redirects),
 * which no directive here restricts; nothing fetches from, posts a form to, or frames another
 * of the three, so their origins do not need listing. The API is the one cross-origin call and
 * is covered by connect-src (its origin from VITE_API_URL, and https: in general).
 * `frame-ancestors` (who may put this site in a frame) is ignored in a <meta> policy: set it
 * as a response header on the host, above all for the admin address (DEPLOYMENT.md).
 *
 * To switch it off for one build (if a page breaks):   VITE_CSP=off npm run build
 * A <meta> policy cannot be "report-only"; to trial a change without enforcing it, set
 * VITE_CSP=off and send the same text as a `Content-Security-Policy-Report-Only` header from
 * the host instead (`cspText()` below prints it).
 */
import { createHash } from "node:crypto"

const GOOGLE_SIGN_IN = "https://accounts.google.com/gsi/"
const RECAPTCHA = ["https://www.google.com/recaptcha/", "https://www.gstatic.com/recaptcha/"]
// eSewa takes payment by a form posted from the page to its own site.
const ESEWA = ["https://esewa.com.np", "https://*.esewa.com.np"]

/** The origin of an absolute API address ("https://api.example.com/api" → "https://api.example.com"); "" for a relative one. */
export function originOf(address) {
  try {
    return /^https?:\/\//i.test(String(address || "")) ? new URL(address).origin : ""
  } catch {
    return ""
  }
}

/** sha256 sources for every inline <script> in `html` (the theme script that runs before React). */
export function inlineScriptHashes(html) {
  const hashes = []
  const pattern = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi
  let match
  while ((match = pattern.exec(html))) {
    if (match[1].trim()) hashes.push(`'sha256-${createHash("sha256").update(match[1], "utf8").digest("base64")}'`)
  }
  return hashes
}

/**
 * The directives, in order. `apiOrigin` is the API's origin when it is on another host;
 * `scriptHashes` are the inline scripts index.html itself contains.
 */
export function cspDirectives({ apiOrigin = "", scriptHashes = [] } = {}) {
  const api = apiOrigin ? [apiOrigin] : []
  return [
    // Anything not named below: this site's own files only.
    ["default-src", ["'self'"]],
    // Scripts: our own bundle, the inline theme script (by hash), Google sign-in and reCAPTCHA.
    // No 'unsafe-inline' and no 'unsafe-eval': an injected <script> or onclick= does not run.
    ["script-src", ["'self'", ...scriptHashes, `${GOOGLE_SIGN_IN}client`, ...RECAPTCHA]],
    // Styles: our stylesheet; inline styles, which the UI library, charts, toasts and the
    // email-signature preview all use; Google's sign-in button stylesheet.
    ["style-src", ["'self'", "'unsafe-inline'", `${GOOGLE_SIGN_IN}style`]],
    // Images: uploads from the API or the file storage host, Google profile photos, generated
    // QR codes (data:) and local previews (blob:). Any https image, never plain http.
    ["img-src", ["'self'", "data:", "blob:", "https:", ...api]],
    // Fonts are bundled with the site; the card designer also embeds them as data.
    ["font-src", ["'self'", "data:"]],
    // Requests: the API, and https in general (files in storage, the two Google services).
    // This policy is about which scripts run, not about where a running script may send data.
    ["connect-src", ["'self'", "https:", "data:", "blob:", ...api]],
    // Frames: only the Google sign-in button and the reCAPTCHA checkbox.
    ["frame-src", [GOOGLE_SIGN_IN, RECAPTCHA[0], "https://recaptcha.google.com/recaptcha/"]],
    ["worker-src", ["'self'", "blob:"]],
    ["media-src", ["'self'", "blob:", "data:"]],
    ["manifest-src", ["'self'"]],
    // No plugins, no <base> pointing elsewhere, forms only to this site and to eSewa.
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'", ...ESEWA]],
  ]
}

export function cspText(options) {
  return cspDirectives(options).map(([name, sources]) => `${name} ${[...new Set(sources)].join(" ")}`).join("; ")
}

/** `html` with the policy as a <meta> right after the charset declaration. */
export function withCspMeta(html, { apiOrigin = "" } = {}) {
  const policy = cspText({ apiOrigin, scriptHashes: inlineScriptHashes(html) })
  const tag = `<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, "&quot;")}" />`
  if (/<meta\s+charset=[^>]*>/i.test(html)) return html.replace(/<meta\s+charset=[^>]*>/i, (charset) => `${charset}\n    ${tag}`)
  return html.replace(/<head[^>]*>/i, (head) => `${head}\n    ${tag}`)
}

/**
 * The Vite plugin. Build only. `env` is Vite's loaded environment: VITE_CSP=off skips it,
 * VITE_API_URL names the API (the same fallback as src/config/api.js when it is unset).
 */
export function contentSecurityPolicy(env = {}) {
  const off = String(env.VITE_CSP || "").toLowerCase() === "off"
  const apiOrigin = originOf(env.VITE_API_URL || "/api")
  return {
    name: "qrcard-content-security-policy",
    apply: "build",
    transformIndexHtml: {
      // After Vite has written its own tags, so the hashes are of the final inline scripts.
      order: "post",
      handler: (html) => (off ? html : withCspMeta(html, { apiOrigin })),
    },
  }
}
