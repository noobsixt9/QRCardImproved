// Run with: node --test src/modules/queues/queue.rules.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./queue.rules')

const QUEUE = { id: 'q1', name: 'OPD', note: 'Bring your card', is_open: true, minutes_per_person: 5, max_waiting: 50 }
let seq = 0
const ticket = (number, status = 'WAITING', extra = {}) => ({
  id: `t${number}`, number, status, name: `Person ${number}`, phone: `98000000${String(number).padStart(2, '0')}`,
  token: `tok${number}-${seq++}`, day: '2026-11-23', called_at: status === 'CALLED' ? new Date('2026-11-23T05:00:00Z') : null, ...extra,
})
const statusOf = (tickets, plan) => {
  const next = new Map(tickets.map((t) => [t.id, t.status]))
  for (const change of plan.changes) if (change.data.status) next.set(change.id, change.data.status)
  return Object.fromEntries(next)
}
const refusal = (code) => (err) => err.code === code

test('the day is the Nepal calendar day: it turns over at 18:15 UTC', () => {
  assert.equal(rules.nepalDay(Date.parse('2026-11-23T18:14:59Z')), '2026-11-23')
  assert.equal(rules.nepalDay(Date.parse('2026-11-23T18:15:00Z')), '2026-11-24')
  assert.equal(rules.nepalDay(new Date('2026-12-31T20:00:00Z')), '2027-01-01')
  assert.equal(rules.dayBefore('2026-03-02', 7), '2026-02-23')
  assert.equal(rules.dayBefore('2027-01-03', 7), '2026-12-27')
})

test('numbers: one more than the highest of the day, cancelled ones included', () => {
  assert.equal(rules.nextNumber([]), 1)
  assert.equal(rules.nextNumber([ticket(1, 'SERVED'), ticket(2, 'CANCELLED'), ticket(3)]), 4)
  assert.equal(rules.nextNumber([ticket(7), ticket(2)]), 8)
})

test('the estimate is a range from the owner\'s minutes per person, never one figure', () => {
  // 5 people at 5 minutes: 25 minutes, a fifth either way, rounded outward to 5.
  assert.deepEqual(rules.estimateWait(5, 5), { min: 20, max: 30 })
  assert.deepEqual(rules.estimateWait(1, 5), { min: 0, max: 10 })
  assert.deepEqual(rules.estimateWait(10, 10), { min: 80, max: 120 })
  assert.deepEqual(rules.estimateWait(3, 7), { min: 15, max: 30 })
  assert.deepEqual(rules.estimateWait(1, 1), { min: 0, max: 5 })
  // Nobody ahead: there is nothing to estimate.
  assert.equal(rules.estimateWait(0, 5), null)
  assert.equal(rules.estimateWait(-2, 5), null)
  assert.equal(rules.estimateWait(4, 0), null)
  for (let people = 1; people <= 60; people += 1) {
    for (const minutes of [1, 2, 3, 5, 8, 15, 45]) {
      const { min, max } = rules.estimateWait(people, minutes)
      assert.ok(min % 5 === 0 && max % 5 === 0 && max - min >= 5, `${people} x ${minutes}`)
      assert.ok(min <= people * minutes && people * minutes <= max, `${people} x ${minutes} lies inside its range`)
    }
  }
})

test('people ahead: lower numbers still waiting, plus the one being served', () => {
  const tickets = [ticket(1, 'SERVED'), ticket(2, 'CALLED'), ticket(3), ticket(4, 'CANCELLED'), ticket(5), ticket(6, 'SKIPPED'), ticket(7)]
  assert.equal(rules.aheadOf(tickets[2], tickets), 1)
  assert.equal(rules.aheadOf(tickets[4], tickets), 2)
  assert.equal(rules.aheadOf(tickets[6], tickets), 3)
  // Being served, or out of the line: nobody is ahead.
  assert.equal(rules.aheadOf(tickets[1], tickets), 0)
  assert.equal(rules.aheadOf(tickets[5], tickets), 0)
  const quiet = [ticket(1)]
  assert.equal(rules.aheadOf(quiet[0], quiet), 0)
})

test('the public view of a queue holds numbers and counts, and nothing about anyone', () => {
  const tickets = [ticket(1, 'SERVED'), ticket(2, 'CALLED'), ticket(3), ticket(4), ticket(5), ticket(6), ticket(7, 'SKIPPED')]
  const view = rules.publicQueue(QUEUE, tickets)
  assert.deepEqual(view, {
    id: 'q1', name: 'OPD', note: 'Bring your card', is_open: true, now_serving: 2, next: [3, 4, 5], waiting: 4, full: false,
    minutes_per_person: 5, estimate: { min: 20, max: 30 },
  })
  const text = JSON.stringify(view)
  for (const t of tickets) {
    assert.ok(!text.includes(t.name) && !text.includes(t.phone) && !text.includes(t.token) && !text.includes(`"${t.id}"`))
  }
  assert.equal(rules.publicQueue({ ...QUEUE, max_waiting: 4 }, tickets).full, true)
  const empty = rules.publicQueue(QUEUE, [])
  assert.deepEqual([empty.now_serving, empty.next, empty.waiting, empty.estimate], [null, [], 0, null])
})

