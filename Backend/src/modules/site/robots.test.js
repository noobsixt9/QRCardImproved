/*
 * robots.txt and crawl hygiene, with no database: the two texts, which Host gets which in
 * single-address and three-address mode, the API's noindex header, and that the rules agree
 * with the app's real route table (Frontend/src/App.jsx and config/surface-routes.js).
 */
process.env.DISABLE_NOTIFICATION_JOB = '1'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const robots = require('./robots')

const FRONTEND = path.join(__dirname, '../../../../Frontend')
const SINGLE = { SITE_URL: 'https://qrcard.example' }
const SPLIT = { SITE_URL: 'https://qrcard.example', APP_URL: 'https://app.qrcard.example', ADMIN_URL: 'https://admin.qrcard.example' }

test('the site text: public pages crawlable, the app, admin, API and one-time links not; the private text refuses everything', () => {
  const text = robots.buildRobots('site', { siteOrigin: 'https://qrcard.example/' })
  assert.match(text, /^User-agent: \*$/m)
  assert.match(text, /^Sitemap: https:\/\/qrcard\.example\/sitemap\.xml$/m)
  for (const open of ['/', '/blog', '/blog/a-post', '/u/aarav', '/s/aarav', '/n/aarav', '/v/aarav', '/privacy', '/terms', '/contact', '/sitemap.xml', '/og.png', '/assets/index-abc.js']) {
    assert.equal(robots.allows(text, open), true, `${open} should be crawlable`)
  }
  for (const closed of [
    '/api/', '/api/profile/public/aarav', '/preview', '/preview?x=1', '/admin', '/admin-dashboard', '/admin-audit-log', '/admin-users?q=a',
    '/login', '/register', '/dashboard', '/orders', '/orders?order=1', '/settings', '/contacts', '/plans', '/team', '/cards/abc', '/welcome',
    '/verify-otp', '/check-email', '/confirm-account', '/confirm-account?t=abc', '/confirm-email', '/verify-human', '/team-invite/abcdef',
    '/payment/esewa/success/QRC-1', '/save-card/aarav', '/queue-display/123',
  ]) {
    assert.equal(robots.allows(text, closed), false, `${closed} should not be crawlable`)
  }
  // No Sitemap line without a full address, and never a relative one.
  assert.doesNotMatch(robots.buildRobots('site'), /Sitemap/)
  assert.doesNotMatch(robots.siteRobots({ sitemapUrl: '/sitemap.xml' }), /Sitemap/)
  assert.doesNotMatch(robots.siteRobots({ sitemapUrl: 'https://x.example/sitemap.xml\nDisallow:' }), /Sitemap/)

  for (const surface of ['app', 'admin', 'private', 'api', undefined, 'SITE', '../site']) {
    const closedText = robots.buildRobots(surface, { siteOrigin: 'https://qrcard.example' })
    assert.equal(closedText, 'User-agent: *\nDisallow: /\n')
    for (const any of ['/', '/u/aarav', '/blog', '/login']) assert.equal(robots.allows(closedText, any), false)
  }
})

test('which Host gets which text, on one address and on three', () => {
  // One address: the site's own host is the site; every other host (the API's own) is private.
  assert.equal(robots.surfaceForHost('qrcard.example', SINGLE), 'site')
  assert.equal(robots.surfaceForHost('QRCard.Example:443', SINGLE), 'site')
  assert.equal(robots.surfaceForHost('api.qrcard.example', SINGLE), 'private')
  assert.equal(robots.surfaceForHost('app.qrcard.example', SINGLE), 'private')
  assert.equal(robots.surfaceForHost('', SINGLE), 'private')
  // Nothing configured: the server cannot tell its hosts apart and does not close the whole site.
  assert.equal(robots.surfaceForHost('qrcard.example', {}), 'site')
  // Three addresses.
  assert.equal(robots.surfaceForHost('qrcard.example', SPLIT), 'site')
  assert.equal(robots.surfaceForHost('app.qrcard.example', SPLIT), 'app')
  assert.equal(robots.surfaceForHost('admin.qrcard.example', SPLIT), 'admin')
  assert.equal(robots.surfaceForHost('api.qrcard.example', SPLIT), 'private')
  assert.equal(robots.surfaceForHost('evil.example', SPLIT), 'private')
  // A look-alike host is not the site.
  assert.equal(robots.surfaceForHost('qrcard.example.evil.test', SPLIT), 'private')
  assert.equal(robots.buildRobots(robots.surfaceForHost('app.qrcard.example', SPLIT)), robots.PRIVATE_ROBOTS)
  assert.equal(robots.buildRobots(robots.surfaceForHost('admin.qrcard.example', SPLIT)), robots.PRIVATE_ROBOTS)
})

