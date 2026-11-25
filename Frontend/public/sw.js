/*
 * QRCard service worker. Hand-written, no library. Every decision about a request is made by
 * decide() in sw-routing.js (read the rules there); this file only carries them out.
 *
 * What it does: keeps the small offline page ready, and when a signed-in app page cannot be
 * loaded because there is no connection, shows that page instead, with the card the owner
 * chose to save for offline use (written by the app, never by this worker).
 *
 * What it never does: store an answer from /api, touch a request with an Authorization
 * header, store any page of the site, or run for the admin panel.
 *
 * Kill switch: build with VITE_PWA=off (the app then unregisters this worker and deletes
 * its caches), or publish sw-kill.js in place of this file (DEPLOYMENT.md).
 */
self.importScripts('/sw-routing.js')

var SW = self.QRCardSW
var CONTEXT = { origin: self.location.origin, surface: SW.surfaceOf(self.location.href) }
var OFF = CONTEXT.surface !== 'app' && CONTEXT.surface !== 'all'

function deleteOwnCaches() {
  return caches.keys().then(function (names) {
    return Promise.all(SW.ownCaches(names).map(function (name) { return caches.delete(name) }))
  })
}

function precache() {
  return caches.open(SW.SHELL_CACHE).then(function (cache) {
    // "reload": the files as the server has them now, never a copy from the browser's own cache.
    return Promise.all(SW.PRECACHE.map(function (path) {
      return fetch(new Request(path, { cache: 'reload', credentials: 'omit' })).then(function (response) {
        if (response && response.ok && response.type === 'basic') return cache.put(path, response)
        return null
      }).catch(function () { return null })
    }))
  })
}

self.addEventListener('install', function (event) {
  if (OFF) return
  event.waitUntil(precache().then(function () { return self.skipWaiting() }))
})

self.addEventListener('activate', function (event) {
  if (OFF) {
    // Registered where it must not run (the admin panel, the site address): remove everything and leave.
    event.waitUntil(deleteOwnCaches().then(function () { return self.registration.unregister() }))
    return
  }
  event.waitUntil(
    caches.keys()
      .then(function (names) { return Promise.all(SW.staleCaches(names).map(function (name) { return caches.delete(name) })) })
      .then(function () { return self.clients.claim() })
  )
})

self.addEventListener('message', function (event) {
  var type = event && event.data && event.data.type
  // From the app only: a page of this same origin.
  if (!event.source || (event.origin && event.origin !== self.location.origin)) return
  if (type === 'QRCARD_SW_KILL') event.waitUntil(deleteOwnCaches().then(function () { return self.registration.unregister() }))
  // After signing out: everything is gone; put the (impersonal) offline page back.
  if (type === 'QRCARD_SW_SIGNED_OUT') event.waitUntil(deleteOwnCaches().then(precache))
})

function offlinePage() {
  return caches.match(SW.OFFLINE_PAGE, { cacheName: SW.SHELL_CACHE }).then(function (cached) {
    return cached || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  })
}

self.addEventListener('fetch', function (event) {
  var request = event.request
  var verdict = SW.decide({ method: request.method, url: request.url, mode: request.mode, hasAuthorization: request.headers.has('Authorization') }, CONTEXT)
  if (verdict.action === 'passthrough') return

  if (verdict.action === 'snapshot') {
    event.respondWith(caches.match(SW.SNAPSHOT_URL, { cacheName: SW.SNAPSHOT_CACHE }).then(function (cached) {
      return cached || new Response('null', { status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
    }))
    return
  }

  if (verdict.action === 'precached') {
    event.respondWith(caches.match(new URL(request.url).pathname, { cacheName: SW.SHELL_CACHE }).then(function (cached) {
      return cached || fetch(request)
    }))
    return
  }

  // A signed-in app page: always the network, so a new deployment is picked up at once. Only
  // when there is no connection at all is the offline page shown. Nothing is stored here.
  event.respondWith(fetch(request).catch(offlinePage))
})
