/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/plans/plan.team.integration.test.js
 *
 * A team's plan against the database (a local one only): quoting and buying per member,
 * paying through the same payment flow as an account plan (a stand-in for eSewa on this
 * machine, and a bank transfer an admin confirms), what activation does to the team, the seat
 * limit on invitations (with several sent at once), adding seats, renewing, a plan that lapses,
 * the admin's manual assignment and the reminders. It creates throwaway accounts, teams and
 * TEAM plans and deletes them at the end; the plans already in the database are only read.
 * ENFORCE_PLAN_LIMITS is switched inside the tests, never in .env.
 * Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const SECRET = 'team-plan-test-secret'
const DAY = 24 * 60 * 60 * 1000
const BASE = 'http://localhost:5173'

// The stand-in for eSewa's status service: it answers what `stub.esewa` says.
const stub = { esewa: { status: 'NOT_FOUND' }, asked: [] }
const provider = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  if (url.pathname !== '/status/') { res.writeHead(404); res.end('{}'); return }
  stub.asked.push(Object.fromEntries(url.searchParams))
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({
    product_code: url.searchParams.get('product_code'),
    transaction_uuid: url.searchParams.get('transaction_uuid'),
    total_amount: Number(url.searchParams.get('total_amount')),
    status: 'NOT_FOUND',
    ref_id: null,
    ...stub.esewa,
  }))
})

function signedCallback({ reference, amount }) {
  const names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names'
  const total = (amount / 100).toFixed(amount % 10 === 0 ? 1 : 2)
  const signature = crypto.createHmac('sha256', SECRET)
    .update(`transaction_code=000TEAM,status=COMPLETE,total_amount=${total},transaction_uuid=${reference},product_code=TESTMERCHANT,signed_field_names=${names}`)
    .digest('base64')
  const json = `{"transaction_code":"000TEAM","status":"COMPLETE","total_amount":${total},"transaction_uuid":"${reference}","product_code":"TESTMERCHANT","signed_field_names":"${names}","signature":"${signature}"}`
  return Buffer.from(json).toString('base64')
}

