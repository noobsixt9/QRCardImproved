/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/site/site.integration.test.js
 *
 * The Contact page and its admin inbox through the real app and the database in DATABASE_URL
 * (a local one only): what is stored, the repeat guard, who may read the inbox, its filters,
 * status changes and deleting. No email is sent (the inbox address and the mail key are
 * blanked) and the bot check is off (its keys are blanked; site.routes.test.js covers it).
 * Every message and account it creates is deleted at the end; other messages are untouched.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Each request names its own client address, so the rate limits never get in the way.
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.CONTACT_INBOX_EMAIL = ''
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('the Contact page and the admin inbox', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')

  const madeUsers = []
  // Every throwaway message carries this in its contact, so they can be found and removed.
  const domain = `zz-${tag}.qrcard.test`
  const mine = { contact: { endsWith: `@${domain}` } }
  let server
  const realWarn = console.warn
  console.warn = (...args) => { if (!String(args[0]).startsWith('reCAPTCHA not configured')) realWarn(...args) }

  t.after(async () => {
    console.warn = realWarn
    await prisma.siteMessage.deleteMany({ where: mine })
    await prisma.user.deleteMany({ where: { id: { in: madeUsers } } })
    const left = await prisma.siteMessage.count({ where: mine })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway messages were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label, role) {
    const username = `sm${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role, is_verified: true, profile: { create: { full_name: `Site ${label}`, notification_prefs: QUIET } } },
    })
    madeUsers.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role }) }
  }
  const admin = await makeUser('adm', 'ADMIN')
  const user = await makeUser('usr', 'USER')

  let clients = 0
  async function call(actor, method, path, { body, headers } = {}) {
    clients += 1
    const sent = { 'x-forwarded-for': `10.78.${(clients >> 8) & 255}.${clients & 255}`, ...headers }
    if (actor?.token) sent.authorization = `Bearer ${actor.token}`
    let payload
    if (method !== 'GET') { sent['content-type'] = 'application/json'; payload = JSON.stringify(body ?? {}) }
    const res = await fetch(base + path, { method, headers: sent, body: payload })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text }
  }
  const send = (actor, fields) => call(actor, 'POST', '/api/site/contact', { body: fields })
  const list = async (query = '') => {
    const res = await call(admin, 'GET', `/api/admin/site-messages?q=${domain}${query}`)
    assert.equal(res.status, 200, res.text)
    return res.json.data
  }
  const EVIL = '<script>alert(1)</script> "><img src=x onerror=alert(1)>'

  await t.test('a visitor sends a message: stored cleaned, confirmed without echoing anything', async () => {
    const res = await send(null, { name: '  Sita   Sharma ', contact: `Sita@${domain}`, topic: 'teams', message: 'Hello QRCard,\r\n\r\nWe need cards for 12 people.', website: '' })
    assert.equal(res.status, 201, res.text)
    assert.deepEqual(res.json, { success: true, message: 'Your message has been received.', data: { received: true } })
    const row = await prisma.siteMessage.findFirst({ where: { contact: `sita@${domain}` } })
    assert.equal(row.name, 'Sita Sharma')
    assert.equal(row.topic, 'TEAMS')
    assert.equal(row.message, 'Hello QRCard,\n\nWe need cards for 12 people.')
    assert.equal(row.status, 'NEW')
    assert.equal(row.user_id, null)
    assert.equal(row.handled_by, null)
    assert.ok(!res.text.includes(row.id))
  })

  await t.test('a signed-in sender is noted; a forged token is just a visitor', async () => {
    assert.equal((await send(user, { name: 'Signed In', contact: `member@${domain}`, topic: 'SUPPORT', message: 'I cannot find my printed card order.' })).status, 201)
    assert.equal((await prisma.siteMessage.findFirst({ where: { contact: `member@${domain}` } })).user_id, user.id)
    assert.equal((await send({ token: 'not.a.token' }, { name: 'Forged', contact: `forged@${domain}`, topic: 'GENERAL', message: 'A message with a forged sign-in.' })).status, 201)
    assert.equal((await prisma.siteMessage.findFirst({ where: { contact: `forged@${domain}` } })).user_id, null)
  })

  await t.test('hostile text is stored as the text it is', async () => {
    assert.equal((await send(null, { name: EVIL.slice(0, 60), contact: `evil@${domain}`, topic: 'PARTNERSHIP', message: `${EVIL}\n'; DROP TABLE "SiteMessage"; --` })).status, 201)
    const row = await prisma.siteMessage.findFirst({ where: { contact: `evil@${domain}` } })
    assert.equal(row.message, `${EVIL}\n'; DROP TABLE "SiteMessage"; --`)
    assert.equal(row.name, EVIL.slice(0, 60))
  })

  await t.test('refusals store nothing: bad fields, unknown fields, a filled hidden field', async () => {
    const before = await prisma.siteMessage.count({ where: mine })
    const good = { name: 'Refused', contact: `refused@${domain}`, topic: 'SALES', message: 'This one should never be stored.' }
    for (const [change, pattern] of [
      [{ name: 'A' }, /name/i],
      [{ contact: `a@${domain}\r\nBcc: x@${domain}` }, /email address/],
      [{ contact: `a@${domain}, b@${domain}` }, /email address/],
      [{ contact: '12345' }, /email address/],
      [{ topic: 'OTHER' }, /topic/i],
      [{ message: 'short' }, /at least 10/],
      [{ message: 'a'.repeat(2001) }, /2,000/],
      [{ status: 'CLOSED' }, /Unknown field/],
      [{ user_id: admin.id }, /Unknown field/],
    ]) {
      const res = await send(null, { ...good, ...change })
      assert.equal(res.status, 400, JSON.stringify(change).slice(0, 60))
      assert.match(res.json.message, pattern)
    }
    const trapped = await send(null, { ...good, website: 'https://spam.example' })
    assert.equal(trapped.status, 200)
    assert.deepEqual(trapped.json.data, { received: true })
    assert.equal(await prisma.siteMessage.count({ where: mine }), before)
  })

  await t.test('the same contact and message within a day is kept once', async () => {
    const fields = { name: 'Twice', contact: `twice@${domain}`, topic: 'PRINTING', message: 'How long does printing take?' }
    assert.equal((await send(null, fields)).status, 201)
    const again = await send(null, { ...fields, name: 'Twice Again', contact: `TWICE@${domain}`, message: '  How long does printing take?  ' })
    assert.equal(again.status, 200)
    assert.deepEqual(again.json.data, { received: true, duplicate: true })
    assert.equal(await prisma.siteMessage.count({ where: { contact: `twice@${domain}` } }), 1)
    // A different message from the same contact is a new message.
    assert.equal((await send(null, { ...fields, message: 'And how much does delivery cost?' })).status, 201)
    // The same words sent more than a day ago do not block a new one.
    const older = await prisma.siteMessage.create({ data: { name: 'Old', contact: `old@${domain}`, topic: 'GENERAL', message: 'An older message, repeated.', created_at: new Date(Date.now() - 25 * 60 * 60 * 1000) } })
    assert.equal((await send(null, { name: 'Old', contact: `old@${domain}`, topic: 'GENERAL', message: 'An older message, repeated.' })).status, 201)
    assert.equal(await prisma.siteMessage.count({ where: { contact: `old@${domain}` } }), 2)
    await prisma.siteMessage.delete({ where: { id: older.id } })
  })

  await t.test('phone contacts are stored in one form', async () => {
    // A phone contact has no domain to find it by, so these two are removed here.
    const made = []
    try {
      for (const [typed, stored] of [['98-4100-' + String(parseInt(tag.slice(0, 4), 16) % 10000).padStart(4, '0'), null], ['+1 (415) 555-' + String(parseInt(tag.slice(4), 16) % 10000).padStart(4, '0'), null]]) {
        const message = `Phone contact check ${tag} for ${typed}.`
        assert.equal((await send(null, { name: 'Phone Sender', contact: typed, topic: 'GENERAL', message })).status, 201)
        const row = await prisma.siteMessage.findFirst({ where: { message } })
        made.push(row.id)
        assert.match(row.contact, /^\+\d{8,15}$/, String(stored))
        const detail = await call(admin, 'GET', `/api/admin/site-messages/${row.id}`)
        assert.equal(detail.json.data.contact_kind.kind, 'phone')
        assert.equal(detail.json.data.contact_kind.nepali_mobile, row.contact.startsWith('+977'))
      }
    } finally {
      await prisma.siteMessage.deleteMany({ where: { id: { in: made } } })
    }
  })

  await t.test('the inbox is for admins only', async () => {
    const id = crypto.randomUUID()
    for (const [method, path] of [
      ['GET', '/api/admin/site-messages'], ['GET', '/api/admin/site-messages/counts'], ['GET', `/api/admin/site-messages/${id}`],
      ['PATCH', `/api/admin/site-messages/${id}`], ['DELETE', `/api/admin/site-messages/${id}`],
    ]) {
      assert.equal((await call(null, method, path)).status, 401, `${method} ${path}`)
      assert.equal((await call(user, method, path)).status, 403, `${method} ${path}`)
    }
    // There is no public way to read messages back.
    assert.equal((await call(null, 'GET', '/api/site/contact')).status, 404)
  })

  await t.test('admin list: newest first, filters by status and topic, search, counts', async () => {
    const all = await list()
    assert.equal(all.total, 7)
    assert.equal(all.page_size, 20)
    assert.equal(all.has_more, false)
    assert.deepEqual(all.notify, { email_on: false, address: null })
    assert.ok(all.messages.every((m, i) => i === 0 || new Date(all.messages[i - 1].created_at) >= new Date(m.created_at)))
    // A list row carries an excerpt, not the stored note or the full text.
    const row = all.messages.find((m) => m.contact === `sita@${domain}`)
    assert.deepEqual(Object.keys(row).sort(), ['contact', 'contact_kind', 'created_at', 'excerpt', 'has_note', 'id', 'name', 'status', 'topic'])
    assert.equal(row.excerpt, 'Hello QRCard, We need cards for 12 people.')
    assert.deepEqual(row.contact_kind, { kind: 'email', nepali_mobile: false })

    assert.deepEqual((await list('&topic=TEAMS')).messages.map((m) => m.contact), [`sita@${domain}`])
    assert.equal((await list('&topic=printing')).total, 2)
    assert.equal((await list('&status=NEW')).total, 7)
    assert.equal((await list('&status=CLOSED')).total, 0)
    // Search looks in the name, the contact and the message.
    const search = async (q) => (await call(admin, 'GET', `/api/admin/site-messages?q=${encodeURIComponent(q)}`)).json.data
    assert.ok((await search('12 people')).messages.some((m) => m.contact === `sita@${domain}`))
    assert.deepEqual((await search(`twice@${domain}`)).messages.map((m) => m.contact), [`twice@${domain}`, `twice@${domain}`])
    assert.equal((await search(`nobody-${tag}`)).total, 0)
    // Wildcards in a search are text, not patterns.
    assert.equal((await search(`%${tag}_`)).total, 0)

    const counts = await call(admin, 'GET', '/api/admin/site-messages/counts')
    assert.equal(counts.status, 200)
    assert.ok(counts.json.data.new >= 7)
    assert.equal(counts.json.data.all, counts.json.data.new + counts.json.data.replied + counts.json.data.closed)
    assert.deepEqual(counts.json.data.notify, { email_on: false, address: null })

    for (const bad of ['status=OPEN', 'topic=OTHER', 'page=0', 'page=abc', 'q=%00', 'sort=name']) {
      assert.equal((await call(admin, 'GET', `/api/admin/site-messages?${bad}`)).status, 400, bad)
    }
  })

  await t.test('paging: 20 a page', async () => {
    const bulk = `bulk${tag}`
    await prisma.siteMessage.createMany({ data: Array.from({ length: 23 }, (_, i) => ({ name: `Bulk ${i}`, contact: `${bulk}-${i}@${domain}`, topic: 'GENERAL', message: `Bulk message number ${i}.` })) })
    const first = (await call(admin, 'GET', `/api/admin/site-messages?q=${bulk}`)).json.data
    assert.equal(first.total, 23)
    assert.equal(first.messages.length, 20)
    assert.equal(first.has_more, true)
    const second = (await call(admin, 'GET', `/api/admin/site-messages?q=${bulk}&page=2`)).json.data
    assert.equal(second.messages.length, 3)
    assert.equal(second.has_more, false)
    assert.equal(new Set([...first.messages, ...second.messages].map((m) => m.id)).size, 23)
    await prisma.siteMessage.deleteMany({ where: { contact: { startsWith: `${bulk}-` } } })
  })

  await t.test('reading a message changes nothing; status changes are explicit and record who and when', async () => {
    const row = await prisma.siteMessage.findFirst({ where: { contact: `evil@${domain}` } })
    const path = `/api/admin/site-messages/${row.id}`
    let res = await call(admin, 'GET', path)
    assert.equal(res.status, 200)
    assert.equal(res.json.data.message, row.message)
    assert.equal(res.json.data.status, 'NEW')
    assert.equal(res.json.data.handled_by, null)
    assert.equal(res.json.data.handled_at, null)
    assert.equal(res.json.data.sender, null)
    assert.equal((await prisma.siteMessage.findUnique({ where: { id: row.id } })).status, 'NEW')

    res = await call(admin, 'PATCH', path, { body: { status: 'REPLIED' } })
    assert.equal(res.status, 200, res.text)
    assert.equal(res.json.data.status, 'REPLIED')
    assert.equal(res.json.data.handled_by.id, admin.id)
    assert.equal(res.json.data.handled_by.username, admin.username)
    assert.ok(Date.now() - new Date(res.json.data.handled_at).getTime() < 60000)

    res = await call(admin, 'PATCH', path, { body: { admin_note: ' Asked for a quote.\r\nSent the price list. ' } })
    assert.equal(res.json.data.admin_note, 'Asked for a quote.\nSent the price list.')
    assert.equal(res.json.data.status, 'REPLIED')
    res = await call(admin, 'PATCH', path, { body: { status: 'CLOSED', admin_note: '' } })
    assert.equal(res.json.data.status, 'CLOSED')
    assert.equal(res.json.data.admin_note, '')
    res = await call(admin, 'PATCH', path, { body: { status: 'new' } })
    assert.equal(res.json.data.status, 'NEW')
    // The visitor's own words cannot be edited.
    assert.equal(res.json.data.message, row.message)

    for (const body of [{}, { status: 'OPEN' }, { message: 'edited', status: 'NEW' }, { name: 'x', status: 'NEW' }, { handled_by: user.id, status: 'NEW' }, { admin_note: 'a'.repeat(1001) }]) {
      assert.equal((await call(admin, 'PATCH', path, { body })).status, 400, JSON.stringify(body).slice(0, 50))
    }
    assert.equal((await list('&status=NEW')).total, 7)
    await call(admin, 'PATCH', path, { body: { status: 'CLOSED' } })
    assert.deepEqual((await list('&status=CLOSED')).messages.map((m) => m.id), [row.id])
    assert.equal((await list('&status=NEW')).total, 6)

    // The sender's account, when there was one.
    const member = await prisma.siteMessage.findFirst({ where: { contact: `member@${domain}` } })
    assert.equal((await call(admin, 'GET', `/api/admin/site-messages/${member.id}`)).json.data.sender.username, user.username)
  })

  await t.test('unknown and malformed ids; deleting', async () => {
    const ghost = crypto.randomUUID()
    assert.equal((await call(admin, 'GET', `/api/admin/site-messages/${ghost}`)).status, 404)
    assert.equal((await call(admin, 'PATCH', `/api/admin/site-messages/${ghost}`, { body: { status: 'CLOSED' } })).status, 404)
    assert.equal((await call(admin, 'DELETE', `/api/admin/site-messages/${ghost}`)).status, 404)
    assert.equal((await call(admin, 'GET', '/api/admin/site-messages/not-an-id')).status, 400)
    assert.equal((await call(admin, 'DELETE', '/api/admin/site-messages/not-an-id')).status, 400)

    const row = await prisma.siteMessage.findFirst({ where: { contact: `forged@${domain}` } })
    const res = await call(admin, 'DELETE', `/api/admin/site-messages/${row.id}`)
    assert.equal(res.status, 200)
    assert.deepEqual(res.json.data, { deleted: true })
    assert.equal(await prisma.siteMessage.findUnique({ where: { id: row.id } }), null)
    assert.equal((await call(admin, 'DELETE', `/api/admin/site-messages/${row.id}`)).status, 404)
  })

  await t.test('the sitemap lists the Contact page', async () => {
    const res = await call(null, 'GET', '/api/site/sitemap.xml')
    assert.equal(res.status, 200)
    assert.ok(res.text.includes('/contact</loc>'))
  })
})
