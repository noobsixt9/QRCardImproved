/*
 * robots.txt and crawl hygiene.
 *
 * Three flavours of robots.txt:
 *   site     the address with the landing page, the blog and public profiles: crawl the
 *            public pages, stay out of the app's and the admin panel's pages (which share
 *            this address in single-address mode), /api, the owner's /preview, and pages that
 *            are opened with a one-time link or code. Points at the sitemap.
 *   private  the app address and the admin address (three-address mode), and the API's own
 *            host: nothing here is for a search engine. "Disallow: /".
 *
 * Where it is served (DEPLOYMENT.md, "robots.txt"):
 *   GET /robots.txt             on this server, chosen by the Host that was asked for. This is
 *                               what answers in single-server mode (FRONTEND_DIST), behind a
 *                               reverse proxy that forwards the three addresses here, and on
 *                               the API's own host.
 *   GET /api/site/robots.txt    ?surface=site|app|admin, for a static host to forward
 *                               /robots.txt to, next to its /sitemap.xml rule.
 *   Frontend/public/robots.txt  the site flavour without a Sitemap line, served by a static
 *                               host that has no such rule yet. robots.test.js holds it equal
 *                               to what this file produces.
 *
 * The page lists below mirror Frontend/src/config/surface-routes.js. robots.frontend.test.js
 * reads the app's real route table and fails when a signed-in or admin page is crawlable, or
 * a public page is not.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const { readSurfaces } = require('../../config/surfaces')

const SURFACES = ['site', 'app', 'admin']

// Sign-in pages and the signed-in user area (the app surface).
const APP_PATHS = [
  '/login', '/register', '/verify-otp', '/check-email', '/confirm-account',
  '/dashboard', '/digital-profile', '/qr-codes', '/ai-bio', '/card-design', '/orders', '/printing-order',
  '/settings', '/analytics', '/contacts', '/requests', '/links', '/appearance', '/cards', '/share-tools',
  '/team', '/event-mode', '/plans', '/welcome', '/local-google',
]
// One-time links, codes and payment returns: nothing a search engine should ever hold.
const TOKEN_PATHS = ['/team-invite/', '/payment/', '/save-card/', '/queue-display/', '/verify-human', '/confirm-']
// "/admin" also covers every /admin-… page of a shared address.
const ADMIN_PATHS = ['/admin']

const PRIVATE_ROBOTS = ['User-agent: *', 'Disallow: /', ''].join('\n')

/** The site flavour. `sitemapUrl` must be a full https address; without one the line is left out. */
function siteRobots({ sitemapUrl = '' } = {}) {
  const disallow = [
    '/api/',
    '/preview',
    ...ADMIN_PATHS,
    ...TOKEN_PATHS,
    // Rules are prefixes. No public page starts with one of these ("/contact" is not under
    // "/contacts"); robots.frontend.test.js checks that against the app's real routes.
    ...APP_PATHS,
  ]
  const lines = [
    '# QRCard: public pages may be crawled; the app, the admin panel, the API and one-time links may not.',
    'User-agent: *',
    'Allow: /',
    ...[...new Set(disallow)].map((path) => `Disallow: ${path}`),
  ]
  if (/^https?:\/\/[^\s]+$/i.test(sitemapUrl)) lines.push('', `Sitemap: ${sitemapUrl}`)
  return `${lines.join('\n')}\n`
}

/** robots.txt for a surface: "site" gets the site flavour, anything else the private one. */
function buildRobots(surface, { siteOrigin = '' } = {}) {
  if (surface !== 'site') return PRIVATE_ROBOTS
  return siteRobots({ sitemapUrl: siteOrigin ? `${String(siteOrigin).replace(/\/+$/, '')}/sitemap.xml` : '' })
}

const hostOf = (address) => {
  try { return new URL(address).hostname.toLowerCase() } catch { return '' }
}

