/*
 * Queue tokens: the rules, with no database and no request in them, so each can be tested on
 * its own (queue.rules.test.js). The service (queue.service.js) reads one queue's tickets for
 * today under a row lock, asks these functions what should change, and writes exactly that.
 *
 *   A ticket is WAITING → CALLED → SERVED, or SKIPPED (called, did not come) or CANCELLED
 *   (left, or removed by the owner). At most one ticket of a queue is CALLED at a time: that
 *   is the number "now serving". Numbers start again at 1 each calendar day in Nepal.
 */
const { nepalToday } = require('../profile/profile.bizinfo')

const STATUSES = ['WAITING', 'CALLED', 'SERVED', 'SKIPPED', 'CANCELLED']
/** Still in the line: waiting for a turn, or being served right now. */
const ACTIVE = ['WAITING', 'CALLED']

const MAX_QUEUES = 3
const NAME_MAX = 40
const NOTE_MAX = 160
const PERSON_NAME_MAX = 60
const MINUTES_MIN = 1
const MINUTES_MAX = 120
const MINUTES_DEFAULT = 5
const WAITING_MIN = 1
const WAITING_MAX = 500
const WAITING_DEFAULT = 50
/** However the day goes, one queue never hands out more numbers than this in a day. */
const MAX_TICKETS_PER_DAY = 999
/** Tickets are kept this many days after their own day, then deleted (they may hold a name and a phone). */
const KEEP_DAYS = 7
/** How many upcoming numbers the display and the public block show. */
const NEXT_SHOWN = 3

const OWNER_ACTIONS = ['call_next', 'recall', 'skip', 'serve', 'call_ticket', 'requeue', 'remove', 'undo']

function ruleError(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

/** The Nepal calendar day "YYYY-MM-DD" a moment falls on. Numbers are per queue per such day. */
const nepalDay = (now = Date.now()) => nepalToday(now)

/** The day `days` before `day`, both "YYYY-MM-DD". */
function dayBefore(day, days) {
  const [y, m, d] = String(day).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d - days)).toISOString().slice(0, 10)
}

/** +977 98XXXXXXXX and 98XXXXXXXX are one person. "" when there is no number. */
function phoneKey(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  return digits.length > 10 && digits.startsWith('977') ? digits.slice(3) : digits
}

const byNumber = (a, b) => a.number - b.number

/** One queue's tickets of one day, sorted into what the console and the counts are made of. */
function lineOf(tickets) {
  const list = Array.isArray(tickets) ? tickets : []
  const called = list.filter((t) => t.status === 'CALLED').sort(byNumber)
  return {
    // There is only ever one; if a fault left two, the lowest number is the one shown.
    current: called[0] || null,
    waiting: list.filter((t) => t.status === 'WAITING').sort(byNumber),
    skipped: list.filter((t) => t.status === 'SKIPPED').sort(byNumber),
    served: list.filter((t) => t.status === 'SERVED').length,
    total: list.length,
  }
}

/** The number a new ticket gets: one more than the highest handed out today, cancelled ones included. */
function nextNumber(tickets) {
  return (Array.isArray(tickets) ? tickets : []).reduce((max, t) => Math.max(max, Number(t.number) || 0), 0) + 1
}

const floor5 = (n) => Math.floor(n / 5) * 5
const ceil5 = (n) => Math.ceil(n / 5) * 5

/**
 * The estimated wait, as a range in minutes, for someone with `ahead` people before them.
 * It is the owner's own minutes-per-person times the people ahead, widened by a fifth each
 * way and rounded outward to 5 minutes: 5 people at 5 minutes is "about 20–30 min". Never a
 * single figure and never a clock time, because it is only as good as the owner's guess.
 * Null when nobody is ahead (there is nothing to estimate: they are next).
 */
function estimateWait(ahead, minutesPerPerson) {
  const people = Math.floor(Number(ahead))
  const minutes = Number(minutesPerPerson)
  if (!(people > 0) || !(minutes > 0)) return null
  const base = people * minutes
  const min = floor5(base * 0.8)
  let max = ceil5(base * 1.2)
  if (max - min < 5) max = min + 5
  return { min, max }
}

