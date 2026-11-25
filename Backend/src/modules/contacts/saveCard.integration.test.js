/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/contacts/saveCard.integration.test.js
 *
 * "Save to My QRCard" against the real app and a local database: the saved contact holds
 * public fields only (a number kept on request or hidden never reaches the saver, even one
 * the saver was personally approved to see), saving twice stores one contact and counts one
 * event, your own card is refused, and an unknown, private, deactivated or switched-off card
 * cannot be saved. Everything created is deleted at the end.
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
const { contactFromPublicProfile, saveCardSchema } = require('./saveCard')

const tag = crypto.randomBytes(4).toString('hex')
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('the contact is made from the public payload and nothing else', () => {
  assert.deepEqual(
    contactFromPublicProfile({ username: 'sita', full_name: ' Sita Rai ', job_title: 'Dentist', company: 'Smile Clinic', public_email: null, phone: null, whatsapp: '+9779800000000', address: 'Patan', bio: 'x' }),
    { name: 'Sita Rai', role: 'Dentist', company: 'Smile Clinic', email: null, phone: null },
  )
  assert.deepEqual(
    contactFromPublicProfile({ username: 'sita', full_name: null, job_title: '', company: null, public_email: 'sita@example.com', phone: '9800000001' }),
    { name: 'sita', role: null, company: null, email: 'sita@example.com', phone: '9800000001' },
  )
  assert.equal(contactFromPublicProfile({ username: 'a', full_name: 'x'.repeat(300) }).name.length, 100)
})

test('the request: a username, an optional place and note, nothing else', () => {
  assert.equal(saveCardSchema.safeParse({ username: 'sita' }).success, true)
  assert.deepEqual(saveCardSchema.parse({ username: ' sita ', met_at: ' Expo ', note: '' }), { username: 'sita', met_at: 'Expo', note: '' })
  for (const body of [{}, { username: '' }, { username: 'sita', phone: '98' }, { username: 'sita', saved_user_id: 'x' }, { username: 'sita', met_at: 'x'.repeat(121) }, { username: 'sita', note: 'x'.repeat(501) }, { username: 'sita', source: 'VIP' }]) {
    assert.equal(saveCardSchema.safeParse(body).success, false, JSON.stringify(body))
  }
})

