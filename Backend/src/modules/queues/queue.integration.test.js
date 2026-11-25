/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/queues/queue.integration.test.js
 *
 * Queue tokens end to end against the real app and a local database: numbering when twenty
 * people join in the same instant, Call Next tapped several times at once, the day turning
 * over in Nepal time, the refusals (closed, full, same phone, not a business, switched-off
 * card, someone else's queue), and that the public answers hold numbers and counts only.
 * Everything created is deleted at the end.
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
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

test('queue tokens: numbering, calling, the day, refusals and privacy', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const service = require('./queue.service')
  const rules = require('./queue.rules')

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

  async function makeUser(label, profile = {}) {
    const username = `qu${label}_${tag}`
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role: 'USER', is_active: true, is_verified: true, profile: { create: { full_name: `Queue ${label}`, company: `Clinic ${label}`, profile_type: 'BUSINESS', notification_prefs: QUIET, ...profile } } },
    })
    made.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role: 'USER', token_version: user.token_version }) }
  }

  let clients = 0
  async function call(actor, method, path, body, ip) {
    clients += 1
    const headers = { 'x-forwarded-for': ip || `10.77.${(clients >> 8) & 255}.${clients & 255}` }
    if (actor?.token) headers.authorization = `Bearer ${actor.token}`
    if (method !== 'GET') headers['content-type'] = 'application/json'
    const res = await fetch(base + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, json, text, data: json?.data }
  }
  const show = (res) => `${res.status} ${res.text.slice(0, 200)}`

  const A = await makeUser('a')
  const B = await makeUser('b')
  const personal = await makeUser('p', { profile_type: 'PERSONAL' })

  const newQueue = async (owner, body = {}) => {
    const res = await call(owner, 'POST', '/api/queues', { name: 'OPD', ...body })
    assert.equal(res.status, 201, show(res))
    const opened = await call(owner, 'PATCH', `/api/queues/${res.data.id}`, { is_open: true })
    assert.equal(opened.status, 200, show(opened))
    return res.data.id
  }
  const join = (owner, queueId, body, ip) => call(null, 'POST', `/api/queues/public/${owner.username}/${queueId}/join`, body, ip)

  await t.test('owner: create, limits, settings, and only for a Business profile', async () => {
    assert.equal((await call(null, 'GET', '/api/queues')).status, 401)
    assert.equal((await call(null, 'POST', '/api/queues', { name: 'X' })).status, 401)
    const refused = await call(personal, 'POST', '/api/queues', { name: 'OPD' })
    assert.equal(refused.status, 403, show(refused))
    assert.equal(refused.json.code, 'business_only')

    for (const body of [{}, { name: '' }, { name: 'x'.repeat(41) }, { name: 'OPD', minutes_per_person: 0 }, { name: 'OPD', minutes_per_person: 2.5 }, { name: 'OPD', max_waiting: 501 }, { name: 'OPD', user_id: B.id }]) {
      assert.equal((await call(A, 'POST', '/api/queues', body)).status, 400, JSON.stringify(body))
    }
    const created = await call(A, 'POST', '/api/queues', { name: '  Billing Counter ' })
    assert.equal(created.status, 201, show(created))
    assert.deepEqual([created.data.name, created.data.is_open, created.data.minutes_per_person, created.data.max_waiting], ['Billing Counter', false, 5, 50])

    // Three at most, even when the taps arrive together.
    const more = await Promise.all([1, 2, 3, 4].map((n) => call(A, 'POST', '/api/queues', { name: `Extra ${n}` })))
    assert.deepEqual(more.map((r) => r.status).sort(), [201, 201, 409, 409])
    assert.equal(more.find((r) => r.status === 409).json.code, 'queue_limit')
    const list = await call(A, 'GET', '/api/queues')
    assert.equal(list.data.queues.length, 3)
    assert.equal(list.data.is_business, true)

    const id = created.data.id
    const changed = await call(A, 'PATCH', `/api/queues/${id}`, { name: 'Billing', minutes_per_person: 8, note: 'Keep your bill ready', max_waiting: 10, is_open: true })
    assert.equal(changed.status, 200, show(changed))
    assert.deepEqual(changed.data.queue, { id, name: 'Billing', is_open: true, note: 'Keep your bill ready', minutes_per_person: 8, max_waiting: 10 })
    for (const body of [{}, { minutes_per_person: 121 }, { is_open: 'yes' }, { user_id: B.id }, { note: 'x'.repeat(161) }]) {
      assert.equal((await call(A, 'PATCH', `/api/queues/${id}`, body)).status, 400, JSON.stringify(body))
    }
    // Someone else's queue, and an id that is not one, are both "not found".
    assert.equal((await call(B, 'PATCH', `/api/queues/${id}`, { name: 'Mine now' })).status, 404)
    assert.equal((await call(B, 'GET', `/api/queues/${id}`)).status, 404)
    assert.equal((await call(B, 'POST', `/api/queues/${id}/action`, { action: 'serve' })).status, 404)
    assert.equal((await call(B, 'POST', `/api/queues/${id}/tickets`, { name: 'X' })).status, 404)
    assert.equal((await call(A, 'GET', '/api/queues/nope')).status, 404)
    assert.equal((await prisma.queue.findUnique({ where: { id } })).name, 'Billing')

    for (const queue of list.data.queues) assert.equal((await call(A, 'DELETE', `/api/queues/${queue.id}`)).status, 200)
    assert.equal((await call(A, 'DELETE', `/api/queues/${id}`)).status, 404)
    assert.equal(await prisma.queue.count({ where: { user_id: A.id } }), 0)
  })

  await t.test('twenty people joining at the same instant get the numbers 1 to 20', async () => {
    const id = await newQueue(A)
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => join(A, id, { name: `Person ${i}`, phone: `98410000${String(i).padStart(2, '0')}` })))
    assert.deepEqual(results.map((r) => r.status), Array(20).fill(201), results.map(show).join('\n'))
    assert.deepEqual(results.map((r) => r.data.number).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1))
    assert.equal(new Set(results.map((r) => r.data.token)).size, 20)
    // Each was told a place that matches their number.
    for (const r of results) assert.equal(r.data.ahead, r.data.number - 1)
    const stored = await prisma.queueTicket.findMany({ where: { queue_id: id }, orderBy: { number: 'asc' } })
    assert.deepEqual(stored.map((row) => row.number), Array.from({ length: 20 }, (_, i) => i + 1))
    await prisma.queue.delete({ where: { id } })
  })

  await t.test('Call Next tapped five times at once moves the queue on by exactly one person', async () => {
    const id = await newQueue(A)
    for (let i = 1; i <= 4; i += 1) assert.equal((await join(A, id, { name: `Person ${i}` })).status, 201)
    const action = (body) => call(A, 'POST', `/api/queues/${id}/action`, body)

    assert.equal((await action({ action: 'call_next' })).status, 400, 'the console must say what it saw')
    let taps = await Promise.all(Array.from({ length: 5 }, () => action({ action: 'call_next', current: null })))
    assert.deepEqual(taps.map((r) => r.status).sort(), [200, 409, 409, 409, 409], taps.map(show).join('\n'))
    assert.equal(taps.find((r) => r.status === 409).json.code, 'changed')
    let state = (await call(A, 'GET', `/api/queues/${id}`)).data
    assert.equal(state.current.number, 1)
    assert.deepEqual(state.waiting.map((ticket) => ticket.number), [2, 3, 4])

    // And again from person 1: only one tap wins, 2 is called, 3 and 4 are still waiting.
    taps = await Promise.all(Array.from({ length: 5 }, () => action({ action: 'call_next', current: state.current.id })))
    assert.deepEqual(taps.map((r) => r.status).sort(), [200, 409, 409, 409, 409])
    const won = taps.find((r) => r.status === 200).data
    assert.equal(won.called, 2)
    state = (await call(A, 'GET', `/api/queues/${id}`)).data
    assert.deepEqual([state.current.number, state.waiting.map((ticket) => ticket.number), state.served], [2, [3, 4], 1])
    assert.equal(await prisma.queueTicket.count({ where: { queue_id: id, status: 'CALLED' } }), 1)

    // Undo that call: 1 is being served again and 2 is back at the front.
    const undone = await action({ action: 'undo', steps: won.undo })
    assert.equal(undone.status, 200, show(undone))
    assert.deepEqual([undone.data.current.number, undone.data.waiting.map((ticket) => ticket.number)], [1, [2, 3, 4]])
    assert.equal((await action({ action: 'undo', steps: won.undo })).status, 409, 'an undo works once')

    // Skip, bring back, recall, serve, walk-in, remove.
    const skipped = await action({ action: 'skip' })
    assert.deepEqual([skipped.data.current, skipped.data.skipped.map((ticket) => ticket.number)], [null, [1]])
    assert.equal((await action({ action: 'skip' })).status, 409)
    const back = await action({ action: 'call_ticket', current: null, ticket_id: skipped.data.skipped[0].id })
    assert.equal(back.data.current.number, 1)
    const firstCall = (await prisma.queueTicket.findFirst({ where: { queue_id: id, number: 1 } })).called_at
    await new Promise((resolve) => setTimeout(resolve, 15))
    assert.equal((await action({ action: 'recall' })).status, 200)
    assert.ok((await prisma.queueTicket.findFirst({ where: { queue_id: id, number: 1 } })).called_at > firstCall)
    assert.equal((await action({ action: 'serve' })).data.current, null)
    const walkIn = await call(A, 'POST', `/api/queues/${id}/tickets`, { name: 'No Phone' })
    assert.equal(walkIn.status, 201, show(walkIn))
    assert.equal(walkIn.data.ticket.number, 5)
    const removed = await action({ action: 'remove', ticket_id: walkIn.data.ticket.id })
    assert.deepEqual(removed.data.waiting.map((ticket) => ticket.number), [2, 3, 4])
    // A ticket of another queue cannot be reached through this one.
    const other = await newQueue(B)
    const foreign = await join(B, other, {})
    const foreignRow = await prisma.queueTicket.findUnique({ where: { token: foreign.data.token } })
    assert.equal((await action({ action: 'remove', ticket_id: foreignRow.id })).status, 404)
    assert.equal((await prisma.queueTicket.findUnique({ where: { id: foreignRow.id } })).status, 'WAITING')
    await prisma.queue.deleteMany({ where: { id: { in: [id, other] } } })
  })

  await t.test('closed, full, the same phone, the same browser, not a business, another profile', async () => {
    const id = await newQueue(A, { max_waiting: 2, minutes_per_person: 10 })
    const first = await join(A, id, { name: 'One', phone: '9841000001' })
    assert.equal(first.status, 201, show(first))
    // The same phone again: refused, and it is not told the other ticket's token.
    const samePhone = await join(A, id, { phone: '+977 984-1000001' })
    assert.equal(samePhone.status, 409, show(samePhone))
    assert.equal(samePhone.json.code, 'already_in_queue')
    assert.ok(!samePhone.text.includes(first.data.token))
    // The same browser (it sends the token it holds): its own ticket back, no second number.
    const again = await join(A, id, { ticket: first.data.token })
    assert.equal(again.status, 200, show(again))
    assert.deepEqual([again.data.number, again.data.token, again.data.created], [1, first.data.token, false])

    assert.equal((await join(A, id, { name: 'Two' })).status, 201)
    const full = await join(A, id, { name: 'Three' })
    assert.equal(full.status, 409, show(full))
    assert.equal(full.json.code, 'full')
    const status = await call(null, 'GET', `/api/queues/public/${A.username}`)
    assert.deepEqual([status.data.queues[0].full, status.data.queues[0].waiting, status.data.queues[0].estimate], [true, 2, { min: 15, max: 25 }])

    // Closing stops new people; the two already in line are still served, and can still follow their ticket.
    assert.equal((await call(A, 'PATCH', `/api/queues/${id}`, { is_open: false, max_waiting: 50 })).status, 200)
    const closed = await join(A, id, { name: 'Late' })
    assert.equal(closed.status, 409)
    assert.equal(closed.json.code, 'closed')
    assert.deepEqual((await call(null, 'GET', `/api/queues/public/${A.username}`)).data.queues, [])
    const called = await call(A, 'POST', `/api/queues/${id}/action`, { action: 'call_next', current: null })
    assert.equal(called.data.current.number, 1)
    const mine = await call(null, 'GET', `/api/queues/public/ticket/${first.data.token}`)
    assert.deepEqual([mine.status, mine.data.status, mine.data.queue.is_open], [200, 'CALLED', false])

    // Bad input, wrong places.
    assert.equal((await join(A, id, { phone: 'not a phone' })).status, 400)
    assert.equal((await join(A, id, { name: 'x'.repeat(61) })).status, 400)
    assert.equal((await join(A, id, { name: 'Y', status: 'CALLED' })).status, 400)
    assert.equal((await join(B, id, { name: 'Wrong Profile' })).status, 404, 'a queue is joined under its own profile only')
    assert.equal((await join(A, 'nope', {})).status, 404)
    assert.equal((await join(A, '-'.repeat(36), {})).status, 404, 'an id that only looks like one never reaches the database')
    assert.equal((await join(A, crypto.randomUUID(), {})).status, 404)
    assert.equal((await join(personal, id, {})).status, 404)
    assert.equal((await call(null, 'GET', `/api/queues/public/nobody_${tag}`)).status, 404)
    assert.deepEqual((await call(null, 'GET', `/api/queues/public/${personal.username}`)).data, { queues: [] })
    assert.equal((await call(null, 'GET', `/api/queues/public/ticket/${crypto.randomBytes(24).toString('hex')}`)).status, 404)
    assert.equal((await call(null, 'GET', '/api/queues/public/ticket/short')).status, 404)

    // Leaving: once.
    const second = await prisma.queueTicket.findFirst({ where: { queue_id: id, number: 2 } })
    const left = await call(null, 'POST', `/api/queues/public/ticket/${second.token}/leave`)
    assert.deepEqual([left.status, left.data.status], [200, 'CANCELLED'])
    assert.equal((await call(null, 'POST', `/api/queues/public/ticket/${second.token}/leave`)).status, 409)
    assert.equal((await call(A, 'GET', `/api/queues/${id}`)).data.waiting.length, 0)
    await prisma.queue.delete({ where: { id } })
  })

  await t.test('the public answers hold numbers and counts, never anyone\'s name, phone or token', async () => {
    const id = await newQueue(A)
    const people = []
    for (let i = 1; i <= 4; i += 1) {
      const person = { name: `Secret Name ${i} ${tag}`, phone: `98510000${String(i).padStart(2, '0')}` }
      people.push({ ...person, token: (await join(A, id, person)).data.token })
    }
    await call(A, 'POST', `/api/queues/${id}/action`, { action: 'call_next', current: null })

    const list = await call(null, 'GET', `/api/queues/public/${A.username}`)
    assert.equal(list.status, 200)
    assert.deepEqual(Object.keys(list.data.queues[0]).sort(), ['estimate', 'full', 'id', 'is_open', 'minutes_per_person', 'name', 'next', 'note', 'now_serving', 'waiting'])
    assert.deepEqual([list.data.queues[0].now_serving, list.data.queues[0].next, list.data.queues[0].waiting], [1, [2, 3, 4], 3])

    const mine = await call(null, 'GET', `/api/queues/public/ticket/${people[2].token}`)
    assert.equal(mine.status, 200)
    assert.deepEqual([mine.data.number, mine.data.ahead, mine.data.estimate, mine.data.name, mine.data.username], [3, 2, { min: 5, max: 15 }, people[2].name, A.username])

    const fourth = await join(A, id, { ticket: people[3].token })
    for (const [what, res, own] of [['list', list, null], ['ticket', mine, people[2]], ['join', fourth, people[3]]]) {
      for (const person of people) {
        if (person === own) continue
        assert.ok(!res.text.includes(person.name), `${what}: shows another person's name`)
        assert.ok(!res.text.includes(person.phone), `${what}: shows another person's phone`)
        assert.ok(!res.text.includes(person.token), `${what}: shows another person's token`)
      }
      assert.ok(!res.text.includes('"phone"'), `${what}: carries a phone field`)
      if (what !== 'join') assert.ok(!res.text.includes('"token"'), `${what}: carries a token field`)
      assert.ok(!res.text.includes(A.id), `${what}: shows the owner's account id`)
    }
    // The owner's console does show names, to the owner only.
    assert.ok((await call(A, 'GET', `/api/queues/${id}`)).text.includes(people[1].name))
    assert.ok(!(await call(A, 'GET', `/api/queues/${id}`)).text.includes(people[1].token), 'the console never needs a visitor\'s token')
    await prisma.queue.delete({ where: { id } })
  })

  await t.test('numbers start again when the Nepal day turns over, and yesterday\'s tickets expire', async () => {
    const id = await newQueue(A)
    const lateEvening = new Date('2026-11-23T18:14:00Z') // 23:59 in Nepal
    const afterMidnight = new Date('2026-11-23T18:15:30Z') // 00:00 the next day in Nepal
    const one = await service.joinQueue(A.username, id, { name: 'Evening 1', phone: '' }, lateEvening)
    const two = await service.joinQueue(A.username, id, { name: 'Evening 2', phone: '9861000002' }, lateEvening)
    assert.deepEqual([one.number, two.number, one.day], [1, 2, '2026-11-23'])
    await service.act(A.id, id, { action: 'call_next', current: null }, lateEvening)

    // Read the next day, before anything is written: yesterday's line is not today's.
    assert.equal((await service.getTicket(two.token, afterMidnight)).status, 'EXPIRED')
    assert.equal((await service.getTicket(one.token, afterMidnight)).status, 'EXPIRED')
    const quiet = await service.getQueueState(A.id, id, afterMidnight)
    assert.deepEqual([quiet.day, quiet.current, quiet.waiting, quiet.total], ['2026-11-24', null, [], 0])
    assert.deepEqual((await service.publicQueues(A.username, afterMidnight)).queues.map((q) => [q.now_serving, q.waiting]), [[null, 0]])

    // The first person of the new day is number 1, and the phone that held a place yesterday may join.
    const morning = await service.joinQueue(A.username, id, { name: 'Morning', phone: '9861000002' }, afterMidnight)
    assert.deepEqual([morning.number, morning.day, morning.ahead], [1, '2026-11-24', 0])
    // Yesterday's token is no place today: it gets a new ticket, not the old one.
    const fresh = await service.joinQueue(A.username, id, { name: 'Back again', phone: '', ticket: one.token }, afterMidnight)
    assert.deepEqual([fresh.created, fresh.number], [true, 2])
    // That write closed what yesterday left open (lazily).
    const old = await prisma.queueTicket.findMany({ where: { queue_id: id, day: '2026-11-23' }, orderBy: { number: 'asc' } })
    assert.deepEqual(old.map((row) => row.status), ['CANCELLED', 'CANCELLED'])
    await assert.rejects(service.leaveQueue(two.token, afterMidnight), (err) => err.code === 'not_active')

    // More than a week on, the old rows are gone altogether.
    await service.addWalkIn(A.id, id, { name: 'Later', phone: '' }, new Date('2026-12-02T06:00:00Z'))
    assert.equal(await prisma.queueTicket.count({ where: { queue_id: id, day: { lt: '2026-11-25' } } }), 0)
    assert.equal(rules.nepalDay(new Date('2026-12-02T06:00:00Z')), '2026-12-02')
    await prisma.queue.delete({ where: { id } })
  })

  await t.test('a card its team switched off, a private profile and a deactivated account take no tickets', async () => {
    const off = await makeUser('off')
    const id = await newQueue(off)
    const held = await join(off, id, { name: 'Before' })
    assert.equal(held.status, 201)

    const team = await prisma.team.create({
      data: {
        name: `Queue Team ${tag}`, slug: `queue-team-${tag}`, owner_id: A.id,
        members: { create: [{ user_id: off.id, name: 'Queue off', email: `${off.username}@qrcard.test`, status: 'DEACTIVATED', joined_at: new Date() }] },
      },
    })
    madeTeams.push(team.id)
    for (const res of [
      await join(off, id, { name: 'After' }),
      await call(null, 'GET', `/api/queues/public/${off.username}`),
      await call(null, 'GET', `/api/queues/public/ticket/${held.data.token}`),
      await call(null, 'POST', `/api/queues/public/ticket/${held.data.token}/leave`),
    ]) assert.equal(res.status, 410, show(res))
    assert.equal(await prisma.queueTicket.count({ where: { queue_id: id } }), 1)
    await prisma.team.delete({ where: { id: team.id } })

    await prisma.profile.update({ where: { user_id: off.id }, data: { is_public: false } })
    assert.equal((await join(off, id, {})).status, 404)
    assert.equal((await call(null, 'GET', `/api/queues/public/ticket/${held.data.token}`)).status, 404)
    await prisma.profile.update({ where: { user_id: off.id }, data: { is_public: true } })
    await prisma.user.update({ where: { id: off.id }, data: { is_active: false } })
    assert.equal((await join(off, id, {})).status, 404)
    assert.equal((await call(null, 'GET', `/api/queues/public/${off.username}`)).status, 404)
  })

  await t.test('joining and polling are rate limited', async () => {
    const id = await newQueue(B)
    const ip = '10.99.1.1'
    const answers = []
    for (let i = 0; i < 10; i += 1) answers.push((await join(B, id, { name: `Flood ${i}` }, ip)).status)
    assert.deepEqual(answers, [201, 201, 201, 201, 201, 201, 201, 201, 429, 429])
    assert.equal(await prisma.queueTicket.count({ where: { queue_id: id } }), 8)

    const token = (await prisma.queueTicket.findFirst({ where: { queue_id: id } })).token
    let limitedAt = 0
    for (let i = 1; i <= 40 && !limitedAt; i += 1) {
      if ((await call(null, 'GET', `/api/queues/public/ticket/${token}`, null, '10.99.1.2')).status === 429) limitedAt = i
    }
    assert.equal(limitedAt, 31, 'one ticket may be polled 30 times a minute from one address')
    // Another address watching the same ticket is not held back by the first.
    assert.equal((await call(null, 'GET', `/api/queues/public/ticket/${token}`, null, '10.99.1.3')).status, 200)
  })
})
