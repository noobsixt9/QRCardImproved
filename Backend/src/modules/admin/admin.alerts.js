/*
 * Telling the admins that something is waiting for them: the admin panel's bell.
 *
 *   notifyAdmins(kind, payload, { exceptUserId })
 *
 * adds one in-app notification (type ADMIN, never emailed, English like the rest of the
 * admin panel) for every ACTIVE account whose role is ADMIN and whose switch for `kind` is on.
 *
 *  - It never throws and never rejects. Callers do not await it: the customer's request has
 *    already been answered by what it did, and a failed notification changes nothing.
 *  - Every payload has a dedupe key made from the record, so a retried request, or two
 *    servers, tell each admin once.
 *  - `exceptUserId` is whoever caused the event. An admin is a person with an account of
 *    their own too (they can order cards or write through the Contact page), and an admin
 *    rechecking a payment causes one: nobody is told about what they did themselves.
 *  - A name or a message typed by a stranger goes through clean() (one line, no control
 *    characters, capped) and is stored and shown as plain text.
 *  - A link is `/_admin/<page><suffix>`: the admin pages have different paths on a shared
 *    address and on the admin panel's own, so the bell turns it into the right one
 *    (Frontend notification-links.js). `page` is a key of the frontend's ADMIN_PAGES.
 *
 * The switches live under the `admin` key of Profile.notification_prefs, beside the account's
 * own email switches (notifications/notification.service.js keeps this key when those change,
 * and updateAdminPreferences() below keeps those).
 *
 * While the database test suites run (RUN_DB_TESTS=1, never in production) nothing is sent,
 * so a test that places an order does not fill the real admins' bells. A test of this file
 * sets ADMIN_ALERTS_IN_TESTS=1.
 */
const prisma = require('../../config/db')
const { notify } = require('../notifications/notification.service')
const { ADMIN_TYPE, clean, rupees, orderRef } = require('../notifications/notification.content')

/** What an admin can be told about, in the order the Settings page shows the switches. */
const KINDS = ['order', 'payment', 'plan_purchase', 'message']
const DEFAULT_ADMIN_PREFS = Object.freeze(Object.fromEntries(KINDS.map((kind) => [kind, true])))

const plain = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** An admin's switches with every kind present: on unless it was switched off. `stored` is the whole notification_prefs JSON. */
function readAdminPrefs(stored) {
  const saved = plain(plain(stored).admin)
  const prefs = { ...DEFAULT_ADMIN_PREFS }
  for (const kind of KINDS) {
    if (typeof saved[kind] === 'boolean') prefs[kind] = saved[kind]
  }
  return prefs
}

/** The notification_prefs JSON to store when the admin switches change: every other key is kept. Pure. */
function mergeAdminPrefs(stored, preferences) {
  const admin = {}
  for (const kind of KINDS) admin[kind] = preferences[kind] !== false
  return { ...plain(stored), admin }
}

/* ── Links ─────────────────────────────────────────────────────────────────────────────── */

// Keys of ADMIN_PAGES in Frontend/src/config/surface-routes.js that a notification may open.
const LINK_PAGES = ['orders', 'payments', 'plans', 'messages', 'users', 'teams', 'settings']

/** `/_admin/<page><suffix>`; null for a page that is not listed or a suffix that is not a query string. */
function adminLink(page, suffix = '') {
  if (!LINK_PAGES.includes(page)) return null
  if (suffix && !/^\?[A-Za-z0-9_=&%.~-]+$/.test(suffix)) return null
  return `/_admin/${page}${suffix}`
}

/** The Orders page with one order's panel open (the same address the page's own links use). */
const orderLink = (orderId) => adminLink('orders', `?q=${encodeURIComponent(orderId)}&order=${encodeURIComponent(orderId)}`)

/* ── What each one says (pure) ─────────────────────────────────────────────────────────── */

