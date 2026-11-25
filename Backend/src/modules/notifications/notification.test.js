/*
 * Run with: node --test src/modules/notifications/notification.test.js
 * No database and no network: only the pure parts and the job's overlap guard.
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const time = require('./notification.time')
const content = require('./notification.content')
const templates = require('../../utils/emailTemplates')
const { buildEmail, buildFollowUpDigest } = require('./notification.email')

/* ── Nepal time ──────────────────────────────────────────────────────────── */

test('the Nepal day changes at 18:15 UTC', () => {
  assert.equal(time.nepalDateKey(new Date('2026-11-19T18:14:59.999Z')), '2026-11-19')
  assert.equal(time.nepalDateKey(new Date('2026-11-19T18:15:00.000Z')), '2026-11-20')
  assert.equal(time.nepalDateKey(new Date('2026-11-20T00:00:00.000Z')), '2026-11-20')
})

test('a Nepal day starts at 18:15 UTC the day before', () => {
  assert.equal(time.nepalDayStart('2026-11-20').toISOString(), '2026-11-19T18:15:00.000Z')
  assert.equal(time.nepalDateKey(time.nepalDayStart('2026-11-20')), '2026-11-20')
  assert.equal(time.nepalDateKey(new Date(time.nepalDayStart('2026-11-20').getTime() - 1)), '2026-11-19')
})

test('yesterday is the Nepal day before, with its exact start and end', () => {
  // 01:00 in Kathmandu on 20 Nov is still 19 Nov in UTC.
  const y = time.nepalYesterday(new Date('2026-11-19T19:15:00.000Z'))
  assert.equal(y.key, '2026-11-19')
  assert.equal(y.start.toISOString(), '2026-11-18T18:15:00.000Z')
  assert.equal(y.end.toISOString(), '2026-11-19T18:15:00.000Z')
  // 23:00 in Kathmandu on 19 Nov: yesterday is the 18th.
  assert.equal(time.nepalYesterday(new Date('2026-11-19T17:15:00.000Z')).key, '2026-11-18')
})

test('days are added across months, years and leap days', () => {
  assert.equal(time.addDays('2026-11-30', 1), '2026-12-01')
  assert.equal(time.addDays('2027-01-01', -1), '2026-12-31')
  assert.equal(time.addDays('2028-02-28', 1), '2028-02-29')
  assert.equal(time.addDays('2026-11-20', -14), '2026-11-06')
  assert.equal(time.shortDay('2026-11-09'), '9 Nov')
})

/* ── Dedupe keys ─────────────────────────────────────────────────────────── */

test('dedupe keys are stable for the same thing and differ for another', () => {
  const k = content.dedupeKeys
  assert.equal(k.followUp('c1', '2026-11-20'), 'followup:c1:2026-11-20')
  assert.notEqual(k.followUp('c1', '2026-11-20'), k.followUp('c1', '2026-11-21'))
  assert.notEqual(k.followUp('c1', '2026-11-20'), k.followUp('c2', '2026-11-20'))
  assert.equal(k.summary('2026-11-19'), 'summary:2026-11-19')
  assert.equal(k.orderStatus('o1', 'PROCESSING'), 'order:o1:PROCESSING')
  assert.notEqual(k.orderStatus('o1', 'PROCESSING'), k.orderStatus('o1', 'DELIVERED'))
  assert.equal(k.payment('o1'), 'payment:o1')
})

test('a follow-up is keyed by its own Nepal due day, not by the day it is noticed', () => {
  const contact = { id: 'c1', name: 'Bikash Thapa', met_at: 'Nepal Tech Summit 2026', follow_up_at: new Date('2026-11-18T20:00:00.000Z') }
  const dueDay = time.nepalDateKey(contact.follow_up_at)
  assert.equal(dueDay, '2026-11-19')
  const n = content.followUpDue(contact, dueDay)
  assert.equal(n.dedupeKey, 'followup:c1:2026-11-19')
  assert.equal(n.title, 'Follow Up With Bikash Thapa')
  assert.equal(n.body, 'You met at Nepal Tech Summit 2026. The follow-up was set for 19 Nov.')
  assert.equal(n.link, '/contacts?followUp=due')
  assert.equal(n.email, false)
})

/* ── Wording ─────────────────────────────────────────────────────────────── */

