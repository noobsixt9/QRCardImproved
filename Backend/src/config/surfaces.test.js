/*
 * Run with: node --test src/config/surfaces.test.js
 * The three addresses (site / app / admin): which mode the server is in, which surface an
 * origin is, how links are built, and the startup check.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { readSurfaces, isSplit, surfaceUrl, urlFor, surfaceOfOrigin, signInSurface, sessionAcceptedOn, checkSurfaces, assertSurfaces, cleanOrigin } = require('./surfaces')

const SPLIT = { NODE_ENV: 'production', SITE_URL: 'https://qrcard.dev', APP_URL: 'https://app.qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }
const LOCAL_SPLIT = { NODE_ENV: 'development', SITE_URL: 'http://localhost:5173', APP_URL: 'http://app.localhost:5173', ADMIN_URL: 'http://admin.localhost:5173' }

test('single-address mode is the default: nothing set, only the site set, or all three the same', () => {
  assert.deepEqual(readSurfaces({}), { split: false, urls: { site: '', app: '', admin: '' } })
  for (const env of [
    { CLIENT_BASE_URL: 'https://qrcard.dev' },
    { SITE_URL: 'https://qrcard.dev/' },
    { SITE_URL: 'https://qrcard.dev', APP_URL: 'https://qrcard.dev', ADMIN_URL: 'https://qrcard.dev/' },
    { NODE_ENV: 'development', CLIENT_BASE_URL: 'http://localhost:5173' },
  ]) {
    const { split, urls } = readSurfaces(env)
    assert.equal(split, false, JSON.stringify(env))
    assert.equal(urls.site, urls.app)
    assert.equal(urls.site, urls.admin)
    assert.equal(surfaceOfOrigin(urls.site, env), null)
    assert.equal(isSplit(env), false)
  }
  // Every link is on the one address, as before the split existed.
  const env = { CLIENT_BASE_URL: 'https://qrcard.dev/' }
  assert.equal(urlFor('site', '/u/asha', env), 'https://qrcard.dev/u/asha')
  assert.equal(urlFor('app', '/orders', env), 'https://qrcard.dev/orders')
  assert.equal(urlFor('admin', '/admin-orders', env), 'https://qrcard.dev/admin-orders')
})

test('CLIENT_BASE_URL is the old name for SITE_URL; SITE_URL wins when both are set', () => {
  assert.equal(surfaceUrl('site', { CLIENT_BASE_URL: 'https://old.example' }), 'https://old.example')
  assert.equal(surfaceUrl('site', { CLIENT_BASE_URL: 'https://old.example', SITE_URL: 'https://new.example' }), 'https://new.example')
  assert.ok(checkSurfaces({ CLIENT_BASE_URL: 'https://old.example', SITE_URL: 'https://new.example' }).warnings.some((line) => /old name/.test(line)))
})

test('split mode: three different origins, each link on its own surface', () => {
  for (const env of [SPLIT, LOCAL_SPLIT, { ...SPLIT, SITE_URL: undefined, CLIENT_BASE_URL: 'https://qrcard.dev' }]) {
    assert.equal(isSplit(env), true)
    assert.equal(checkSurfaces(env).ok, true, checkSurfaces(env).problems.join('; '))
  }
  assert.equal(urlFor('site', '/u/asha', SPLIT), 'https://qrcard.dev/u/asha')
  assert.equal(urlFor('app', '/orders?x=1#top', SPLIT), 'https://app.qrcard.dev/orders?x=1#top')
  assert.equal(urlFor('admin', '/orders', SPLIT), 'https://admin.qrcard.dev/orders')
  assert.equal(urlFor('app', '/', LOCAL_SPLIT), 'http://app.localhost:5173/')
  assert.throws(() => surfaceUrl('vendor', SPLIT), /Unknown surface/)
})

test('a link path is an in-site path or nothing: no other host can be smuggled in', () => {
  for (const path of ['//evil.example', 'https://evil.example', 'javascript:alert(1)', '/\\evil.example', '', null, undefined, 42]) {
    assert.equal(urlFor('app', path, SPLIT), 'https://app.qrcard.dev/', String(path))
  }
})

test('an origin is matched whole against the configured addresses', () => {
  assert.equal(surfaceOfOrigin('https://qrcard.dev', SPLIT), 'site')
  assert.equal(surfaceOfOrigin('https://app.qrcard.dev', SPLIT), 'app')
  assert.equal(surfaceOfOrigin('https://admin.qrcard.dev', SPLIT), 'admin')
  for (const origin of ['https://admin.qrcard.dev.evil.example', 'http://admin.qrcard.dev', 'https://admin.qrcard.dev:8443', 'https://xadmin.qrcard.dev', 'https://www.qrcard.dev', 'null', '', undefined, null, 42]) {
    assert.equal(surfaceOfOrigin(origin, SPLIT), null, String(origin))
  }
})

test('addresses are normalised; junk is nothing', () => {
  assert.equal(cleanOrigin(' https://QRCard.dev/ '), 'https://qrcard.dev')
  assert.equal(cleanOrigin('https://qrcard.dev:443'), 'https://qrcard.dev')
  for (const value of ['', undefined, null, 'qrcard.dev', 'ftp://qrcard.dev', 'javascript:alert(1)', 42]) assert.equal(cleanOrigin(value), '', String(value))
})

test('startup check: a half-configured split is reported', () => {
  const problems = (env) => checkSurfaces(env).problems.join(' | ')
  assert.match(problems({ SITE_URL: 'https://qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }), /ADMIN_URL is set but APP_URL is not/)
  assert.match(problems({ SITE_URL: 'https://qrcard.dev', APP_URL: 'https://app.qrcard.dev' }), /APP_URL is set but ADMIN_URL is not/)
  assert.match(problems({ APP_URL: 'https://app.qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }), /SITE_URL is not/)
  // And such a configuration behaves as one address: no rule is half applied.
  assert.equal(isSplit({ SITE_URL: 'https://qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }), false)
})

test('startup check: two surfaces on one origin while the third differs', () => {
  const problems = (env) => checkSurfaces(env).problems.join(' | ')
  assert.match(problems({ ...SPLIT, APP_URL: SPLIT.SITE_URL }), /SITE_URL and APP_URL are the same address/)
  assert.match(problems({ ...SPLIT, ADMIN_URL: SPLIT.SITE_URL }), /SITE_URL and ADMIN_URL are the same address/)
  assert.match(problems({ ...SPLIT, ADMIN_URL: SPLIT.APP_URL }), /APP_URL and ADMIN_URL are the same address/)
  assert.equal(isSplit({ ...SPLIT, ADMIN_URL: SPLIT.APP_URL }), false)
})

test('startup check: https in production, and nothing after the host', () => {
  const problems = (env) => checkSurfaces(env).problems.join(' | ')
  assert.match(problems({ ...SPLIT, APP_URL: 'http://app.qrcard.dev' }), /APP_URL must start with https:\/\/ in production/)
  assert.match(problems({ NODE_ENV: 'production', CLIENT_BASE_URL: 'http://localhost:5173' }), /CLIENT_BASE_URL must start with https/)
  assert.equal(checkSurfaces(LOCAL_SPLIT).ok, true)
  assert.match(problems({ ...SPLIT, ADMIN_URL: 'https://qrcard.dev/admin' }), /ADMIN_URL must be an address with nothing after the host/)
  assert.match(problems({ SITE_URL: 'https://qrcard.dev/?x=1' }), /nothing after the host/)
  assert.match(problems({ SITE_URL: 'qrcard.dev' }), /SITE_URL is not a web address/)
  assert.match(problems({ SITE_URL: 'https://user:pw@qrcard.dev' }), /user name or password/)
  // A single trailing slash is not a path.
  assert.equal(checkSurfaces({ NODE_ENV: 'production', SITE_URL: 'https://qrcard.dev/' }).ok, true)
})

test('in production a bad configuration stops the server; elsewhere it warns', () => {
  assert.throws(() => assertSurfaces({ env: { ...SPLIT, APP_URL: '' }, warn: () => {} }), (err) => err.code === 'BAD_SURFACE_URLS' && /Refusing to start/.test(err.message))
  const lines = []
  const verdict = assertSurfaces({ env: { NODE_ENV: 'development', SITE_URL: 'http://localhost:5173', ADMIN_URL: 'http://admin.localhost:5173' }, warn: (line) => lines.push(line) })
  assert.equal(verdict.ok, false)
  assert.equal(lines.length, 1)
  assert.match(lines[0], /ADMIN_URL is set but APP_URL is not/)
  // A good configuration is silent in both.
  assert.equal(assertSurfaces({ env: SPLIT, warn: () => assert.fail('no warning expected') }).ok, true)
  assert.equal(assertSurfaces({ env: { NODE_ENV: 'production', CLIENT_BASE_URL: 'https://qrcard.dev' }, warn: () => assert.fail('no warning expected') }).ok, true)
})

/* ── Sessions and surfaces ───────────────────────────────────────────────────────────────── */