/**
 * Which flavour a Host gets: "site" only for the site's own host name (in three-address mode
 * the app's and the admin's are recognised and private); every other host, the API's own
 * included, is private. With no site address configured, every host is treated as the site.
 */
function surfaceForHost(hostname, env = process.env) {
  const host = String(hostname || '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
  const { split, urls } = readSurfaces(env)
  // No site address configured at all (SITE_URL / CLIENT_BASE_URL unset): the server cannot
  // tell its hosts apart, so it does not shut search engines out of the whole site by mistake.
  if (!urls.site) return 'site'
  if (!host) return 'private'
  if (split) return SURFACES.find((surface) => hostOf(urls[surface]) === host) || 'private'
  return hostOf(urls.site) === host ? 'site' : 'private'
}

/**
 * Whether a crawler that follows the standard (longest matching rule wins, Allow wins a tie,
 * "*" and "$" understood) may fetch `path` under `robotsText`. For the tests.
 */
function allows(robotsText, path) {
  let best = { length: -1, allow: true }
  for (const raw of String(robotsText).split('\n')) {
    const match = /^(allow|disallow):\s*(\S*)/i.exec(raw.trim())
    if (!match || !match[2]) continue
    const pattern = match[2]
    const anchored = pattern.endsWith('$')
    const source = (anchored ? pattern.slice(0, -1) : pattern).split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    if (!new RegExp(`^${source}${anchored ? '$' : ''}`).test(path)) continue
    const allow = match[1].toLowerCase() === 'allow'
    if (pattern.length > best.length || (pattern.length === best.length && allow)) best = { length: pattern.length, allow }
  }
  return best.allow
}

const robotsLimiter = rateLimit({ windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false, message: 'Too many requests' })

function send(res, text) {
  res.status(200).set({
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  }).send(text)
}

/** GET /robots.txt on this server: the flavour of the Host that was asked for. */
function robotsByHost(req, res) {
  const surface = surfaceForHost(req.hostname)
  send(res, buildRobots(surface, { siteOrigin: readSurfaces().urls.site }))
}

/** GET /api/site/robots.txt?surface=site|app|admin: for a static host's forwarding rule. */
function robotsBySurface(req, res) {
  const given = req.query.surface
  const asked = given === undefined ? 'site' : typeof given === 'string' ? given.toLowerCase() : 'private'
  // Anything that is not one of the three names gets the private flavour: never more than asked.
  const surface = asked === 'site' ? 'site' : 'private'
  send(res, buildRobots(surface, { siteOrigin: readSurfaces().urls.site }))
}

const router = express.Router()
router.get('/robots.txt', robotsLimiter, robotsBySurface)

/**
 * Single-server mode (FRONTEND_DIST): whether the page at this address must carry
 * `X-Robots-Tag: noindex`. True for every page on the app's and the admin's own address, and
 * on the site's for exactly the pages robots.txt closes (the app, the admin panel, sign-in,
 * one-time links, the owner's preview).
 */
const SITE_RULES = siteRobots()
function pageIsPrivate(req) {
  if (surfaceForHost(req.hostname) !== 'site') return true
  return !allows(SITE_RULES, req.path) || /[?&]preview=/.test(String(req.originalUrl || '').split('#')[0])
}

/**
 * Keeps API answers out of search results: `X-Robots-Tag: noindex` on everything under /api
 * except what a crawler is meant to read (the sitemap, robots.txt itself and the link-preview
 * pages, which stand in for public pages).
 */
const CRAWLABLE_API = /^\/(?:site\/(?:sitemap\.xml|robots\.txt)|preview(?:\/|$))/i
function noindexApi(req, res, next) {
  if (!CRAWLABLE_API.test(req.path)) res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  next()
}

module.exports = { router, pageIsPrivate, robotsByHost, robotsLimiter, noindexApi, buildRobots, siteRobots, surfaceForHost, allows, PRIVATE_ROBOTS, APP_PATHS, TOKEN_PATHS, ADMIN_PATHS }