test('a team\'s plan against the database', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const host = new URL(process.env.DATABASE_URL).hostname
  assert.ok(host === 'localhost' || host === '127.0.0.1', 'these tests only run against a local database')

  await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${provider.address().port}`
  const envBefore = process.env.ENFORCE_PLAN_LIMITS
  Object.assign(process.env, {
    ESEWA_MODE: 'test',
    ESEWA_PRODUCT_CODE: 'TESTMERCHANT',
    ESEWA_SECRET_KEY: SECRET,
    ESEWA_STATUS_URL: `${origin}/status/`,
    BANK_NAME: 'Test Bank',
    BANK_ACCOUNT_NUMBER: '0001',
    NOTIFY_EMAIL_DRY_RUN: '1',
    RECAPTCHA_SITE_KEY: '',
    RECAPTCHA_SECRET_KEY: '',
    // Empty, not deleted: the app reads .env again and would put a deleted key back. No invitation email is sent.
    RESEND_API_KEY: '',
  })
  delete process.env.ESEWA_FORM_URL
  const enforce = (on) => { process.env.ENFORCE_PLAN_LIMITS = on ? '1' : '' }

  const bcrypt = require('bcrypt')
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const payments = require('../payments/payment.service')
  const purchases = require('./plan.purchase.service')
  const { purchaseReceiptPdf, buildPurchaseReceipt } = require('./plan.purchase.receipt')
  const teamPlans = require('./plan.team.service')
  const rules = require('./plan.team.rules')
  const { addNepalMonths } = require('./plan.purchase.rules')

  const tag = crypto.randomBytes(4).toString('hex').toUpperCase()
  const made = { users: [], plans: [] }
  let endPlansTurn = async () => {}
  let server

  t.after(async () => {
    if (envBefore === undefined) delete process.env.ENFORCE_PLAN_LIMITS
    else process.env.ENFORCE_PLAN_LIMITS = envBefore
    try {
      await prisma.user.deleteMany({ where: { id: { in: made.users } } })
      await prisma.plan.deleteMany({ where: { id: { in: made.plans } } })
    } finally {
      await endPlansTurn().catch(() => {})
      await prisma.$disconnect().catch(() => {})
      provider.closeAllConnections?.()
      await new Promise((resolve) => provider.close(resolve))
      if (server) { server.closeAllConnections?.(); await new Promise((resolve) => server.close(resolve)) }
    }
  })

  // plan.integration.test.js counts the plans in the database: files that add plans take turns.
  endPlansTurn = await require('./plan.test-lock').takePlansTurn(prisma)
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const api = `http://127.0.0.1:${server.address().port}`

  async function makeUser(name, extra = {}) {
    const username = `tp${name}_${crypto.randomBytes(5).toString('hex')}`
    const user = await prisma.user.create({ data: { email: `${username}@qrcard.test`, username, is_verified: true, ...extra } })
    made.users.push(user.id)
    return { ...user, token: signToken({ id: user.id, username, role: user.role }) }
  }
  async function makePlan(suffix, data = {}) {
    const plan = await prisma.plan.create({
      data: { key: `TT${tag}${suffix}`, name: `Throwaway Team ${suffix}`, kind: 'TEAM', billing: 'PER_MEMBER', price_monthly: 14900, price_yearly: 11900, sort_order: 995, ...data },
    })
    made.plans.push(plan.id)
    return plan
  }
  let calls = 0
  async function call(actor, method, path, body) {
    calls += 1
    const headers = { 'x-forwarded-for': `10.77.${(calls >> 8) & 255}.${calls & 255}` }
    if (actor) headers.authorization = `Bearer ${actor.token}`
    if (body !== undefined) headers['content-type'] = 'application/json'
    const res = await fetch(api + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    const json = await res.json().catch(() => null)
    return { status: res.status, json }
  }
  let people = 0
  const person = () => { people += 1; return { name: `Person ${people}`, email: `tp_p${people}_${tag.toLowerCase()}@qrcard.test` } }
  /** Fills seats without the invitation routes (which are rate limited): `count` open invitations. */
  async function seatInvites(teamId, count) {
    for (let i = 0; i < count; i += 1) {
      const who = person()
      await prisma.teamMember.create({ data: { team_id: teamId, ...who, status: 'INVITED', invite_token_hash: crypto.randomBytes(32).toString('hex'), invite_expires: new Date(Date.now() + 14 * DAY), invited_at: new Date(Date.now() - 10 * 60 * 1000) } })
    }
  }
  const used = (teamId) => prisma.teamMember.count({ where: { team_id: teamId, status: { in: ['ACTIVE', 'INVITED'] } } })
  const teamRow = (id) => prisma.team.findUnique({ where: { id } })

  const plan = await makePlan('A')
  const second = await makePlan('B', { price_monthly: 24900, price_yearly: 0 })
  const custom = await makePlan('C', { billing: 'CUSTOM', price_monthly: 0, price_yearly: 0 })
  const soon = await makePlan('D', { badge: 'COMING_SOON' })
  const accountPlan = await makePlan('E', { kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 50000, price_yearly: 0 })

  const owner = await makeUser('own')
  const member = await makeUser('mem')
  const stranger = await makeUser('str')
  const admin = await makeUser('adm', { role: 'ADMIN', password_hash: await bcrypt.hash('Correct-Horse-9', 4) })

  const memberRow = (user, role = 'MEMBER') => ({ user_id: user.id, name: user.username, email: user.email, role, status: 'ACTIVE', joined_at: new Date() })
  const team = await prisma.team.create({
    data: { name: `Seat Team ${tag}`, slug: `seat-team-${tag.toLowerCase()}`, owner_id: owner.id, members: { create: [memberRow(owner, 'OWNER'), memberRow(member)] } },
  })
  await seatInvites(team.id, 1) // 3 people: the owner, a member, one open invitation
  const theirs = await prisma.team.create({
    data: { name: `Other Team ${tag}`, slug: `other-team-${tag.toLowerCase()}`, owner_id: stranger.id, members: { create: [memberRow(stranger, 'OWNER')] } },
  })
  const buy = (extra = {}) => ({ action: 'BUY', plan_id: plan.id, seats: 8, billing_period: 'MONTHLY', months: 6, ...extra })
  const pay = async (user, purchase) => {
    stub.esewa = { status: 'NOT_FOUND' }
    stub.asked = []
    const started = await payments.initiatePayment(user.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE)
    stub.esewa = { status: 'COMPLETE', ref_id: '000TEAM' }
    const outcome = await payments.verifyEsewa(user.id, { reference: started.reference, data: signedCallback(started) })
    return { started, outcome }
  }

  await t.test('with no team plan: the free allowance, shown always and applied only when limits are enforced', async () => {
    enforce(false)
    const off = await teamPlans.ownerView(await teamRow(team.id))
    assert.equal(off.state, 'none')
    assert.equal(off.plan, null)
    assert.deepEqual(off.seats, { used: 3, limit: rules.FREE_TEAM_SEATS, source: 'free', free: rules.FREE_TEAM_SEATS, applied: false, full: false, over: false })
    assert.equal(off.enforced, false)
    assert.equal(off.auto_renew, false)
    assert.deepEqual([off.min_seats, off.max_seats], [3, rules.MAX_TEAM_SEATS])
    assert.deepEqual(off.add_seats, { available: false, reason: 'NO_PLAN' })
    assert.equal(off.renew, null)
    assert.equal(off.pending, null)

    enforce(true)
    const on = await teamPlans.ownerView(await teamRow(team.id))
    assert.equal(on.seats.applied, true)
    assert.equal(on.enforced, true)

    // On sale: per-member plans only. Not the custom one, not Coming Soon, not an account plan, none of the seeded ones.
    const keys = on.plans.map((p) => p.key)
    assert.ok(keys.includes(plan.key) && keys.includes(second.key))
    assert.ok(!keys.includes(custom.key) && !keys.includes(soon.key) && !keys.includes(accountPlan.key))
    const all = await prisma.plan.findMany()
    for (const offered of on.plans) {
      const row = all.find((p) => p.id === offered.id)
      assert.ok(row.is_active && row.kind === 'TEAM' && row.billing === 'PER_MEMBER' && row.price_monthly > 0 && row.badge !== 'COMING_SOON', offered.key)
    }
    const mine = on.plans.find((p) => p.id === plan.id)
    assert.deepEqual(mine.terms, [
      { billing_period: 'MONTHLY', months: 1, unit_price: 14900 },
      { billing_period: 'MONTHLY', months: 6, unit_price: 14900 },
      { billing_period: 'YEARLY', months: 12, unit_price: 11900 },
    ])
    assert.equal(mine.relation, 'new')
    for (const id of ['ESEWA', 'BANK_TRANSFER']) assert.equal(on.methods.find((m) => m.id === id)?.available, true, id)
    assert.ok(!JSON.stringify(on).includes(SECRET))
  })

  await t.test('a quote is the server\'s: per-member price x seats x months, never fewer seats than people', async () => {
    const six = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, buy())
    assert.equal(six.status, 200)
    assert.deepEqual(
      [six.json.data.kind, six.json.data.unit_price, six.json.data.seats, six.json.data.months, six.json.data.amount, six.json.data.seat_limit_after, six.json.data.used],
      ['NEW', 14900, 8, 6, 14900 * 8 * 6, 8, 3],
    )
    const year = await teamPlans.quoteTeamPurchase(await teamRow(team.id), buy({ billing_period: 'YEARLY', months: 12 }))
    assert.deepEqual([year.unit_price, year.amount, year.saving], [11900, 11900 * 8 * 12, 3000 * 8 * 12])
    // Exactly the people the team has is the least that can be bought.
    assert.equal((await teamPlans.quoteTeamPurchase(await teamRow(team.id), buy({ seats: 3 }))).amount, 14900 * 3 * 6)

    const refused = async (body, status, code) => {
      const res = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, body)
      assert.deepEqual([res.status, res.json.code || null], [status, code], JSON.stringify(body))
      return res.json
    }
    assert.equal((await refused(buy({ seats: 2 }), 409, 'SEATS_BELOW_MEMBERS')).used, 3)
    await refused(buy({ plan_id: custom.id }), 409, 'PLAN_NOT_PURCHASABLE')
    await refused(buy({ plan_id: soon.id }), 409, 'PLAN_NOT_PURCHASABLE')
    await refused(buy({ plan_id: accountPlan.id }), 409, 'PLAN_NOT_PURCHASABLE')
    await refused(buy({ plan_id: crypto.randomUUID() }), 404, 'PLAN_NOT_FOUND')
    // A yearly term on a plan with no yearly rate, and monthly-for-12 on a plan that has one.
    await refused(buy({ plan_id: second.id, billing_period: 'YEARLY', months: 12 }), 400, 'TERM_NOT_ON_SALE')
    await refused(buy({ billing_period: 'MONTHLY', months: 12 }), 400, 'TERM_NOT_ON_SALE')
    await refused({ action: 'ADD_SEATS', seats: 2 }, 409, 'ADD_SEATS_NO_PLAN')
    // The request carries choices only: an amount, or anything else, is refused outright.
    for (const bad of [buy({ amount: 1 }), buy({ seats: 0 }), buy({ seats: 501 }), buy({ months: 3 }), buy({ team_id: theirs.id }), { action: 'ADD_SEATS', seats: 1, plan_id: plan.id }, {}]) {
      assert.equal((await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, bad)).status, 400, JSON.stringify(bad))
    }
  })

  await t.test('only the team\'s owner: a member, another team\'s owner and nobody at all are refused, and nothing is created', async () => {
    const routes = [
      ['GET', `/api/teams/${team.id}/plan`],
      ['POST', `/api/teams/${team.id}/plan/quote`, buy()],
      ['GET', `/api/teams/${team.id}/plan/purchases`],
      ['POST', `/api/teams/${team.id}/plan/purchases`, { ...buy(), payment_method: 'ESEWA' }],
    ]
    for (const [method, path, body] of routes) {
      for (const actor of [member, stranger, admin]) assert.equal((await call(actor, method, path, body)).status, 404, `${method} ${path} as ${actor.username}`)
      assert.equal((await call(null, method, path, body)).status, 401, `${method} ${path} signed out`)
    }
    // The owner of one team naming another team in the address.
    assert.equal((await call(owner, 'GET', `/api/teams/${theirs.id}/plan`)).status, 404)
    assert.equal((await call(owner, 'POST', `/api/teams/${theirs.id}/plan/purchases`, { ...buy({ seats: 1 }), payment_method: 'ESEWA' })).status, 404)
    assert.equal((await call(owner, 'GET', '/api/teams/not-an-id/plan')).status, 404)
    assert.equal(await prisma.planPurchase.count({ where: { team_id: { in: [team.id, theirs.id] } } }), 0)

    // A member sees the plan and the seats, read-only, and nothing about money.
    const mine = await call(member, 'GET', '/api/teams/membership')
    assert.equal(mine.status, 200)
    assert.deepEqual(mine.json.data.team_plan, { state: 'none', plan: null, expires_at: null, seats: { used: 3, limit: rules.FREE_TEAM_SEATS, source: 'free', applied: true } })
  })

  let firstPurchase
  await t.test('buying: one pending purchase per team, paid through eSewa for exactly the quoted amount, and the plan goes on the TEAM', async () => {
    const [a, b] = await Promise.all([
      call(owner, 'POST', `/api/teams/${team.id}/plan/purchases`, { ...buy(), payment_method: 'ESEWA' }),
      call(owner, 'POST', `/api/teams/${team.id}/plan/purchases`, { ...buy({ months: 1 }), payment_method: 'ESEWA' }),
    ])
    // Two "Buy" requests at once: one purchase, the other refused.
    assert.deepEqual([a.status, b.status].sort(), [201, 409])
    assert.equal((a.status === 409 ? a : b).json.code, 'PURCHASE_PENDING')
    assert.equal(await prisma.planPurchase.count({ where: { team_id: team.id, status: 'PENDING' } }), 1)
    await purchases.cancelPurchase(owner.id, (a.status === 201 ? a : b).json.data.id)

    const created = await call(owner, 'POST', `/api/teams/${team.id}/plan/purchases`, { ...buy(), payment_method: 'ESEWA' })
    assert.equal(created.status, 201)
    const purchase = created.json.data
    firstPurchase = purchase
    assert.deepEqual(
      [purchase.status, purchase.amount, purchase.unit_price, purchase.months, purchase.seats, purchase.kind, purchase.team.id, purchase.team.name, purchase.list_amount],
      ['PENDING', 14900 * 8 * 6, 14900, 6, 8, 'NEW', team.id, team.name, 14900 * 8 * 6],
    )
    const row = await prisma.planPurchase.findUnique({ where: { id: purchase.id } })
    assert.deepEqual([row.user_id, row.team_id, row.seats, row.billing_period, row.proration_credit], [owner.id, team.id, 8, 'MONTHLY', 0])
    assert.equal(row.list_amount - row.proration_credit - row.coupon_discount - row.credit_used, row.amount)

    // It is the team's pending purchase, not the account's: the owner can still buy an account plan.
    assert.equal((await teamPlans.ownerView(await teamRow(team.id))).pending.id, purchase.id)
    assert.equal((await purchases.quote(owner.id)).pending, null)
    // And it is listed with the account's purchases, named as the team's.
    const listed = (await purchases.listPurchases(owner.id)).find((p) => p.id === purchase.id)
    assert.deepEqual([listed.team.name, listed.seats], [team.name, 8])
    // Nothing changes on the team until it is paid.
    assert.equal((await teamRow(team.id)).plan_id, null)

    // The plan's price changes after the purchase was started: the purchase keeps its own.
    await prisma.plan.update({ where: { id: plan.id }, data: { price_monthly: 99900 } })
    // Somebody else cannot pay it or look at it.
    await assert.rejects(payments.initiatePayment(stranger.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 404 })
    await assert.rejects(payments.initiatePayment(member.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 404 })
    await assert.rejects(purchases.getOwnPaidPurchase(member.id, purchase.id), { status: 404 })
    const before = Date.now()
    const { started, outcome } = await pay(owner, purchase)
    await prisma.plan.update({ where: { id: plan.id }, data: { price_monthly: 14900 } })
    assert.equal(started.amount, 14900 * 8 * 6)
    assert.equal(outcome.outcome, 'PAID')
    assert.deepEqual([outcome.purchase.team_id, outcome.purchase.seats], [team.id, 8])

    const paid = await prisma.planPurchase.findUnique({ where: { id: purchase.id } })
    const now = await teamRow(team.id)
    assert.equal(paid.status, 'PAID')
    assert.deepEqual([now.plan_id, now.seat_limit], [plan.id, 8])
    assert.ok(Math.abs(new Date(paid.starts_at).getTime() - before) < 60000)
    assert.equal(now.plan_expires_at.toISOString(), addNepalMonths(paid.starts_at, 6).toISOString())
    assert.equal(paid.ends_at.toISOString(), now.plan_expires_at.toISOString())
    // The buyer's own account is untouched: no plan, no note.
    const account = await prisma.user.findUnique({ where: { id: owner.id }, select: { plan_id: true, plan_expires_at: true, plan_note: true } })
    assert.deepEqual(account, { plan_id: null, plan_expires_at: null, plan_note: null })

    // Said once, to the owner, as a team notice.
    const told = await prisma.notification.findMany({ where: { user_id: owner.id, dedupe_key: `plan_purchase:${purchase.id}:paid` } })
    assert.equal(told.length, 1)
    assert.deepEqual([told[0].type, told[0].link], ['TEAM', '/team'])
    assert.match(told[0].body, /8 seats for 6 months/)
    assert.doesNotMatch(`${told[0].title} ${told[0].body}`, /auto-renew/i)

    // The same confirmation again, and a re-check, change nothing.
    await payments.verifyEsewa(owner.id, { reference: started.reference, data: signedCallback(started) })
    await payments.recheckPayment(owner.id, { plan_purchase_id: purchase.id })
    assert.equal((await teamRow(team.id)).plan_expires_at.toISOString(), now.plan_expires_at.toISOString())
    assert.equal(await prisma.notification.count({ where: { user_id: owner.id, dedupe_key: `plan_purchase:${purchase.id}:paid` } }), 1)

    // The receipt names the team and the seats.
    const forReceipt = await purchases.getOwnPaidPurchase(owner.id, purchase.id)
    const receipt = buildPurchaseReceipt(forReceipt)
    assert.equal(receipt.buyer.team, team.name)
    assert.match(receipt.line.description, /8 seats, 6 months/)
    assert.equal(receipt.total, 14900 * 8 * 6)
    assert.ok((await purchaseReceiptPdf(forReceipt)).buffer.length > 1000)

    const view = await teamPlans.ownerView(await teamRow(team.id))
    assert.deepEqual([view.state, view.plan.key, view.seats.limit, view.seats.source, view.pending], ['active', plan.key, 8, 'plan', null])
    assert.deepEqual(view.renew, { plan_id: plan.id, seats: 8 })
    assert.equal(view.purchases[0].id, purchase.id)
  })

  await t.test('the seat limit: an invitation is refused when every seat is in use, and several at once take one seat only', async () => {
    enforce(true)
    await seatInvites(team.id, 4) // 7 of 8
    assert.equal(await used(team.id), 7)
    const last = await call(owner, 'POST', `/api/teams/${team.id}/members`, person())
    assert.equal(last.status, 201)
    const full = await call(owner, 'POST', `/api/teams/${team.id}/members`, person())
    assert.equal(full.status, 409)
    assert.deepEqual([full.json.code, full.json.used, full.json.limit, full.json.source], ['SEAT_LIMIT', 8, 8, 'plan'])
    assert.match(full.json.message, /covers 8 seats and 8 are in use/)
    assert.equal(await used(team.id), 8)

    // Sending an open invitation again takes no new seat.
    const open = await prisma.teamMember.findFirst({ where: { team_id: team.id, status: 'INVITED' }, orderBy: { created_at: 'asc' } })
    assert.equal((await call(owner, 'POST', `/api/teams/${team.id}/members/${open.id}/invite`)).status, 200)
    assert.equal(await used(team.id), 8)

    // One seat is freed; six invitations arrive together.
    await prisma.teamMember.delete({ where: { id: last.json.data.member.id } })
    const results = await Promise.all(Array.from({ length: 6 }, () => call(owner, 'POST', `/api/teams/${team.id}/members`, person())))
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409, 409, 409])
    assert.ok(results.filter((r) => r.status === 409).every((r) => r.json.code === 'SEAT_LIMIT'))
    assert.equal(await used(team.id), 8)

    // A member who is switched off holds no seat; switching them on again needs one.
    const row = await prisma.teamMember.findFirst({ where: { team_id: team.id, user_id: member.id } })
    assert.equal((await call(owner, 'PATCH', `/api/teams/${team.id}/members/${row.id}`, { status: 'DEACTIVATED' })).status, 200)
    assert.equal(await used(team.id), 7)
    await seatInvites(team.id, 1)
    const back = await call(owner, 'PATCH', `/api/teams/${team.id}/members/${row.id}`, { status: 'ACTIVE' })
    assert.deepEqual([back.status, back.json.code, back.json.used, back.json.limit], [409, 'SEAT_LIMIT', 8, 8])
    assert.equal((await prisma.teamMember.findUnique({ where: { id: row.id } })).status, 'DEACTIVATED')
    // Changing their job title is not adding anyone.
    assert.equal((await call(owner, 'PATCH', `/api/teams/${team.id}/members/${row.id}`, { job_title: 'Sales' })).status, 200)

    // A list: with no seat free the whole list is refused...
    const none = await call(owner, 'POST', `/api/teams/${team.id}/members/bulk`, { members: [person(), person()] })
    assert.deepEqual([none.status, none.json.code], [409, 'SEAT_LIMIT'])
    // ...and with one free, one is invited and the rest are named as left out.
    const spare = await prisma.teamMember.findFirst({ where: { team_id: team.id, status: 'INVITED' }, orderBy: { created_at: 'desc' } })
    await prisma.teamMember.delete({ where: { id: spare.id } })
    const some = await call(owner, 'POST', `/api/teams/${team.id}/members/bulk`, { members: [person(), person(), person()] })
    assert.equal(some.status, 201)
    assert.equal(some.json.data.invited.length, 1)
    assert.deepEqual(some.json.data.skipped.map((s) => s.reason), ['SEAT_LIMIT', 'SEAT_LIMIT'])
    assert.deepEqual([some.json.data.seat_limit.used, some.json.data.seat_limit.limit], [8, 8])
    assert.equal(await used(team.id), 8)

    // With limits not enforced nobody is refused: the count is shown, not applied.
    enforce(false)
    assert.equal((await call(owner, 'PATCH', `/api/teams/${team.id}/members/${row.id}`, { status: 'ACTIVE' })).status, 200)
    assert.equal(await used(team.id), 9)
    const over = await teamPlans.ownerView(await teamRow(team.id))
    assert.deepEqual([over.seats.used, over.seats.limit, over.seats.applied, over.seats.over], [9, 8, false, true])
    enforce(true)
  })

  await t.test('adding seats mid-term: pro-rated by whole remaining days, paid by bank transfer, confirmed by an admin', async () => {
    const before = await teamRow(team.id)
    const daysLeft = rules.wholeDaysLeft(before.plan_expires_at)
    const expected = rules.seatProration({ unitPrice: 14900, seats: 3, daysLeft })
    const quote = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, { action: 'ADD_SEATS', seats: 3 })
    assert.equal(quote.status, 200)
    assert.deepEqual(
      [quote.json.data.kind, quote.json.data.unit_price, quote.json.data.days_left, quote.json.data.amount, quote.json.data.list_amount, quote.json.data.proration_credit, quote.json.data.seat_limit_now, quote.json.data.seat_limit_after],
      ['SEATS', 14900, daysLeft, expected.amount, expected.list_amount, expected.proration_credit, 8, 11],
    )
    assert.ok(expected.amount < 14900 * 3 * 6, 'less than six whole months of three seats')

    // More people than seats (limits were off for a while): seats first, then the renewal.
    const blocked = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, buy({ seats: 8 }))
    assert.deepEqual([blocked.status, blocked.json.code, blocked.json.used], [409, 'ADD_SEATS_FIRST', 9])
    // Another team plan is not swapped in online while this one runs.
    const other = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, buy({ plan_id: second.id, seats: 9 }))
    assert.deepEqual([other.status, other.json.code], [409, 'TEAM_PLAN_RUNNING'])

    const created = await call(owner, 'POST', `/api/teams/${team.id}/plan/purchases`, { action: 'ADD_SEATS', seats: 3, payment_method: 'BANK_TRANSFER' })
    assert.equal(created.status, 201)
    const purchase = created.json.data
    assert.deepEqual([purchase.kind, purchase.seats, purchase.amount, purchase.payment_method], ['SEATS', 3, expected.amount, 'BANK_TRANSFER'])
    assert.match(purchase.line, /3 seats added/)
    // Nothing is raised until the money is confirmed.
    assert.equal((await teamRow(team.id)).seat_limit, 8)
    // A bank transfer is never sent to a provider.
    await assert.rejects(payments.initiatePayment(owner.id, { plan_purchase_id: purchase.id, provider: 'ESEWA' }, BASE), { status: 409 })

    // The admin's queue names the team and the seats.
    const queue = await purchases.adminList({ status: 'PENDING', page: 1, limit: 50 })
    const inQueue = queue.items.find((item) => item.id === purchase.id)
    assert.deepEqual([inQueue.team.id, inQueue.team.name, inQueue.seats, inQueue.kind, inQueue.user.id], [team.id, team.name, 3, 'SEATS', owner.id])

    const marked = await purchases.adminMarkPaid(purchase.id, { id: admin.id, username: admin.username })
    assert.equal(marked.status, 'PAID')
    await assert.rejects(purchases.adminMarkPaid(purchase.id, { id: admin.id }), { status: 409 })
    const after = await teamRow(team.id)
    assert.equal(after.seat_limit, 11)
    assert.equal(after.plan_expires_at.toISOString(), before.plan_expires_at.toISOString(), 'extra seats never move the expiry')
    assert.equal(after.plan_id, plan.id)
    const told = await prisma.notification.findFirst({ where: { user_id: owner.id, dedupe_key: `plan_purchase:${purchase.id}:paid` } })
    assert.match(told.title, /^3 Seats Added to /)
    const receipt = buildPurchaseReceipt(await purchases.getOwnPaidPurchase(owner.id, purchase.id))
    assert.deepEqual(receipt.breakdown.map((line) => line.key), expected.proration_credit > 0 ? ['list', 'change', 'paid'] : ['list', 'paid'])
    assert.equal(receipt.total, expected.amount)

    // The new seats can be used at once.
    assert.equal((await call(owner, 'POST', `/api/teams/${team.id}/members`, person())).status, 201)
    assert.equal(await used(team.id), 10)

    // A renewal while the plan runs keeps its seats: not fewer, not more.
    for (const seats of [10, 12]) {
      const res = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, buy({ seats }))
      assert.deepEqual([res.status, res.json.code, res.json.seat_limit], [409, 'RENEW_KEEPS_SEATS', 11], `seats ${seats}`)
    }
  })

  await t.test('renewing: the same plan at its seats, added after the period that is running', async () => {
    const before = await teamRow(team.id)
    const created = await call(owner, 'POST', `/api/teams/${team.id}/plan/purchases`, { ...buy({ seats: 11, billing_period: 'YEARLY', months: 12 }), payment_method: 'ESEWA' })
    assert.equal(created.status, 201)
    assert.deepEqual([created.json.data.kind, created.json.data.unit_price, created.json.data.amount], ['EXTEND', 11900, 11900 * 11 * 12])
    await pay(owner, created.json.data)
    const after = await teamRow(team.id)
    assert.equal(after.plan_expires_at.toISOString(), addNepalMonths(before.plan_expires_at, 12).toISOString())
    assert.equal(after.seat_limit, 11)
    const row = await prisma.planPurchase.findUnique({ where: { id: created.json.data.id } })
    assert.equal(row.starts_at.toISOString(), before.plan_expires_at.toISOString())
    // Seats added now are charged at the rate the running period was bought at: the yearly one.
    const quote = await teamPlans.quoteTeamPurchase(after, { action: 'ADD_SEATS', seats: 1 })
    assert.equal(quote.unit_price, 11900)
  })

  await t.test('a plan that lapses: nobody is removed or switched off; the team only cannot grow beyond the free allowance', async () => {
    const people = await used(team.id)
    const active = await prisma.teamMember.count({ where: { team_id: team.id, status: 'ACTIVE' } })
    await prisma.team.update({ where: { id: team.id }, data: { plan_expires_at: new Date(Date.now() - DAY) } })

    const view = await teamPlans.ownerView(await teamRow(team.id))
    assert.deepEqual([view.state, view.plan.key, view.seats.limit, view.seats.source, view.seats.over], ['lapsed', plan.key, rules.FREE_TEAM_SEATS, 'free', true])
    assert.equal(view.renew, null)
    assert.equal(await used(team.id), people)
    assert.equal(await prisma.teamMember.count({ where: { team_id: team.id, status: 'ACTIVE' } }), active)

    const refused = await call(owner, 'POST', `/api/teams/${team.id}/members`, person())
    assert.deepEqual([refused.status, refused.json.code, refused.json.limit, refused.json.source], [409, 'SEAT_LIMIT', rules.FREE_TEAM_SEATS, 'free'])
    assert.match(refused.json.message, /without a team plan/)
    // Removing someone and switching a card off still work, and a member's own card is untouched.
    const invited = await prisma.teamMember.findFirst({ where: { team_id: team.id, status: 'INVITED' } })
    assert.equal((await call(owner, 'DELETE', `/api/teams/${team.id}/members/${invited.id}`)).status, 200)
    assert.equal((await call(member, 'GET', '/api/teams/membership')).json.data.status, 'ACTIVE')

    // Extra seats cannot be added to a plan that is not running.
    const add = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, { action: 'ADD_SEATS', seats: 1 })
    assert.deepEqual([add.status, add.json.code], [409, 'ADD_SEATS_NO_PLAN'])

    // Bought again it is a new period from now, at any seat count that covers the people it has.
    const left = await used(team.id)
    const again = await teamPlans.quoteTeamPurchase(await teamRow(team.id), buy({ seats: left, months: 1 }))
    assert.deepEqual([again.kind, again.seat_limit_after, again.amount], ['NEW', left, 14900 * left])
    await assert.rejects(teamPlans.quoteTeamPurchase(await teamRow(team.id), buy({ seats: left - 1, months: 1 })), { status: 409, code: 'SEATS_BELOW_MEMBERS' })
    // Another plan can be bought now that nothing is running.
    assert.equal((await teamPlans.quoteTeamPurchase(await teamRow(team.id), buy({ plan_id: second.id, seats: left, months: 1 }))).kind, 'NEW')

    // With limits not enforced the lapsed team can still add people.
    enforce(false)
    assert.equal((await call(owner, 'POST', `/api/teams/${team.id}/members`, person())).status, 201)
    enforce(true)
  })

  await t.test('reminders: once before the plan ends and once after, to the owner, on the Teams page', async () => {
    const soonDate = new Date(Date.now() + 3 * DAY)
    await prisma.team.update({ where: { id: team.id }, data: { plan_expires_at: soonDate } })
    assert.equal(await teamPlans.generateTeamPlanReminders({ userId: owner.id }), 1)
    assert.equal(await teamPlans.generateTeamPlanReminders({ userId: owner.id }), 0)
    const reminder = await prisma.notification.findFirst({ where: { user_id: owner.id, dedupe_key: { startsWith: `team:${team.id}:plan_expiring:` } } })
    assert.deepEqual([reminder.type, reminder.link], ['TEAM', '/team'])
    assert.match(reminder.body, /no automatic renewal/i)

    await prisma.team.update({ where: { id: team.id }, data: { plan_expires_at: new Date(Date.now() - DAY) } })
    assert.equal(await teamPlans.generateTeamPlanReminders({ userId: owner.id }), 1)
    assert.equal(await teamPlans.generateTeamPlanReminders({ userId: owner.id }), 0)
    assert.equal(await prisma.notification.count({ where: { user_id: owner.id, dedupe_key: { startsWith: `team:${team.id}:plan_ended:` } } }), 1)
    // Another owner's reminders are not made by this owner's request, and a team with no plan gets none.
    assert.equal(await teamPlans.generateTeamPlanReminders({ userId: stranger.id }), 0)
    assert.equal(await prisma.notification.count({ where: { user_id: { in: [member.id, stranger.id] }, dedupe_key: { contains: ':plan_e' } } }), 0)
  })

  await t.test('an admin sets a team\'s plan by hand, with their own password; nothing is charged and the owner is told', async () => {
    const path = `/api/admin/teams/${team.id}/team-plan`
    const until = new Date(Date.now() + 200 * DAY).toISOString()
    const body = { plan_id: custom.id, expires_at: until, seat_limit: 40, note: 'Enterprise agreement, invoice 12' }
    const purchasesBefore = await prisma.planPurchase.count({ where: { team_id: team.id } })

    assert.equal((await call(null, 'PUT', path, { ...body, password: 'Correct-Horse-9' })).status, 401)
    assert.equal((await call(owner, 'PUT', path, { ...body, password: 'Correct-Horse-9' })).status, 403)
    const noPassword = await call(admin, 'PUT', path, body)
    assert.deepEqual([noPassword.status, noPassword.json.code], [400, 'PASSWORD_REQUIRED'])
    const wrong = await call(admin, 'PUT', path, { ...body, password: 'not-it' })
    assert.deepEqual([wrong.status, wrong.json.code], [403, 'PASSWORD_INCORRECT'])
    assert.equal((await teamRow(team.id)).plan_id, plan.id, 'nothing changed by the refused requests')

    // What cannot be set (asked of the service: the route allows only a few refused attempts per admin).
    const acting = { id: admin.id }
    await assert.rejects(teamPlans.adminSetTeamPlan(team.id, { ...body, expires_at: new Date(Date.now() - DAY).toISOString() }, acting), { status: 400, code: 'EXPIRY_PAST' })
    await assert.rejects(teamPlans.adminSetTeamPlan(team.id, { ...body, plan_id: accountPlan.id }, acting), { status: 422, code: 'NOT_A_TEAM_PLAN' })
    await assert.rejects(teamPlans.adminSetTeamPlan(team.id, { ...body, plan_id: crypto.randomUUID() }, acting), { status: 404 })
    await assert.rejects(teamPlans.adminSetTeamPlan(crypto.randomUUID(), body, acting), { status: 404 })
    assert.equal((await call(admin, 'PUT', path, { ...body, seat_limit: 0, password: 'Correct-Horse-9' })).status, 400)
    assert.equal((await teamRow(team.id)).plan_id, plan.id)

    const set = await call(admin, 'PUT', path, { ...body, password: 'Correct-Horse-9' })
    assert.equal(set.status, 200)
    assert.deepEqual([set.json.data.team_plan.state, set.json.data.team_plan.plan.key, set.json.data.team_plan.seats.limit, set.json.data.team_plan.seat_limit], ['active', custom.key, 40, 40])
    assert.ok(set.json.data.assignable_plans.some((p) => p.id === custom.id) && set.json.data.assignable_plans.some((p) => p.id === soon.id))
    assert.ok(!set.json.data.assignable_plans.some((p) => p.id === accountPlan.id))
    assert.ok(set.json.data.plan_purchases.length > 0 && set.json.data.plan_purchases.every((p) => p.team.id === team.id))
    const row = await teamRow(team.id)
    assert.deepEqual([row.plan_id, row.seat_limit, row.plan_expires_at.toISOString()], [custom.id, 40, until])
    assert.equal(await prisma.planPurchase.count({ where: { team_id: team.id } }), purchasesBefore, 'no purchase is made')
    const told = await prisma.notification.findFirst({ where: { user_id: owner.id, dedupe_key: { startsWith: `team:${team.id}:plan_set:` } }, orderBy: { created_at: 'desc' } })
    assert.match(told.body, /Note from QRCard: Enterprise agreement, invoice 12/)
    assert.equal(told.data.set_by, admin.id)

    // A custom plan is renewed and resized by QRCard, not online.
    const view = await teamPlans.ownerView(row)
    assert.deepEqual([view.renew, view.add_seats], [null, { available: false, reason: 'NOT_ON_SALE' }])
    const online = await call(owner, 'POST', `/api/teams/${team.id}/plan/quote`, buy({ seats: 12 }))
    assert.deepEqual([online.status, online.json.code], [409, 'TEAM_PLAN_RUNNING'])
    // The list shows it too.
    const list = await call(admin, 'GET', `/api/admin/teams?q=${encodeURIComponent(team.name)}`)
    const listed = list.json.data.items.find((item) => item.id === team.id)
    assert.deepEqual([listed.team_plan.state, listed.team_plan.plan.key, listed.team_plan.seats.limit, listed.team_plan.seats.used], ['active', custom.key, 40, await used(team.id)])

    // A plan a team is on cannot be deleted from under it.
    await assert.rejects(require('./plan.service').deletePlan(custom.id), { status: 409 })
    assert.ok(await prisma.plan.findUnique({ where: { id: custom.id } }))

    // No end date and no cap: an enterprise deal.
    assert.equal((await call(admin, 'PUT', path, { plan_id: custom.id, expires_at: null, seat_limit: null, password: 'Correct-Horse-9' })).status, 200)
    const open = await teamPlans.ownerView(await teamRow(team.id))
    assert.deepEqual([open.expires_at, open.seats.limit, open.seats.applied, open.add_seats.reason], [null, null, false, 'NO_CAP'])
    assert.equal((await call(owner, 'POST', `/api/teams/${team.id}/members`, person())).status, 201)

    // Removed: back to the free allowance, and nobody is removed.
    const people = await used(team.id)
    assert.equal((await call(admin, 'PUT', path, { plan_id: null, expires_at: until, seat_limit: 9, password: 'Correct-Horse-9' })).status, 200)
    const cleared = await teamRow(team.id)
    assert.deepEqual([cleared.plan_id, cleared.plan_expires_at, cleared.seat_limit], [null, null, null])
    assert.equal(await used(team.id), people)
  })

  await t.test('extra seats paid after their period ended are recorded and flagged, and start no plan', async () => {
    await prisma.team.update({ where: { id: team.id }, data: { plan_id: plan.id, plan_expires_at: new Date(Date.now() + 10 * DAY), seat_limit: 20 } })
    const created = await teamPlans.createTeamPurchase(owner.id, await teamRow(team.id), { action: 'ADD_SEATS', seats: 2, payment_method: 'BANK_TRANSFER' })
    await prisma.team.update({ where: { id: team.id }, data: { plan_expires_at: new Date(Date.now() - DAY) } })
    const lapsedAt = (await teamRow(team.id)).plan_expires_at
    await purchases.adminMarkPaid(created.id, { id: admin.id, username: admin.username })
    const after = await teamRow(team.id)
    assert.deepEqual([after.seat_limit, after.plan_expires_at.toISOString()], [22, lapsedAt.toISOString()])
    assert.equal(rules.teamPlanState(after), 'lapsed')
    const told = await prisma.notification.findFirst({ where: { user_id: owner.id, dedupe_key: `plan_purchase:${created.id}:paid` } })
    assert.match(told.body, /already ended/)
  })

  await t.test('nothing of the seeded plans was touched, and the invariant holds on every team purchase made here', async () => {
    const rows = await prisma.planPurchase.findMany({ where: { team_id: team.id } })
    assert.ok(rows.length >= 4)
    for (const row of rows) {
      assert.equal(row.list_amount - row.proration_credit - row.coupon_discount - row.credit_used, row.amount, row.id)
      assert.equal(row.list_amount, row.unit_price * row.seats * row.months, row.id)
      assert.ok(made.plans.includes(row.plan_id))
    }
    assert.equal(await prisma.team.count({ where: { plan_id: { in: made.plans }, id: { notIn: [team.id, theirs.id] } } }), 0)
  })
})