/** How many people are before a ticket: lower numbers still waiting, plus the one being served. */
function aheadOf(ticket, tickets) {
  if (!ticket || ticket.status !== 'WAITING') return 0
  const line = lineOf(tickets)
  return line.waiting.filter((t) => t.number < ticket.number).length + (line.current ? 1 : 0)
}

/**
 * What anyone may see of a queue: numbers and counts only. No ticket's name, phone or token
 * ever passes through here, whoever is asking.
 */
function publicQueue(queue, tickets) {
  const line = lineOf(tickets)
  const waiting = line.waiting.length
  return {
    id: queue.id,
    name: queue.name,
    note: queue.note || '',
    is_open: queue.is_open === true,
    now_serving: line.current ? line.current.number : null,
    next: line.waiting.slice(0, NEXT_SHOWN).map((t) => t.number),
    waiting,
    full: waiting >= queue.max_waiting,
    minutes_per_person: queue.minutes_per_person,
    // For someone joining now: everyone waiting is ahead of them, and so is the person being served.
    estimate: estimateWait(waiting + (line.current ? 1 : 0), queue.minutes_per_person),
  }
}

/**
 * The visitor's own ticket, by its token. `today` is the Nepal day now: a ticket of an
 * earlier day is EXPIRED whatever its stored status still says.
 */
function ticketView(queue, tickets, ticket, today) {
  const expired = ticket.day !== today
  const live = expired ? [] : tickets
  const status = expired && ACTIVE.concat('SKIPPED').includes(ticket.status) ? 'EXPIRED' : ticket.status
  const ahead = expired ? 0 : aheadOf(ticket, live)
  return {
    number: ticket.number,
    status,
    name: ticket.name || '',
    day: ticket.day,
    ahead,
    estimate: status === 'WAITING' ? estimateWait(ahead, queue.minutes_per_person) : null,
    called_at: ticket.called_at || null,
    queue: publicQueue(queue, live),
  }
}

/**
 * Whether someone may join. `tickets` are the queue's tickets of today; `phone` and `token`
 * are what the visitor sent (either may be empty). Returns { existing } when their browser's
 * token already holds a place here today (they get that ticket back, not a second one), or
 * { existing: null } when a new ticket may be made. Throws the refusal otherwise.
 */
function checkJoin(queue, tickets, { phone = '', token = '' } = {}) {
  const list = Array.isArray(tickets) ? tickets : []
  const active = list.filter((t) => ACTIVE.includes(t.status))
  if (token) {
    const mine = active.find((t) => t.token === token)
    if (mine) return { existing: mine }
  }
  if (!queue.is_open) throw ruleError(409, 'closed', 'This queue is closed right now')
  const key = phoneKey(phone)
  if (key && active.some((t) => phoneKey(t.phone) === key)) {
    throw ruleError(409, 'already_in_queue', 'This phone number already has a place in this queue today')
  }
  if (lineOf(list).waiting.length >= queue.max_waiting) throw ruleError(409, 'full', 'This queue is full right now. Please try again later')
  if (list.length >= MAX_TICKETS_PER_DAY) throw ruleError(409, 'full', 'This queue is full for today')
  return { existing: null }
}

/* ── The owner's console ─────────────────────────────────────────────────── */

/** The stored fields a ticket gets when it moves to `status`. */
function fieldsFor(status, now) {
  if (status === 'WAITING') return { status, called_at: null, done_at: null }
  if (status === 'CALLED') return { status, called_at: now, done_at: null }
  return { status, done_at: now }
}

/**
 * What one tap on the console changes.
 *
 *   tickets   the queue's tickets of today
 *   action    call_next | recall | skip | serve | call_ticket | requeue | remove | undo
 *   input     { current, ticket_id, steps }
 *             `current` is the id of the ticket the console showed as "now serving" when the
 *             button was pressed (null when it showed none). Call Next and Call (a ticket)
 *             only go ahead when that is still true, so a double tap, or two devices tapping
 *             at once, moves the line on by one person and never by two.
 *
 * Returns { changes: [{ id, data }], undo: [{ ticket_id, from, to }], called, served }.
 * `undo` is what puts things back; the console may send it as the `undo` action's steps.
 * Throws a ruleError when the tap no longer applies.
 */
