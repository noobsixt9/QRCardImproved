/*
 * The browser origins this API trusts. Used for CORS (app.js), for the rule that the admin API
 * only answers the admin address (split mode), and to decide which address a link or a payment
 * return goes to.
 *
 * Allowed origins:
 *   - the configured addresses: SITE_URL (or the older CLIENT_BASE_URL), APP_URL, ADMIN_URL
 *   - CORS_ALLOWED_ORIGINS, a comma-separated list (e.g. https://www.qrcard.dev)
 *   - outside production only: http://localhost:<port>, http://<name>.localhost:<port>,
 *     http://127.0.0.1:<port>, and https addresses on the ngrok tunnel hosts
 * Nothing is hard-coded: a production address is allowed because the environment names it.
 * An origin is only ever matched whole: there is no wildcard and no "ends with" for them.
 */
const { readSurfaces, surfaceOfOrigin, isSplit, SURFACES } = require('./surfaces')

// The tunnel hosts the Vite dev server accepts (Frontend/vite.config.js). The address
// changes on every run, so outside production any https address on them is trusted.
const DEV_TUNNEL_HOSTS = ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app']

// http://localhost:<port>, http://app.localhost:<port> (any name under .localhost: browsers
// resolve them all to this machine) and http://127.0.0.1:<port>, nothing longer
// ("localhost.evil.com" and "localhost:1@evil.com" are other hosts).
const LOCAL_ORIGIN = /^http:\/\/(?:(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*localhost|127\.0\.0\.1)(?::\d{1,5})?$/

/**
 * A site running on the developer's own machine. Always trusted outside production. In
 * production only when CORS_ALLOW_LOCALHOST=true, for the time a developer points a local
 * copy of the site at the live API; leave it unset otherwise.
 */
function isLocalDev(origin) {
  if (!LOCAL_ORIGIN.test(origin)) return false
  return process.env.NODE_ENV !== 'production' || process.env.CORS_ALLOW_LOCALHOST === 'true'
}

function configuredOrigins() {
  const extra = String(process.env.CORS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  const { urls } = readSurfaces()
  return new Set([urls.site, urls.app, urls.admin, ...extra].filter(Boolean))
}

function isDevTunnel(origin) {
  if (process.env.NODE_ENV === 'production') return false
  try {
    const url = new URL(origin)
    return url.protocol === 'https:' && DEV_TUNNEL_HOSTS.some((host) => url.hostname.endsWith(host))
  } catch {
    return false
  }
}

/** True for an Origin header value the API accepts requests from. */
function isAllowedOrigin(origin) {
  if (!origin || typeof origin !== 'string') return false
  // The literal origin "null" (sandboxed frames, local files) is a string like any other
  // here and matches nothing.
  return configuredOrigins().has(origin) || isLocalDev(origin) || isDevTunnel(origin)
}

/**
 * The base address of one surface ("site" | "app" | "admin") for a link that brings the
 * caller back, e.g. where a payment provider returns the customer to.
 *
 * Single-address mode: the request's Origin when it is one we trust (so a tunnel, a www
 * address or a dev port keeps working), otherwise the configured address. As before the split.
 * Split mode: the request's Origin only when it IS that surface's address, otherwise that
 * surface's configured address. Never built from anything else the client sends.
 */
function surfaceBaseUrl(surface, req) {
  if (!SURFACES.includes(surface)) throw new Error(`Unknown surface: ${surface}`)
  const origin = req?.headers?.origin
  if (isAllowedOrigin(origin)) {
    try {
      // Normalised, so nothing but scheme, host and port can come through.
      const clean = new URL(origin).origin
      if (!isSplit() || surfaceOfOrigin(clean) === surface) return clean
    } catch { /* falls through to the configured address */ }
  }
  return readSurfaces().urls[surface]
}

/** The public site's address for this caller. Kept for older callers: surfaceBaseUrl('site', req). */
const clientBaseUrl = (req) => surfaceBaseUrl('site', req)

/**
 * Split mode only: /api/admin answers a browser only when it is on the admin address.
 * A request with no Origin header (the server's own tools, curl, tests, a same-origin GET) is
 * not a page on another site and is left to the sign-in and role checks, like everything else.
 */
function adminOriginOnly(req, res, next) {
  const origin = req.headers.origin
  if (!origin || !isSplit()) return next()
  if (surfaceOfOrigin(origin) === 'admin') return next()
  return res.status(403).json({ success: false, message: 'The admin panel is only available on its own address.', code: 'ADMIN_ORIGIN_REQUIRED' })
}

module.exports = { isAllowedOrigin, clientBaseUrl, surfaceBaseUrl, adminOriginOnly }
