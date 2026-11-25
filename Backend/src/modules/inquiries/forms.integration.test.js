/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/inquiries/forms.integration.test.js
 *
 * Inquiry forms and testimonials against the real app and database (a local one only):
 * a form goes live only on publish, submissions are checked against the published form,
 * the owner's inbox is the owner's alone, and the public profile shows a testimonial only
 * with the customer's consent AND the owner's choice, with nothing private in the payload.
 * Everything it creates is deleted at the end. No email is sent.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Before the app loads: each request names its own client address, so the per-address
  // rate limiters stay out of the way except where they are the thing being tested.
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const EVIL = '<img src=x onerror=alert(1)>'

test('inquiry forms and testimonials, end to end', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')

  const made = []
  let server
  let ip = 0

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    const left = await prisma.user.count({ where: { email: { endsWith: `_${tag}@qrcard.test` } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway accounts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function call(actor, method, path, body, address) {
    ip += 1
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Forwarded-For': address || `10.20.${Math.floor(ip / 250)}.${(ip % 250) + 1}`,
        ...(actor?.token ? { Authorization: `Bearer ${actor.token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    const text = await res.text()
    let json = {}
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, data: json.data }
  }

  async function makeUser(label, { role = 'USER', profile_type = 'BUSINESS' } = {}) {
    const username = `fm${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: { email: `${username}_${tag}@qrcard.test`, username, role, is_active: true, is_verified: true, profile: { create: { full_name: `Forms ${label}`, profile_type, notification_prefs: QUIET } } },
    })
    made.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role }) }
  }

  // The owner is told without the request waiting for it, so a count is given a moment to arrive.
  async function settled(read, wanted) {
    let value = await read()
    for (let i = 0; i < 20 && value !== wanted; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      value = await read()
    }
    return value
  }

  const A = await makeUser('a')
  const B = await makeUser('b')
  const admin = await makeUser('adm', { role: 'ADMIN' })

  const FORM = {
    enabled: true,
    title: 'Study Abroad',
    fields: [
      { id: 'country', label: 'Preferred Country', type: 'choice', required: true, options: ['Australia', 'Canada', 'Japan'] },
      { id: 'about', label: 'Tell Us More', type: 'long_text' },
      { id: 'budget', label: 'Budget', type: 'number' },
      { id: 'first', label: 'First Visit?', type: 'yes_no' },
    ],
  }
  const publish = async (actor, business) => {
    const draft = await call(actor, 'PUT', '/api/profile/draft', { business })
    assert.equal(draft.status, 200, draft.text)
    assert.equal((await call(actor, 'POST', '/api/profile/publish')).status, 200)
  }
  const submit = (username, body, address) => call(null, 'POST', `/api/inquiries/public/${username}`, body, address)
  const valid = (answers = {}) => ({ name: 'Maya Gurung', contact: '9812345678', answers: { country: 'Canada', ...answers } })

  await t.test('a form is live only once it is published, and only on a Business profile', async () => {
    assert.equal((await submit(A.username, valid())).json.code, 'not_accepting')
    assert.equal((await call(A, 'PUT', '/api/profile/draft', { business: { inquiry_form: { ...FORM, hack: true } } })).status, 400)
    assert.equal((await call(A, 'PUT', '/api/profile/draft', { business: { inquiry_form: { ...FORM, fields: [{ id: 'c', label: 'Pick', type: 'choice', options: ['One'] }] } } })).status, 400)
    assert.equal((await call(A, 'PUT', '/api/profile/draft', { business: { inquiry_form: FORM } })).status, 200)
    // Drafted, not published: visitors still cannot send, and the public payload has no form.
    assert.equal((await submit(A.username, valid())).status, 403)
    assert.equal((await call(null, 'GET', `/api/profile/public/${A.username}`)).data.business?.inquiry_form, undefined)
    assert.equal((await call(A, 'POST', '/api/profile/publish')).status, 200)
    const shown = (await call(null, 'GET', `/api/profile/public/${A.username}`)).data
    assert.equal(shown.business.inquiry_form.fields.length, 4)
    assert.equal(shown.testimonials, null)

    // The same form on a Personal profile takes nothing.
    const personal = await makeUser('p', { profile_type: 'PERSONAL' })
    await prisma.profile.update({ where: { user_id: personal.id }, data: { business: { inquiry_form: FORM } } })
    assert.equal((await submit(personal.username, valid())).status, 403)
  })

  let inquiryId
  await t.test('a submission is checked against the published form and stored with the labels of the day', async () => {
    const sent = await submit(A.username, valid({ about: `Hello ${EVIL}`, budget: '1,500,000', first: 'no', admin: true, status: 'CLOSED' }))
    assert.equal(sent.status, 201, sent.text)
    assert.deepEqual(sent.data, { received: true })

    const row = await prisma.inquiry.findFirst({ where: { user_id: A.id } })
    inquiryId = row.id
    assert.deepEqual(row.answers, [
      { id: 'country', label: 'Preferred Country', value: 'Canada' },
      { id: 'about', label: 'Tell Us More', value: `Hello ${EVIL}` },
      { id: 'budget', label: 'Budget', value: 1500000 },
      { id: 'first', label: 'First Visit?', value: false },
    ])
    assert.equal(row.status, 'NEW')
    assert.equal(row.is_read, false)
    assert.equal(await settled(() => prisma.notification.count({ where: { user_id: A.id, type: 'INQUIRY' } }), 1), 1)

    // The same thing again, however the number is written, is told it already arrived.
    const again = await submit(A.username, { ...valid({ about: `Hello ${EVIL}`, budget: '1,500,000', first: 'no' }), contact: '+977 981-2345678' })
    assert.deepEqual([again.status, again.json.code], [409, 'duplicate'])

    for (const [body, key, code] of [
      [{ ...valid(), name: ' ' }, 'name', 'required'],
      [{ ...valid(), contact: 'call me' }, 'contact', 'contact'],
      [{ name: 'M', contact: '9812345678', answers: {} }, 'country', 'required'],
      [valid({ country: 'Nepal' }), 'country', 'option'],
      [valid({ budget: 'a lot' }), 'budget', 'number'],
      [valid({ first: 'maybe' }), 'first', 'yes_no'],
      [valid({ about: 'x'.repeat(1001) }), 'about', 'too_long'],
    ]) {
      const res = await submit(A.username, body)
      assert.equal(res.status, 400, res.text)
      assert.equal(res.json.code, 'invalid_answers')
      assert.equal(res.json.errors[key].code, code, `${key}: ${res.text}`)
    }
    // Shapes that are refused before the form is even looked at.
    for (const body of [undefined, { ...valid(), extra: 1 }, valid({ about: { html: '<b>' } }), valid({ about: 'x'.repeat(4001) }), { name: 'M', contact: '9812345678', answers: [] }]) {
      assert.equal((await submit(A.username, body)).status, 400)
    }
    assert.equal((await submit(`nobody_${tag}`, valid())).status, 404)
    assert.equal(await prisma.inquiry.count({ where: { user_id: A.id } }), 1, 'nothing invalid was stored')
  })

  await t.test('a card its team switched off takes no inquiries (410), and a deactivated account is a 404', async () => {
    const member = await makeUser('off')
    await prisma.profile.update({ where: { user_id: member.id }, data: { business: { inquiry_form: FORM } } })
    assert.equal((await submit(member.username, valid())).status, 201)
    await prisma.team.create({
      data: {
        name: `Forms Team ${tag}`, slug: `forms-${tag}`, owner_id: A.id,
        members: { create: [{ user_id: member.id, name: 'Off', email: `off_${tag}@qrcard.test`, status: 'DEACTIVATED', joined_at: new Date() }] },
      },
    })
    const refused = await submit(member.username, valid({ about: 'second' }))
    assert.deepEqual([refused.status, refused.json.code], [410, 'inactive_card'])
    assert.equal(await prisma.inquiry.count({ where: { user_id: member.id } }), 1)

    await prisma.user.update({ where: { id: member.id }, data: { is_active: false } })
    assert.equal((await submit(member.username, valid({ about: 'third' }))).status, 404)
  })

  await t.test('the public form is rate limited per visitor address', async () => {
    const statuses = []
    for (let i = 0; i < 6; i += 1) statuses.push((await submit(B.username, valid(), '10.99.0.7')).status)
    // B has no form: the first five are refused on their merits, the sixth by the limiter.
    assert.deepEqual(statuses, [403, 403, 403, 403, 403, 429])
  })

  await t.test('the inbox belongs to its owner: list, search, update, export, delete', async () => {
    assert.equal((await call(null, 'GET', '/api/inquiries')).status, 401)
    const list = await call(A, 'GET', '/api/inquiries')
    assert.equal(list.data.items.length, 1)
    assert.deepEqual([list.data.unread_count, list.data.counts.NEW, list.data.enabled, list.data.is_business], [1, 1, true, true])
    assert.equal((await call(A, 'GET', '/api/inquiries/summary')).data.unread_inquiries, 1)
    assert.equal((await call(A, 'GET', '/api/inquiries?q=98123')).data.items.length, 1)
    assert.equal((await call(A, 'GET', '/api/inquiries?q=nobody')).data.items.length, 0)
    assert.equal((await call(A, 'GET', '/api/inquiries?status=CLOSED')).data.items.length, 0)

    for (const stranger of [B, admin]) {
      assert.equal((await call(stranger, 'GET', `/api/inquiries/${inquiryId}`)).status, 404)
      assert.equal((await call(stranger, 'PATCH', `/api/inquiries/${inquiryId}`, { status: 'CLOSED' })).status, 404)
      assert.equal((await call(stranger, 'DELETE', `/api/inquiries/${inquiryId}`)).status, 404)
      assert.equal((await call(stranger, 'GET', '/api/inquiries')).data.items.length, 0)
      assert.ok(!(await call(stranger, 'GET', '/api/inquiries/export')).text.includes('Maya'))
    }

    const updated = await call(A, 'PATCH', `/api/inquiries/${inquiryId}`, { status: 'CONTACTED', owner_note: ' Called back. ', is_read: true })
    assert.deepEqual([updated.data.status, updated.data.owner_note, updated.data.is_read], ['CONTACTED', 'Called back.', true])
    // The visitor's own words and identity are not the owner's to change.
    for (const body of [{}, { status: 'DONE' }, { answers: [] }, { name: 'X' }, { contact: '1' }, { user_id: B.id, status: 'NEW' }, { owner_note: 'x'.repeat(1001) }]) {
      assert.equal((await call(A, 'PATCH', `/api/inquiries/${inquiryId}`, body)).status, 400, JSON.stringify(body).slice(0, 40))
    }
    const stored = await prisma.inquiry.findUnique({ where: { id: inquiryId } })
    assert.deepEqual([stored.name, stored.contact, stored.user_id, stored.answers.length], ['Maya Gurung', '9812345678', A.id, 4])

    // The owner rewords the form: the stored answer keeps the old label, new ones get the new one.
    await publish(A, { inquiry_form: { ...FORM, fields: [{ ...FORM.fields[0], label: 'Where To?' }] } })
    assert.equal((await submit(A.username, { name: 'Hari', contact: 'hari@example.com', answers: { country: 'Japan', about: 'dropped now' } })).status, 201)
    const csv = (await call(A, 'GET', '/api/inquiries/export')).data
    assert.equal(csv.count, 2)
    assert.equal(csv.csv.charCodeAt(0), 0xfeff)
    assert.ok(csv.csv.includes('"Where To?"') && csv.csv.includes('"Preferred Country"'))
    assert.ok(!csv.csv.includes('dropped now'))

    assert.equal((await call(A, 'POST', '/api/inquiries/read-all')).data.updated, 1)
    assert.equal((await call(A, 'DELETE', `/api/inquiries/${inquiryId}`)).status, 200)
    assert.equal((await call(A, 'GET', `/api/inquiries/${inquiryId}`)).status, 404)
  })

  await t.test('a testimonial needs the customer\'s tick AND the owner\'s choice; the public payload carries nothing private', async () => {
    await publish(A, { feedback_enabled: true, testimonials_enabled: true, testimonials_average: true })
    const send = (body) => call(null, 'POST', `/api/feedback/public/${A.username}`, body)
    for (const body of [
      { rating: 5, comment: 'Helpful counselling.', name: 'Private Real Name', contact: '9811111111', may_publish: true, display_name: 'Sita S.' },
      { rating: 5, comment: 'Secret praise.', name: 'Quiet Person', contact: '9822222222' },
      { rating: 4, may_publish: true, display_name: 'Stars Only' },
      { rating: 5, comment: `Anonymous ${EVIL}`, may_publish: true },
      { rating: 1, comment: 'Trying to publish myself', is_published: true, published_at: '2020-01-01', display_name: 'Sneaky' },
    ]) {
      assert.equal((await send(body)).status, 201)
    }
    assert.equal((await send({ rating: 5, may_publish: 'yes' })).status, 400)

    const rows = await prisma.feedback.findMany({ where: { user_id: A.id } })
    const by = (start) => rows.find((row) => (row.comment || '').startsWith(start))
    const [consented, secret, anon, sneaky] = [by('Helpful'), by('Secret'), by('Anonymous'), by('Trying')]
    const stars = rows.find((row) => !row.comment)
    assert.ok(rows.every((row) => row.is_published === false && row.published_at === null), 'sending never publishes')
    assert.deepEqual([secret.may_publish, secret.display_name, sneaky.may_publish, sneaky.display_name], [false, null, false, null])
    assert.equal((await call(null, 'GET', `/api/profile/public/${A.username}`)).data.testimonials, null)

    const setPublished = (actor, id, published, extra = {}) => call(actor, 'PATCH', `/api/feedback/${id}/publish`, { published, ...extra })
    assert.deepEqual([(await setPublished(A, secret.id, true)).status, (await setPublished(A, secret.id, true)).json.code], [403, 'no_consent'])
    assert.equal((await setPublished(A, sneaky.id, true)).status, 403)
    assert.deepEqual([(await setPublished(A, stars.id, true)).status, (await setPublished(A, stars.id, true)).json.code], [400, 'no_comment'])
    assert.equal((await setPublished(A, consented.id, true, { comment: 'Edited by the owner' })).status, 400)
    assert.equal((await setPublished(B, consented.id, true)).status, 404)
    assert.equal((await setPublished(admin, consented.id, true)).status, 404)
    assert.equal((await setPublished(null, consented.id, true)).status, 401)
    assert.equal((await setPublished(A, consented.id, true)).status, 200)
    assert.equal((await setPublished(A, anon.id, true)).status, 200)

    const shown = await call(null, 'GET', `/api/profile/public/${A.username}`)
    const { items, summary } = shown.data.testimonials
    assert.equal(items.length, 2)
    for (const item of items) assert.deepEqual(Object.keys(item).sort(), ['comment', 'display_name', 'month', 'rating', 'year'])
    assert.deepEqual(items.map((item) => item.display_name).sort(), [null, 'Sita S.'].sort())
    // Five ratings in all (5, 5, 4, 5, 1): the average is of ALL of them, not of the two shown.
    assert.deepEqual(summary, { average: 4, count: 5, months: 12 })
    for (const secretText of ['Private Real Name', 'Quiet Person', '9811111111', '9822222222', 'Secret praise', 'Trying to publish', 'Stars Only', 'Sneaky', consented.id, anon.id, secret.id]) {
      assert.ok(!shown.text.includes(secretText), `the public profile shows ${secretText}`)
    }
    // The comment is stored and sent exactly as typed: text, for the page to show as text.
    assert.equal(items.find((item) => item.display_name === null).comment, `Anonymous ${EVIL}`)

    // One rating fewer than five: no number at all.
    assert.equal((await call(A, 'DELETE', `/api/feedback/${sneaky.id}`)).status, 200)
    assert.equal((await call(null, 'GET', `/api/profile/public/${A.username}`)).data.testimonials.summary, null)

    // The owner's own list says what may be shown and what is.
    const mine = (await call(A, 'GET', '/api/feedback?limit=50')).data
    assert.deepEqual([mine.published_count, mine.published_max, mine.testimonials_enabled], [2, 12, true])
    const listed = mine.items.find((item) => item.id === secret.id)
    assert.deepEqual([listed.may_publish, listed.can_publish, listed.is_published], [false, false, false])

    // The words and the rating were never changed by any of this.
    const after = await prisma.feedback.findUnique({ where: { id: consented.id } })
    assert.deepEqual([after.comment, after.rating, after.name], ['Helpful counselling.', 5, 'Private Real Name'])
  })

  await t.test('at most 12 are shown; an admin can take one down but never put one up', async () => {
    const extra = await prisma.feedback.createManyAndReturn({ data: Array.from({ length: 11 }, (_, i) => ({ user_id: A.id, rating: 5, comment: `Bulk ${i}`, may_publish: true })) })
    const statuses = []
    for (const row of extra) statuses.push((await call(A, 'PATCH', `/api/feedback/${row.id}/publish`, { published: true })).status)
    assert.deepEqual(statuses, [...Array(10).fill(200), 409])
    assert.equal((await call(null, 'GET', `/api/profile/public/${A.username}`)).data.testimonials.items.length, 12)

    const target = extra[0].id
    assert.equal((await call(A, 'PATCH', `/api/admin/feedback/${target}/unpublish`)).status, 403)
    assert.equal((await call(null, 'PATCH', `/api/admin/feedback/${target}/unpublish`)).status, 401)
    assert.equal((await call(A, 'GET', `/api/admin/feedback/published?user_id=${A.id}`)).status, 403)
    assert.equal((await call(admin, 'GET', `/api/admin/feedback/published?user_id=${A.id}`)).data.items.length, 12)
    assert.equal((await call(admin, 'PATCH', '/api/admin/feedback/nope/unpublish')).status, 404)
    const down = await call(admin, 'PATCH', `/api/admin/feedback/${target}/unpublish`)
    assert.deepEqual([down.status, down.data.is_published], [200, false])
    const shown = await call(null, 'GET', `/api/profile/public/${A.username}`)
    assert.equal(shown.data.testimonials.items.length, 11)
    assert.ok(!shown.text.includes('Bulk 0"'))
    const row = await prisma.feedback.findUnique({ where: { id: target } })
    assert.deepEqual([row.comment, row.may_publish, row.is_published], ['Bulk 0', true, false])
    assert.equal(await settled(() => prisma.notification.count({ where: { user_id: A.id, type: 'ACCOUNT' } }), 1), 1)

    // Switched off by the owner: nothing is shown, whatever is marked.
    await publish(A, { feedback_enabled: true })
    assert.equal((await call(null, 'GET', `/api/profile/public/${A.username}`)).data.testimonials, null)
  })
})
