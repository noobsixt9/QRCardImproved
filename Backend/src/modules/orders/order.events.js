/*
 * An order's history (OrderEvent): one line each time something happens to it.
 *
 *   await recordOrderEvent(tx, { orderId, code, status?, detail?, actor?, isPublic?, summary?, at? })
 *
 * Written by whoever changes the order, in the SAME transaction as the change (pass the
 * transaction client), so an order can never be in a state its history does not show.
 * Inside a transaction a failed write throws, and the change is rolled back with it.
 *
 * Two readers:
 *   customer   GET /api/orders/:id/events   the owner of the order, PUBLIC lines only, through
 *              presentPublicEvent(): a fixed list of keys, never who at QRCard did it (a line
 *              by an admin, a vendor or the system reads "QRCard"), never a vendor's name, an
 *              admin's private note or a provider's reference.
 *   admin      GET /api/admin/orders/:id/events   every line, with the actor's name.
 *
 * Each line has a `code` (kept in detail.code) the app turns into a sentence in the person's
 * language; `summary` is the English sentence for the admin panel.
 */
const prisma = require('../../config/db')

const KINDS = ['CREATED', 'STATUS', 'PAYMENT', 'PROOF', 'VENDOR', 'REFUND', 'NOTE', 'DELIVERY']
const ACTOR_TYPES = ['SYSTEM', 'CUSTOMER', 'ADMIN', 'VENDOR']

