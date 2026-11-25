/*
 * Queue tokens: a business hands out numbers for the day, a visitor follows their own number
 * with the token kept in their browser, and the owner's console calls people in turn.
 *
 * Everything that reads-then-writes one queue runs in a transaction that first locks that
 * queue's row (SELECT ... FOR UPDATE). So two people joining at once are numbered one after
 * the other, and two taps on Call Next are judged one after the other: what may change is
 * decided by the pure rules in queue.rules.js against the tickets as they are under the lock.
 */
const crypto = require('crypto')
const prisma = require('../../config/db')
const rules = require('./queue.rules')
const { findPublicOwner, businessName } = require('../appointments/public-owner')
const { TOKEN } = require('./queue.schema')

const { ruleError } = rules
const notFound = () => ruleError(404, 'not_found', 'Queue not found')
const ticketNotFound = () => ruleError(404, 'not_found', 'Ticket not found')
// Twenty people joining in the same second wait their turn for the row lock instead of failing.
const TX = { maxWait: 15000, timeout: 20000 }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isBusiness = (profile) => profile?.profile_type === 'BUSINESS'

/** Runs `work(tx, queue)` with the queue's row locked. `where` narrows whose queue it may be. */
function withQueueLocked(queueId, where, work) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Queue" WHERE id = ${queueId}::uuid FOR UPDATE`
    const queue = await tx.queue.findFirst({ where: { id: queueId, ...where } })
    if (!queue) throw notFound()
    return work(tx, queue)
  }, TX)
}

/**
 * Lazily ends what earlier days left behind: tickets still open from a day that is over are
 * closed, and tickets older than KEEP_DAYS are deleted (they may carry a name and a phone).
 */
async function sweep(tx, queueId, today, now) {
  await tx.queueTicket.updateMany({
    where: { queue_id: queueId, day: { lt: today }, status: { in: ['WAITING', 'CALLED', 'SKIPPED'] } },
    data: { status: 'CANCELLED', done_at: now },
  })
  await tx.queueTicket.deleteMany({ where: { queue_id: queueId, day: { lt: rules.dayBefore(today, rules.KEEP_DAYS) } } })
}

const todaysTickets = (db, queueId, today) =>
  db.queueTicket.findMany({ where: { queue_id: queueId, day: today }, orderBy: { number: 'asc' } })

/* ── What each side is shown ─────────────────────────────────────────────── */

/** For the owner's console. The token stays with the visitor; the owner never needs it. */
const ownerTicket = (t) => ({
  id: t.id,
  number: t.number,
  name: t.name || '',
  phone: t.phone || '',
  status: t.status,
  created_at: t.created_at,
  called_at: t.called_at,
})

const ownerQueue = (q) => ({
  id: q.id,
  name: q.name,
  is_open: q.is_open,
  note: q.note || '',
  minutes_per_person: q.minutes_per_person,
  max_waiting: q.max_waiting,
})

function ownerState(queue, tickets, today) {
  const line = rules.lineOf(tickets)
  return {
    queue: ownerQueue(queue),
    day: today,
    current: line.current ? ownerTicket(line.current) : null,
    waiting: line.waiting.map(ownerTicket),
    skipped: line.skipped.map(ownerTicket),
    next: line.waiting.slice(0, rules.NEXT_SHOWN).map((t) => t.number),
    served: line.served,
    total: line.total,
  }
}

/* ── Owner ───────────────────────────────────────────────────────────────── */

async function listQueues(userId, now = new Date()) {
  const today = rules.nepalDay(now)
  const [user, queues] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { username: true, profile: { select: { profile_type: true } } } }),
    prisma.queue.findMany({ where: { user_id: userId }, orderBy: { created_at: 'asc' } }),
  ])
  const tickets = queues.length
    ? await prisma.queueTicket.findMany({
        where: { queue_id: { in: queues.map((q) => q.id) }, day: today, status: { in: rules.ACTIVE } },
        select: { queue_id: true, number: true, status: true },
      })
    : []
  return {
    is_business: isBusiness(user?.profile),
    username: user?.username || '',
    max_queues: rules.MAX_QUEUES,
    queues: queues.map((queue) => {
      const line = rules.lineOf(tickets.filter((t) => t.queue_id === queue.id))
      return { ...ownerQueue(queue), waiting: line.waiting.length, now_serving: line.current ? line.current.number : null }
    }),
  }
}