function planAction(tickets, action, input = {}, now = new Date()) {
  const list = Array.isArray(tickets) ? tickets : []
  const line = lineOf(list)
  const changes = []
  const undo = []
  const move = (ticket, status) => {
    changes.push({ id: ticket.id, data: fieldsFor(status, now) })
    undo.push({ ticket_id: ticket.id, from: status, to: ticket.status })
  }
  const stale = () => ruleError(409, 'changed', 'The queue has moved on. Check the screen and try again')
  const sameCurrent = () => (input.current ?? null) === (line.current ? line.current.id : null)
  const find = (allowed) => {
    const ticket = list.find((t) => t.id === input.ticket_id)
    if (!ticket) throw ruleError(404, 'ticket_not_found', 'Ticket not found')
    if (!allowed.includes(ticket.status)) throw stale()
    return ticket
  }

  if (action === 'call_next') {
    if (!sameCurrent()) throw stale()
    const next = line.waiting[0] || null
    if (!next && !line.current) throw ruleError(409, 'nobody_waiting', 'Nobody is waiting')
    if (line.current) move(line.current, 'SERVED')
    if (next) move(next, 'CALLED')
    return { changes, undo, called: next, served: line.current }
  }

  if (action === 'call_ticket') {
    if (!sameCurrent()) throw stale()
    const ticket = find(['WAITING', 'SKIPPED'])
    if (line.current) move(line.current, 'SERVED')
    move(ticket, 'CALLED')
    return { changes, undo, called: ticket, served: line.current }
  }

  if (action === 'recall' || action === 'skip' || action === 'serve') {
    if (!line.current) throw ruleError(409, 'nobody_called', 'Nobody is being served right now')
    if (action === 'recall') {
      // Same status, a new call time: the visitor's page notices and alerts them again.
      changes.push({ id: line.current.id, data: { called_at: now } })
      return { changes, undo: [], called: line.current, served: null }
    }
    move(line.current, action === 'skip' ? 'SKIPPED' : 'SERVED')
    return { changes, undo, called: null, served: action === 'serve' ? line.current : null }
  }

  if (action === 'requeue') {
    move(find(['SKIPPED']), 'WAITING')
    return { changes, undo, called: null, served: null }
  }

  if (action === 'remove') {
    move(find(['WAITING', 'SKIPPED', 'CALLED']), 'CANCELLED')
    return { changes, undo, called: null, served: null }
  }

  if (action === 'undo') {
    const steps = Array.isArray(input.steps) ? input.steps : []
    if (steps.length < 1 || steps.length > 2) throw ruleError(400, 'bad_undo', 'Nothing to undo')
    const after = new Map(list.map((t) => [t.id, t.status]))
    for (const step of steps) {
      const ticket = list.find((t) => t.id === step.ticket_id)
      if (!ticket) throw ruleError(404, 'ticket_not_found', 'Ticket not found')
      if (!STATUSES.includes(step.from) || !STATUSES.includes(step.to)) throw ruleError(400, 'bad_undo', 'Nothing to undo')
      // Only what the action itself did is put back: anything that changed since is left alone.
      if (ticket.status !== step.from) throw stale()
      changes.push({ id: ticket.id, data: step.to === 'CALLED' ? { status: 'CALLED', done_at: null, called_at: ticket.called_at || now } : fieldsFor(step.to, now) })
      after.set(ticket.id, step.to)
    }
    if ([...after.values()].filter((status) => status === 'CALLED').length > 1) throw stale()
    return { changes, undo: [], called: null, served: null }
  }

  throw ruleError(400, 'unknown_action', 'Unknown action')
}

module.exports = {
  STATUSES,
  ACTIVE,
  OWNER_ACTIONS,
  MAX_QUEUES,
  NAME_MAX,
  NOTE_MAX,
  PERSON_NAME_MAX,
  MINUTES_MIN,
  MINUTES_MAX,
  MINUTES_DEFAULT,
  WAITING_MIN,
  WAITING_MAX,
  WAITING_DEFAULT,
  MAX_TICKETS_PER_DAY,
  KEEP_DAYS,
  NEXT_SHOWN,
  ruleError,
  nepalDay,
  dayBefore,
  phoneKey,
  lineOf,
  nextNumber,
  estimateWait,
  aheadOf,
  publicQueue,
  ticketView,
  checkJoin,
  planAction,
}