test('a sign-in is for the surface its Origin names; anything but the admin address is the app', () => {
  assert.equal(signInSurface('https://admin.qrcard.dev', SPLIT), 'admin')
  assert.equal(signInSurface('https://app.qrcard.dev', SPLIT), 'app')
  assert.equal(signInSurface('https://qrcard.dev', SPLIT), 'app')
  assert.equal(signInSurface('https://www.qrcard.dev', SPLIT), 'app')
  assert.equal(signInSurface('https://admin.qrcard.dev.evil.example', SPLIT), 'app')
  // No Origin (not a browser on another site), and single-address mode: bound to no surface.
  for (const origin of [undefined, null, '']) assert.equal(signInSurface(origin, SPLIT), null)
  assert.equal(signInSurface('https://qrcard.dev', { CLIENT_BASE_URL: 'https://qrcard.dev' }), null)
})

test('an app session is refused under /api/admin; an admin session is refused in the user area', () => {
  const app = (method, path) => sessionAcceptedOn('app', method, path, SPLIT)
  const admin = (method, path) => sessionAcceptedOn('admin', method, path, SPLIT)
  for (const path of ['/api/admin', '/api/admin/', '/api/admin/dashboard', '/api/admin/users/7/role', '/API/Admin/Users', '/api/ADMIN/orders/export.csv']) {
    assert.equal(app('GET', path), false, path)
    assert.equal(admin('GET', path), true, path)
  }
  for (const path of ['/api/contacts', '/api/orders', '/api/orders/7/receipt', '/api/profile/draft', '/api/profile/owner-marker', '/api/qr', '/api/teams', '/api/payments/initiate', '/api/administrator', '/api/admin-tools', '/api/profile/', '/api']) {
    assert.equal(app('GET', path), true, path)
  }
  for (const path of ['/api/contacts', '/api/orders', '/api/orders/7/receipt', '/api/profile/draft', '/api/profile/owner-marker', '/api/qr', '/api/teams', '/api/payments/initiate', '/api/administrator', '/api/admin-tools', '/api/authx', '/api']) {
    assert.equal(admin('GET', path), false, path)
  }
  // What the admin panel itself uses outside /api/admin.
  for (const [method, path] of [['GET', '/api/auth/me'], ['POST', '/api/auth/logout-all'], ['POST', '/api/auth/change-password'], ['GET', '/api/profile'], ['PUT', '/api/profile'], ['PUT', '/api/profile/'], ['get', '/API/Profile']]) {
    assert.equal(admin(method, path), true, `${method} ${path}`)
  }
  for (const [method, path] of [['DELETE', '/api/profile'], ['POST', '/api/profile'], ['PATCH', '/api/profile'], ['GET', '/api/profile/access-requests']]) {
    assert.equal(admin(method, path), false, `${method} ${path}`)
  }
  // A surface this server never issues is accepted nowhere.
  assert.equal(sessionAcceptedOn('site', 'GET', '/api/contacts', SPLIT), false)
})

test('a token bound to no surface, and single-address mode, change nothing', () => {
  for (const surface of [null, undefined, '']) {
    assert.equal(sessionAcceptedOn(surface, 'GET', '/api/admin/dashboard', SPLIT), true)
    assert.equal(sessionAcceptedOn(surface, 'GET', '/api/contacts', SPLIT), true)
  }
  const single = { CLIENT_BASE_URL: 'https://qrcard.dev' }
  for (const surface of ['app', 'admin']) {
    assert.equal(sessionAcceptedOn(surface, 'GET', '/api/admin/dashboard', single), true)
    assert.equal(sessionAcceptedOn(surface, 'GET', '/api/contacts', single), true)
  }
})
