/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/profile/profile.owner.integration.test.js
 *
 * The owner's own visits in split mode, end to end against the real app and a local database:
 * a visit is counted without an owner token and not counted with one; the marker works once,
 * for its own account, on its own profile; neither value signs anyone in. Everything created
 * is deleted at the end.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('owner marker: the owner is not counted on the public page of another address', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const { signOwnerMarker, signOwnerToken } = require('./profile.owner')

  const made = []
  let server
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
  })
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label) {
    const username = `om${label}_${tag}`
    const user = await prisma.user.create({ data: { email: `${username}@qrcard.test`, username, role: 'USER', is_active: true, is_verified: true, profile: { create: { full_name: `Owner ${label}`, notification_prefs: QUIET } } } })
    made.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role: 'USER', token_version: user.token_version }) }
  }
  const A = await makeUser('a')
  const B = await makeUser('b')

  let clients = 0
  async function call(method, path, { token, owner, body, origin } = {}) {
    clients += 1
    const headers = { 'user-agent': BROWSER, 'x-forwarded-for': `10.77.${(clients >> 8) & 255}.${clients & 255}`, 'content-type': 'application/json' }
    if (token) headers.authorization = `Bearer ${token}`
    if (owner) headers['x-profile-owner'] = owner
    if (origin) headers.origin = origin
    const res = await fetch(base + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    return { status: res.status, json: await res.json().catch(() => null), headers: res.headers }
  }
  const events = (userId, event_type = 'SCAN') => prisma.scanEvent.count({ where: { user_id: userId, event_type } })
  // Every visit below is a new visitor (its own id), so nothing is skipped as a repeat.
  const visit = (username, extra = {}) => call('POST', `/api/profile/public/${username}/view`, { body: { vid: crypto.randomUUID(), src: 'link' }, ...extra })

  let ownerToken

  await t.test('the marker: signed in only, short lived, and never stored by a browser', async () => {
    assert.equal((await call('POST', '/api/profile/owner-marker')).status, 401)
    const res = await call('POST', '/api/profile/owner-marker', { token: A.token })
    assert.equal(res.status, 200)
    assert.equal(res.json.data.expires_in, 300)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    assert.equal(typeof res.json.data.marker, 'string')
  })

  await t.test('a visit is counted without an owner token, and not counted with one', async () => {
    const before = await events(A.id)
    const stranger = await visit(A.username)
    assert.deepEqual([stranger.status, stranger.json.data.counted], [200, true])
    assert.equal(await events(A.id), before + 1)

    // The owner's browser, on the site address: marker in, owner token out.
    const { marker } = (await call('POST', '/api/profile/owner-marker', { token: A.token })).json.data
    const traded = await call('POST', `/api/profile/public/${A.username}/owner-token`, { body: { marker }, origin: 'http://localhost:5173' })
    assert.equal(traded.status, 200, JSON.stringify(traded.json))
    assert.equal(traded.json.data.expires_in, 180 * 86400)
    assert.equal(traded.headers.get('cache-control'), 'no-store')
    ownerToken = traded.json.data.owner_token

    const own = await visit(A.username, { owner: ownerToken })
    assert.deepEqual([own.status, own.json.data.counted, own.json.data.reason], [200, false, 'owner'])
    assert.equal(await events(A.id), before + 1, 'the owner\'s visit must not add a row')
    // The other events follow the same rule.
    const click = await call('POST', `/api/profile/public/${A.username}/event`, { owner: ownerToken, body: { event_type: 'CONTACT_SAVE', vid: crypto.randomUUID() } })
    assert.deepEqual([click.status, click.json.data.tracked, click.json.data.reason], [200, false, 'owner'])
    assert.equal(await events(A.id, 'CONTACT_SAVE'), 0)
    // And without the token the same browser is a visitor again.
    assert.equal((await visit(A.username)).json.data.counted, true)
    assert.equal(await events(A.id), before + 2)
  })

  await t.test('a marker works once, for its own account, on its own profile, for five minutes', async () => {
    const trade = (marker, username = A.username) => call('POST', `/api/profile/public/${username}/owner-token`, { body: { marker } })
    const refused = async (res) => {
      assert.equal(res.status, 400, JSON.stringify(res.json))
      assert.equal(res.json.code, 'OWNER_MARKER_INVALID')
      assert.equal(res.json.data, undefined)
    }
    // Reuse.
    const { marker } = (await call('POST', '/api/profile/owner-marker', { token: A.token })).json.data
    assert.equal((await trade(marker)).status, 200)
    await refused(await trade(marker))
    // Wrong user: A's marker on B's profile (and it is not used up by the attempt).
    const second = (await call('POST', '/api/profile/owner-marker', { token: A.token })).json.data.marker
    await refused(await trade(second, B.username))
    assert.equal((await trade(second)).status, 200)
    // Expired, tampered, an owner token or a session in its place, nothing at all.
    const now = Math.floor(Date.now() / 1000)
    await refused(await trade(signOwnerMarker(A.id, { now: now - 400 })))
    const fresh = signOwnerMarker(A.id)
    const [head, payload, signature] = fresh.split('.')
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), sub: B.id })).toString('base64url')
    await refused(await trade(`${head}.${forged}.${signature}`, B.username))
    for (const value of [signOwnerToken(A.id), A.token, '', undefined, 'not.a.marker', { marker: 1 }]) await refused(await trade(value))
    await refused(await trade(signOwnerMarker(A.id), `nobody_${tag}`))
  })

  await t.test('an owner token says "do not count me" on its own profile and nothing anywhere else', async () => {
    // On someone else's profile the holder is an ordinary visitor.
    const before = await events(B.id)
    const elsewhere = await visit(B.username, { owner: ownerToken })
    assert.equal(elsewhere.json.data.counted, true)
    assert.equal(await events(B.id), before + 1)
    // A made-up, expired or foreign token changes nothing: the visit is counted.
    for (const owner of ['garbage', signOwnerToken(A.id, { now: Math.floor(Date.now() / 1000) - 181 * 86400 }), signOwnerMarker(A.id), signOwnerToken(B.id)]) {
      assert.equal((await visit(A.username, { owner })).json.data.counted, true, owner.slice(0, 12))
    }
    // It is not a session: not as a bearer token, not as the header, on any signed-in route.
    for (const path of ['/api/auth/me', '/api/profile', '/api/profile/preview', '/api/contacts', '/api/admin/dashboard']) {
      for (const value of [ownerToken, signOwnerMarker(A.id)]) {
        const asBearer = await call('GET', path, { token: value })
        assert.equal(asBearer.status, 401, `${path} as bearer`)
        assert.equal(asBearer.json.code, 'SESSION_INVALID')
        assert.equal((await call('GET', path, { owner: value })).status, 401, `${path} with the owner header only`)
      }
    }
    // It shows nothing more of the profile than anyone sees.
    const plain = await call('GET', `/api/profile/public/${A.username}`)
    const withToken = await call('GET', `/api/profile/public/${A.username}?preview=1`, { owner: ownerToken })
    assert.deepEqual(withToken.json, plain.json)
  })

  await t.test('once the account is gone, or switched off, its owner token is nothing', async () => {
    const gone = await makeUser('g')
    const token = signOwnerToken(gone.id)
    assert.equal((await visit(gone.username, { owner: token })).json.data.counted, false)
    await prisma.user.update({ where: { id: gone.id }, data: { is_active: false } })
    assert.equal((await visit(gone.username, { owner: token })).status, 404)
    assert.equal((await call('POST', `/api/profile/public/${gone.username}/owner-token`, { body: { marker: signOwnerMarker(gone.id) } })).status, 400)
    await prisma.user.delete({ where: { id: gone.id } })
    assert.equal((await visit(gone.username, { owner: token })).status, 404)
  })

  await t.test('one address: the signed-in owner is still recognised by the session, as before', async () => {
    const before = await events(A.id)
    const own = await visit(A.username, { token: A.token })
    assert.deepEqual([own.json.data.counted, own.json.data.reason], [false, 'owner'])
    assert.equal(await events(A.id), before)
    // Someone else's session is a visitor.
    assert.equal((await visit(A.username, { token: B.token })).json.data.counted, true)
  })
})