test('a shared contact says who, where from and the event', () => {
  const n = content.contactShared({ id: 'c1', name: 'Sujata Karki', source: 'Printed card', met_at: 'Nepal Tech Summit 2026' })
  assert.equal(n.title, 'Sujata Karki Shared Their Details')
  assert.equal(n.body, 'From your printed card at Nepal Tech Summit 2026.')
  assert.equal(n.link, '/contacts')
  assert.equal(n.dedupeKey, undefined)
  assert.equal(content.contactShared({ id: 'c2', name: 'A', source: 'NFC tap', met_at: null }).body, 'From an NFC tap.')
})

test('a number request links to the requests tab', () => {
  const n = content.numberRequested({ id: 'r1', name: 'Kiran Lama', contact: 'kiran@mail.example', message: null })
  assert.equal(n.title, 'Kiran Lama Asked For Your Number')
  assert.equal(n.body, 'Approve or decline the request in Contacts.')
  assert.equal(n.link, '/contacts?tab=requests')
})

test('order updates name the order and only CONFIRMED skips the email', () => {
  const order = { id: '50550ca3-aaaa-bbbb-cccc-000000000000', quantity: 200 }
  assert.equal(content.orderStatusChanged(order, 'PROCESSING').title, 'Order #50550CA3 Is Being Printed')
  assert.equal(content.orderStatusChanged(order, 'CONFIRMED').title, 'Order #50550CA3 Is Confirmed')
  assert.equal(content.orderStatusChanged(order, 'DELIVERED').title, 'Order #50550CA3 Has Been Delivered')
  assert.equal(content.orderStatusChanged(order, 'COMPLETED').title, 'Order #50550CA3 Is Complete')
  assert.equal(content.orderStatusChanged(order, 'CANCELLED').title, 'Order #50550CA3 Was Cancelled')
  assert.equal(content.orderStatusChanged(order, 'CONFIRMED').email, false)
  assert.equal(content.orderStatusChanged(order, 'PROCESSING').email, undefined)
  assert.equal(content.orderStatusChanged(order, 'PROCESSING').link, '/orders')
  assert.equal(content.orderStatusChanged(order, 'PENDING'), null)
})

test('a payment says how much, through whom and for which order', () => {
  const n = content.paymentReceived({ order_id: '50550ca3-aaaa', provider: 'ESEWA', amount: 150000, reference: 'QRC-1' })
  assert.equal(n.title, 'Payment Received')
  assert.equal(n.body, 'Rs. 1,500 received through eSewa for order #50550CA3.')
  assert.equal(n.dedupeKey, 'payment:50550ca3-aaaa')
  assert.equal(content.rupees(90050), 'Rs. 900.50')
})

test('the daily summary counts visits and is one per day', () => {
  assert.equal(content.dailySummary(14, '2026-11-19').title, 'Your Card Had 14 Visits Yesterday')
  assert.equal(content.dailySummary(1, '2026-11-19').title, 'Your Card Had 1 Visit Yesterday')
  assert.equal(content.dailySummary(14, '2026-11-19').dedupeKey, 'summary:2026-11-19')
  assert.equal(content.dailySummary(14, '2026-11-19').link, '/analytics')
})

test('links must be paths inside the app', () => {
  assert.equal(content.safeLink('/contacts?tab=requests'), '/contacts?tab=requests')
  for (const bad of ['//evil.example', 'https://evil.example', '/\\evil.example', 'javascript:alert(1)', 'contacts', '', null, '/a b', '/a\nb']) {
    assert.equal(content.safeLink(bad), null, String(bad))
  }
})

test('email is on by default for four kinds and off for reminders and the summary', () => {
  assert.deepEqual(content.readPrefs(null), { contact: true, number_request: true, order: true, payment: true, follow_up: false, summary: false })
  assert.deepEqual(content.readPrefs({ contact: false, summary: true, order: 'yes', extra: true }),
    { contact: false, number_request: true, order: true, payment: true, follow_up: false, summary: true })
})

/* ── HTML escaping ───────────────────────────────────────────────────────── */

const ATTACK = '<script>alert(1)</script>'

