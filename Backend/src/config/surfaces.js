/*
 * The three addresses the product answers on ("surfaces"), and which of them a link belongs to.
 *
 *   site    the landing page, legal pages and every public profile   SITE_URL   (CLIENT_BASE_URL
 *           is the older name for the same thing and still works; SITE_URL wins when both are set)
 *   app     sign-in, sign-up and the signed-in user area             APP_URL
 *   admin   the admin panel                                          ADMIN_URL
 *
 * Single-address mode: APP_URL and ADMIN_URL unset, or all three the same. Everything lives on
 * one origin and every link is built on it, exactly as before the split existed.
 * Split mode: the three are different origins. Links are built on the surface they belong to,
 * /api/admin only answers the admin origin, and a session is tied to the surface it was
 * signed in on (config/origins.js, middleware/auth.js).
 *
 * Everything here is a pure function of the environment (passed in, so it can be tested).
 * checkSurfaces() is the startup check; assertSurfaces() is what app.js calls: in production a
 * half-configured split stops the server, anywhere else it prints a warning.
 */

const SURFACES = Object.freeze(['site', 'app', 'admin'])
const VARIABLES = Object.freeze({ site: 'SITE_URL', app: 'APP_URL', admin: 'ADMIN_URL' })

const text = (value) => (typeof value === 'string' ? value.trim() : '')

/** "https://qrcard.dev/" → "https://qrcard.dev"; anything that is not an http(s) address → "". */
function cleanOrigin(value) {
  const raw = text(value)
  if (!raw) return ''
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.origin
  } catch {
    return ''
  }
}

/**
 * The three base addresses and whether they differ.
 *   { split, urls: { site, app, admin } }
 * A surface with no address of its own uses the site's, so a half-filled configuration behaves
 * as one address (and checkSurfaces() reports it).
 */
function readSurfaces(env = process.env) {
  const site = cleanOrigin(env.SITE_URL) || cleanOrigin(env.CLIENT_BASE_URL)
  const app = cleanOrigin(env.APP_URL) || site
  const admin = cleanOrigin(env.ADMIN_URL) || site
  // Split only when all three really are different origins; anything else is one address
  // for the purposes of the rules that depend on it (the startup check reports the mistake).
  const split = Boolean(site) && new Set([site, app, admin]).size === 3
  return { split, urls: split ? { site, app, admin } : { site, app: site, admin: site } }
}

const isSplit = (env = process.env) => readSurfaces(env).split

/** The base address of one surface ("" when nothing is configured). */
function surfaceUrl(surface, env = process.env) {
  if (!SURFACES.includes(surface)) throw new Error(`Unknown surface: ${surface}`)
  return readSurfaces(env).urls[surface]
}

/** A full address on a surface. `path` must be an in-site path ("/orders"); anything else is "/". */
function urlFor(surface, path = '/', env = process.env) {
  const base = surfaceUrl(surface, env)
  const safe = typeof path === 'string' && /^\/(?!\/)/.test(path) && !path.includes('\\') ? path : '/'
  return `${base}${safe}`
}

/**
 * Which surface an Origin header value is, in split mode: "site" | "app" | "admin", or null
 * for any other origin (and always null in single-address mode, where there is one surface).
 * Matched whole against the configured origins; nothing is guessed from the name.
 */
function surfaceOfOrigin(origin, env = process.env) {
  const { split, urls } = readSurfaces(env)
  if (!split || typeof origin !== 'string' || !origin) return null
  return SURFACES.find((surface) => urls[surface] === origin) || null
}

/* ── Sessions and surfaces (split mode only) ─────────────────────────────────────────────── */

/**
 * The surface a sign-in is for, from the Origin of the sign-in request:
 *   "admin"  the admin address
 *   "app"    any other browser origin the API accepts (the app, and anything else: least access)
 *   null     single-address mode, or a request with no Origin (not a browser on another site)
 */
function signInSurface(origin, env = process.env) {
  const { split } = readSurfaces(env)
  if (!split || typeof origin !== 'string' || !origin) return null
  return surfaceOfOrigin(origin, env) === 'admin' ? 'admin' : 'app'
}