test('Save to My QRCard, end to end', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')

  const made = []
  const madeTeams = []
  let server
  t.after(async () => {
    // The server is closed whatever happens to the clean-up, so a database that cannot be
    // reached fails this file instead of leaving its process (and the whole run) hanging.
    try {
      await prisma.team.deleteMany({ where: { id: { in: madeTeams } } })
      await prisma.user.deleteMany({ where: { id: { in: made } } })
    } finally {
      server.closeAllConnections?.()
      await new Promise((resolve) => server.close(resolve))
      await prisma.$disconnect().catch(() => {})
    }
  })
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label, profile = {}, user = {}) {
    const username = `sc${label}_${tag}`
    const row = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role: 'USER', is_active: true, is_verified: true, ...user, profile: { create: { full_name: `Card ${label}`, notification_prefs: QUIET, ...profile } } },
    })
    made.push(row.id)
    return { id: row.id, username, token: signToken({ id: row.id, username, role: 'USER', token_version: row.token_version }) }
  }

  let clients = 0
  async function call(actor, method, path, body) {
    clients += 1
    const headers = { 'x-forwarded-for': `10.88.0.${clients % 250}`, 'user-agent': BROWSER }
    if (actor?.token) headers.authorization = `Bearer ${actor.token}`
    if (method !== 'GET') headers['content-type'] = 'application/json'
    const res = await fetch(base + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, data: json?.data }
  }
  const show = (res) => `${res.status} ${res.text.slice(0, 200)}`
  const save = (actor, body) => call(actor, 'POST', '/api/contacts/save-card', body)
  const saves = (ownerId) => prisma.scanEvent.count({ where: { user_id: ownerId, event_type: 'CONTACT_SAVE' } })

  const saver = await makeUser('saver')
  const other = await makeUser('other')
  const open = await makeUser('open', {
    full_name: 'Open Person', job_title: 'Architect', company: 'Open Studio', phone: '9811111101', public_email: 'open@example.com',
    address: 'Secret Lane 5', bio: 'Private-ish bio', whatsapp: '+9779811111199',
  })
  const onRequest = await makeUser('req', { full_name: 'Request Person', phone: '9822222202', public_email: 'req@example.com', privacy: { phone: 'request', public_email: 'hidden' } })
  const hidden = await makeUser('hid', { full_name: 'Hidden Person', phone: '9833333303', privacy: { phone: 'hidden' } })

  await t.test('signed in only, and a well-formed request', async () => {
    assert.equal((await save(null, { username: open.username })).status, 401)
    assert.equal((await save(saver, {})).status, 400)
    assert.equal((await save(saver, { username: open.username, phone: '9800000000' })).status, 400, 'the saver cannot send in fields of their own')
    assert.equal(await prisma.contact.count({ where: { user_id: saver.id } }), 0)
  })

  await t.test('a public card: name, role, company and what is shown to everyone', async () => {
    const res = await save(saver, { username: open.username, met_at: 'Design Expo', note: 'Talked about the new office' })
    assert.equal(res.status, 201, show(res))
    assert.equal(res.data.already, false)
    const row = await prisma.contact.findUnique({ where: { id: res.data.contact.id } })
    assert.deepEqual(
      [row.user_id, row.saved_user_id, row.name, row.role, row.company, row.phone, row.email, row.source, row.met_at, row.note, row.is_new, row.follow_up_at],
      [saver.id, open.id, 'Open Person', 'Architect', 'Open Studio', '9811111101', 'open@example.com', 'Saved card', 'Design Expo', 'Talked about the new office', false, null],
    )
    assert.deepEqual(row.tags, [])
    assert.deepEqual([res.data.contact.source, res.data.contact.savedCard, res.data.contact.savedUsername], ['Saved card', true, open.username])
    // Nothing else of the profile travelled with it.
    assert.ok(!JSON.stringify(row).includes('Secret Lane') && !JSON.stringify(row).includes('9811111199'))
    // The saver's own list links it to the live card; the account id is not sent.
    const list = await call(saver, 'GET', '/api/contacts')
    const mine = list.data.find((c) => c.id === row.id)
    assert.deepEqual([mine.savedCard, mine.savedUsername], [true, open.username])
    assert.ok(!list.text.includes(open.id))
  })

  await t.test('a phone kept on request or hidden never lands in the saver\'s contact', async () => {
    // Even an approved request of the saver's own does not open it here: only public fields are copied.
    await prisma.accessRequest.create({ data: { user_id: onRequest.id, name: 'Card saver', contact: '9800000000', status: 'APPROVED', token: crypto.randomBytes(24).toString('hex') } })
    for (const [owner, name] of [[onRequest, 'Request Person'], [hidden, 'Hidden Person']]) {
      const res = await save(saver, { username: owner.username })
      assert.equal(res.status, 201, show(res))
      const row = await prisma.contact.findUnique({ where: { id: res.data.contact.id } })
      assert.deepEqual([row.name, row.phone], [name, null])
      assert.ok(!res.text.includes('98222222') && !res.text.includes('98333333'))
    }
    const kept = await prisma.contact.findFirst({ where: { user_id: saver.id, saved_user_id: onRequest.id } })
    assert.equal(kept.email, null, 'a hidden email is not copied either')
    assert.ok(!(await call(saver, 'GET', '/api/contacts')).text.match(/9822222202|9833333303|req@example\.com/))
  })

  await t.test('saving the same card again stores nothing new and counts one event', async () => {
    assert.equal(await saves(open.id), 1)
    const before = await prisma.contact.findFirst({ where: { user_id: saver.id, saved_user_id: open.id } })
    const again = await save(saver, { username: open.username, met_at: 'Somewhere else', note: 'Changed' })
    assert.equal(again.status, 200, show(again))
    assert.deepEqual([again.data.already, again.data.contact.id], [true, before.id])
    const burst = await Promise.all([1, 2, 3, 4].map(() => save(saver, { username: open.username })))
    assert.deepEqual(burst.map((r) => [r.status, r.data.already]), Array(4).fill([200, true]))
    const after = await prisma.contact.findMany({ where: { user_id: saver.id, saved_user_id: open.id } })
    assert.equal(after.length, 1)
    assert.deepEqual([after[0].met_at, after[0].note, after[0].updated_at.getTime()], ['Design Expo', 'Talked about the new office', before.updated_at.getTime()])
    assert.equal(await saves(open.id), 1)

    // Four taps at once on a card not saved before: one contact, one event.
    const fresh = await makeUser('fresh')
    const taps = await Promise.all([1, 2, 3, 4].map(() => save(saver, { username: fresh.username })))
    assert.deepEqual(taps.map((r) => r.status).sort(), [200, 200, 200, 201])
    assert.equal(await prisma.contact.count({ where: { user_id: saver.id, saved_user_id: fresh.id } }), 1)
    assert.equal(await saves(fresh.id), 1)

    // Somebody else saving the same card is their own contact and their own event.
    assert.equal((await save(other, { username: open.username })).status, 201)
    assert.equal(await saves(open.id), 2)
    // The owner's analytics row does not say who: no account id, only a hashed visitor key.
    const events = await prisma.scanEvent.findMany({ where: { user_id: open.id, event_type: 'CONTACT_SAVE' } })
    assert.equal(new Set(events.map((e) => e.visitor_key)).size, 2)
    for (const event of events) assert.ok(!JSON.stringify(event).includes(saver.id) && !JSON.stringify(event).includes(other.id))
  })

  await t.test('your own card, and cards that are not there to save', async () => {
    const own = await save(saver, { username: saver.username })
    assert.equal(own.status, 400, show(own))
    assert.equal(own.json.code, 'own_card')
    assert.equal(await saves(saver.id), 0)

    const privateCard = await makeUser('priv', { is_public: false })
    const deactivated = await makeUser('gone', {}, { is_active: false })
    for (const username of [`nobody_${tag}`, privateCard.username, deactivated.username]) {
      const res = await save(saver, { username })
      assert.equal(res.status, 404, `${username}: ${show(res)}`)
    }

    const off = await makeUser('off')
    const team = await prisma.team.create({
      data: {
        name: `Save Team ${tag}`, slug: `save-team-${tag}`, owner_id: other.id,
        members: { create: [
          { user_id: off.id, name: 'Card off', email: `${off.username}@qrcard.test`, status: 'DEACTIVATED', joined_at: new Date() },
          // Invited, not joined: the company's reduced card at this address is not a person's card.
          { name: 'Not Yet', email: `notyet_${tag}@qrcard.test`, status: 'INVITED', card_slug: `sc-notyet-${tag}` },
        ] },
      },
    })
    madeTeams.push(team.id)
    const refused = await save(saver, { username: off.username })
    assert.equal(refused.status, 410, show(refused))
    assert.equal(refused.json.code, 'inactive_card')
    assert.equal((await save(saver, { username: `sc-notyet-${tag}` })).status, 404)

    const total = await prisma.contact.count({ where: { user_id: saver.id } })
    assert.equal(total, 4, 'only the four cards saved above')
    assert.equal(await prisma.scanEvent.count({ where: { user_id: { in: [privateCard.id, deactivated.id, off.id] } } }), 0)
  })

  await t.test('a saved card whose account is gone keeps the contact and loses the link', async () => {
    await prisma.user.update({ where: { id: hidden.id }, data: { is_active: false } })
    const list = await call(saver, 'GET', '/api/contacts')
    const row = list.data.find((c) => c.name === 'Hidden Person')
    assert.deepEqual([row.savedCard, row.savedUsername], [true, ''])
  })
})