test('escapeHtml neutralises markup and quotes', () => {
  assert.equal(templates.escapeHtml(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;')
  assert.equal(templates.escapeHtml(null), '')
})

test('a stranger\'s name, note and message never reach an email as HTML or as the subject', () => {
  const contact = content.contactShared({
    id: 'c1', name: ATTACK, role: '<b>CEO</b>', company: '"><img src=x onerror=alert(1)>', email: 'a@b.c', phone: '1',
    note: `${ATTACK}<img src=x>`, source: '<i>src</i>', met_at: '<u>event</u>',
  })
  const request = content.numberRequested({ id: 'r1', name: ATTACK, contact: ATTACK, message: `Hello ${ATTACK}` })

  for (const payload of [contact, request]) {
    const mail = buildEmail({ type: payload.type, title: payload.title, body: payload.body, link: payload.link }, payload.email)
    assert.ok(!/<script/i.test(mail.html), 'no script tag')
    assert.ok(!/<img/i.test(mail.html), 'no image tag')
    assert.ok(!/<(b|i|u)>/i.test(mail.html), 'no injected formatting')
    assert.ok(mail.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'the text is there, escaped')
    assert.ok(!mail.subject.includes('<') && !mail.subject.includes('alert'), 'fixed subject')
  }
})

test('the follow-up digest lists every contact once, escaped, in one email', () => {
  const mail = buildFollowUpDigest([
    { contact: { name: ATTACK, met_at: '<b>Expo</b>' }, dueDay: '2026-11-19' },
    { contact: { name: 'Rohan Gurung', met_at: null }, dueDay: '2026-11-20' },
  ])
  assert.equal(mail.subject, '2 Follow-Ups Are Due')
  assert.ok(!/<script|<b>/i.test(mail.html))
  assert.ok(mail.html.includes('Rohan Gurung (due 20 Nov)'))
  assert.equal(templates.followUpDigestEmail({ items: ['x'] }).subject, '1 Follow-Up Is Due')
})

test('the button is built from the configured site address and an in-app path only', () => {
  const before = process.env.CLIENT_BASE_URL
  // This test is about one address; SITE_URL / APP_URL (config/surfaces.js) would take over.
  const others = Object.fromEntries(['SITE_URL', 'APP_URL', 'ADMIN_URL'].map((name) => [name, process.env[name]]))
  for (const name of Object.keys(others)) delete process.env[name]
  process.env.CLIENT_BASE_URL = 'https://qrcard.example/'
  const mail = buildEmail({ type: 'ORDER', title: 'Order #AB Is Being Printed', body: 'Body.', link: '/orders' })
  assert.ok(mail.html.includes('href="https://qrcard.example/orders"'))
  assert.equal(mail.subject, 'Order #AB Is Being Printed')
  delete process.env.CLIENT_BASE_URL
  assert.ok(!buildEmail({ type: 'PAYMENT', title: 'Payment Received', body: 'Body.', link: '/orders' }).html.includes('<a '))
  if (before !== undefined) process.env.CLIENT_BASE_URL = before
  for (const [name, value] of Object.entries(others)) if (value !== undefined) process.env[name] = value
})

/* ── The hourly job ──────────────────────────────────────────────────────── */

test('a job run that is still going is not joined by a second one, and it is not scheduled under tests', async () => {
  const generate = require('./notification.generate')
  const original = generate.generateDue
  let calls = 0
  let release
  generate.generateDue = () => { calls += 1; return new Promise((resolve) => { release = () => resolve({ followUps: 0, summaries: 0 }) }) }
  delete require.cache[require.resolve('./notification.job')]
  const job = require('./notification.job')
  try {
    const first = job.runOnce()
    assert.deepEqual(await job.runOnce(), { skipped: true })
    assert.equal(calls, 1)
    release()
    assert.deepEqual(await first, { followUps: 0, summaries: 0 })
    // Free again once the first has finished.
    const third = job.runOnce()
    release()
    await third
    assert.equal(calls, 2)

    // A failing run is reported, not thrown, and does not leave the guard stuck.
    generate.generateDue = () => Promise.reject(new Error('database is down'))
    delete require.cache[require.resolve('./notification.job')]
    const failing = require('./notification.job')
    const error = console.error
    console.error = () => {}
    try {
      assert.deepEqual(await failing.runOnce(), { failed: true })
      assert.deepEqual(await failing.runOnce(), { failed: true })
    } finally { console.error = error }

    assert.equal(job.startNotificationJob(), false)
  } finally {
    generate.generateDue = original
  }
})
