/*
 * Run with: node --test src/config/links.test.js
 * Every address the server writes into a QR code, a saved contact, an email or a link preview,
 * on one address and on three: which surface each belongs to.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || require('node:crypto').randomBytes(48).toString('base64url')
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgresql://unused:unused@127.0.0.1:1/unused'

const test = require('node:test')
const assert = require('node:assert/strict')

const NAMES = ['NODE_ENV', 'CLIENT_BASE_URL', 'SITE_URL', 'APP_URL', 'ADMIN_URL', 'CORS_ALLOWED_ORIGINS', 'NOTIFY_EMAIL_DRY_RUN', 'RESEND_API_KEY']
async function withEnv(values, run) {
  const before = Object.fromEntries(NAMES.map((name) => [name, process.env[name]]))
  for (const name of NAMES) delete process.env[name]
  Object.assign(process.env, values)
  try { return await run() } finally {
    for (const name of NAMES) {
      if (before[name] === undefined) delete process.env[name]
      else process.env[name] = before[name]
    }
  }
}

const SPLIT = { NODE_ENV: 'production', SITE_URL: 'https://qrcard.dev', APP_URL: 'https://app.qrcard.dev', ADMIN_URL: 'https://admin.qrcard.dev' }
const SINGLE = { NODE_ENV: 'production', CLIENT_BASE_URL: 'https://qrcard.example/' }

const { onlineAddress } = require('../modules/qrcode/qr.service')
const { buildVCard } = require('../utils/vcard')
const { buildEmail, buildFollowUpDigest } = require('../modules/notifications/notification.email')
const { siteOrigin } = require('../modules/preview/preview.service')
const { surfaceBaseUrl, clientBaseUrl } = require('./origins')

const hrefs = (html) => [...String(html).matchAll(/href="([^"]+)"/g)].map((match) => match[1])
const profile = { full_name: 'Asha KC' }

test('QR codes, saved contacts and link previews always point at the site', async () => {
  await withEnv(SPLIT, () => {
    assert.equal(onlineAddress('asha'), 'https://qrcard.dev/s/asha')
    assert.match(buildVCard(profile, 'asha'), /URL:https:\/\/qrcard\.dev\/v\/asha/)
    // Even when the crawler's request arrives on the API's own host, or on the app address.
    assert.equal(siteOrigin({ protocol: 'https', get: () => 'app.qrcard.dev' }), 'https://qrcard.dev')
    assert.equal(siteOrigin({ protocol: 'https', get: () => 'api.qrcard.dev' }), 'https://qrcard.dev')
  })
  await withEnv(SINGLE, () => {
    assert.equal(onlineAddress('asha'), 'https://qrcard.example/s/asha')
    assert.match(buildVCard(profile, 'asha'), /URL:https:\/\/qrcard\.example\/v\/asha/)
    assert.equal(siteOrigin({ protocol: 'https', get: () => 'api.example' }), 'https://qrcard.example')
  })
  // Nothing configured: a preview falls back to where the request arrived, as before.
  await withEnv({}, () => assert.equal(siteOrigin({ protocol: 'https', get: () => 'qrcard.example' }), 'https://qrcard.example'))
})

test('emails to a customer open the app: orders, contacts, requests, settings', async () => {
  await withEnv(SPLIT, () => {
    const order = buildEmail({ type: 'ORDER', title: 'Order #AB Is Being Printed', body: 'Body.', link: '/orders' })
    assert.ok(hrefs(order.html).includes('https://app.qrcard.dev/orders'))
    assert.ok(hrefs(order.html).includes('https://app.qrcard.dev/settings?section=notifications'))
    const request = buildEmail({ type: 'APPOINTMENT', title: 'New Appointment Request', body: 'Body.', link: '/requests?tab=appointments' })
    assert.ok(hrefs(request.html).includes('https://app.qrcard.dev/requests?tab=appointments'))
    const digest = buildFollowUpDigest([{ contact: { name: 'Bikash', met_at: 'Expo' }, dueDay: '2026-11-23' }])
    assert.ok(hrefs(digest.html).includes('https://app.qrcard.dev/contacts?followUp=due'))
    // Nothing in a customer email points at the site's or the admin panel's address.
    for (const mail of [order, request, digest]) {
      for (const href of hrefs(mail.html)) assert.ok(!href.startsWith('https://qrcard.dev') && !href.startsWith('https://admin.qrcard.dev'), href)
    }
  })
  await withEnv(SINGLE, () => {
    const order = buildEmail({ type: 'ORDER', title: 'Order #AB Is Being Printed', body: 'Body.', link: '/orders' })
    assert.ok(hrefs(order.html).includes('https://qrcard.example/orders'))
  })
})

test('the visitor\'s appointment email opens the business\'s public page on the site', async () => {
  const { emailVisitor } = require('../modules/appointments/appointment.service')
  assert.equal(typeof emailVisitor, 'function', 'appointment.service exports emailVisitor')
  const appointment = { email: 'visitor@example.com', name: 'Visitor', service: 'Consultation', preferred_at: new Date('2026-12-01T05:00:00Z'), proposed_at: null, owner_note: '', token: 'a'.repeat(48) }
  const owner = { username: 'asha', profile: { full_name: 'Asha KC', company: 'Asha Studio' } }
  const quiet = console.log
  console.log = () => {}
  try {
    await withEnv({ ...SPLIT, NOTIFY_EMAIL_DRY_RUN: '1' }, async () => {
      const mail = await emailVisitor(appointment, 'confirmed', owner)
      assert.equal(mail.reason, 'dry_run')
      assert.ok(hrefs(mail.html).includes(`https://qrcard.dev/u/asha?appointment=${appointment.token}`), hrefs(mail.html).join(' '))
    })
    await withEnv({ ...SINGLE, NOTIFY_EMAIL_DRY_RUN: '1' }, async () => {
      const mail = await emailVisitor(appointment, 'confirmed', owner)
      assert.ok(hrefs(mail.html).includes(`https://qrcard.example/u/asha?appointment=${appointment.token}`))
    })
  } finally { console.log = quiet }
})

test('payment returns go to the app; team invitation links to the site', async () => {
  const from = (origin) => ({ headers: origin ? { origin } : {} })
  await withEnv(SPLIT, () => {
    for (const origin of ['https://app.qrcard.dev', 'https://qrcard.dev', 'https://admin.qrcard.dev', 'https://evil.example', undefined]) {
      assert.equal(surfaceBaseUrl('app', from(origin)), 'https://app.qrcard.dev', String(origin))
      assert.equal(clientBaseUrl(from(origin)), 'https://qrcard.dev', String(origin))
    }
  })
  await withEnv({ ...SINGLE, CORS_ALLOWED_ORIGINS: 'https://www.qrcard.example' }, () => {
    assert.equal(surfaceBaseUrl('app', from('https://www.qrcard.example')), 'https://www.qrcard.example')
    assert.equal(surfaceBaseUrl('app', from('https://evil.example')), 'https://qrcard.example')
    assert.equal(clientBaseUrl(from(undefined)), 'https://qrcard.example')
  })
})