const STATUS_WORDS = {
  PENDING: 'Pending', CONFIRMED: 'Confirmed', PROCESSING: 'Processing', DELIVERED: 'Delivered', COMPLETED: 'Completed', CANCELLED: 'Cancelled',
}
const PROVIDER_WORDS = { ESEWA: 'eSewa', KHALTI: 'Khalti', COD: 'cash on delivery', BANK_TRANSFER: 'bank transfer' }
const rupees = (paisa) => (Number.isInteger(paisa) ? `Rs. ${(paisa / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : null)

/**
 * Every kind of line. `public` is the default visibility; `data` lists the ONLY detail keys
 * a customer is ever sent for that code; `summary(detail, status)` is the admin's sentence.
 */
const CODES = {
  ORDER_PLACED: { kind: 'CREATED', public: true, data: [], summary: () => 'Order placed' },
  PAYMENT_NOT_NEEDED: { kind: 'PAYMENT', public: true, data: [], summary: () => 'Nothing left to pay: covered by discounts' },
  PAYMENT_STARTED: { kind: 'PAYMENT', public: true, data: ['provider'], summary: (d) => `Payment started with ${PROVIDER_WORDS[d.provider] || 'a payment provider'}` },
  PAYMENT_RECEIVED: { kind: 'PAYMENT', public: true, data: ['provider', 'amount'], summary: (d) => `Payment received${rupees(d.amount) ? `: ${rupees(d.amount)}` : ''}${PROVIDER_WORDS[d.provider] ? ` (${PROVIDER_WORDS[d.provider]})` : ''}` },
  PAYMENT_FAILED: { kind: 'PAYMENT', public: true, data: ['provider', 'reason'], summary: (d) => `Payment attempt did not go through${d.reason ? ` (${String(d.reason).toLowerCase()})` : ''}` },
  PROOF_UPLOADED: { kind: 'PROOF', public: true, data: ['replaced'], summary: (d) => (d.replaced ? 'Transfer slip replaced' : 'Transfer slip uploaded') },
  PROOF_REJECTED: { kind: 'PROOF', public: true, data: ['note'], summary: () => 'Transfer slip rejected: a new one was asked for' },
  STATUS_CHANGED: { kind: 'STATUS', public: true, data: ['from'], summary: (d, status) => `Status changed${d.from ? ` from ${STATUS_WORDS[d.from] || d.from}` : ''} to ${STATUS_WORDS[status] || status}` },
  ORDER_CANCELLED: { kind: 'STATUS', public: true, data: ['from'], summary: () => 'Order cancelled' },
  VENDOR_ASSIGNED: { kind: 'VENDOR', public: false, data: [], summary: (d) => `Sent to vendor ${d.vendor_name || ''}`.trim() },
  VENDOR_CHANGED: { kind: 'VENDOR', public: false, data: [], summary: (d) => `Moved to vendor ${d.vendor_name || ''}${d.previous_vendor_name ? ` (withdrawn from ${d.previous_vendor_name})` : ''}`.trim() },
  VENDOR_RESENT: { kind: 'VENDOR', public: false, data: [], summary: (d) => `Sent to vendor ${d.vendor_name || ''} again`.trim() },
  REFUND_RECORDED: { kind: 'REFUND', public: true, data: ['amount'], summary: (d) => `Refund recorded${rupees(d.amount) ? `: ${rupees(d.amount)}` : ''}` },
  TRACKING_ADDED: { kind: 'DELIVERY', public: true, data: ['courier_name', 'tracking_number'], summary: (d) => `Tracking details saved${d.courier_name ? `: ${d.courier_name}` : ''}${d.tracking_number ? ` ${d.tracking_number}` : ''}` },
  TRACKING_CLEARED: { kind: 'DELIVERY', public: false, data: [], summary: () => 'Tracking details cleared' },
  ARTWORK_ATTACHED: { kind: 'NOTE', public: false, data: [], summary: (d) => (d.replaced ? 'Print-ready artwork replaced' : 'Print-ready artwork attached') },
  NOTE: { kind: 'NOTE', public: false, data: [], summary: () => 'Note added' },
}

const NOTE_MAX = 1000

// eslint-disable-next-line no-control-regex
const oneLine = (value, max) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim().slice(0, max)

/** The row for one line (no database): throws on a code or actor this file does not know. */
function buildEvent({ orderId, code, status = null, detail = {}, actor = null, isPublic, summary, at }) {
  const spec = CODES[code]
  if (!spec) throw new Error(`Unknown order event code: ${code}`)
  if (!orderId) throw new Error('An order event needs the order id')
  const actorType = actor?.type || 'SYSTEM'
  if (!ACTOR_TYPES.includes(actorType)) throw new Error(`Unknown order event actor: ${actorType}`)
  const facts = detail && typeof detail === 'object' ? detail : {}
  return {
    order_id: orderId,
    kind: spec.kind,
    status: status || null,
    summary: oneLine(summary || spec.summary(facts, status), 300) || code,
    detail: { ...facts, code },
    actor_type: actorType,
    actor_id: actor?.id || null,
    is_public: typeof isPublic === 'boolean' ? isPublic : spec.public,
    ...(at ? { created_at: at } : {}),
  }
}

/** Writes one line with `client` (a transaction client, or prisma itself). Throws on failure. */
async function recordOrderEvent(client, event) {
  return (client || prisma).orderEvent.create({ data: buildEvent(event) })
}

/**
 * The same for a line written AFTER its change has committed (where the change itself is not
 * a transaction of ours, such as closing a payment attempt): a failure is logged, never thrown.
 */
async function recordOrderEventSafe(event) {
  try {
    return await recordOrderEvent(prisma, event)
  } catch (err) {
    console.error(`[order-events] could not record ${event?.code} for order ${event?.orderId}: ${err?.message || err}`)
    return null
  }
}

const customer = (id) => ({ type: 'CUSTOMER', id: id || null })
const admin = (id) => ({ type: 'ADMIN', id: id || null })
const SYSTEM = { type: 'SYSTEM', id: null }

/* ── What a customer is sent ─────────────────────────────────────────────── */

const PUBLIC_EVENT_KEYS = ['id', 'kind', 'code', 'status', 'at', 'by', 'data', 'note', 'reconstructed']

/**
 * One public line for the order's owner. Exactly PUBLIC_EVENT_KEYS. `by` is 'YOU' for the
 * customer's own actions and 'QRCARD' for everything else: no admin's or vendor's identity.
 * `data` carries only the keys the code allows; `note` is the text of a note an admin chose
 * to show (or wrote to the customer when rejecting a slip).
 */
function presentPublicEvent(event) {
  const detail = event.detail && typeof event.detail === 'object' ? event.detail : {}
  const code = CODES[detail.code] ? detail.code : 'NOTE'
  const spec = CODES[code]
  const data = {}
  for (const key of spec.data) {
    if (key === 'note') continue
    const value = detail[key]
    if (['string', 'number', 'boolean'].includes(typeof value)) data[key] = value
  }
  const note = code === 'NOTE' ? detail.text : spec.data.includes('note') ? detail.note : null
  return {
    id: event.id,
    kind: event.kind,
    code,
    status: event.status || null,
    at: event.created_at,
    by: event.actor_type === 'CUSTOMER' ? 'YOU' : 'QRCARD',
    data,
    note: typeof note === 'string' && note.trim() ? note.trim().slice(0, NOTE_MAX) : null,
    reconstructed: detail.reconstructed === true,
  }
}

// Oldest first; the id settles lines written in the same instant.
const ORDER_BY = [{ created_at: 'asc' }, { id: 'asc' }]
const MAX_LINES = 500

/**
 * The public lines of ONE OF THE CALLER'S OWN orders. Somebody else's order, or an id that
 * is no order, is the same 404. Ownership is the order detail's own rule: the account that
 * placed it (a team's order belongs to the owner who placed it, as GET /api/orders/:id).
 */
async function listPublicEvents(userId, orderId) {
  const order = await prisma.printingOrder.findFirst({ where: { id: orderId, user_id: userId }, select: { id: true } })
  if (!order) {
    const err = new Error('Order not found')
    err.status = 404
    throw err
  }
  const events = await prisma.orderEvent.findMany({ where: { order_id: order.id, is_public: true }, orderBy: ORDER_BY, take: MAX_LINES })
  return events.map(presentPublicEvent)
}

/* ── What an admin is sent ───────────────────────────────────────────────── */

/** Every line of an order, with who did it. The caller has checked the order exists. */
async function listAllEvents(orderId) {
  const events = await prisma.orderEvent.findMany({ where: { order_id: orderId }, orderBy: ORDER_BY, take: MAX_LINES })
  const ids = [...new Set(events.filter((event) => event.actor_id && event.actor_type !== 'VENDOR').map((event) => event.actor_id))]
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, username: true } }) : []
  const names = new Map(users.map((user) => [user.id, user.username]))
  return events.map((event) => {
    const detail = event.detail && typeof event.detail === 'object' ? event.detail : {}
    // eslint-disable-next-line no-unused-vars
    const { code, reconstructed, ...facts } = detail
    return {
      id: event.id,
      kind: event.kind,
      code: code || null,
      status: event.status || null,
      summary: event.summary,
      detail: facts,
      actor_type: event.actor_type,
      actor_id: event.actor_id,
      // The account may have been deleted since: the line stays, the name is gone.
      actor_name: event.actor_id ? names.get(event.actor_id) || null : null,
      is_public: event.is_public,
      reconstructed: reconstructed === true,
      at: event.created_at,
    }
  })
}

/** An admin's note on an order. Private unless `isPublic` is true. 404 for an id that is no order. */
async function addAdminNote(orderId, { text, isPublic = false }, adminId, client) {
  const run = async (tx) => {
    const order = await tx.printingOrder.findUnique({ where: { id: orderId }, select: { id: true } })
    if (!order) {
      const err = new Error('Order not found')
      err.status = 404
      throw err
    }
    const clean = String(text ?? '').trim().slice(0, NOTE_MAX)
    return recordOrderEvent(tx, {
      orderId,
      code: 'NOTE',
      detail: { text: clean },
      actor: admin(adminId),
      isPublic: isPublic === true,
      summary: `${isPublic === true ? 'Note for the customer' : 'Private note'}: ${clean}`,
    })
  }
  return client ? run(client) : prisma.$transaction(run)
}

/**
 * OrderEvent has no foreign key, so the lines of an order that was deleted (with its account)
 * would stay behind. Removes every line whose order no longer exists; returns how many.
 */
async function removeOrphanEvents(client = prisma) {
  return client.$executeRaw`DELETE FROM "OrderEvent" e WHERE NOT EXISTS (SELECT 1 FROM "PrintingOrder" o WHERE o.id = e.order_id)`
}

module.exports = {
  removeOrphanEvents,
  KINDS,
  ACTOR_TYPES,
  CODES,
  NOTE_MAX,
  PUBLIC_EVENT_KEYS,
  buildEvent,
  recordOrderEvent,
  recordOrderEventSafe,
  presentPublicEvent,
  listPublicEvents,
  listAllEvents,
  addAdminNote,
  customer,
  admin,
  SYSTEM,
}