async function createQueue(userId, data) {
  return prisma.$transaction(async (tx) => {
    // Two "create" taps for one account are counted one after the other, so the limit holds.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`queues:${userId}`}, 0))`
    const profile = await tx.profile.findUnique({ where: { user_id: userId }, select: { profile_type: true } })
    if (!isBusiness(profile)) throw ruleError(403, 'business_only', 'Queues are for Business profiles. Change the profile type first')
    const count = await tx.queue.count({ where: { user_id: userId } })
    if (count >= rules.MAX_QUEUES) throw ruleError(409, 'queue_limit', `You can have up to ${rules.MAX_QUEUES} queues`)
    const queue = await tx.queue.create({
      data: {
        user_id: userId,
        name: data.name,
        note: data.note || null,
        minutes_per_person: data.minutes_per_person ?? rules.MINUTES_DEFAULT,
        max_waiting: data.max_waiting ?? rules.WAITING_DEFAULT,
      },
    })
    return { ...ownerQueue(queue), waiting: 0, now_serving: null }
  }, TX)
}

async function updateQueue(userId, queueId, data) {
  const change = {}
  if ('name' in data) change.name = data.name
  if ('note' in data) change.note = data.note || null
  if ('minutes_per_person' in data) change.minutes_per_person = data.minutes_per_person
  if ('max_waiting' in data) change.max_waiting = data.max_waiting
  // Closing only stops new people joining: everyone already holding a ticket is still served.
  if ('is_open' in data) change.is_open = data.is_open
  const result = await prisma.queue.updateMany({ where: { id: queueId, user_id: userId }, data: change })
  if (!result.count) throw notFound()
  return getQueueState(userId, queueId)
}

async function deleteQueue(userId, queueId) {
  const result = await prisma.queue.deleteMany({ where: { id: queueId, user_id: userId } })
  if (!result.count) throw notFound()
  return { deleted: true }
}

/** The console (and the display): the queue and today's line, names included. Owner only. */
async function getQueueState(userId, queueId, now = new Date()) {
  const queue = await prisma.queue.findFirst({ where: { id: queueId, user_id: userId } })
  if (!queue) throw notFound()
  // Polled by the console and the display, so it only reads: tickets of earlier days are not
  // today's and are never shown; they are closed and cleared by the next write (sweep).
  const today = rules.nepalDay(now)
  return ownerState(queue, await todaysTickets(prisma, queue.id, today), today)
}

/** The owner adds a person by hand. Works while the queue is closed too: it is their counter. */
async function addWalkIn(userId, queueId, data, now = new Date()) {
  return withQueueLocked(queueId, { user_id: userId }, async (tx, queue) => {
    const today = rules.nepalDay(now)
    await sweep(tx, queue.id, today, now)
    const tickets = await todaysTickets(tx, queue.id, today)
    if (tickets.length >= rules.MAX_TICKETS_PER_DAY) throw ruleError(409, 'full', 'This queue has given out all its numbers for today')
    const ticket = await tx.queueTicket.create({
      data: {
        queue_id: queue.id,
        day: today,
        number: rules.nextNumber(tickets),
        name: data.name || null,
        phone: data.phone || null,
        token: crypto.randomBytes(24).toString('hex'),
      },
    })
    return { ticket: ownerTicket(ticket), ...ownerState(queue, [...tickets, ticket], today) }
  })
}

/** One tap on the console. Answers the new state, plus `undo` steps when the tap can be taken back. */
async function act(userId, queueId, body, now = new Date()) {
  return withQueueLocked(queueId, { user_id: userId }, async (tx, queue) => {
    const today = rules.nepalDay(now)
    await sweep(tx, queue.id, today, now)
    const tickets = await todaysTickets(tx, queue.id, today)
    const plan = rules.planAction(tickets, body.action, body, now)
    for (const change of plan.changes) {
      await tx.queueTicket.update({ where: { id: change.id }, data: change.data })
    }
    return {
      ...ownerState(queue, await todaysTickets(tx, queue.id, today), today),
      called: plan.called ? plan.called.number : null,
      undo: plan.undo,
    }
  })
}

/* ── Public ──────────────────────────────────────────────────────────────── */