test('served by the real app: /robots.txt by Host in both modes, /api/site/robots.txt by ?surface=, and noindex on API answers', async (t) => {
  const saved = { ...process.env }
  const app = require('../../app')
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  t.after(() => { process.env = saved; return new Promise((resolve) => server.close(resolve)) })
  const get = (url, host) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method: 'GET', headers: host ? { Host: host } : {} }, (res) => {
      let body = ''
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
  const mode = (env) => {
    for (const name of ['SITE_URL', 'APP_URL', 'ADMIN_URL', 'CLIENT_BASE_URL']) delete process.env[name]
    Object.assign(process.env, env)
  }
  const isSite = (res) => /^Allow: \/$/m.test(res.body) && /^Disallow: \/dashboard$/m.test(res.body) && /^Sitemap: https:\/\/qrcard\.example\/sitemap\.xml$/m.test(res.body)
  const isPrivate = (res) => res.body === 'User-agent: *\nDisallow: /\n'

  mode(SINGLE)
  const site = await get('/robots.txt', 'qrcard.example')
  assert.equal(site.status, 200)
  assert.match(site.headers['content-type'], /^text\/plain/)
  assert.equal(site.headers['x-content-type-options'], 'nosniff')
  assert.match(site.headers['cache-control'], /max-age=3600/)
  assert.ok(isSite(site), site.body)
  assert.ok(isPrivate(await get('/robots.txt', 'api.qrcard.example')))
  assert.ok(isPrivate(await get('/robots.txt', 'app.qrcard.example')))

  mode(SPLIT)
  assert.ok(isSite(await get('/robots.txt', 'qrcard.example')))
  assert.ok(isPrivate(await get('/robots.txt', 'app.qrcard.example')))
  assert.ok(isPrivate(await get('/robots.txt', 'admin.qrcard.example:443')))
  assert.ok(isPrivate(await get('/robots.txt', 'api.qrcard.example')))
  // A Host that tries to be clever gets the private text, and is never echoed.
  const odd = await get('/robots.txt', 'qrcard.example.evil.test')
  assert.ok(isPrivate(odd))

  // For a static host's forwarding rule: the flavour is named, and only "site" opens anything.
  assert.ok(isSite(await get('/api/site/robots.txt')))
  assert.ok(isSite(await get('/api/site/robots.txt?surface=site')))
  for (const query of ['surface=app', 'surface=admin', 'surface=nope', 'surface[]=site', 'surface=site%0ADisallow:']) {
    assert.ok(isPrivate(await get(`/api/site/robots.txt?${query}`)), query)
  }

  // API answers are never search results; what a crawler is meant to read is left alone.
  assert.equal((await get('/api/no-such-thing')).headers['x-robots-tag'], 'noindex, nofollow')
  assert.equal((await get('/api/orders')).headers['x-robots-tag'], 'noindex, nofollow')
  assert.equal((await get('/api/auth/me')).headers['x-robots-tag'], 'noindex, nofollow')
  assert.equal((await get('/api/site/robots.txt')).headers['x-robots-tag'], undefined)
  assert.equal(site.headers['x-robots-tag'], undefined)
})

test('the static copy for static hosts is the site text', () => {
  const file = fs.readFileSync(path.join(FRONTEND, 'public/robots.txt'), 'utf-8')
  assert.equal(file, robots.buildRobots('site'), 'Frontend/public/robots.txt is out of date: write buildRobots("site") to it')
  // Static files are served before the catch-all rule, which must stay un-forced.
  assert.match(fs.readFileSync(path.join(FRONTEND, 'public/_redirects'), 'utf-8'), /^\/\*\s+\/index\.html\s+200\s*$/m)
})

