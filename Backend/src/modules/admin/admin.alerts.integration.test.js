/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/admin/admin.alerts.integration.test.js
 *
 * The admin panel's bell against the database in DATABASE_URL (a local one only), through the
 * real app on a free port: who is told and who never is, the switches and who may change
 * them, the two bells staying apart, cross-account ids, and hostile text. Everything it
 * creates is deleted, including what it left in the bells of the admins that already existed.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.CONTACT_INBOX_EMAIL = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  // Admin notifications ARE made in this file (other database suites make none: admin.alerts.js).
  process.env.ADMIN_ALERTS_IN_TESTS = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: true, summary: false }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const uuid = () => crypto.randomUUID()

test('admin notifications: who is told, the switches, the two bells', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const alerts = require('./admin.alerts')

  const made = { users: [], orders: [], messages: [] }
  let server
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  // Every dedupe key of this run carries the tag or one of its records' ids.
  const mine = () => ({
    OR: [
      { dedupe_key: { contains: tag } },
      ...[...made.orders, ...made.messages].map((id) => ({ dedupe_key: { contains: id } })),
    ],
  })
  t.after(async () => {
    await sleep(200)
    // First what this run left for admins that are not its own (the real ones), then its own accounts.
    await prisma.notification.deleteMany({ where: mine() })
    await prisma.siteMessage.deleteMany({ where: { OR: [{ id: { in: made.messages } }, { contact: { contains: tag } }] } })
    await prisma.orderEvent.deleteMany({ where: { order_id: { in: made.orders } } })
    await prisma.printingOrder.deleteMany({ where: { OR: [{ id: { in: made.orders } }, { user_id: { in: made.users } }] } })
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: made.users } }, { username: { contains: tag } }] } })
    const left = await prisma.notification.count({ where: mine() })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'notifications of this run were left behind')
  })

  async function makeUser(label, role = 'USER', extra = {}) {
    const username = `al${label}_${tag}`
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role, is_verified: true, profile: { create: { full_name: `Alert ${label}`, notification_prefs: QUIET } }, ...extra },
    })
    made.users.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role }) }
  }
  const boss = await makeUser('boss', 'ADMIN')
  const other = await makeUser('other', 'ADMIN')
  const gone = await makeUser('gone', 'ADMIN', { is_active: false })
  const alice = await makeUser('alice')
  const bob = await makeUser('bob')

  let hop = 0
  async function call(caller, method, path, body) {
    hop += 1
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Forwarded-For': `10.91.${Math.floor(hop / 250)}.${hop % 250}`,
        ...(caller?.token ? { Authorization: `Bearer ${caller.token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    let json = null
    try { json = await res.json() } catch { /* not JSON */ }
    return { status: res.status, json }
  }
  const adminRows = (userId) => prisma.notification.findMany({ where: { user_id: userId, type: 'ADMIN' }, orderBy: { created_at: 'asc' } })
  const bell = async (caller) => (await call(caller, 'GET', '/api/admin/notifications')).json.data
  const payload = (key, fields = {}) => ({ type: 'ADMIN', title: 'Test Alert', body: 'A test.', link: '/_admin/orders', dedupeKey: `admin:test:${tag}:${key}`, email: false, ...fields })

  await t.test('the switches: admins only, strict, on by default', async () => {
    for (const [caller, status] of [[null, 401], [alice, 403], [gone, 403]]) {
      assert.equal((await call(caller, 'GET', '/api/admin/notification-preferences')).status, status)
      assert.equal((await call(caller, 'PUT', '/api/admin/notification-preferences', { order: false })).status, status)
      assert.equal((await call(caller, 'GET', '/api/admin/notifications')).status, status)
      assert.equal((await call(caller, 'POST', '/api/admin/notifications/read-all')).status, status)
    }
    // A USER's refused attempt changed nothing on their own profile.
    assert.equal((await prisma.profile.findUnique({ where: { user_id: alice.id } })).notification_prefs.admin, undefined)

    const first = await call(boss, 'GET', '/api/admin/notification-preferences')
    assert.equal(first.status, 200)
    assert.deepEqual(first.json.data, { preferences: { order: true, payment: true, plan_purchase: true, message: true } })

    for (const body of [{ order: false, user_id: other.id }, { admin: { order: false } }, { contact: false }, { order: 'no' }, { order: 0 }, { order: null }, {}, { __proto__: null, role: 'ADMIN' }]) {
      const refused = await call(boss, 'PUT', '/api/admin/notification-preferences', body)
      assert.equal(refused.status, 400, JSON.stringify(body))
    }
    assert.equal((await prisma.profile.findUnique({ where: { user_id: boss.id } })).notification_prefs.admin, undefined, 'a refused body stored nothing')

    const saved = await call(boss, 'PUT', '/api/admin/notification-preferences', { message: false })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.json.data.preferences, { order: true, payment: true, plan_purchase: true, message: false })
    assert.deepEqual((await call(boss, 'GET', '/api/admin/notification-preferences')).json.data.preferences, saved.json.data.preferences)
    // Only the caller's own row: the other admin's switches are as they were.
    assert.deepEqual((await call(other, 'GET', '/api/admin/notification-preferences')).json.data.preferences, { order: true, payment: true, plan_purchase: true, message: true })
  })

  await t.test('the two sets of switches do not drop each other', async () => {
    const stored = async () => (await prisma.profile.findUnique({ where: { user_id: boss.id } })).notification_prefs
    // The admin save kept the account's own email switches.
    assert.deepEqual(await stored(), { ...QUIET, admin: { order: true, payment: true, plan_purchase: true, message: false } })

    // The same person changes an email switch in the app: the admin ones stay.
    const email = await call(boss, 'PUT', '/api/notifications/preferences', { contact: true })
    assert.equal(email.status, 200)
    assert.deepEqual(email.json.data.preferences, { ...QUIET, contact: true })
    assert.equal(email.json.data.preferences.admin, undefined, 'the app never shows the admin switches')
    assert.deepEqual(await stored(), { ...QUIET, contact: true, admin: { order: true, payment: true, plan_purchase: true, message: false } })
    // The app's own route still refuses the admin key.
    assert.equal((await call(boss, 'PUT', '/api/notifications/preferences', { admin: { message: true } })).status, 400)

    // And back: an admin save keeps the email change.
    assert.equal((await call(boss, 'PUT', '/api/admin/notification-preferences', { order: false, message: false })).status, 200)
    assert.deepEqual(await stored(), { ...QUIET, contact: true, admin: { order: false, payment: true, plan_purchase: true, message: false } })
    assert.equal((await call(boss, 'PUT', '/api/admin/notification-preferences', { order: true })).status, 200)
  })

  await t.test('who is told: active admins with the switch on, never a user, never a deactivated admin, never whoever did it', async () => {
    // boss has "message" off; other has everything on.
    await alerts.notifyAdmins('message', payload('m1'))
    assert.equal((await adminRows(other.id)).length, 1)
    assert.equal((await adminRows(boss.id)).length, 0, 'switched off')
    assert.equal((await adminRows(gone.id)).length, 0, 'deactivated')
    for (const user of [alice, bob]) assert.equal(await prisma.notification.count({ where: { user_id: user.id } }), 0)

    // The same event again (a retried request): nobody is told twice.
    assert.equal(await alerts.notifyAdmins('message', payload('m1')), 0)
    assert.equal((await adminRows(other.id)).length, 1)

    // An event caused by `other` (an admin is a customer too): everyone else is told.
    await alerts.notifyAdmins('order', payload('o1'), { exceptUserId: other.id })
    assert.equal((await adminRows(other.id)).length, 1)
    assert.deepEqual((await adminRows(boss.id)).map((row) => row.dedupe_key), [`admin:test:${tag}:o1`])

    // Whatever a caller passes, it is stored as ADMIN, in the app only, with a safe link.
    await alerts.notifyAdmins('payment', payload('p1', { type: 'ORDER', email: { rows: [['a', 'b']] }, link: 'https://evil.example/x' }))
    const row = (await adminRows(other.id)).find((item) => item.dedupe_key.endsWith(':p1'))
    assert.equal(row.type, 'ADMIN')
    assert.equal(row.link, null)
    assert.equal(row.emailed_at, null)

    // A role change takes effect at once: a demoted admin is told nothing more.
    await prisma.user.update({ where: { id: other.id }, data: { role: 'USER' } })
    await alerts.notifyAdmins('order', payload('o2'))
    assert.equal((await adminRows(other.id)).some((item) => item.dedupe_key.endsWith(':o2')), false)
    await prisma.user.update({ where: { id: other.id }, data: { role: 'ADMIN' } })
  })

  await t.test('the two bells stay apart, and an id is only ever its owner\'s', async () => {
    const own = await prisma.notification.create({ data: { user_id: other.id, type: 'ORDER', title: 'Your Order Was Confirmed' } })
    const admin = await bell(other)
    assert.ok(admin.items.length >= 2)
    assert.ok(admin.items.every((item) => item.type === 'ADMIN'))
    assert.equal(admin.unread_count, admin.items.length)
    assert.ok(admin.items.some((item) => item.title === 'Test Alert' && item.link === '/_admin/orders'))

    const app = (await call(other, 'GET', '/api/notifications')).json.data
    assert.deepEqual(app.items.map((item) => item.id), [own.id], 'the app\'s bell shows nothing of type ADMIN')
    assert.equal(app.unread_count, 1)

    const theirs = admin.items[0].id
    // Another admin, a user, nobody: never.
    for (const [caller, status] of [[boss, 404], [alice, 403], [null, 401]]) {
      assert.equal((await call(caller, 'PATCH', `/api/admin/notifications/${theirs}/read`)).status, status)
      assert.equal((await call(caller, 'DELETE', `/api/admin/notifications/${theirs}`)).status, status)
    }
    // Through the app's routes an ADMIN notification does not exist: not for a user, not for
    // another admin, not even for its owner (it belongs to the other bell).
    for (const caller of [alice, boss, other]) {
      assert.equal((await call(caller, 'PATCH', `/api/notifications/${theirs}/read`)).status, 404)
      assert.equal((await call(caller, 'DELETE', `/api/notifications/${theirs}`)).status, 404)
    }
    // And the admin bell does not reach the owner's own notifications.
    assert.equal((await call(other, 'PATCH', `/api/admin/notifications/${own.id}/read`)).status, 404)
    assert.equal((await call(other, 'DELETE', `/api/admin/notifications/${own.id}`)).status, 404)
    for (const bad of ['nope', uuid(), '%00', `${theirs}'--`]) {
      assert.equal((await call(other, 'PATCH', `/api/admin/notifications/${bad}/read`)).status, 404)
    }
    assert.equal((await prisma.notification.findUnique({ where: { id: theirs } })).read_at, null, 'nothing above changed it')

    // "Mark all read" and "clear read" in one bell leave the other alone.
    assert.equal((await call(other, 'POST', '/api/notifications/read-all')).json.data.updated, 1)
    assert.equal((await bell(other)).unread_count, admin.items.length)
    assert.equal((await call(other, 'DELETE', '/api/notifications/read')).json.data.removed, 1)
    assert.equal((await bell(other)).items.length, admin.items.length)

    // Its owner, in the admin bell: read, then removed for good (the dedupe key keeps it from coming back).
    const read = await call(other, 'PATCH', `/api/admin/notifications/${theirs}/read`)
    assert.equal(read.status, 200)
    assert.equal(read.json.data.read, true)
    assert.equal((await bell(other)).unread_count, admin.items.length - 1)
    assert.equal((await call(other, 'DELETE', `/api/admin/notifications/${theirs}`)).status, 200)
    assert.equal((await call(other, 'DELETE', `/api/admin/notifications/${theirs}`)).status, 404)
    const key = admin.items.length && (await prisma.notification.findUnique({ where: { id: theirs } })).dedupe_key
    assert.ok(String(key).includes(tag))
    await alerts.notifyAdmins(key.endsWith(':p1') ? 'payment' : 'message', payload(key.split(':').pop()))
    assert.equal((await bell(other)).items.some((item) => item.id === theirs), false)

    assert.ok((await call(other, 'POST', '/api/admin/notifications/read-all')).json.data.updated >= 1)
    assert.equal((await bell(other)).unread_count, 0)
    assert.ok((await call(other, 'DELETE', '/api/admin/notifications/read')).json.data.removed >= 1)
    assert.equal((await bell(other)).items.length, 0)
  })

  await t.test('a message from the Contact page reaches the admins, cleaned and as text', async () => {
    const contact = `visitor_${tag}@qrcard.test`
    const hostileName = `<img src=x onerror=alert(1)> ${'N'.repeat(40)}`
    const sent = await call(null, 'POST', '/api/site/contact', {
      name: hostileName,
      contact,
      topic: 'SUPPORT',
      message: `<script>alert('x')</script>\nSecond line\twith a tab ${'long '.repeat(300)}`,
    })
    assert.equal(sent.status, 201, JSON.stringify(sent.json))
    const stored = await prisma.siteMessage.findFirst({ where: { contact } })
    made.messages.push(stored.id)

    let rows = []
    for (let i = 0; i < 40 && !rows.length; i += 1) {
      await sleep(50)
      rows = (await adminRows(other.id)).filter((row) => row.dedupe_key === `admin:message:${stored.id}`)
    }
    assert.equal(rows.length, 1)
    const [row] = rows
    // eslint-disable-next-line no-control-regex
    assert.doesNotMatch(`${row.title}${row.body}`, /[\u0000-\u001f\u007f]/)
    assert.ok(row.title.startsWith('New Message from <img src=x onerror=alert(1)>'), row.title)
    assert.ok(row.title.length <= 100)
    assert.ok(row.body.startsWith('Support: <script>alert(\'x\')</script> Second line with a tab'), row.body)
    assert.ok(row.body.length <= 320)
    assert.equal(row.link, `/_admin/messages?message=${stored.id}`)
    assert.deepEqual(row.data, { kind: 'message', message_id: stored.id, topic: 'SUPPORT' })
    // boss switched messages off; the sender was nobody's account.
    assert.equal((await adminRows(boss.id)).some((item) => item.dedupe_key === row.dedupe_key), false)

    // What the bell is given is the same plain text (JSON; the page renders it as text).
    const item = (await bell(other)).items.find((entry) => entry.link === row.link)
    assert.equal(item.title, row.title)
    assert.equal(item.type, 'ADMIN')
  })

  await t.test('print orders: placed, slip uploaded, slip again after a rejection, paid, paid twice', async () => {
    const order = await prisma.printingOrder.create({
      data: { user_id: alice.id, design_config: { product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000, payment_method: 'BANK_TRANSFER' },
    })
    made.orders.push(order.id)
    const keys = async (userId) => (await adminRows(userId)).map((row) => row.dedupe_key).filter((key) => key.includes(order.id))

    assert.equal(await alerts.events.orderPlaced(order) >= 2, true)
    assert.equal(await alerts.events.orderPlaced(order), 0, 'told once')
    const placed = (await adminRows(boss.id)).find((row) => row.dedupe_key === `admin:order:${order.id}`)
    assert.equal(placed.title, 'New Print Order from Alert alice')
    assert.equal(placed.link, `/_admin/orders?q=${order.id}&order=${order.id}`)

    await alerts.events.orderProofUploaded(order)
    await alerts.events.orderProofUploaded(order)
    assert.deepEqual(await keys(boss.id), [`admin:order:${order.id}`, `admin:order-proof:${order.id}:0`])
    // An admin rejects the slip (the one PROOF line an admin writes); the next slip is told again.
    await prisma.orderEvent.create({ data: { order_id: order.id, kind: 'PROOF', summary: 'Transfer slip rejected: a new one was asked for', actor_type: 'ADMIN', actor_id: boss.id } })
    await alerts.events.orderProofUploaded(order)
    assert.ok((await keys(boss.id)).includes(`admin:order-proof:${order.id}:1`))

    // An admin who orders cards for themselves is not told about their own order.
    const ownOrder = await prisma.printingOrder.create({
      data: { user_id: other.id, design_config: { product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000, payment_method: 'COD' },
    })
    made.orders.push(ownOrder.id)
    await alerts.events.orderPlaced(ownOrder)
    assert.equal((await adminRows(other.id)).some((row) => row.dedupe_key === `admin:order:${ownOrder.id}`), false)
    assert.equal((await adminRows(boss.id)).some((row) => row.dedupe_key === `admin:order:${ownOrder.id}`), true)

    // Paid online; an admin's own recheck does not tell that admin.
    const payment = { id: uuid(), user_id: alice.id, order_id: order.id, amount: 90000, provider: 'ESEWA', reference: `QR-${tag}` }
    await alerts.events.orderPaid(payment, { actorId: boss.id })
    assert.equal((await keys(boss.id)).includes(`admin:order-paid:${order.id}`), false)
    assert.equal((await keys(other.id)).includes(`admin:order-paid:${order.id}`), true)
    await alerts.events.duplicatePayment(payment)
    const twice = (await adminRows(other.id)).find((row) => row.dedupe_key === `admin:duplicate-payment:${payment.id}`)
    assert.equal(twice.title, 'Duplicate Payment Needs a Refund')
    assert.equal(twice.link, '/_admin/payments')
    made.orders.push(payment.id)

    // With "order" switched off, a new order tells that admin nothing.
    assert.equal((await call(boss, 'PUT', '/api/admin/notification-preferences', { order: false })).status, 200)
    const third = await prisma.printingOrder.create({
      data: { user_id: bob.id, design_config: { product_type: 'PAPER_PACK' }, qr_type: 'ONLINE', quantity: 100, total_amount: 90000, payment_method: 'COD' },
    })
    made.orders.push(third.id)
    await alerts.events.orderPlaced(third)
    assert.equal((await adminRows(boss.id)).some((row) => row.dedupe_key === `admin:order:${third.id}`), false)
    assert.equal((await adminRows(other.id)).some((row) => row.dedupe_key === `admin:order:${third.id}`), true)

    // No customer was ever told anything of type ADMIN.
    assert.equal(await prisma.notification.count({ where: { user_id: { in: [alice.id, bob.id, gone.id] }, type: 'ADMIN' } }), 0)
  })

  await t.test('a failure never reaches the caller', async () => {
    assert.equal(await alerts.notifyAdmins('order', { title: '', dedupeKey: `admin:test:${tag}:bad` }), 0)
    // Ids that are not ids make the lookups themselves fail: the answer is still a number, never a rejection.
    assert.equal(typeof await alerts.events.orderPlaced({ id: `bad-${tag}`, user_id: 'nope', quantity: 1, total_amount: 1 }), 'number')
    assert.equal(await alerts.events.orderProofUploaded({ id: `bad-${tag}`, user_id: 'nope', total_amount: 1 }), 0)
    assert.equal(await alerts.events.planProofUploaded({ id: `bad-${tag}`, user_id: 'not-a-uuid', amount: 1 }), 0)
  })
})