/** The business behind a public page, under the same rules as the other public routes. */
async function findBusiness(username) {
  const user = await findPublicOwner(username)
  if (!isBusiness(user.profile)) throw ruleError(404, 'not_found', 'Profile not found')
  return user
}

/** The queues that are open right now, as numbers and counts. Nothing about anyone in them. */
async function publicQueues(username, now = new Date()) {
  const user = await findPublicOwner(username)
  if (!isBusiness(user.profile)) return { queues: [] }
  const queues = await prisma.queue.findMany({ where: { user_id: user.id, is_open: true }, orderBy: { created_at: 'asc' } })
  if (!queues.length) return { queues: [] }
  const today = rules.nepalDay(now)
  const tickets = await prisma.queueTicket.findMany({
    where: { queue_id: { in: queues.map((q) => q.id) }, day: today, status: { in: rules.ACTIVE } },
    select: { queue_id: true, number: true, status: true },
  })
  return { queues: queues.map((queue) => rules.publicQueue(queue, tickets.filter((t) => t.queue_id === queue.id))) }
}

const visitorTicket = (owner, queue, tickets, ticket, today) => ({
  ...rules.ticketView(queue, tickets, ticket, today),
  username: owner.username,
  business_name: businessName(owner),
})

async function joinQueue(username, queueId, data, now = new Date()) {
  const user = await findBusiness(username)
  if (typeof queueId !== 'string' || !UUID.test(queueId)) throw notFound()
  return withQueueLocked(queueId, { user_id: user.id }, async (tx, queue) => {
    const today = rules.nepalDay(now)
    await sweep(tx, queue.id, today, now)
    const tickets = await todaysTickets(tx, queue.id, today)
    const { existing } = rules.checkJoin(queue, tickets, { phone: data.phone, token: data.ticket })
    if (existing) {
      return { created: false, token: existing.token, ...visitorTicket(user, queue, tickets, existing, today) }
    }
    const ticket = await tx.queueTicket.create({
      data: {
        queue_id: queue.id,
        day: today,
        number: rules.nextNumber(tickets),
        name: data.name || null,
        phone: data.phone || null,
        token: crypto.randomBytes(24).toString('hex'),
      },
    })
    return { created: true, token: ticket.token, ...visitorTicket(user, queue, [...tickets, ticket], ticket, today) }
  })
}

/** The ticket a token names, with its queue and the queue's public owner. */
async function findTicket(token, db = prisma) {
  if (typeof token !== 'string' || !TOKEN.test(token)) throw ticketNotFound()
  const ticket = await db.queueTicket.findUnique({ where: { token }, include: { queue: { include: { user: { select: { username: true } } } } } })
  if (!ticket) throw ticketNotFound()
  // A profile that went private, or a card its team switched off, shows no ticket either.
  const owner = await findPublicOwner(ticket.queue.user.username)
  return { ticket, queue: ticket.queue, owner }
}

async function getTicket(token, now = new Date()) {
  const { ticket, queue, owner } = await findTicket(token)
  const today = rules.nepalDay(now)
  const tickets = ticket.day === today
    ? await prisma.queueTicket.findMany({ where: { queue_id: queue.id, day: today, status: { in: rules.ACTIVE } }, select: { number: true, status: true } })
    : []
  return visitorTicket(owner, queue, tickets, ticket, today)
}

async function leaveQueue(token, now = new Date()) {
  const found = await findTicket(token)
  return withQueueLocked(found.queue.id, {}, async (tx, queue) => {
    const today = rules.nepalDay(now)
    const ticket = await tx.queueTicket.findUnique({ where: { token } })
    if (!ticket) throw ticketNotFound()
    if (ticket.day !== today || !rules.ACTIVE.includes(ticket.status)) {
      throw ruleError(409, 'not_active', 'This ticket is no longer in the queue')
    }
    const left = await tx.queueTicket.update({ where: { id: ticket.id }, data: { status: 'CANCELLED', done_at: now } })
    return visitorTicket(found.owner, queue, await todaysTickets(tx, queue.id, today), left, today)
  })
}

module.exports = {
  listQueues,
  createQueue,
  updateQueue,
  deleteQueue,
  getQueueState,
  addWalkIn,
  act,
  publicQueues,
  joinQueue,
  getTicket,
  leaveQueue,
}