const ADMIN_API = '/api/admin'
// What the admin panel itself needs outside /api/admin: the session routes, and the admin's own
// name and contact details on its Settings page.
const ADMIN_SURFACE_EXTRAS = [
  { prefix: '/api/auth' },
  { exact: '/api/profile', methods: ['GET', 'PUT'] },
]
const inArea = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`)

/**
 * Whether a session signed in on `tokenSurface` may call `method path`.
 *   - single-address mode, or a token bound to no surface: yes (nothing changes)
 *   - an "app" session: everything except /api/admin
 *   - an "admin" session: /api/admin, /api/auth, and reading or saving its own /api/profile
 * `path` is the request path without the query string; matched without regard to case, as
 * Express matches routes.
 */
function sessionAcceptedOn(tokenSurface, method, path, env = process.env) {
  if (!tokenSurface || !readSurfaces(env).split) return true
  const where = String(path || '').toLowerCase().replace(/\/+$/, '') || '/'
  const admin = inArea(where, ADMIN_API)
  if (tokenSurface === 'app') return !admin
  if (tokenSurface === 'admin') {
    if (admin) return true
    return ADMIN_SURFACE_EXTRAS.some((rule) =>
      rule.prefix ? inArea(where, rule.prefix) : where === rule.exact && rule.methods.includes(String(method || '').toUpperCase()),
    )
  }
  return false
}

/**
 * The startup check. Returns { ok, split, problems, warnings }; problems are plain sentences.
 *   - a value that is not an http(s) address, or that carries a path, query or fragment
 *   - split mode half configured (ADMIN_URL without APP_URL, or either without a site address)
 *   - two surfaces on one origin while the third differs
 *   - in production, an address that is not https
 */
function checkSurfaces(env = process.env) {
  const problems = []
  const warnings = []
  const production = env.NODE_ENV === 'production'
  const given = { SITE_URL: text(env.SITE_URL), CLIENT_BASE_URL: text(env.CLIENT_BASE_URL), APP_URL: text(env.APP_URL), ADMIN_URL: text(env.ADMIN_URL) }

  for (const [name, value] of Object.entries(given)) {
    if (!value) continue
    let url = null
    try { url = new URL(value) } catch { /* reported below */ }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
      problems.push(`${name} is not a web address (expected something like https://example.com)`)
      continue
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      problems.push(`${name} must be an address with nothing after the host (no path, query or #): ${url.origin}`)
    }
    if (url.username || url.password) problems.push(`${name} must not contain a user name or password`)
    if (production && url.protocol !== 'https:') problems.push(`${name} must start with https:// in production`)
  }

  const site = cleanOrigin(given.SITE_URL) || cleanOrigin(given.CLIENT_BASE_URL)
  const app = cleanOrigin(given.APP_URL)
  const admin = cleanOrigin(given.ADMIN_URL)

  if (given.SITE_URL && given.CLIENT_BASE_URL && cleanOrigin(given.SITE_URL) !== cleanOrigin(given.CLIENT_BASE_URL)) {
    warnings.push('SITE_URL and CLIENT_BASE_URL are both set and differ: SITE_URL is used. Remove CLIENT_BASE_URL (it is the old name).')
  }
  if (!site && production) warnings.push('SITE_URL is not set: QR codes, emails and link previews cannot build a working address.')

  if (app || admin) {
    if (!site) problems.push('APP_URL / ADMIN_URL are set but SITE_URL is not: set all three, or none of APP_URL and ADMIN_URL')
    if (app && !admin) problems.push('APP_URL is set but ADMIN_URL is not: set all three addresses, or leave both unset for one address')
    if (admin && !app) problems.push('ADMIN_URL is set but APP_URL is not: set all three addresses, or leave both unset for one address')
    if (site && app && admin) {
      const distinct = new Set([site, app, admin]).size
      if (distinct === 2) {
        const pair = site === app ? 'SITE_URL and APP_URL' : site === admin ? 'SITE_URL and ADMIN_URL' : 'APP_URL and ADMIN_URL'
        problems.push(`${pair} are the same address while the third differs: use three different addresses, or the same one for all three`)
      }
    }
  }

  return { ok: problems.length === 0, split: readSurfaces(env).split, problems, warnings }
}

let reported = false

/** Called once when the app loads. Throws in production when the addresses are misconfigured. */
function assertSurfaces({ env = process.env, warn = console.warn } = {}) {
  const verdict = checkSurfaces(env)
  if (!verdict.ok && env.NODE_ENV === 'production') {
    const err = new Error(`Refusing to start: ${verdict.problems.join('; ')}. See DEPLOYMENT.md ("Stage 2").`)
    err.code = 'BAD_SURFACE_URLS'
    throw err
  }
  if (!reported && (verdict.problems.length || verdict.warnings.length)) {
    reported = true
    warn(['', '!! Site addresses (SITE_URL / APP_URL / ADMIN_URL):', ...[...verdict.problems, ...verdict.warnings].map((line) => `!!   - ${line}`), ''].join('\n'))
  }
  return verdict
}

module.exports = {
  SURFACES,
  VARIABLES,
  cleanOrigin,
  readSurfaces,
  isSplit,
  surfaceUrl,
  urlFor,
  surfaceOfOrigin,
  signInSurface,
  sessionAcceptedOn,
  checkSurfaces,
  assertSurfaces,
}