const METHOD_WORDS = { ESEWA: 'eSewa', KHALTI: 'Khalti', BANK_TRANSFER: 'bank transfer', COD: 'cash on delivery' }
const methodWord = (method) => METHOD_WORDS[method] || 'another method'
const nameOf = (customer) => clean(customer?.name, 80) || 'A customer'
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

function payload(kind, fields) {
  return { type: ADMIN_TYPE, email: false, ...fields, data: { kind, ...(fields.data || {}) } }
}

/** A print order was placed. A team order says so: its artwork is made by QRCard. */
function orderPlaced({ order, customer }) {
  const ref = orderRef(order.id)
  const team = Boolean(order.team_id)
  const teamName = clean(order.design_config?.team_name, 80)
  const paid = order.payment_status === 'PAID'
  const money = paid
    ? `${rupees(order.total_amount)}, already paid`
    : `${rupees(order.total_amount)}, paying by ${methodWord(order.payment_method)}`
  const members = Array.isArray(order.team_members) ? order.team_members.length : 0
  return payload('order', {
    title: team ? `New Team Print Order from ${teamName || nameOf(customer)}` : `New Print Order from ${nameOf(customer)}`,
    body: team
      ? `Order #${ref}: ${count(order.quantity, 'card', 'cards')} for ${count(members, 'member', 'members')}, ${money}. The print-ready artwork has to be prepared and uploaded.`
      : `Order #${ref}: ${count(order.quantity, 'card', 'cards')}, ${money}. Review it and confirm it.`,
    link: orderLink(order.id),
    data: { order_id: order.id, team_order: team },
    dedupeKey: `admin:order:${order.id}`,
  })
}

/**
 * A bank transfer slip was uploaded for a print order and is waiting to be checked. `round`
 * counts the slips rejected before this one, so a new slip after a rejection is told again
 * and the same slip sent twice is not.
 */
function orderProofUploaded({ order, customer, round = 0 }) {
  return payload('payment', {
    title: `Transfer Slip to Check for Order #${orderRef(order.id)}`,
    body: `${nameOf(customer)} uploaded a bank transfer slip for ${rupees(order.total_amount)}. Check it, then mark the order paid or reject the slip.`,
    link: orderLink(order.id),
    data: { order_id: order.id, change: 'proof_uploaded' },
    dedupeKey: `admin:order-proof:${order.id}:${Number(round) || 0}`,
  })
}

/** An online payment for a print order was confirmed by the provider. */
function orderPaid({ payment, customer }) {
  return payload('payment', {
    title: `Payment Received for Order #${orderRef(payment.order_id)}`,
    body: `${nameOf(customer)} paid ${rupees(payment.amount)} with ${methodWord(payment.provider)}. Confirm the order if it is still pending.`,
    link: orderLink(payment.order_id),
    data: { order_id: payment.order_id, change: 'paid' },
    dedupeKey: `admin:order-paid:${payment.order_id}`,
  })
}

/** A provider took money for something that was already paid another way: it has to be sent back by hand. */
function duplicatePayment({ payment, customer }) {
  const forWhat = payment.order_id ? `order #${orderRef(payment.order_id)}` : 'a plan purchase'
  return payload('payment', {
    title: 'Duplicate Payment Needs a Refund',
    body: `${nameOf(customer)} paid ${rupees(payment.amount)} with ${methodWord(payment.provider)} (reference ${clean(payment.reference, 60)}) for ${forWhat}, which was already paid. Refund this payment by hand.`,
    link: adminLink('payments'),
    data: { payment_id: payment.id, order_id: payment.order_id || null, change: 'duplicate' },
    dedupeKey: `admin:duplicate-payment:${payment.id}`,
  })
}