test('the visitor\'s ticket: their own number, place and estimate; an earlier day is expired', () => {
  const tickets = [ticket(1, 'CALLED'), ticket(2), ticket(3), ticket(4)]
  const mine = rules.ticketView(QUEUE, tickets, tickets[3], '2026-11-23')
  assert.equal(mine.number, 4)
  assert.equal(mine.status, 'WAITING')
  assert.equal(mine.ahead, 3)
  assert.deepEqual(mine.estimate, { min: 10, max: 20 })
  assert.equal(mine.queue.now_serving, 1)
  // Other people's details are not in it.
  const text = JSON.stringify(mine)
  assert.ok(!text.includes('Person 2') && !text.includes(tickets[1].token) && !text.includes(tickets[1].phone))

  const called = rules.ticketView(QUEUE, tickets, tickets[0], '2026-11-23')
  assert.deepEqual([called.status, called.ahead, called.estimate], ['CALLED', 0, null])

  // The next Nepal day: yesterday's waiting ticket is expired, today's line is not shown as its own.
  const old = rules.ticketView(QUEUE, tickets, tickets[3], '2026-11-24')
  assert.deepEqual([old.status, old.ahead, old.estimate, old.queue.waiting, old.queue.now_serving], ['EXPIRED', 0, null, 0, null])
  // A ticket that was served stays served.
  assert.equal(rules.ticketView(QUEUE, [], ticket(9, 'SERVED'), '2026-11-24').status, 'SERVED')
})

test('joining: refused when closed or full, one place per phone and per browser token', () => {
  const tickets = [ticket(1, 'CALLED'), ticket(2), ticket(3, 'CANCELLED'), ticket(4, 'SERVED')]
  assert.deepEqual(rules.checkJoin(QUEUE, tickets, {}), { existing: null })
  assert.throws(() => rules.checkJoin({ ...QUEUE, is_open: false }, tickets, {}), refusal('closed'))
  assert.throws(() => rules.checkJoin({ ...QUEUE, max_waiting: 1 }, tickets, {}), refusal('full'))
  // The same phone, written with or without the country code.
  assert.throws(() => rules.checkJoin(QUEUE, tickets, { phone: '+977 9800000002' }), refusal('already_in_queue'))
  assert.throws(() => rules.checkJoin(QUEUE, tickets, { phone: '9800000001' }), refusal('already_in_queue'))
  // Someone who left, or was served, may join again.
  assert.deepEqual(rules.checkJoin(QUEUE, tickets, { phone: '9800000003' }), { existing: null })
  assert.deepEqual(rules.checkJoin(QUEUE, tickets, { phone: '9800000004' }), { existing: null })
  // This browser already holds a place: it gets that ticket back, even when the queue has closed or filled.
  assert.equal(rules.checkJoin(QUEUE, tickets, { token: tickets[1].token }).existing, tickets[1])
  assert.equal(rules.checkJoin({ ...QUEUE, is_open: false, max_waiting: 1 }, tickets, { token: tickets[1].token }).existing, tickets[1])
  // A token whose ticket is over is not a place.
  assert.deepEqual(rules.checkJoin(QUEUE, tickets, { token: tickets[2].token }), { existing: null })
  // People without a phone are never matched to each other.
  const anonymous = [ticket(1, 'WAITING', { phone: null }), ticket(2, 'WAITING', { phone: '' })]
  assert.deepEqual(rules.checkJoin(QUEUE, anonymous, { phone: '' }), { existing: null })
  const day = Array.from({ length: rules.MAX_TICKETS_PER_DAY }, (_, i) => ticket(i + 1, 'SERVED'))
  assert.throws(() => rules.checkJoin(QUEUE, day, {}), refusal('full'))
})

test('Call Next serves the current person and calls the lowest waiting number', () => {
  const tickets = [ticket(1, 'CALLED'), ticket(3), ticket(2), ticket(4, 'SKIPPED')]
  const plan = rules.planAction(tickets, 'call_next', { current: 't1' })
  assert.deepEqual(statusOf(tickets, plan), { t1: 'SERVED', t2: 'CALLED', t3: 'WAITING', t4: 'SKIPPED' })
  assert.equal(plan.called.number, 2)
  assert.deepEqual(plan.undo, [{ ticket_id: 't1', from: 'SERVED', to: 'CALLED' }, { ticket_id: 't2', from: 'CALLED', to: 'WAITING' }])

  // The first call of the day.
  const fresh = [ticket(1), ticket(2)]
  assert.deepEqual(statusOf(fresh, rules.planAction(fresh, 'call_next', { current: null })), { t1: 'CALLED', t2: 'WAITING' })
  // The last person: served, nobody left to call.
  const last = [ticket(1, 'CALLED')]
  const end = rules.planAction(last, 'call_next', { current: 't1' })
  assert.deepEqual([statusOf(last, end), end.called], [{ t1: 'SERVED' }, null])
  assert.throws(() => rules.planAction([ticket(1, 'SERVED')], 'call_next', { current: null }), refusal('nobody_waiting'))
})

