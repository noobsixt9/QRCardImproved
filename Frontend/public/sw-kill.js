/*
 * The kill switch. Publish this file's content AS /sw.js to remove the QRCard service
 * worker from every browser that has it: on its next check (every page load asks for
 * /sw.js afresh) the browser installs this worker, which deletes every QRCard cache,
 * unregisters itself and reloads the open pages. Nothing is intercepted meanwhile.
 * See DEPLOYMENT.md, "Installable app and offline card".
 */
self.addEventListener('install', function () { self.skipWaiting() })
self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (names) { return Promise.all(names.filter(function (name) { return name.indexOf('qrcard-') === 0 }).map(function (name) { return caches.delete(name) })) })
      .then(function () { return self.registration.unregister() })
      .then(function () { return self.clients.matchAll({ type: 'window' }) })
      .then(function (clients) { clients.forEach(function (client) { client.navigate(client.url) }) })
  )
})
