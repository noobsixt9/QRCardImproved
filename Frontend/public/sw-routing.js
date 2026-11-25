/*
 * QRCard service worker: the routing decisions, and nothing else.
 *
 * This file is a plain script on purpose. The worker loads it with importScripts() and the
 * tests run the very same file (src/lib/sw-routing.test.js), so what is tested is what runs.
 * It touches no cache and no network: decide() takes a description of a request and says
 * what the worker may do with it.
 *
 * THE RULES, in order. The first that matches wins.
 *   1. Anything that is not a GET                          → passthrough
 *   2. Another origin (the API on its own host, storage)   → passthrough
 *   3. A request that carries an Authorization header      → passthrough
 *   4. /api and everything under it                        → passthrough
 *   5. The worker is on the admin or the site address      → passthrough (it should not be
 *                                                            there at all: sw.js unregisters)
 *   6. The saved offline card                              → snapshot (Cache Storage only,
 *                                                            never the network)
 *   7. A file of the offline page (the precache list)      → precached (cache, then network)
 *   8. A page load (navigation):
 *        an admin page, a page that carries a token or
 *        confirms something, a public page, or any path
 *        not on the list of signed-in app pages            → passthrough
 *        a signed-in app page                              → page: the network, always; only
 *                                                            when the network fails, the
 *                                                            offline page
 *   9. Everything else (scripts, styles, images, fonts)    → passthrough
 *
 * "passthrough" means the worker does not call respondWith(): the browser handles the
 * request exactly as if there were no worker. Nothing the network returns is ever stored by
 * the worker except the precache list, so there is no cached HTML to go stale after a
 * deployment and no cached API answer at all.
 */
(function (root) {
  'use strict'

  // Bump when the offline page's files change: old shell caches are deleted on activate.
  var VERSION = 'v1'
  var SHELL_CACHE = 'qrcard-shell-' + VERSION
  // Written and cleared by the page (src/lib/offline-card.js), never by the worker.
  var SNAPSHOT_CACHE = 'qrcard-offline-card'
  var SNAPSHOT_URL = '/__offline-card/snapshot.json'
  var OFFLINE_PAGE = '/offline-card.html'
  var PRECACHE = [OFFLINE_PAGE, '/offline-card.js', '/offline-card.css', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/favicon.svg']

  // The signed-in pages of the app (src/config/surface-routes.js APP_PATHS, without the
  // sign-in, sign-up, confirmation and payment pages). Only these fall back to the offline page.
  var APP_PAGES = ['/dashboard', '/digital-profile', '/qr-codes', '/card-design', '/orders', '/printing-order', '/settings', '/analytics',
    '/contacts', '/requests', '/links', '/appearance', '/cards', '/share-tools', '/team', '/event-mode', '/plans']
  // Never handled, whatever else is true: pages that carry a token, a code or a payment
  // result, and the sign-in pages.
  var SENSITIVE = ['/login', '/register', '/verify-otp', '/check-email', '/confirm-account', '/welcome', '/preview', '/verify-human']
  var SENSITIVE_PREFIXES = ['/team-invite/', '/payment/', '/save-card/', '/queue-display/', '/verify-id']
  var SURFACES = ['app', 'all', 'admin', 'site']

  function trimmed(pathname) {
    var path = String(pathname || '/')
    return path.length > 1 ? path.replace(/\/+$/, '') || '/' : path
  }

  /** True for the admin panel's pages on a shared address: /admin, /admin/…, /admin-orders, … */
  function isAdminPath(pathname) {
    var path = trimmed(pathname).toLowerCase()
    return path === '/admin' || path.indexOf('/admin/') === 0 || path.indexOf('/admin-') === 0
  }

  function isSensitivePath(pathname) {
    var path = trimmed(pathname).toLowerCase()
    if (SENSITIVE.indexOf(path) !== -1) return true
    for (var i = 0; i < SENSITIVE_PREFIXES.length; i += 1) if ((path + '/').indexOf(SENSITIVE_PREFIXES[i].replace(/\/?$/, '/')) === 0) return true
    return false
  }

  function isApiPath(pathname) {
    var path = String(pathname || '').toLowerCase()
    return path === '/api' || path.indexOf('/api/') === 0
  }

  /** The surface the worker was registered for ("/sw.js?surface=app"). Unknown or absent: "all". */
  function surfaceOf(workerUrl) {
    try {
      var value = new URL(workerUrl).searchParams.get('surface')
      return SURFACES.indexOf(value) !== -1 ? value : 'all'
    } catch {
      return 'all'
    }
  }

  /**
   * What the worker may do with a request.
   *   request   { method, url, mode, hasAuthorization }
   *   context   { origin, surface }   the worker's own origin and surface
   * Returns { action, reason } with action one of
   *   'passthrough' | 'snapshot' | 'precached' | 'page'
   */
  function decide(request, context) {
    var pass = function (reason) { return { action: 'passthrough', reason: reason } }
    if (!request || String(request.method || '').toUpperCase() !== 'GET') return pass('not-get')
    var url
    try {
      url = new URL(request.url)
    } catch {
      return pass('bad-url')
    }
    if (!context || url.origin !== context.origin) return pass('cross-origin')
    if (request.hasAuthorization) return pass('authorization')
    if (isApiPath(url.pathname)) return pass('api')
    if (context.surface !== 'app' && context.surface !== 'all') return pass('surface')

    if (url.pathname === SNAPSHOT_URL) return { action: 'snapshot', reason: 'offline-card' }
    if (PRECACHE.indexOf(url.pathname) !== -1) return { action: 'precached', reason: 'offline-page' }

    if (request.mode === 'navigate') {
      if (isAdminPath(url.pathname)) return pass('admin')
      if (isSensitivePath(url.pathname)) return pass('sensitive')
      var path = trimmed(url.pathname).toLowerCase()
      // The app's own address opens at "/"; on a shared address "/" is the landing page.
      if (APP_PAGES.indexOf(path) !== -1 || (path === '/' && context.surface === 'app')) return { action: 'page', reason: 'app-page' }
      return pass('other-page')
    }
    return pass('asset')
  }

  /** The caches to delete on activate: ours, of another version. The saved card is kept. */
  function staleCaches(names) {
    return (names || []).filter(function (name) {
      return typeof name === 'string' && name.indexOf('qrcard-shell-') === 0 && name !== SHELL_CACHE
    })
  }

  /** Every cache this product makes: what signing out and the kill switch delete. */
  function ownCaches(names) {
    return (names || []).filter(function (name) { return typeof name === 'string' && name.indexOf('qrcard-') === 0 })
  }

  root.QRCardSW = {
    VERSION: VERSION,
    SHELL_CACHE: SHELL_CACHE,
    SNAPSHOT_CACHE: SNAPSHOT_CACHE,
    SNAPSHOT_URL: SNAPSHOT_URL,
    OFFLINE_PAGE: OFFLINE_PAGE,
    PRECACHE: PRECACHE,
    APP_PAGES: APP_PAGES,
    SENSITIVE: SENSITIVE,
    SENSITIVE_PREFIXES: SENSITIVE_PREFIXES,
    isAdminPath: isAdminPath,
    isSensitivePath: isSensitivePath,
    isApiPath: isApiPath,
    surfaceOf: surfaceOf,
    decide: decide,
    staleCaches: staleCaches,
    ownCaches: ownCaches,
  }
})(typeof self !== 'undefined' ? self : globalThis)