test('a second tap that saw the old screen changes nothing, so nobody is passed over', () => {
  const before = [ticket(1, 'CALLED'), ticket(2), ticket(3)]
  const first = rules.planAction(before, 'call_next', { current: 't1' })
  const after = before.map((t) => ({ ...t, status: statusOf(before, first)[t.id] }))
  // The second tap still says "t1 is being served": refused, 2 stays called, 3 stays waiting.
  assert.throws(() => rules.planAction(after, 'call_next', { current: 't1' }), refusal('changed'))
  assert.throws(() => rules.planAction(before, 'call_next', { current: null }), refusal('changed'))
  assert.throws(() => rules.planAction(before, 'call_next', {}), refusal('changed'))
  assert.throws(() => rules.planAction(before, 'call_ticket', { current: null, ticket_id: 't3' }), refusal('changed'))
})

test('recall, skip, mark served', () => {
  const tickets = [ticket(1, 'CALLED'), ticket(2)]
  const now = new Date('2026-11-23T06:00:00Z')
  const recall = rules.planAction(tickets, 'recall', {}, now)
  assert.deepEqual(recall.changes, [{ id: 't1', data: { called_at: now } }])
  assert.deepEqual(recall.undo, [])
  const skip = rules.planAction(tickets, 'skip', {}, now)
  assert.deepEqual(statusOf(tickets, skip), { t1: 'SKIPPED', t2: 'WAITING' })
  assert.deepEqual(skip.undo, [{ ticket_id: 't1', from: 'SKIPPED', to: 'CALLED' }])
  assert.deepEqual(statusOf(tickets, rules.planAction(tickets, 'serve', {}, now)), { t1: 'SERVED', t2: 'WAITING' })
  for (const action of ['recall', 'skip', 'serve']) {
    assert.throws(() => rules.planAction([ticket(1)], action, {}), refusal('nobody_called'))
  }
})

test('calling one ticket, putting a skipped one back, removing one', () => {
  const tickets = [ticket(1, 'CALLED'), ticket(2), ticket(3, 'SKIPPED'), ticket(4, 'SERVED')]
  const call = rules.planAction(tickets, 'call_ticket', { current: 't1', ticket_id: 't3' })
  assert.deepEqual(statusOf(tickets, call), { t1: 'SERVED', t2: 'WAITING', t3: 'CALLED', t4: 'SERVED' })
  assert.deepEqual(statusOf(tickets, rules.planAction(tickets, 'requeue', { ticket_id: 't3' })).t3, 'WAITING')
  assert.deepEqual(statusOf(tickets, rules.planAction(tickets, 'remove', { ticket_id: 't2' })).t2, 'CANCELLED')
  assert.throws(() => rules.planAction(tickets, 'requeue', { ticket_id: 't2' }), refusal('changed'))
  assert.throws(() => rules.planAction(tickets, 'remove', { ticket_id: 't4' }), refusal('changed'))
  assert.throws(() => rules.planAction(tickets, 'call_ticket', { current: 't1', ticket_id: 't4' }), refusal('changed'))
  assert.throws(() => rules.planAction(tickets, 'remove', { ticket_id: 'nope' }), refusal('ticket_not_found'))
  assert.throws(() => rules.planAction(tickets, 'dance', {}), refusal('unknown_action'))
})

test('undo puts back exactly what the last tap did, and only if nothing changed since', () => {
  const before = [ticket(1, 'CALLED'), ticket(2), ticket(3)]
  const plan = rules.planAction(before, 'call_next', { current: 't1' })
  const after = before.map((t) => ({ ...t, status: statusOf(before, plan)[t.id] }))
  const undo = rules.planAction(after, 'undo', { steps: plan.undo })
  assert.deepEqual(statusOf(after, undo), { t1: 'CALLED', t2: 'WAITING', t3: 'WAITING' })
  assert.deepEqual(undo.changes.find((c) => c.id === 't2').data, { status: 'WAITING', called_at: null, done_at: null })

  // Something moved in between (2 was served): the undo is refused whole.
  const moved = after.map((t) => (t.id === 't2' ? { ...t, status: 'SERVED' } : t))
  assert.throws(() => rules.planAction(moved, 'undo', { steps: plan.undo }), refusal('changed'))
  // An undo can never leave two people called at once.
  assert.throws(() => rules.planAction(after, 'undo', { steps: [{ ticket_id: 't1', from: 'SERVED', to: 'CALLED' }] }), refusal('changed'))
  assert.throws(() => rules.planAction(after, 'undo', { steps: [] }), refusal('bad_undo'))
  assert.throws(() => rules.planAction(after, 'undo', { steps: [{ ticket_id: 't1', from: 'SERVED', to: 'FLYING' }] }), refusal('bad_undo'))
  assert.throws(() => rules.planAction(after, 'undo', { steps: [{ ticket_id: 'zz', from: 'SERVED', to: 'CALLED' }] }), refusal('ticket_not_found'))
})