/** A bank transfer slip was uploaded for a plan purchase: the plan starts when an admin marks it paid. */
function planProofUploaded({ purchase, customer, round = 0 }) {
  const plan = clean(purchase.plan_name, 60) || 'Plan'
  const what = purchase.team_id
    ? `a team plan with ${count(Number(purchase.seats) || 0, 'seat', 'seats')}`
    : `${count(Number(purchase.months) || 0, 'month', 'months')}`
  return payload('plan_purchase', {
    title: `Plan Purchase Awaiting Review: ${plan}`,
    body: `${nameOf(customer)} uploaded a bank transfer slip for ${rupees(purchase.amount)} (${what}). Check it under Plan Purchases, then mark it paid or reject the slip.`,
    link: adminLink('plans'),
    data: { plan_purchase_id: purchase.id, team_id: purchase.team_id || null },
    dedupeKey: `admin:plan-proof:${purchase.id}:${Number(round) || 0}`,
  })
}

const TOPIC_WORDS = { GENERAL: 'General question', SALES: 'Sales', TEAMS: 'Teams and companies', SUPPORT: 'Support', PRINTING: 'Printed cards', PARTNERSHIP: 'Partnership' }

/** Someone wrote to QRCard through the site's Contact page. Their name and message are a stranger's text. */
function messageReceived(message) {
  const topic = TOPIC_WORDS[message.topic] || TOPIC_WORDS.GENERAL
  return payload('message', {
    title: `New Message from ${clean(message.name, 80) || 'a Visitor'}`,
    body: `${topic}: ${clean(message.message, 300)}`,
    link: adminLink('messages', `?message=${encodeURIComponent(message.id)}`),
    data: { message_id: message.id, topic: message.topic || 'GENERAL' },
    dedupeKey: `admin:message:${message.id}`,
  })
}

/* ── Sending ───────────────────────────────────────────────────────────────────────────── */

const silenced = () => process.env.NODE_ENV !== 'production' && process.env.RUN_DB_TESTS === '1' && process.env.ADMIN_ALERTS_IN_TESTS !== '1'

/** The ids of the admins to tell about `kind`: active, role ADMIN, switch on, not the one who caused it. */
async function recipientsFor(kind, exceptUserId = null) {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN', is_active: true },
    select: { id: true, profile: { select: { notification_prefs: true } } },
  })
  return admins
    .filter((admin) => admin.id !== exceptUserId && readAdminPrefs(admin.profile?.notification_prefs)[kind])
    .map((admin) => admin.id)
}

/** Tells the admins. Resolves how many were told (0 on any failure); never throws. */
async function notifyAdmins(kind, content, { exceptUserId = null } = {}) {
  try {
    if (!KINDS.includes(kind) || !content || silenced()) return 0
    // Whatever the caller built, an admin notification is this type and stays in the app.
    const safe = { ...content, type: ADMIN_TYPE, email: false }
    const ids = await recipientsFor(kind, exceptUserId)
    const made = await Promise.all(ids.map((id) => notify(id, safe)))
    return made.filter(Boolean).length
  } catch (err) {
    console.error(`[admin alerts] could not notify (${kind}):`, err?.message || err)
    return 0
  }
}

/** How the customer is named to an admin: the name on their card, else their username. Never throws. */
async function customerOf(userId) {
  try {
    if (!userId) return { name: '' }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { username: true, profile: { select: { full_name: true } } } })
    return { name: user?.profile?.full_name || user?.username || '' }
  } catch {
    return { name: '' }
  }
}

/** Runs one of the events below without ever rejecting; the promise is for tests, callers do not await it. */
function fire(kind, work) {
  return Promise.resolve()
    .then(work)
    .catch((err) => {
      console.error(`[admin alerts] could not prepare (${kind}):`, err?.message || err)
      return 0
    })
}

/*
 * The events. Each is called after the transaction that made the record has committed, with
 * the record itself, and is NOT awaited.
 */
