/*
 * Run with: RUN_DB_TESTS=1 node --test src/access/access.integration.test.js
 *
 * The access matrix: EVERY route of the live app, called as every kind of caller, with the
 * answers held against src/access/policy.js. It runs the real app in this process on a free
 * port, against the database in DATABASE_URL (a local one only).
 *
 * Callers: nobody (no token), a made-up token, a deleted account's token, a deactivated account,
 * an admin who was just demoted (the token still says ADMIN: refused everywhere until they
 * sign in again), user A (owns every record used
 * here, and a team), user B (a stranger, with a team of their own), a member of A's team, a
 * member whose card A switched off, and an admin.
 *
 * What is asserted for each route, by its class in the policy:
 *   public             nobody is refused for lack of sign-in, and a bad or deactivated token
 *                      changes nothing (it is treated as no token)
 *   user               401 without a valid token (or with one issued under another role),
 *                      403 when deactivated, allowed for any account
 *   owner-of-resource  as user; a stranger AND an admin get 404 on A's record, the record is
 *                      unchanged afterwards, and A is let through
 *   team-owner         as above; the team's own members get 404 too
 *   admin              401 / 403 for everyone but an active ADMIN (decided by the database, not
 *                      by what the token says: a token that says ADMIN for an account that is
 *                      no longer one is a 401)
 * "Allowed" means not refused for who the caller is: 2xx, or a 400 / 404-for-a-missing-record /
 * 409 / 422 from the handler's own checks. Requests carry empty or harmless bodies, so nothing
 * real is paid, emailed or changed outside the throwaway accounts.
 *
 * It FAILS when the app has a route the policy does not cover, when a route's middleware lacks
 * the guard its class needs, or when a record-level route has no cross-user case here (FIXTURES).
 *
 * Everything it creates is deleted at the end. No email is sent (mail is switched off for this
 * process) and no payment provider or AI service is called.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Before the app loads. Each request below names its own client address, so the per-address
  // rate limiters never get in the way; that needs one trusted proxy hop.
  process.env.TRUST_PROXY = '1'
  // Empty values survive dotenv: no mail service, no AI service, no background job.
  process.env.RESEND_API_KEY = ''
  process.env.GROQ_API_KEY = ''
  process.env.GEMINI_API_KEY = ''
  // No reCAPTCHA either: Google is never asked, and the sign-in routes are judged on their own checks.
  process.env.RECAPTCHA_SITE_KEY = ''
  process.env.RECAPTCHA_SECRET_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  // The Google client this run pretends to be (Google itself is never called: see the stub below).
  process.env.GOOGLE_CLIENT_ID = 'access-test.apps.googleusercontent.com'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const tag = crypto.randomBytes(4).toString('hex')
const hex = (bytes) => crypto.randomBytes(bytes).toString('hex')
const uuid = () => crypto.randomUUID()
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n')
const UPLOADS = path.join(__dirname, '../../uploads')

test('access matrix: every route, every kind of caller', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../config/db')
  const app = require('../app')
  const { signToken } = require('../utils/jwt')
  const jwt = require('jsonwebtoken')
  const teamCards = require('../modules/teams/team.public')
  const { checkAccess } = require('./check')

  const madeUsers = []
  const madeFiles = []
  // A plan made only when the database has none, for the plan purchase fixtures.
  let madePlan = null
  let server
  let base

  t.after(async () => {
    for (const file of madeFiles) fs.rmSync(file, { force: true })
    await prisma.user.deleteMany({ where: { id: { in: madeUsers } } })
    await require('../modules/orders/order.events').removeOrphanEvents()
    if (madePlan) await prisma.plan.deleteMany({ where: { id: madePlan } })
    const left = await prisma.user.count({ where: { email: { endsWith: `_${tag}@qrcard.test` } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway accounts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  base = `http://127.0.0.1:${server.address().port}`

  /* ── Callers ───────────────────────────────────────────────────────────────────────────── */

  async function makeUser(label, { role = 'USER', tokenRole = role, is_active = true } = {}) {
    const username = `ac${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: { email: `${username}_${tag}@qrcard.test`, username, role, is_active, is_verified: true, profile: { create: { full_name: `Access ${label}`, notification_prefs: QUIET } } },
    })
    madeUsers.push(user.id)
    // The token is signed with `tokenRole`, which may differ from the role in the database.
    return { label, id: user.id, username, email: user.email, token: signToken({ id: user.id, username, role: tokenRole }) }
  }

  const anon = { label: 'anonymous', token: null }
  const garbage = { label: 'made-up token', token: 'not.a.token' }
  const A = await makeUser('a')
  const B = await makeUser('b')
  const M = await makeUser('m')
  const D = await makeUser('d')
  const admin = await makeUser('adm', { role: 'ADMIN' })
  const demoted = await makeUser('dem', { role: 'USER', tokenRole: 'ADMIN' })
  const deactivated = await makeUser('off', { role: 'USER', is_active: false })
  const deactivatedAdmin = await makeUser('offadm', { role: 'ADMIN', is_active: false })
  const ghost = await makeUser('gone')
  await prisma.user.delete({ where: { id: ghost.id } })

  // Never signed in to this API at all: every one of these must be 401 on a protected route.
  const noSession = [anon, garbage, ghost]
  // Signed in once, switched off since: 403 on every protected route.
  const switchedOff = [deactivated, deactivatedAdmin]

  let clients = 0
  async function call(actor, method, routePath, { body, form, headers } = {}) {
    clients += 1
    const sent = { 'x-forwarded-for': `10.${(clients >> 16) & 255}.${(clients >> 8) & 255}.${clients & 255}`, ...headers }
    if (actor?.token) sent.authorization = `Bearer ${actor.token}`
    let payload
    if (form) payload = form()
    else if (method !== 'GET' && method !== 'HEAD') {
      sent['content-type'] = 'application/json'
      payload = JSON.stringify(body ?? {})
    }
    const res = await fetch(base + routePath, { method, headers: sent, body: payload, redirect: 'manual' })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON: a file, a CSV or a page */ }
    // "Sign out everywhere" ends every token the caller had and answers with the one that
    // replaces it on this device. The caller carries on with that, as the site does.
    if (res.status === 200 && routePath === '/api/auth/logout-all' && actor?.token && json?.data?.token) actor.token = json.data.token
    return { status: res.status, json, text, headers: res.headers }
  }
  const fileForm = (field, bytes, name, type) => () => {
    const form = new FormData()
    form.append(field, new Blob([bytes], { type }), name)
    return form
  }

  /* ── A's team, and B's ─────────────────────────────────────────────────────────────────── */

  const memberRow = (user, extra = {}) => ({ user_id: user.id, name: `Access ${user.label}`, email: user.email, status: 'ACTIVE', joined_at: new Date(), ...extra })
  const team = await prisma.team.create({
    data: {
      name: `Access Team ${tag}`,
      slug: `access-team-${tag}`,
      owner_id: A.id,
      members: { create: [memberRow(A, { role: 'OWNER' }), memberRow(M), memberRow(D, { status: 'DEACTIVATED' })] },
    },
    include: { members: true },
  })
  const memberOf = (user) => team.members.find((m) => m.user_id === user.id)
  const otherTeam = await prisma.team.create({
    data: { name: `Other Team ${tag}`, slug: `other-team-${tag}`, owner_id: B.id, members: { create: [memberRow(B, { role: 'OWNER' }), { name: 'Their Member', email: `their_${tag}@qrcard.test`, status: 'INVITED' }] } },
    include: { members: true },
  })

  let invites = 0
  /** A fresh invitation in A's team, sent long enough ago to be re-sent. Returns the row and its token. */
  async function makeInvite(inTeam = team) {
    invites += 1
    const { token, ...stored } = teamCards.newInvite(new Date(Date.now() - 5 * 60 * 1000))
    const member = await prisma.teamMember.create({
      data: { team_id: inTeam.id, name: `Invited ${invites}`, email: `inv${invites}_${tag}@qrcard.test`, status: 'INVITED', card_slug: `acinv${invites}${tag}`, ...stored },
    })
    return { member, token }
  }

  /* ── A's records ───────────────────────────────────────────────────────────────────────── */

  function storeFile(folder, name, bytes) {
    const file = path.join(UPLOADS, folder, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, bytes)
    madeFiles.push(file)
    return { file, url: `${process.env.APP_BASE_URL}/uploads/${folder}/${name}` }
  }

  async function makeOrder(owner = A, data = {}) {
    return prisma.printingOrder.create({
      data: { user_id: owner.id, design_config: {}, qr_type: 'ONLINE', quantity: 100, total_amount: 150000, payment_method: 'BANK_TRANSFER', delivery_zone: 'KATHMANDU_VALLEY', ...data },
    })
  }
  const makePayment = async (provider, owner = A) => {
    const order = await makeOrder(owner, { payment_method: provider })
    const payment = await prisma.payment.create({ data: { order_id: order.id, user_id: owner.id, provider, amount: 150000, reference: `QRC-${Date.now()}-${hex(6)}`, test_mode: true } })
    return { order, payment }
  }
  const row = (model, id) => () => prisma[model].findUnique({ where: { id } })
  /** A plan purchase of A's. Any plan row will do: these are made directly, not bought. */
  async function makePurchase(data = {}) {
    let plan = await prisma.plan.findFirst({ where: { kind: 'ACCOUNT' } })
    if (!plan) {
      plan = await prisma.plan.create({ data: { key: `ACCESS${tag}`.toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 24), name: 'Access Test Plan', price_monthly: 50000 } })
      madePlan = plan.id
    }
    return prisma.planPurchase.create({
      data: { user_id: A.id, plan_id: plan.id, months: 1, amount: 50000, unit_price: 50000, plan_name: plan.name, payment_method: 'BANK_TRANSFER', ...data },
    })
  }

  /*
   * One entry for every route whose record must belong to the caller. Each call makes a fresh
   * record of A's and says how to address it: { params, body, form, snapshot, ownerBody,
   * ownerExpect, strangerExpect }. `body` is a VALID request, so that the only thing standing
   * between a stranger and the record is the ownership check. `snapshot` reads the record; it
   * must read the same after the strangers have tried. A's own call uses `ownerBody` when the
   * valid body would do something real (start a payment).
   */
  const FIXTURES = {
    'PATCH /api/profile/access-requests/:id': async () => {
      const r = await prisma.accessRequest.create({ data: { user_id: A.id, name: 'Visitor', contact: '9800000000', token: hex(24) } })
      return { params: { id: r.id }, body: { status: 'APPROVED' }, snapshot: row('accessRequest', r.id) }
    },
    'DELETE /api/profile/access-requests/:id': async () => {
      const r = await prisma.accessRequest.create({ data: { user_id: A.id, name: 'Visitor', contact: '9800000000', token: hex(24) } })
      return { params: { id: r.id }, snapshot: row('accessRequest', r.id) }
    },

    'GET /api/orders/:id': async () => { const o = await makeOrder(); return { params: { id: o.id }, ownerExpect: 200 } },
    'GET /api/orders/:id/reorder': async () => { const o = await makeOrder(); return { params: { id: o.id } } },
    'GET /api/orders/:id/events': async () => { const o = await makeOrder(); return { params: { id: o.id }, ownerExpect: 200 } },
    'GET /api/orders/:id/print-file': async () => {
      const stored = storeFile('print-files', `${hex(24)}.pdf`, PDF)
      const o = await makeOrder(A, { print_file_url: stored.url })
      return { params: { id: o.id }, ownerExpect: 200 }
    },
    'GET /api/orders/:id/receipt': async () => {
      const o = await makeOrder(A, { payment_status: 'PAID', paid_at: new Date() })
      return { params: { id: o.id }, ownerExpect: 200 }
    },
    'GET /api/orders/:id/payment-proof': async () => {
      const stored = storeFile('payment-proofs', `${hex(24)}.png`, PNG)
      const o = await makeOrder(A, { payment_proof_url: stored.url, payment_proof_at: new Date() })
      return { params: { id: o.id }, ownerExpect: 200 }
    },
    'POST /api/orders/:id/payment-proof': async () => {
      const o = await makeOrder()
      // Strangers send a real picture: it must not be stored against A's order. A sends none.
      return { params: { id: o.id }, form: fileForm('file', PNG, 'slip.png', 'image/png'), ownerForm: null, snapshot: row('printingOrder', o.id), ownerExpect: 400 }
    },
    'PATCH /api/orders/:id/cancel': async () => { const o = await makeOrder(); return { params: { id: o.id }, snapshot: row('printingOrder', o.id), ownerExpect: 200 } },

    // A stranger who names A's order or payment must be stopped before any provider is called.
    'POST /api/payments/initiate': async () => {
      const o = await makeOrder(A, { payment_method: 'KHALTI' })
      return { body: { order_id: o.id, provider: 'KHALTI' }, ownerBody: { order_id: o.id, provider: 'NOT_A_PROVIDER' }, ownerExpect: 400, snapshot: () => prisma.payment.count({ where: { order_id: o.id } }) }
    },
    'POST /api/payments/esewa/verify': async () => {
      const { payment } = await makePayment('ESEWA')
      const data = Buffer.from(JSON.stringify({ transaction_uuid: payment.reference, status: 'COMPLETE', total_amount: '1500.0', product_code: 'EPAYTEST', signed_field_names: 'transaction_uuid', signature: 'x' })).toString('base64')
      return { body: { reference: payment.reference, data }, ownerBody: { reference: payment.reference }, ownerExpect: 400, snapshot: row('payment', payment.id) }
    },
    'POST /api/payments/khalti/verify': async () => {
      const { payment } = await makePayment('KHALTI')
      return { body: { reference: payment.reference, pidx: 'abcdef123456' }, ownerBody: { reference: payment.reference }, ownerExpect: 400, snapshot: row('payment', payment.id) }
    },
    'POST /api/payments/recheck': async () => {
      const { payment } = await makePayment('KHALTI')
      return { body: { reference: payment.reference }, ownerBody: {}, ownerExpect: 400, snapshot: row('payment', payment.id) }
    },

    // A's plan purchases: cancelling, the receipt and the transfer slip.
    'PATCH /api/plans/purchases/:id/cancel': async () => { const p = await makePurchase(); return { params: { id: p.id }, snapshot: row('planPurchase', p.id), ownerExpect: 200 } },
    'GET /api/plans/purchases/:id/receipt': async () => {
      const p = await makePurchase({ status: 'PAID', paid_at: new Date(), starts_at: new Date(), ends_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) })
      return { params: { id: p.id }, ownerExpect: 200 }
    },
    'GET /api/plans/purchases/:id/payment-proof': async () => {
      const stored = storeFile('payment-proofs', `${hex(24)}.png`, PNG)
      const p = await makePurchase({ payment_proof_url: stored.url, payment_proof_at: new Date() })
      return { params: { id: p.id }, ownerExpect: 200 }
    },
    'POST /api/plans/purchases/:id/payment-proof': async () => {
      const p = await makePurchase()
      // Strangers send a real picture: it must not be stored against A's purchase. A sends none.
      return { params: { id: p.id }, form: fileForm('file', PNG, 'slip.png', 'image/png'), ownerForm: null, snapshot: row('planPurchase', p.id), ownerExpect: 400 }
    },

    'PUT /api/links/:id': async () => {
      const l = await prisma.profileLink.create({ data: { user_id: A.id, title: 'Mine', url: 'https://example.com', position: 7 } })
      return { params: { id: l.id }, body: { title: 'Taken over' }, snapshot: row('profileLink', l.id), ownerExpect: 200 }
    },
    'DELETE /api/links/:id': async () => {
      const l = await prisma.profileLink.create({ data: { user_id: A.id, title: 'Mine', url: 'https://example.com' } })
      return { params: { id: l.id }, snapshot: row('profileLink', l.id), ownerExpect: 200 }
    },
    // The ids are in the body: a stranger's request succeeds but must change nothing of A's.
    'PUT /api/links/reorder': async () => {
      const l = await prisma.profileLink.create({ data: { user_id: A.id, title: 'Mine', url: 'https://example.com', position: 7 } })
      return { body: { ids: [l.id] }, snapshot: row('profileLink', l.id), strangerExpect: 200, ownerExpect: 200 }
    },

    'PATCH /api/contacts/:id': async () => {
      const c = await prisma.contact.create({ data: { user_id: A.id, name: 'Lead', phone: '9800000001' } })
      return { params: { id: c.id }, body: { name: 'Taken over' }, snapshot: row('contact', c.id), ownerExpect: 200 }
    },
    'DELETE /api/contacts/:id': async () => {
      const c = await prisma.contact.create({ data: { user_id: A.id, name: 'Lead', phone: '9800000001' } })
      return { params: { id: c.id }, snapshot: row('contact', c.id), ownerExpect: 200 }
    },
    'POST /api/contacts/bulk': async () => {
      const c = await prisma.contact.create({ data: { user_id: A.id, name: 'Lead', phone: '9800000001' } })
      return { body: { ids: [c.id], action: 'delete' }, snapshot: row('contact', c.id), strangerExpect: 200, ownerExpect: 200 }
    },

    ...Object.fromEntries([
      ['PATCH /api/cards/:id', { label: 'Taken' }],
      ['POST /api/cards/:id/activate'],
      ['GET /api/cards/:id/qr'],
      ['DELETE /api/cards/:id'],
    ].map(([key, body]) => [key, async () => {
      // An additional card of A's, with an address of its own (the primary card is the profile itself).
      const c = await prisma.userCard.create({ data: { user_id: A.id, label: 'Second', username: `acc${hex(4)}_${tag}`.slice(0, 20), name: 'Access a' } })
      return { params: { id: c.id }, body, snapshot: row('userCard', c.id), ownerExpect: 200 }
    }])),

    /* The public ID check of A's team: its settings and its members' codes are the owner's alone. */
    'GET /api/teams/:id/verify': async () => ({ params: { id: team.id }, snapshot: row('team', team.id), ownerExpect: 200 }),
    'PATCH /api/teams/:id/verify': async () => ({ params: { id: team.id }, body: { show_member_no: true }, snapshot: row('team', team.id), ownerExpect: 200 }),
    'POST /api/teams/:id/verify/validity': async () => ({ params: { id: team.id }, body: { valid_until: '2031-04-13' }, snapshot: () => prisma.teamMember.findMany({ where: { team_id: team.id }, select: { id: true, valid_until: true }, orderBy: { id: 'asc' } }), ownerExpect: 200 }),
    ...Object.fromEntries([
      ['PATCH /api/teams/:id/verify/members/:memberId', { member_no: 'S-1001' }],
      ['POST /api/teams/:id/verify/members/:memberId/regenerate'],
      ['GET /api/teams/:id/verify/members/:memberId/card'],
    ].map(([key, body]) => [key, async () => {
      const memberId = memberOf(M).id
      return { params: { id: team.id, memberId }, body, snapshot: row('teamMember', memberId), ownerExpect: 200 }
    }])),

    ...Object.fromEntries(['PATCH /api/notifications/:id/read', 'DELETE /api/notifications/:id'].map((key) => [key, async () => {
      const n = await prisma.notification.create({ data: { user_id: A.id, type: 'ORDER', title: 'Your order' } })
      return { params: { id: n.id }, snapshot: row('notification', n.id), ownerExpect: 200 }
    }])),

    'PATCH /api/appointments/:id': async () => {
      const a = await prisma.appointment.create({ data: { user_id: A.id, name: 'Visitor', phone: '9800000002', preferred_at: new Date(Date.now() + 3 * 86400000), token: hex(24) } })
      return { params: { id: a.id }, body: { action: 'decline' }, snapshot: row('appointment', a.id) }
    },
    'DELETE /api/appointments/:id': async () => {
      const a = await prisma.appointment.create({ data: { user_id: A.id, name: 'Visitor', phone: '9800000002', preferred_at: new Date(Date.now() - 3 * 86400000), status: 'DECLINED', token: hex(24) } })
      return { params: { id: a.id }, snapshot: row('appointment', a.id) }
    },
    ...Object.fromEntries(['PATCH /api/feedback/:id/read', 'DELETE /api/feedback/:id'].map((key) => [key, async () => {
      const f = await prisma.feedback.create({ data: { user_id: A.id, rating: 5, comment: 'Great' } })
      return { params: { id: f.id }, snapshot: row('feedback', f.id), ownerExpect: 200 }
    }])),
    // Showing feedback publicly: only its owner, and only with the customer's consent on the row.
    'PATCH /api/feedback/:id/publish': async () => {
      const f = await prisma.feedback.create({ data: { user_id: A.id, rating: 5, comment: 'Great', may_publish: true } })
      return { params: { id: f.id }, body: { published: true }, snapshot: row('feedback', f.id), ownerExpect: 200 }
    },
    ...Object.fromEntries([
      ['GET /api/inquiries/:id'],
      ['PATCH /api/inquiries/:id', { status: 'CONTACTED', owner_note: 'Taken' }],
      ['DELETE /api/inquiries/:id'],
    ].map(([key, body]) => [key, async () => {
      const q = await prisma.inquiry.create({ data: { user_id: A.id, name: 'Visitor', contact: '9800000003', answers: [{ id: 'q1', label: 'Course', value: 'BCA' }] } })
      return { params: { id: q.id }, body, snapshot: row('inquiry', q.id), ownerExpect: 200 }
    }])),

    /* Queues: A's queue with one person being served and one waiting. */
    ...Object.fromEntries([
      ['GET /api/queues/:id', undefined, 200],
      ['PATCH /api/queues/:id', { name: 'Renamed', is_open: false }, 200],
      ['DELETE /api/queues/:id', undefined, 200],
      ['POST /api/queues/:id/tickets', { name: 'Walk In' }, 201],
      ['POST /api/queues/:id/action', { action: 'serve' }, 200],
    ].map(([key, body, ownerExpect]) => [key, async () => {
      const q = await prisma.queue.create({ data: { user_id: A.id, name: 'OPD', is_open: true } })
      const day = require('../modules/queues/queue.rules').nepalDay()
      await prisma.queueTicket.createMany({ data: [
        { queue_id: q.id, day, number: 1, status: 'CALLED', called_at: new Date(), name: 'First Person', token: hex(24) },
        { queue_id: q.id, day, number: 2, name: 'Second Person', token: hex(24) },
      ] })
      const snapshot = () => prisma.queue.findUnique({ where: { id: q.id }, include: { tickets: { orderBy: { number: 'asc' } } } })
      return { params: { id: q.id }, body, snapshot, ownerExpect }
    }])),

    /* Teams: A owns `team`. Its own members are strangers to the owner's actions too. */
    'PATCH /api/teams/:id': async () => ({ params: { id: team.id }, body: { name: `Access Team ${tag}`, locked_fields: { company: true } }, snapshot: row('team', team.id), ownerExpect: 200 }),
    'POST /api/teams/:id/logo': async () => ({ params: { id: team.id }, form: fileForm('file', PNG, 'logo.png', 'image/png'), ownerForm: null, snapshot: row('team', team.id), ownerExpect: 400 }),
    'GET /api/teams/:id/dashboard': async () => ({ params: { id: team.id }, ownerExpect: 200 }),
    'POST /api/teams/:id/members': async () => ({
      params: { id: team.id },
      body: { name: 'New Person', email: `new${hex(3)}_${tag}@qrcard.test` },
      snapshot: () => prisma.teamMember.count({ where: { team_id: team.id } }),
      ownerExpect: 201,
    }),
    'POST /api/teams/:id/members/bulk': async () => ({
      params: { id: team.id },
      body: { members: [{ name: 'Bulk Person', email: `bulk${hex(3)}_${tag}@qrcard.test` }] },
      snapshot: () => prisma.teamMember.count({ where: { team_id: team.id } }),
      ownerExpect: 201,
    }),
    'POST /api/teams/:id/members/:memberId/invite': async () => {
      const { member } = await makeInvite()
      return { params: { id: team.id, memberId: member.id }, snapshot: row('teamMember', member.id), ownerExpect: 200 }
    },
    'PATCH /api/teams/:id/members/:memberId': async () => {
      const { member } = await makeInvite()
      return { params: { id: team.id, memberId: member.id }, body: { job_title: 'Changed' }, snapshot: row('teamMember', member.id), ownerExpect: 200 }
    },
    'DELETE /api/teams/:id/members/:memberId': async () => {
      const { member } = await makeInvite()
      return { params: { id: team.id, memberId: member.id }, snapshot: row('teamMember', member.id), ownerExpect: 200 }
    },
    /* The team's plan: its owner only. A member of the team (M) cannot read it, price it or buy. */
    'GET /api/teams/:id/plan': async () => ({ params: { id: team.id }, ownerExpect: 200 }),
    'GET /api/teams/:id/plan/purchases': async () => ({ params: { id: team.id }, ownerExpect: 200 }),
    // No team plan is running, so the owner's own request is refused for that reason (409) after the ownership check; everybody else never gets that far.
    'POST /api/teams/:id/plan/quote': async () => ({ params: { id: team.id }, body: { action: 'ADD_SEATS', seats: 1 }, snapshot: row('team', team.id), ownerExpect: 409 }),
    'POST /api/teams/:id/plan/purchases': async () => ({
      params: { id: team.id },
      body: { action: 'ADD_SEATS', seats: 1, payment_method: 'BANK_TRANSFER' },
      snapshot: async () => [await prisma.planPurchase.count({ where: { team_id: team.id } }), await prisma.team.findUnique({ where: { id: team.id }, select: { plan_id: true, plan_expires_at: true, seat_limit: true } })],
      ownerExpect: 409,
    }),
    'POST /api/orders/team/quote': async () => ({
      body: { team_id: team.id, members: [{ member_id: memberOf(M).id, quantity: 100 }], delivery_zone: 'KATHMANDU_VALLEY' },
      ownerExpect: 200,
    }),
    'POST /api/orders/team': async () => ({
      body: { team_id: team.id, members: [{ member_id: memberOf(M).id, quantity: 100 }], delivery_name: 'Access Test', delivery_phone: '9800000003', delivery_address: 'Kathmandu', delivery_zone: 'KATHMANDU_VALLEY', payment_method: 'COD' },
      // A's own call leaves the address out: the point is that A reaches the handler, not a real order.
      ownerBody: { team_id: team.id, members: [{ member_id: memberOf(M).id, quantity: 100 }] },
      ownerExpect: 400,
      snapshot: () => prisma.printingOrder.count({ where: { team_id: team.id } }),
    }),
  }

  /* ── Reading an answer ─────────────────────────────────────────────────────────────────── */

  // A plan that does not include a feature answers 403 with its own code. That is about what
  // the account has bought, not about who the caller is.
  const planRefusal = (res) => res.status === 403 && typeof res.json?.code === 'string' && res.json.code.startsWith('PLAN_')
  const refusedForIdentity = (res) => res.status === 401 || (res.status === 403 && !planRefusal(res))
  const show = (res) => `${res.status} ${String(res.json?.message || res.text || '').slice(0, 120)}`

  const DEFAULT_PARAMS = () => ({ code: 'ABCDE12345', id: uuid(), memberId: uuid(), username: A.username, token: hex(32), reference: `QRC-${hex(8)}`, kind: 'WORK', type: 'online' })
  const fill = (routePath, params = {}) => {
    const values = { ...DEFAULT_PARAMS(), ...params }
    return routePath.replace(/:(\w+)(\([^)]*\))?/g, (_all, name, pattern) => encodeURIComponent(pattern ? pattern.slice(1, -1).split('|')[0] : values[name]))
  }

  const failures = []
  const expectStatus = (route, actor, res, wanted, why) => {
    const ok = Array.isArray(wanted) ? wanted.includes(res.status) : res.status === wanted
    if (!ok) failures.push(`${route.key} as ${actor.label}: expected ${[].concat(wanted).join(' or ')} (${why}), got ${show(res)}`)
  }
  const expectAllowed = (route, actor, res, why, { notFoundOk = true } = {}) => {
    if (refusedForIdentity(res)) failures.push(`${route.key} as ${actor.label}: should be allowed (${why}) but was refused: ${show(res)}`)
    else if (res.status >= 500) failures.push(`${route.key} as ${actor.label}: the server failed: ${show(res)}`)
    else if (res.status === 404 && !notFoundOk) failures.push(`${route.key} as ${actor.label}: should reach its own record (${why}) but got ${show(res)}`)
  }

  /* ── 1. The structural guard, on the same app the requests go to ───────────────────────── */

  const { routes, entries, problems, counts } = checkAccess(app)

  await t.test('every route has exactly one rule and the middleware its class needs', () => {
    assert.deepEqual(problems, [], `\n${problems.join('\n')}\n`)
    assert.equal(entries.length, routes.length)
    t.diagnostic(`${routes.length} routes: ${Object.entries(counts).map(([name, n]) => `${name} ${n}`).join(', ')}`)
  })

  await t.test('every record-level route has a cross-user case', () => {
    const needed = entries.filter(({ rule }) => ['owner-of-resource', 'team-owner'].includes(rule.class)).map(({ route }) => route.key)
    const missing = needed.filter((key) => !FIXTURES[key])
    assert.deepEqual(missing, [], `add a FIXTURES entry (a record of A's and a valid request for it) for:\n${missing.join('\n')}`)
    const stale = Object.keys(FIXTURES).filter((key) => !needed.includes(key))
    assert.deepEqual(stale, [], 'FIXTURES has entries for routes that are not record-level in the policy')
  })

  /* ── 2. The matrix ─────────────────────────────────────────────────────────────────────── */

  // Calling these as an admin with an empty body would do something real on some databases.
  const plansExist = (await prisma.plan.count()) > 0
  const SKIP_ALLOWED_CALL = new Set(plansExist ? [] : ['POST /api/admin/plans/landing-seed'])

  let requests = 0
  const send = (actor, route, spec = {}) => {
    requests += 1
    return call(actor, route.method, fill(route.path, spec.params), spec)
  }

  async function runPublic(route) {
    const first = await send(anon, route)
    if (first.status === 401 || first.status === 403 || first.status >= 500) failures.push(`${route.key} as anonymous: a public route answered ${show(first)}`)
    // A token that is bad, or belongs to a deactivated or deleted account, is no token at all here.
    for (const actor of [garbage, ghost, ...switchedOff]) {
      const res = await send(actor, route)
      expectStatus(route, actor, res, first.status, 'the same answer as with no token')
    }
  }

  async function runIdentity(route) {
    for (const actor of noSession) expectStatus(route, actor, await send(actor, route), 401, 'no valid token')
    for (const actor of switchedOff) expectStatus(route, actor, await send(actor, route), 403, 'deactivated')
    expectAllowed(route, A, await send(A, route), 'a signed-in account')
  }

  async function refusedWithoutSession(route, spec) {
    for (const actor of noSession) expectStatus(route, actor, await send(actor, route, spec), 401, 'no valid token')
    // The token says ADMIN, the account is a USER now: the session is over, on every signed-in
    // route, until they sign in again. It is never quietly treated as either role.
    expectStatus(route, demoted, await send(demoted, route, spec), 401, 'a token issued under another role')
    for (const actor of switchedOff) expectStatus(route, actor, await send(actor, route, spec), 403, 'deactivated')
  }

  async function runUser(route) {
    await refusedWithoutSession(route)
    // Any active account, admins included (the policy's rule: an admin has a card of their own).
    for (const actor of [A, admin]) expectAllowed(route, actor, await send(actor, route), 'any signed-in account')
  }

  async function runAdmin(route) {
    await refusedWithoutSession(route)
    // The role comes from the database on each request (the demoted admin's stale token was
    // already refused above with 401).
    for (const actor of [A, B]) expectStatus(route, actor, await send(actor, route), 403, 'not an admin')
    if (!SKIP_ALLOWED_CALL.has(route.key)) expectAllowed(route, admin, await send(admin, route), 'an admin')
  }

  async function runOwned(route, strangers) {
    const fixture = await FIXTURES[route.key]()
    const spec = { params: fixture.params, body: fixture.body, form: fixture.form }
    await refusedWithoutSession(route, spec)
    const before = fixture.snapshot ? JSON.stringify(await fixture.snapshot()) : null
    for (const actor of strangers) {
      const res = await send(actor, route, spec)
      expectStatus(route, actor, res, fixture.strangerExpect || 404, 'not their record')
    }
    if (fixture.snapshot) {
      const after = JSON.stringify(await fixture.snapshot())
      if (after !== before) failures.push(`${route.key}: A's record changed after other accounts called it\n  before ${before}\n  after  ${after}`)
    }
    const ownerSpec = { params: fixture.params, body: 'ownerBody' in fixture ? fixture.ownerBody : fixture.body, form: 'ownerForm' in fixture ? fixture.ownerForm : fixture.form }
    const res = await send(A, route, ownerSpec)
    if (fixture.ownerExpect) expectStatus(route, A, res, fixture.ownerExpect, 'their own record')
    else expectAllowed(route, A, res, 'their own record', { notFoundOk: false })
  }

  async function runTeamMember(route) {
    await refusedWithoutSession(route)
    if (route.key === 'GET /api/teams/membership') {
      for (const actor of [A, M, D]) {
        const res = await send(actor, route)
        expectStatus(route, actor, res, 200, 'their own membership')
        if (res.json?.data?.team?.name !== team.name) failures.push(`${route.key} as ${actor.label}: expected their own team, got ${JSON.stringify(res.json?.data)}`)
      }
      // Someone in no team is told so; nothing about any team comes back.
      const res = await send(admin, route)
      expectStatus(route, admin, res, 200, 'in no team')
      if (res.json?.data !== null) failures.push(`${route.key} as ${admin.label}: expected null, got ${JSON.stringify(res.json?.data)}`)
    } else if (route.key === 'GET /api/teams/membership/id') {
      // Each member's own ID and nobody else's: found by the caller's id, there is no id to send.
      for (const actor of [A, M, D]) {
        const res = await send(actor, route)
        expectStatus(route, actor, res, 200, 'their own ID')
        if (res.json?.data?.team?.name !== team.name) failures.push(`${route.key} as ${actor.label}: expected their own team, got ${JSON.stringify(res.json?.data)}`)
      }
      const mine = (await send(M, route)).json?.data
      if (mine?.name !== memberOf(M).name) failures.push(`${route.key} as ${M.label}: expected their own record, got ${JSON.stringify(mine)}`)
      const res = await send(admin, route)
      expectStatus(route, admin, res, 200, 'in no team')
      if (res.json?.data !== null) failures.push(`${route.key} as ${admin.label}: expected null, got ${JSON.stringify(res.json?.data)}`)
    } else if (route.key === 'POST /api/teams/leave') {
      expectStatus(route, admin, await send(admin, route), 404, 'in no team')
      expectStatus(route, A, await send(A, route), 400, 'the owner cannot leave')
      // A member leaves their own membership only: the others stay.
      const leaver = await makeUser(`lv${hex(2)}`)
      const joined = await prisma.teamMember.create({ data: { team_id: team.id, ...memberRow(leaver) } })
      expectStatus(route, leaver, await send(leaver, route), 200, 'a member may leave')
      assert.equal((await prisma.teamMember.findUnique({ where: { id: joined.id } })).status, 'LEFT')
      assert.equal((await prisma.teamMember.findUnique({ where: { id: memberOf(M).id } })).status, 'ACTIVE')
    } else {
      failures.push(`${route.key}: a team-member route with no case in this test. Add one to runTeamMember`)
    }
  }

  await t.test('the matrix', async () => {
    for (const { route, rule } of entries) {
      if (rule.class === 'public') await runPublic(route)
      else if (rule.class === 'identity') await runIdentity(route)
      else if (rule.class === 'user') await runUser(route)
      else if (rule.class === 'admin') await runAdmin(route)
      // An admin is a stranger to A's records on the user routes, like anyone else.
      else if (rule.class === 'owner-of-resource') await runOwned(route, [B, admin])
      else if (rule.class === 'team-owner') await runOwned(route, [B, M, D, admin])
      else if (rule.class === 'team-member') await runTeamMember(route)
      else failures.push(`${route.key}: class ${rule.class} has no case in this test`)
    }
    t.diagnostic(`${requests} requests over ${entries.length} routes`)
    assert.deepEqual(failures, [], `\n${failures.join('\n')}\n`)
  })

  /* ── 3. Tokens and roles ───────────────────────────────────────────────────────────────── */

  await t.test('only a token this server signed, unexpired and of the right kind, signs anyone in', async () => {
    const secret = process.env.JWT_SECRET
    const claims = { id: admin.id, username: admin.username, role: 'ADMIN', type: 'app' }
    const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const forged = {
      'signed with another secret': jwt.sign(claims, `${secret}x`),
      expired: jwt.sign(claims, secret, { expiresIn: -10 }),
      'no signature (alg none)': `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`,
      'not an app token': jwt.sign({ ...claims, type: 'reset' }, secret),
      'no account id': jwt.sign({ role: 'ADMIN', type: 'app' }, secret),
      'an account id that is not an id': jwt.sign({ ...claims, id: { not: null } }, secret),
    }
    for (const [what, token] of Object.entries(forged)) {
      for (const target of ['/api/admin/dashboard', '/api/auth/me', '/api/contacts']) {
        const res = await call({ token }, 'GET', target)
        assert.ok(res.status === 401 || res.status === 400, `${what} on ${target}: ${show(res)}`)
        assert.notEqual(res.status, 200)
      }
    }
    // The header must be a Bearer token: the same token in other places does nothing.
    assert.equal((await call(null, 'GET', `/api/admin/dashboard?token=${admin.token}`)).status, 401)
    assert.equal((await call(null, 'GET', '/api/admin/dashboard', { headers: { authorization: admin.token } })).status, 401)
    assert.equal((await call(null, 'GET', '/api/admin/dashboard', { headers: { cookie: `token=${admin.token}` } })).status, 401)
  })

  await t.test('the role is the database\'s, never the token\'s or the request\'s', async () => {
    // Claims to be ADMIN in every place a client can write: still a user.
    const claimed = await call(B, 'GET', '/api/admin/users', { headers: { 'x-role': 'ADMIN', 'x-user-role': 'ADMIN', 'x-admin': 'true' } })
    assert.equal(claimed.status, 403)
    assert.equal((await call(B, 'GET', '/api/admin/users?role=ADMIN&is_admin=true')).status, 403)
    assert.equal((await call(B, 'POST', '/api/admin/users', { body: { role: 'ADMIN' } })).status, 403)

    // Promoted since the token was signed (it says USER): that token is finished, as a user
    // and as an admin. Signing in again gives one that carries the role the database holds.
    const promoted = await makeUser('pro', { role: 'ADMIN', tokenRole: 'USER' })
    for (const target of ['/api/admin/dashboard', '/api/auth/me', '/api/contacts']) {
      const res = await call(promoted, 'GET', target)
      assert.equal(res.status, 401, target)
      assert.equal(res.json.code, 'SESSION_ROLE_CHANGED')
    }
    const again = { token: signToken({ id: promoted.id, username: promoted.username, role: 'ADMIN' }) }
    assert.equal((await call(again, 'GET', '/api/admin/dashboard')).status, 200)
    const me = await call(again, 'GET', '/api/auth/me')
    assert.equal(me.json.data.role, 'ADMIN')
  })

  await t.test('deactivating or demoting an account takes effect on its very next request', async () => {
    const staff = await makeUser('stf', { role: 'ADMIN' })
    assert.equal((await call(staff, 'GET', '/api/admin/dashboard')).status, 200)
    assert.equal((await call(staff, 'GET', '/api/contacts')).status, 200)

    // Demoted (here straight in the database, so without the version bump the admin route
    // adds): the ADMIN token is refused everywhere on the very next request.
    await prisma.user.update({ where: { id: staff.id }, data: { role: 'USER' } })
    for (const target of ['/api/admin/dashboard', '/api/admin/users/export.csv', '/api/contacts', '/api/auth/me']) {
      assert.equal((await call(staff, 'GET', target)).status, 401, target)
    }
    // Signed in again, they are an ordinary user.
    staff.token = signToken({ id: staff.id, username: staff.username, role: 'USER' })
    assert.equal((await call(staff, 'GET', '/api/admin/dashboard')).status, 403)
    assert.equal((await call(staff, 'GET', '/api/admin/users/export.csv')).status, 403)
    assert.equal((await call(staff, 'GET', '/api/contacts')).status, 200)

    await prisma.user.update({ where: { id: staff.id }, data: { is_active: false } })
    for (const target of ['/api/contacts', '/api/auth/me', '/api/orders', '/api/teams', '/api/admin/dashboard']) {
      const res = await call(staff, 'GET', target)
      assert.equal(res.status, 403, target)
      assert.equal(res.json.message, 'Account has been deactivated')
    }
    // Switched back on: the same token works again, as a user.
    await prisma.user.update({ where: { id: staff.id }, data: { is_active: true } })
    assert.equal((await call(staff, 'GET', '/api/contacts')).status, 200)
    assert.equal((await call(staff, 'GET', '/api/admin/dashboard')).status, 403)
  })

  await t.test('a deactivated account is nobody on the routes that only look at a token if there is one', async () => {
    // The invitation page says whether the signed-in viewer can accept.
    const { token } = await makeInvite()
    const asActive = await call(B, 'GET', `/api/teams/invites/${token}`)
    assert.equal(asActive.status, 200)
    assert.ok(asActive.json.data.viewer, 'an active viewer is recognised')
    for (const actor of [anon, garbage, ghost, deactivated, deactivatedAdmin]) {
      const res = await call(actor, 'GET', `/api/teams/invites/${token}`)
      assert.equal(res.status, 200, actor.label)
      assert.equal(res.json.data.viewer, null, `${actor.label} must be treated as not signed in`)
    }
    // A deactivated account's own card is gone for everyone, itself included.
    for (const actor of [anon, deactivated]) {
      assert.equal((await call(actor, 'GET', `/api/profile/public/${deactivated.username}`)).status, 404)
      assert.equal((await call(actor, 'POST', `/api/profile/public/${deactivated.username}/view`)).status, 404)
      assert.equal((await call(actor, 'POST', `/api/contacts/public/${deactivated.username}`, { body: { name: 'X', phone: '9800000009' } })).status, 404)
    }
  })

  /* ── 4. Records: the things the matrix cannot see from a status code ───────────────────── */

  await t.test('lists hold the caller\'s own records only', async () => {
    const mine = await prisma.contact.create({ data: { user_id: A.id, name: `Only A ${tag}`, phone: '9800000010' } })
    const order = await makeOrder()
    const link = await prisma.profileLink.create({ data: { user_id: A.id, title: `Only A ${tag}`, url: 'https://example.com' } })
    await prisma.notification.create({ data: { user_id: A.id, type: 'ORDER', title: `Only A ${tag}` } })
    await prisma.feedback.create({ data: { user_id: A.id, rating: 4, comment: `Only A ${tag}` } })
    await prisma.inquiry.create({ data: { user_id: A.id, name: `Only A ${tag}`, contact: '9800000013', answers: [{ id: 'q1', label: 'Course', value: `Only A ${tag}` }] } })
    await prisma.accessRequest.create({ data: { user_id: A.id, name: `Only A ${tag}`, contact: '9800000011', token: hex(24) } })
    for (const target of ['/api/contacts', '/api/orders', '/api/links', '/api/cards', '/api/notifications', '/api/feedback', '/api/inquiries', '/api/inquiries/export', '/api/appointments', '/api/profile/access-requests', '/api/teams', '/api/rewards', '/api/analytics', '/api/profile', '/api/qr', '/api/plans/me']) {
      // B, and an admin using the ordinary routes, see nothing of A's.
      for (const actor of [B, admin]) {
        const res = await call(actor, 'GET', target)
        assert.equal(res.status, 200, `${target} as ${actor.label}: ${show(res)}`)
        for (const needle of [mine.id, order.id, link.id, `Only A ${tag}`, A.id, A.email, team.id]) {
          assert.ok(!res.text.includes(needle), `${target} as ${actor.label} shows something of A's (${needle})`)
        }
      }
    }
    // A sees them.
    assert.ok((await call(A, 'GET', '/api/contacts')).text.includes(mine.id))
    assert.ok((await call(A, 'GET', '/api/orders')).text.includes(order.id))
  })

  await t.test('an id that is not a UUID is a 404 like any other record that is not the caller\'s', async () => {
    for (const [method, target, body] of [
      ['PUT', '/api/links/nope', { title: 'x' }], ['DELETE', '/api/links/nope'],
      ['PATCH', '/api/contacts/nope', { name: 'x' }], ['DELETE', '/api/contacts/nope'],
      ['PATCH', '/api/cards/nope', { label: 'x' }], ['DELETE', '/api/cards/nope'], ['GET', '/api/cards/nope/qr'], ['POST', '/api/cards/nope/activate'],
      ['PATCH', '/api/notifications/nope/read'], ['DELETE', '/api/notifications/nope'],
      ['PATCH', '/api/feedback/nope/read'], ['DELETE', '/api/feedback/nope'], ['PATCH', '/api/feedback/nope/publish', { published: true }],
      ['GET', '/api/inquiries/nope'], ['PATCH', '/api/inquiries/nope', { status: 'CLOSED' }], ['DELETE', '/api/inquiries/nope'],
      ['PATCH', '/api/appointments/nope', { action: 'decline' }], ['DELETE', '/api/appointments/nope'],
      ['PATCH', `/api/teams/nope`, { name: 'Some Name' }], ['DELETE', `/api/teams/${team.id}/members/nope`],
    ]) {
      const res = await call(A, method, target, { body })
      assert.equal(res.status, 404, `${method} ${target}: ${show(res)}`)
    }
  })

  await t.test('fields that decide whose a record is, or what it is worth, cannot be sent in', async () => {
    const strangerProfile = JSON.stringify(await prisma.profile.findUnique({ where: { user_id: B.id } }))

    // A contact, a link and a card are always made for the caller.
    const contact = await call(A, 'POST', '/api/contacts', { body: { name: 'Mass', phone: '9800000012', user_id: B.id, id: uuid() } })
    assert.equal(contact.status, 201)
    assert.equal((await prisma.contact.findUnique({ where: { id: contact.json.data.id } })).user_id, A.id)
    const link = await call(A, 'POST', '/api/links', { body: { title: 'Mass', url: 'example.com', user_id: B.id, clicks: 9999, position: -5 } })
    assert.equal(link.status, 201)
    const storedLink = await prisma.profileLink.findUnique({ where: { id: link.json.data.id } })
    assert.equal(storedLink.user_id, A.id)
    assert.equal(storedLink.clicks, 0)
    // A card's schema is strict: a body that names an owner or a counter is refused whole.
    const massCard = { label: 'Mass', username: `mass${hex(4)}_${tag}`.slice(0, 20), name: 'A' }
    assert.equal((await call(A, 'POST', '/api/cards', { body: { ...massCard, user_id: B.id, is_primary: true, is_active: true, scans: 9999 } })).status, 400)
    const card = await call(A, 'POST', '/api/cards', { body: massCard })
    assert.equal(card.status, 201)
    const storedCard = await prisma.userCard.findUnique({ where: { id: card.json.data.id } })
    assert.deepEqual([storedCard.user_id, storedCard.is_primary, storedCard.is_active, storedCard.scans], [A.id, false, false, 0])
    // Moving a record to someone else with an update does nothing either.
    await call(A, 'PATCH', `/api/contacts/${contact.json.data.id}`, { body: { user_id: B.id, name: 'Still mine' } })
    assert.equal((await prisma.contact.findUnique({ where: { id: contact.json.data.id } })).user_id, A.id)
    await call(A, 'PUT', `/api/links/${link.json.data.id}`, { body: { user_id: B.id, clicks: 500, title: 'Still mine' } })
    const linkAfter = await prisma.profileLink.findUnique({ where: { id: link.json.data.id } })
    assert.deepEqual([linkAfter.user_id, linkAfter.clicks, linkAfter.title], [A.id, 0, 'Still mine'])

    // The profile: the caller's own row, and only the fields a person may edit.
    const saved = await call(A, 'PUT', '/api/profile', { body: { full_name: 'Access a', user_id: B.id, id: uuid(), completeness_score: 100, plan_id: uuid(), role: 'ADMIN', is_active: false, is_verified: true, verification: { work: true }, draft: { full_name: 'x' } } })
    assert.equal(saved.status, 200, show(saved))
    assert.equal(JSON.stringify(await prisma.profile.findUnique({ where: { user_id: B.id } })), strangerProfile)
    const account = await prisma.user.findUnique({ where: { id: A.id } })
    assert.deepEqual([account.role, account.is_active, account.plan_id], ['USER', true, null])

    // A team: the owner, the plan and a member's standing are not the request's to set.
    const patched = await call(A, 'PATCH', `/api/teams/${team.id}`, { body: { owner_id: B.id, slug: 'taken', name: `Access Team ${tag}` } })
    assert.equal(patched.status, 200)
    const teamNow = await prisma.team.findUnique({ where: { id: team.id } })
    assert.deepEqual([teamNow.owner_id, teamNow.slug, teamNow.plan], [A.id, team.slug, 'STARTER'])
    assert.equal((await call(A, 'PATCH', `/api/teams/${team.id}`, { body: { plan: 'ENTERPRISE' } })).status, 400)
    assert.equal((await prisma.team.findUnique({ where: { id: team.id } })).plan, 'STARTER')
    const memberId = memberOf(M).id
    assert.equal((await call(A, 'PATCH', `/api/teams/${team.id}/members/${memberId}`, { body: { role: 'OWNER' } })).status, 400)
    await call(A, 'PATCH', `/api/teams/${team.id}/members/${memberId}`, { body: { user_id: B.id, team_id: otherTeam.id, job_title: 'Engineer' } })
    const memberNow = await prisma.teamMember.findUnique({ where: { id: memberId } })
    assert.deepEqual([memberNow.user_id, memberNow.team_id, memberNow.role, memberNow.job_title], [M.id, team.id, 'MEMBER', 'Engineer'])
    // The owner's own row cannot be demoted or switched off through the member route.
    assert.equal((await call(A, 'PATCH', `/api/teams/${team.id}/members/${memberOf(A).id}`, { body: { status: 'DEACTIVATED' } })).status, 400)
    assert.equal((await call(A, 'DELETE', `/api/teams/${team.id}/members/${memberOf(A).id}`)).status, 400)

    // An order's price and state are the server's: unknown fields are dropped, bad ones refused.
    const status = await call(admin, 'PATCH', `/api/admin/orders/${uuid()}/status`, { body: {} })
    assert.equal(status.status, 400, show(status))
    assert.equal((await call(admin, 'PATCH', `/api/admin/orders/${uuid()}/status`, { body: { status: 'PAID' } })).status, 400)
    assert.equal((await call(admin, 'PATCH', `/api/admin/orders/${uuid()}/status`, { body: { status: 'CONFIRMED', payment_status: 'PAID' } })).status, 400)
    assert.equal((await call(admin, 'PATCH', `/api/admin/orders/${uuid()}/status`, { body: { status: 'CONFIRMED' } })).status, 404)
    // The email switches take known keys only.
    assert.equal((await call(A, 'PUT', '/api/notifications/preferences', { body: { order: true, user_id: B.id } })).status, 400)
  })

  await t.test('a member of one team is no part of another, and a member row belongs to its own team', async () => {
    const theirs = otherTeam.members.find((m) => m.status === 'INVITED')
    // A owns `team`, not B's team: neither B's team nor B's member through A's team.
    assert.equal((await call(A, 'PATCH', `/api/teams/${otherTeam.id}`, { body: { name: 'Taken Over' } })).status, 404)
    assert.equal((await call(A, 'PATCH', `/api/teams/${team.id}/members/${theirs.id}`, { body: { job_title: 'Mine now' } })).status, 404)
    assert.equal((await call(A, 'DELETE', `/api/teams/${team.id}/members/${theirs.id}`)).status, 404)
    assert.equal((await call(A, 'POST', `/api/teams/${team.id}/members/${theirs.id}/invite`)).status, 404)
    assert.equal((await prisma.teamMember.findUnique({ where: { id: theirs.id } })).job_title, null)
    // A team order cannot name another team's member.
    const quote = await call(A, 'POST', '/api/orders/team/quote', { body: { team_id: team.id, members: [{ member_id: theirs.id, quantity: 100 }], delivery_zone: 'KATHMANDU_VALLEY' } })
    assert.equal(quote.status, 409, show(quote))
    // A member whose card the owner switched off still only has their own membership.
    assert.equal((await call(D, 'GET', `/api/teams/${team.id}/dashboard`)).status, 404)
    assert.equal((await call(D, 'GET', '/api/teams')).json.data, null)
    // An account already in a team cannot make a second one.
    assert.equal((await call(M, 'POST', '/api/teams', { body: { name: 'Second Team' } })).status, 409)
  })

  await t.test('an invitation link works once, for one invitation', async () => {
    const outsider = await makeUser('inv')
    const first = await makeInvite()
    assert.equal((await call(anon, 'GET', `/api/teams/invites/${first.token}`)).status, 200)
    // Accepting needs an account.
    assert.equal((await call(anon, 'POST', `/api/teams/invites/${first.token}/accept`)).status, 401)
    // The link was sent to another address: joining needs the explicit confirmation.
    assert.equal((await call(outsider, 'POST', `/api/teams/invites/${first.token}/accept`)).status, 409)
    const joined = await call(outsider, 'POST', `/api/teams/invites/${first.token}/accept`, { body: { confirm_different_email: true } })
    assert.equal(joined.status, 200, show(joined))
    // Used: the same link opens nothing, for anyone, and cannot be declined or accepted again.
    assert.equal((await call(anon, 'GET', `/api/teams/invites/${first.token}`)).status, 404)
    assert.equal((await call(anon, 'POST', `/api/teams/invites/${first.token}/decline`)).status, 404)
    assert.equal((await call(B, 'POST', `/api/teams/invites/${first.token}/accept`, { body: { confirm_different_email: true } })).status, 404)
    const stored = await prisma.teamMember.findUnique({ where: { id: first.member.id } })
    assert.deepEqual([stored.user_id, stored.status, stored.invite_token_hash], [outsider.id, 'ACTIVE', null])
    // Only the hash is stored, never the token itself.
    const second = await makeInvite()
    const secondRow = await prisma.teamMember.findUnique({ where: { id: second.member.id } })
    assert.ok(!JSON.stringify(secondRow).includes(second.token))

    // "Resend" replaces the link: the old one stops working.
    const resent = await call(A, 'POST', `/api/teams/${team.id}/members/${second.member.id}/invite`)
    assert.equal(resent.status, 200, show(resent))
    assert.equal((await call(anon, 'GET', `/api/teams/invites/${second.token}`)).status, 404)
    assert.equal((await call(anon, 'GET', `/api/teams/invites/${resent.json.data.invite_token}`)).status, 200)
    // Declined: closed for good.
    assert.equal((await call(anon, 'POST', `/api/teams/invites/${resent.json.data.invite_token}/decline`)).status, 200)
    assert.equal((await call(B, 'POST', `/api/teams/invites/${resent.json.data.invite_token}/accept`, { body: { confirm_different_email: true } })).status, 404)
    // A token-shaped guess, and things that are not tokens.
    for (const guess of [hex(32), 'x', '%00', `${second.token}0`]) {
      assert.equal((await call(anon, 'GET', `/api/teams/invites/${guess}`)).status, 404)
    }
  })

  await t.test('a visitor\'s token opens their own request on that one profile, and nothing else', async () => {
    await prisma.profile.update({ where: { user_id: A.id }, data: { phone: '9811111111', privacy: { phone: 'request' } } })
    const request = await prisma.accessRequest.create({ data: { user_id: A.id, name: 'Visitor', contact: '9800000020', token: hex(24), status: 'APPROVED', decided_at: new Date() } })
    const pending = await prisma.accessRequest.create({ data: { user_id: A.id, name: 'Visitor 2', contact: '9800000021', token: hex(24) } })
    const own = await call(anon, 'GET', `/api/profile/public/${A.username}/access-request/${request.token}`)
    assert.equal(own.status, 200, show(own))
    // The same token under another profile's address is nothing.
    assert.equal((await call(anon, 'GET', `/api/profile/public/${B.username}/access-request/${request.token}`)).status, 404)
    assert.equal((await call(anon, 'GET', `/api/profile/public/${A.username}/access-request/${hex(24)}`)).status, 404)
    // The record's id is not its token.
    assert.equal((await call(anon, 'GET', `/api/profile/public/${A.username}/access-request/${request.id}`)).status, 404)
    // The hidden number is shown for an approved token only: not without one, not for a pending
    // one, not for another profile's.
    const phoneShown = async (query) => (await call(anon, 'GET', `/api/profile/public/${A.username}${query}`)).text.includes('9811111111')
    assert.equal(await phoneShown(''), false)
    assert.equal(await phoneShown(`?access=${pending.token}`), false)
    assert.equal(await phoneShown(`?access=${hex(24)}`), false)
    assert.equal(await phoneShown(`?access=${request.token}`), true)
    // The visitor's answer never carries the owner's other requests.
    assert.ok(!own.text.includes(pending.token) && !own.text.includes('9800000021'))

    const appointment = await prisma.appointment.create({ data: { user_id: A.id, name: 'Visitor', phone: '9800000022', preferred_at: new Date(Date.now() + 86400000), status: 'PROPOSED', proposed_at: new Date(Date.now() + 2 * 86400000), token: hex(24) } })
    for (const action of ['accept', 'decline', 'cancel']) {
      assert.equal((await call(anon, 'POST', `/api/appointments/public/${B.username}/${appointment.token}/${action}`)).status, 404)
      assert.equal((await call(anon, 'POST', `/api/appointments/public/${A.username}/${appointment.id}/${action}`)).status, 404)
    }
    assert.equal((await call(anon, 'GET', `/api/appointments/public/${B.username}/${appointment.token}`)).status, 404)
    assert.equal((await prisma.appointment.findUnique({ where: { id: appointment.id } })).status, 'PROPOSED')

    // The public forms file their entry under the profile in the address, whatever the body says.
    const shared = await call(anon, 'POST', `/api/contacts/public/${A.username}`, { body: { name: 'Walk In', phone: '9800000023', user_id: B.id, tags: ['VIP'], is_new: false } })
    assert.equal(shared.status, 201, show(shared))
    const storedContact = await prisma.contact.findUnique({ where: { id: shared.json.data.id } })
    assert.equal(storedContact.user_id, A.id)
    assert.deepEqual(storedContact.tags, ['Lead'])
    assert.equal(await prisma.contact.count({ where: { user_id: B.id, phone: '9800000023' } }), 0)
    // A click is only counted against a link of that same profile.
    const bLink = await prisma.profileLink.create({ data: { user_id: B.id, title: 'B link', url: 'https://example.com' } })
    await call(anon, 'POST', `/api/profile/public/${A.username}/event`, { body: { event_type: 'LINK_CLICK', link_id: bLink.id } })
    assert.equal((await prisma.profileLink.findUnique({ where: { id: bLink.id } })).clicks, 0)
  })

  /* ── 5. Files ──────────────────────────────────────────────────────────────────────────── */

  await t.test('private files are never served from /uploads, only through the order routes', async () => {
    const proof = storeFile('payment-proofs', `${hex(24)}.png`, PNG)
    const printFile = storeFile('print-files', `${hex(24)}.pdf`, PDF)
    const order = await makeOrder(A, { payment_proof_url: proof.url, payment_proof_at: new Date(), print_file_url: printFile.url })
    const avatar = storeFile('avatars', `${A.id}-${Date.now()}-${hex(6)}.png`, PNG)

    // A public file is served; the private ones are not, however the address is spelled and whoever asks.
    assert.equal((await call(anon, 'GET', `/uploads/avatars/${path.basename(avatar.file)}`)).status, 200)
    for (const [folder, stored] of [['payment-proofs', proof], ['print-files', printFile]]) {
      const name = path.basename(stored.file)
      const spellings = [
        `/uploads/${folder}/${name}`,
        `/uploads/${folder.toUpperCase()}/${name}`,
        `/uploads//${folder}/${name}`,
        `/uploads/avatars/..%2f${folder}/${name}`,
        `/uploads/avatars/%2e%2e/${folder}/${name}`,
        `/uploads/%2e/${folder}/${name}`,
        `/uploads/${folder.replace('p', '%70')}/${name}`,
        `/uploads/${folder}%2f${name}`,
        `/uploads/avatars%5c..%5c${folder}%5c${name}`,
      ]
      for (const address of spellings) {
        for (const actor of [anon, A, admin]) {
          const res = await call(actor, 'GET', address)
          assert.notEqual(res.status, 200, `${address} as ${actor.label} was served`)
        }
      }
    }
    // A directory listing or a file of another type is not served either.
    assert.equal((await call(anon, 'GET', '/uploads/')).status, 404)
    assert.equal((await call(anon, 'GET', '/uploads/avatars/')).status, 404)
    assert.equal((await call(anon, 'GET', '/uploads/../.env')).status, 404)
    assert.equal((await call(anon, 'GET', '/uploads/..%2f.env')).status, 404)

    // Through the routes: the owner and an admin (on the admin route) get the bytes; nobody else.
    for (const kind of ['payment-proof', 'print-file']) {
      const own = await call(A, 'GET', `/api/orders/${order.id}/${kind}`)
      assert.equal(own.status, 200, `${kind}: ${show(own)}`)
      assert.match(own.headers.get('cache-control') || '', /no-store/)
      assert.equal((await call(admin, 'GET', `/api/admin/orders/${order.id}/${kind}`)).status, 200)
      assert.equal((await call(B, 'GET', `/api/orders/${order.id}/${kind}`)).status, 404)
      assert.equal((await call(admin, 'GET', `/api/orders/${order.id}/${kind}`)).status, 404)
      assert.equal((await call(B, 'GET', `/api/admin/orders/${order.id}/${kind}`)).status, 403)
      assert.equal((await call(anon, 'GET', `/api/admin/orders/${order.id}/${kind}`)).status, 401)
    }
    // The order's own answer does not hand a stranger-usable address to the private files.
    const detail = await call(A, 'GET', `/api/orders/${order.id}`)
    assert.ok(!detail.text.includes(path.basename(proof.file)), 'the proof file name is in the order payload')
    assert.ok(!detail.text.includes(path.basename(printFile.file)), 'the print file name is in the order payload')
  })

  await t.test('a profile cannot point at, and so delete, another account\'s file', async () => {
    const named = (owner, ext = 'png') => `${owner.id}-${Date.now()}-${hex(6)}.${ext}`
    const victim = storeFile('avatars', named(A), PNG)
    const victimCv = storeFile('cv', named(A, 'pdf'), PDF)
    const victimProof = storeFile('payment-proofs', `${hex(24)}.png`, PNG)

    // B names A's files as their own photo: refused, whatever the folder.
    for (const url of [victim.url, victimCv.url, victimProof.url, victim.url.replace('http://', 'https://evil.example/x?u=http://')]) {
      const res = await call(B, 'PUT', '/api/profile', { body: { avatar_url: url } })
      assert.equal(res.status, 400, `${url}: ${show(res)}`)
    }
    assert.equal((await prisma.profile.findUnique({ where: { user_id: B.id } })).avatar_url, null)

    // Even if a row already points at someone else's file (written before this was checked),
    // removing or replacing the photo leaves that file alone.
    await prisma.profile.update({ where: { user_id: B.id }, data: { avatar_url: victim.url, cv_url: victimCv.url } })
    assert.equal((await call(B, 'DELETE', '/api/profile/avatar')).status, 200)
    assert.equal((await call(B, 'DELETE', '/api/profile/cv')).status, 200)
    assert.ok(fs.existsSync(victim.file), 'A\'s photo was deleted by B')
    assert.ok(fs.existsSync(victimCv.file), 'A\'s CV was deleted by B')
    const cleared = await prisma.profile.findUnique({ where: { user_id: B.id } })
    assert.deepEqual([cleared.avatar_url, cleared.cv_url], [null, null])

    // The owner's own photo still works as before: it may be named in a save, and removing it deletes it.
    await prisma.profile.update({ where: { user_id: A.id }, data: { avatar_url: victim.url } })
    assert.equal((await call(A, 'PUT', '/api/profile', { body: { avatar_url: victim.url, full_name: 'Access a' } })).status, 200)
    const another = storeFile('avatars', named(A), PNG)
    assert.equal((await call(A, 'PUT', '/api/profile', { body: { avatar_url: another.url } })).status, 200)
    assert.equal((await call(A, 'DELETE', '/api/profile/avatar')).status, 200)
    assert.equal(fs.existsSync(another.file), false, 'the owner\'s own photo is deleted when they remove it')
    // A picture from Google (an outside https address) is still accepted, and nothing local is deleted for it.
    assert.equal((await call(A, 'PUT', '/api/profile', { body: { avatar_url: 'https://lh3.googleusercontent.com/a/photo=s96-c' } })).status, 200)
    assert.equal((await call(A, 'PUT', '/api/profile', { body: { avatar_url: 'javascript:alert(1)' } })).status, 400)
    assert.equal((await call(A, 'DELETE', '/api/profile/avatar')).status, 200)

    // Pictures inside `business` and the upload-removal routes were already tied to the uploader.
    const gallery = storeFile('gallery', named(A, 'jpg'), PNG)
    const removed = await call(B, 'DELETE', '/api/profile/gallery-photo', { body: { url: gallery.url } })
    assert.ok([400, 403, 404].includes(removed.status), show(removed))
    assert.ok(fs.existsSync(gallery.file))
  })

  /* ── 6. Sign-in edges fixed with this audit ────────────────────────────────────────────── */

  await t.test('changing the password: validated, the caller\'s own account only', async () => {
    const bcrypt = require('bcrypt')
    const owner = await makeUser('pw')
    await prisma.user.update({ where: { id: owner.id }, data: { password_hash: await bcrypt.hash('first-password-1', 4) } })
    const help = 'Provide current password and a new password of at least 8 characters.'
    for (const body of [{}, { current_password: 'first-password-1' }, { current_password: 'first-password-1', new_password: 'short' }, { current_password: { $ne: null }, new_password: 'long-enough-1' }, { current_password: 'first-password-1', new_password: 12345678 }, { current_password: 'first-password-1', new_password: ['long-enough-1'] }]) {
      const res = await call(owner, 'POST', '/api/auth/change-password', { body })
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.equal(res.json.message, help)
    }
    assert.equal((await call(owner, 'POST', '/api/auth/change-password', { body: { current_password: 'wrong-password', new_password: 'long-enough-1' } })).status, 400)
    // Naming another account in the body changes nothing of theirs.
    const ok = await call(owner, 'POST', '/api/auth/change-password', { body: { currentPassword: 'first-password-1', newPassword: 'second-password-2', user_id: B.id, id: B.id, email: B.email } })
    assert.equal(ok.status, 200, show(ok))
    assert.ok(await bcrypt.compare('second-password-2', (await prisma.user.findUnique({ where: { id: owner.id } })).password_hash))
    assert.equal((await prisma.user.findUnique({ where: { id: B.id } })).password_hash, null)
    // Deleting an account: the caller's own, and only with proof.
    assert.equal((await call(owner, 'DELETE', '/api/auth/delete-account', { body: { password: 'wrong', user_id: B.id } })).status, 401)
    assert.ok(await prisma.user.findUnique({ where: { id: owner.id } }))
    assert.ok(await prisma.user.findUnique({ where: { id: B.id } }))
  })

  await t.test('Google sign-in accepts only a token issued to this site, for a verified address', async () => {
    // Google's answer is stubbed for this one test; every other request goes out as usual.
    const realFetch = globalThis.fetch
    let answer = null
    let asked = 0
    globalThis.fetch = (input, init) => {
      if (String(input).startsWith('https://oauth2.googleapis.com/tokeninfo')) {
        asked += 1
        return Promise.resolve(new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json' } }))
      }
      return realFetch(input, init)
    }
    t.after(() => { globalThis.fetch = realFetch })
    const google = (over = {}) => ({ aud: process.env.GOOGLE_CLIENT_ID, iss: 'https://accounts.google.com', exp: String(Math.floor(Date.now() / 1000) + 600), email: admin.email, email_verified: 'true', name: 'Someone', ...over })
    const signIn = () => call(anon, 'POST', '/api/auth/google', { body: { credential: 'aaaa.bbbb.cccc' } })

    // A genuine Google token for the admin's address, but issued to some other website's client:
    // before this audit that signed the caller in as the admin.
    answer = google({ aud: 'another-site.apps.googleusercontent.com' })
    const foreign = await signIn()
    assert.equal(foreign.status, 401, show(foreign))
    assert.equal(foreign.json.data, undefined)
    answer = google({ email_verified: 'false' })
    assert.equal((await signIn()).status, 401)
    answer = google({ iss: 'https://evil.example' })
    assert.equal((await signIn()).status, 401)
    answer = google({ exp: String(Math.floor(Date.now() / 1000) - 5) })
    assert.equal((await signIn()).status, 401)
    // This site's own client and a verified address: signed in, as before.
    answer = google()
    const ok = await signIn()
    assert.equal(ok.status, 200, show(ok))
    assert.equal(ok.json.data.user.id, admin.id)
    assert.equal((await call({ token: ok.json.data.token }, 'GET', '/api/admin/dashboard')).status, 200)
    // A deactivated account does not come back through Google.
    answer = google({ email: deactivated.email })
    assert.equal((await signIn()).status, 403)
    assert.equal(asked, 6)
  })

  await t.test('a Firebase sign-in joins an existing account only with a verified address', async () => {
    const { syncUser } = require('../modules/auth/auth.service')
    const refusedWith = (promise, status) => assert.rejects(promise, (err) => { assert.equal(err.status, status, err.message); return true })
    const identity = (over = {}) => ({ uid: `fb-${hex(8)}`, email: A.email, email_verified: false, name: 'Someone', picture: null, ...over })
    // Anyone can make a Firebase password account with somebody else's address: that is not theirs.
    await refusedWith(syncUser(identity(), { username: `acnew${hex(3)}` }), 403)
    await refusedWith(syncUser(identity({ email_verified: undefined }), { username: `acnew${hex(3)}` }), 403)
    assert.equal((await prisma.user.findUnique({ where: { id: A.id } })).firebase_uid, null)
    await refusedWith(syncUser(identity({ email: deactivated.email, email_verified: true }), { username: `acnew${hex(3)}` }), 403)
    await refusedWith(syncUser(undefined, { username: `acnew${hex(3)}` }), 401)
    // A verified address joins, as before.
    const verified = identity({ email: M.email, email_verified: true })
    const joined = await syncUser(verified, { username: `acnew${hex(3)}` })
    assert.equal(joined.user.id, M.id)
    assert.equal(joined.linked, true)
  })

  /* ── Three addresses (split mode) ──────────────────────────────────────────────────────── */

  // SITE_URL / APP_URL / ADMIN_URL are read on every request (config/surfaces.js), so split
  // mode can be switched on for one group of checks and off again.
  const SPLIT = { SITE_URL: 'https://site.split.qrcard.test', APP_URL: 'https://app.split.qrcard.test', ADMIN_URL: 'https://admin.split.qrcard.test' }
  async function withAddresses(values, run) {
    const names = ['SITE_URL', 'APP_URL', 'ADMIN_URL', 'CLIENT_BASE_URL']
    const before = Object.fromEntries(names.map((name) => [name, process.env[name]]))
    for (const name of names) delete process.env[name]
    Object.assign(process.env, values)
    try { return await run() } finally {
      for (const name of names) {
        if (before[name] === undefined) delete process.env[name]
        else process.env[name] = before[name]
      }
    }
  }
  const inSplitMode = (run) => withAddresses(SPLIT, run)
  // Whatever this run's own environment says (the whole suite is also run with three addresses set).
  const onOneAddress = (run) => withAddresses({ CLIENT_BASE_URL: 'http://localhost:5173' }, run)
  const from = (origin) => ({ headers: { origin } })
  // Signed under the account's current token version ("sign out everywhere" in the matrix raised it).
  const onSurface = async (actor, role, surface) => {
    const { token_version } = await prisma.user.findUnique({ where: { id: actor.id }, select: { token_version: true } })
    return { label: `${actor.label} signed in on the ${surface} address`, token: signToken({ id: actor.id, username: actor.username, role, token_version }, { surface }) }
  }

  await t.test('split mode, every route: a session stays on the address it was signed in on, and the admin API answers only the admin address', async () => {
    const adminOnAdmin = await onSurface(admin, 'ADMIN', 'admin')
    const adminOnApp = await onSurface(admin, 'ADMIN', 'app')
    const userOnApp = await onSurface(A, 'USER', 'app')
    const wrong = []
    const code = (res) => `${res.status} ${res.json?.code || res.json?.message || ''}`
    // What the admin panel itself uses outside /api/admin (config/surfaces.js ADMIN_SURFACE_EXTRAS).
    const adminMayUse = (route) => route.path.startsWith('/api/auth/') || (route.path === '/api/profile' && ['GET', 'PUT'].includes(route.method))
    let checked = 0

    await inSplitMode(async () => {
      for (const { route, rule } of entries) {
        if (rule.class === 'public' || rule.class === 'identity') continue
        const target = fill(route.path)
        checked += 1
        if (rule.class === 'admin') {
          // An admin account signed in on the app address: refused, whatever its role.
          const cross = await call(adminOnApp, route.method, target)
          if (cross.status !== 403 || cross.json?.code !== 'SESSION_WRONG_SURFACE') wrong.push(`${route.key} with an app session of an admin: expected 403 SESSION_WRONG_SURFACE, got ${code(cross)}`)
          // A page on any other address, even holding a real admin session: refused before sign-in is looked at.
          for (const origin of [SPLIT.APP_URL, SPLIT.SITE_URL]) {
            for (const actor of [adminOnAdmin, admin, anon]) {
              const res = await call(actor, route.method, target, from(origin))
              if (res.status !== 403 || res.json?.code !== 'ADMIN_ORIGIN_REQUIRED') wrong.push(`${route.key} from ${origin} as ${actor.label}: expected 403 ADMIN_ORIGIN_REQUIRED, got ${code(res)}`)
            }
          }
          // From the admin address the ordinary rules apply: no session 401, a user 403, an admin in.
          const nobody = await call(anon, route.method, target, from(SPLIT.ADMIN_URL))
          if (nobody.status !== 401) wrong.push(`${route.key} from the admin address with no session: expected 401, got ${code(nobody)}`)
          const stranger = await call(userOnApp, route.method, target, from(SPLIT.ADMIN_URL))
          if (stranger.status !== 403) wrong.push(`${route.key} from the admin address as a user: expected 403, got ${code(stranger)}`)
          if (route.method === 'GET') {
            const res = await call(adminOnAdmin, route.method, target, from(SPLIT.ADMIN_URL))
            if (refusedForIdentity(res) || res.status >= 500) wrong.push(`${route.key} from the admin address with an admin session: should be allowed, got ${code(res)}`)
          }
        } else {
          // The user area: an admin-panel session is refused, except on the few routes the panel uses.
          // (Of the routes the panel may use, only the reads are called: "sign out everywhere"
          // and the like would end the very sessions this test is holding. The rule for every
          // method is held by config/surfaces.test.js.)
          if (adminMayUse(route) && route.method !== 'GET') continue
          const res = await call(adminOnAdmin, route.method, target)
          const refusedHere = res.status === 403 && res.json?.code === 'SESSION_WRONG_SURFACE'
          if (adminMayUse(route)) {
            if (refusedHere) wrong.push(`${route.key} with an admin-panel session: the admin panel uses this route, got ${code(res)}`)
          } else if (!refusedHere) wrong.push(`${route.key} with an admin-panel session: expected 403 SESSION_WRONG_SURFACE, got ${code(res)}`)
          // An app session is at home here (reads only: the matrix above already made every call as A).
          if (route.method === 'GET' && rule.class === 'user') {
            const own = await call(userOnApp, route.method, target, from(SPLIT.APP_URL))
            if (refusedForIdentity(own) || own.status >= 500) wrong.push(`${route.key} with an app session from the app address: should be allowed, got ${code(own)}`)
          }
        }
      }
      // A session bound to no surface (signed in with no Origin, or before the split) is judged by role alone.
      assert.equal((await call(admin, 'GET', '/api/admin/dashboard')).status, 200)
      assert.equal((await call(admin, 'GET', '/api/contacts')).status, 200)
      assert.equal((await call(A, 'GET', '/api/admin/dashboard')).status, 403)
      // CORS in split mode: the three addresses and nothing else.
      for (const origin of [SPLIT.SITE_URL, SPLIT.APP_URL, SPLIT.ADMIN_URL]) {
        const res = await call(anon, 'GET', '/health', from(origin))
        assert.equal(res.status, 200, origin)
        assert.equal(res.headers.get('access-control-allow-origin'), origin)
      }
      const outsider = await call(anon, 'GET', '/health', from('https://evil.split.qrcard.test'))
      assert.equal(outsider.status, 403)
      assert.equal(outsider.headers.get('access-control-allow-origin'), null)
    })
    t.diagnostic(`${checked} signed-in routes checked in split mode`)
    assert.deepEqual(wrong, [], `\n${wrong.join('\n')}\n`)

    // On one address the same tokens are ordinary sessions: nothing of the rule remains.
    await onOneAddress(async () => {
      assert.equal((await call(adminOnApp, 'GET', '/api/admin/dashboard')).status, 200)
      assert.equal((await call(adminOnAdmin, 'GET', '/api/contacts')).status, 200)
      assert.equal((await call(admin, 'GET', '/api/admin/dashboard', from('http://localhost:5173'))).status, 200)
      assert.equal((await call(admin, 'GET', '/api/admin/dashboard', from('http://app.localhost:5173'))).status, 200)
    })
  })

  await t.test('split mode: signing in binds the session to the address it came from; the admin address signs in admins only', async () => {
    const bcrypt = require('bcrypt')
    const password = `Pw-${hex(8)}!a1`
    const password_hash = await bcrypt.hash(password, 4)
    await prisma.user.updateMany({ where: { id: { in: [A.id, admin.id] } }, data: { password_hash } })
    const signIn = (account, origin, secret = password) => call(anon, 'POST', '/api/auth/login', { body: { email: account.email, password: secret }, ...(origin ? from(origin) : {}) })
    const surfaceOf = (res) => jwt.decode(res.json.data.token).surface

    await inSplitMode(async () => {
      // On the app address: both kinds of account get an app session.
      const userOnApp = await signIn(A, SPLIT.APP_URL)
      assert.equal(userOnApp.status, 200, show(userOnApp))
      assert.equal(surfaceOf(userOnApp), 'app')
      const adminOnApp = await signIn(admin, SPLIT.APP_URL)
      assert.equal(surfaceOf(adminOnApp), 'app')
      assert.equal((await call({ token: adminOnApp.json.data.token }, 'GET', '/api/contacts', from(SPLIT.APP_URL))).status, 200)
      assert.equal((await call({ token: adminOnApp.json.data.token }, 'GET', '/api/admin/dashboard', from(SPLIT.ADMIN_URL))).json.code, 'SESSION_WRONG_SURFACE')

      // On the admin address: an admin gets an admin session...
      const adminOnAdmin = await signIn(admin, SPLIT.ADMIN_URL)
      assert.equal(adminOnAdmin.status, 200, show(adminOnAdmin))
      assert.equal(surfaceOf(adminOnAdmin), 'admin')
      const session = { token: adminOnAdmin.json.data.token }
      assert.equal((await call(session, 'GET', '/api/admin/dashboard', from(SPLIT.ADMIN_URL))).status, 200)
      assert.equal((await call(session, 'GET', '/api/auth/me', from(SPLIT.ADMIN_URL))).status, 200)
      assert.equal((await call(session, 'GET', '/api/profile', from(SPLIT.ADMIN_URL))).status, 200)
      assert.equal((await call(session, 'GET', '/api/contacts', from(SPLIT.ADMIN_URL))).json.code, 'SESSION_WRONG_SURFACE')
      // ...and anyone else gets exactly what a wrong password gets.
      const wrongPassword = await signIn(A, SPLIT.ADMIN_URL, 'not-the-password')
      const notAdmin = await signIn(A, SPLIT.ADMIN_URL)
      assert.equal(wrongPassword.status, 401)
      assert.deepEqual([notAdmin.status, notAdmin.json], [wrongPassword.status, wrongPassword.json])
      assert.equal(notAdmin.json.data, undefined)

      // "Sign out everywhere" hands back a session for the same address.
      const kept = await call(session, 'POST', '/api/auth/logout-all', { body: {}, ...from(SPLIT.ADMIN_URL) })
      assert.equal(kept.status, 200, show(kept))
      assert.equal(jwt.decode(kept.json.data.token).surface, 'admin')
      // That ended every earlier session of the admin, including the one this test file uses.
      admin.token = signToken({ ...admin, role: 'ADMIN', token_version: (await prisma.user.findUnique({ where: { id: admin.id } })).token_version })

      // The site address never signs anyone in to the admin panel; with no Origin there is no surface.
      assert.equal(surfaceOf(await signIn(admin, SPLIT.SITE_URL)), 'app')
      assert.equal(surfaceOf(await signIn(admin, null)), undefined)
    })

    // One address: no surface is written into a session at all.
    await onOneAddress(async () => {
      const single = await signIn(admin, 'http://localhost:5173')
      assert.equal(single.status, 200, show(single))
      assert.equal(jwt.decode(single.json.data.token).surface, undefined)
      assert.equal((await signIn(A, 'http://localhost:5173')).status, 200)
    })
  })

  await t.test('the sign-in helpers take a well-formed request and are rate limited', async () => {
    for (const body of [{}, { email: 'not-an-email' }, { email: { contains: '@' } }, { email: ['a@b.co'] }]) {
      assert.equal((await call(anon, 'POST', '/api/auth/google-check', { body })).status, 400, JSON.stringify(body))
    }
    assert.equal((await call(anon, 'POST', '/api/auth/google-check', { body: { email: A.email } })).status, 200)
    // Google sign-in: anything that is not shaped like an ID token is refused without asking Google.
    for (const credential of [undefined, '', 'x', 'a.b', 'x&access_token=y', { a: 1 }, `${'a'.repeat(5000)}.b.c`]) {
      const res = await call(anon, 'POST', '/api/auth/google', { body: { credential } })
      assert.equal(res.status, 400, JSON.stringify(credential)?.slice(0, 40))
    }
    // One address, asked again and again: stopped.
    const sameAddress = { 'x-forwarded-for': '10.250.250.250' }
    let limited = false
    for (let i = 0; i < 25 && !limited; i += 1) {
      limited = (await call(anon, 'POST', '/api/auth/google-check', { body: { email: `nobody${i}@qrcard.test` }, headers: sameAddress })).status === 429
    }
    assert.ok(limited, 'google-check was never rate limited')
  })
})