test('the rules agree with the app\'s real routes: every signed-in, admin and one-time page is closed, every public page is open', async () => {
  const routes = await import(pathToFileURL(path.join(FRONTEND, 'src/config/surface-routes.js')).href)
  const text = robots.buildRobots('site', { siteOrigin: 'https://qrcard.example' })
  const source = fs.readFileSync(path.join(FRONTEND, 'src/App.jsx'), 'utf-8')
  const declared = [...source.matchAll(/path="([^"]+)"/g)].map((match) => match[1]).filter((route) => route !== '*')
  assert.ok(declared.length > 30, 'the route table was not found in App.jsx')
  const admin = Object.values(routes.ADMIN_PAGES).map(([legacy]) => legacy)
  const example = (route) => route.replace(/:[A-Za-z]+/g, 'x1')

  const wrong = []
  for (const route of [...new Set([...declared, ...admin])]) {
    const kind = routes.kindOfPath(example(route))
    const open = robots.allows(text, example(route))
    const shouldBeOpen = (kind === 'site' || kind === 'home') && route !== '/verify-human'
    if (open !== shouldBeOpen) wrong.push(`${route} (${kind}) is ${open ? 'crawlable' : 'closed'}`)
  }
  assert.deepEqual(wrong, [])
})

test('single-server mode (FRONTEND_DIST): the server\'s robots.txt wins over the static copy, and private pages carry X-Robots-Tag', async (t) => {
  const os = require('node:os')
  const express = require('express')
  const saved = { ...process.env }
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'qrcard-dist-'))
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head><title>QRCard</title></head><body><div id="root"></div></body></html>')
  fs.writeFileSync(path.join(dist, 'robots.txt'), 'STATIC COPY\n')
  for (const name of ['SITE_URL', 'APP_URL', 'ADMIN_URL', 'CLIENT_BASE_URL']) delete process.env[name]
  Object.assign(process.env, SINGLE, { FRONTEND_DIST: dist })

  // The same order as app.js: robots.txt first, then the built site.
  const mini = express()
  mini.get('/robots.txt', robots.robotsByHost)
  const quiet = console.log
  console.log = () => {}
  const mounted = require('../preview/preview.frontend').mountFrontend(mini)
  console.log = quiet
  assert.equal(mounted, true)
  const server = await new Promise((resolve) => { const s = mini.listen(0, '127.0.0.1', () => resolve(s)) })
  t.after(() => { process.env = saved; fs.rmSync(dist, { recursive: true, force: true }); return new Promise((resolve) => server.close(resolve)) })
  const get = (url, host) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: url, method: 'GET', headers: { Host: host, Accept: 'text/html' } }, (res) => {
      let body = ''
      res.on('data', (chunk) => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })

  const text = await get('/robots.txt', 'qrcard.example')
  assert.match(text.body, /^Sitemap: https:\/\/qrcard\.example\/sitemap\.xml$/m)
  assert.doesNotMatch(text.body, /STATIC COPY/)

  for (const open of ['/', '/privacy', '/terms', '/contact']) {
    const res = await get(open, 'qrcard.example')
    assert.equal(res.status, 200, open)
    assert.equal(res.headers['x-robots-tag'], undefined, `${open} must stay indexable`)
  }
  for (const closed of ['/dashboard', '/orders', '/login', '/admin', '/admin-audit-log', '/confirm-account?t=abc', '/team-invite/abcdef', '/verify-human', '/payment/esewa/success/QRC-1', '/preview', '/privacy?preview=1']) {
    const res = await get(closed, 'qrcard.example')
    assert.equal(res.status, 200, closed)
    assert.equal(res.headers['x-robots-tag'], 'noindex', `${closed} must be noindex`)
  }

  // Three addresses behind this one server: everything on the app's and the admin's host is private.
  Object.assign(process.env, SPLIT)
  assert.equal((await get('/', 'qrcard.example')).headers['x-robots-tag'], undefined)
  assert.equal((await get('/', 'app.qrcard.example')).headers['x-robots-tag'], 'noindex')
  assert.equal((await get('/privacy', 'admin.qrcard.example')).headers['x-robots-tag'], 'noindex')
  assert.equal((await get('/robots.txt', 'app.qrcard.example')).body, 'User-agent: *\nDisallow: /\n')
})