const events = {
  /** orders/order.service.js placeOrder(): an account's own order or a team order. */
  orderPlaced: (order) => fire('order', async () => {
    if (!order || silenced()) return 0
    return notifyAdmins('order', orderPlaced({ order, customer: await customerOf(order.user_id) }), { exceptUserId: order.user_id })
  }),

  /** orders/order.service.js savePaymentProof(): only the first slip since the order was placed or since a rejection. */
  orderProofUploaded: (order) => fire('payment', async () => {
    if (!order || silenced()) return 0
    // Rejecting a slip is the only PROOF line an admin writes in an order's history.
    const round = await prisma.orderEvent.count({ where: { order_id: order.id, kind: 'PROOF', actor_type: 'ADMIN' } })
    return notifyAdmins('payment', orderProofUploaded({ order, customer: await customerOf(order.user_id), round }), { exceptUserId: order.user_id })
  }),

  /** payments/payment.service.js markOrderPaid(): the request that flipped the order to paid. `actorId`: the admin who rechecked it, if one did. */
  orderPaid: (payment, { actorId = null } = {}) => fire('payment', async () => {
    if (!payment?.order_id || silenced()) return 0
    return notifyAdmins('payment', orderPaid({ payment, customer: await customerOf(payment.user_id) }), { exceptUserId: actorId || payment.user_id })
  }),

  /** payments/payment.service.js and plans/plan.purchase.activate.js: money taken twice. */
  duplicatePayment: (payment, { actorId = null } = {}) => fire('payment', async () => {
    if (!payment?.id || silenced()) return 0
    return notifyAdmins('payment', duplicatePayment({ payment, customer: await customerOf(payment.user_id) }), { exceptUserId: actorId })
  }),

  /** plans/plan.purchase.service.js savePaymentProof(): an account's or a team's plan, first slip of a round. */
  planProofUploaded: (purchase) => fire('plan_purchase', async () => {
    if (!purchase || silenced()) return 0
    // The buyer is told about every rejected slip (plan.purchase.notices.js planProofRejected),
    // keyed by the purchase; a deleted one leaves its marker, so this counts all of them.
    const round = await prisma.notification.count({ where: { user_id: purchase.user_id, dedupe_key: { startsWith: `plan_purchase:${purchase.id}:proof_rejected:` } } })
    return notifyAdmins('plan_purchase', planProofUploaded({ purchase, customer: await customerOf(purchase.user_id), round }), { exceptUserId: purchase.user_id })
  }),

  /** site/site.service.js submitMessage(): a new message from the Contact page. */
  messageReceived: (message) => fire('message', async () => {
    if (!message || silenced()) return 0
    return notifyAdmins('message', messageReceived(message), { exceptUserId: message.user_id || null })
  }),
}

/* ── The switches ──────────────────────────────────────────────────────────────────────── */

async function getAdminPreferences(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId }, select: { notification_prefs: true } })
  return { preferences: readAdminPrefs(profile?.notification_prefs) }
}

/** Changes only the switches that were sent; the rest, and the account's email switches, keep their value. */
async function updateAdminPreferences(userId, changes) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId }, select: { notification_prefs: true } })
  const before = readAdminPrefs(profile?.notification_prefs)
  const preferences = { ...before }
  for (const kind of KINDS) {
    if (typeof changes?.[kind] === 'boolean') preferences[kind] = changes[kind]
  }
  const stored = mergeAdminPrefs(profile?.notification_prefs, preferences)
  await prisma.profile.upsert({
    where: { user_id: userId },
    update: { notification_prefs: stored },
    create: { user_id: userId, notification_prefs: stored },
  })
  return { preferences, before }
}

module.exports = {
  KINDS,
  DEFAULT_ADMIN_PREFS,
  LINK_PAGES,
  readAdminPrefs,
  mergeAdminPrefs,
  adminLink,
  builders: { orderPlaced, orderProofUploaded, orderPaid, duplicatePayment, planProofUploaded, messageReceived },
  recipientsFor,
  notifyAdmins,
  events,
  getAdminPreferences,
  updateAdminPreferences,
}
