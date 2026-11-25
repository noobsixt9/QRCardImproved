/*
 * A team's plan, against the database: what the owner sees, quoting and starting a purchase,
 * what a paid purchase does to the team, the seat check, the admin's manual assignment and the
 * expiry reminders. The rules are in plan.team.rules.js.
 *
 * A team plan purchase is a PlanPurchase row with `team_id` and `seats`, owned by the team's
 * owner (`user_id`). It is paid, cancelled, receipted and (for a bank transfer) confirmed by an
 * admin through the SAME routes as an account plan purchase; plan.purchase.activate.js hands a
 * paid one to activateTeamPurchase() here, which puts the plan on the team, not on the account.
 *
 * What holds here:
 *   - every seat count that is read and then written (an invitation, a re-activation, a
 *     purchase, its activation, an admin's change) happens inside a transaction that first
 *     takes the team's advisory lock (lockTeam), so two requests at once cannot both take the
 *     last seat or both work from the same seat limit;
 *   - a team has at most ONE pending purchase;
 *   - every amount is worked out on the server, from the plan's price at that moment.
 */
const prisma = require('../../config/db')
const { providerConfig, listProviders } = require('../../config/payments')
const { enforcing } = require('./plan.config')
const planRules = require('./plan.rules')
const purchaseRules = require('./plan.purchase.rules')
const rules = require('./plan.team.rules')
const notices = require('./plan.team.notices')
const { notify } = require('../notifications/notification.service')
const { nepalDateKey, nepalDayStart, addDays, DAY_MS } = require('../notifications/notification.time')

const KHALTI_MIN = 10_00

// plan.purchase.service needs this module's neighbours (through the activation), so it is asked for when used.
const purchases = () => require('./plan.purchase.service')

function fail(status, message, code, details) {
  const err = new Error(message)
  err.status = status
  if (code) { err.code = code; err.adminCode = code }
  if (details) err.details = details
  return err
}

const iso = (d) => (d ? new Date(d).toISOString() : null)

/**
 * One at a time per team, until the transaction ends. Everything that reads a team's seats or
 * seat limit and then writes takes this first.
 */
const lockTeam = (tx, teamId) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`team-plan:${teamId}`}, 0))`

/** People holding a seat: ACTIVE and INVITED members. */
const seatsUsed = (db, teamId) => db.teamMember.count({ where: { team_id: teamId, status: { in: rules.SEAT_STATUSES } } })

const PLAN_FIELDS = { id: true, key: true, name: true, description: true, kind: true, billing: true, badge: true, is_active: true, price_monthly: true, price_yearly: true, marketing: true, sort_order: true }

const loadPlan = (db, id) => (id ? db.plan.findUnique({ where: { id }, select: PLAN_FIELDS }) : null)

function presentPlan(plan) {
  if (!plan) return null
  const marketing = planRules.resolveMarketing(plan.marketing)
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    name_ne: marketing.name_ne,
    billing: plan.billing,
    // False: it cannot be bought or renewed online (a custom deal, or no longer on sale).
    purchasable: rules.isTeamPurchasable(plan),
  }
}

/**
 * Where a team's plan and seats stand: what the owner's card, a member's read-only view and the
 * admin panel all show. `team` needs id, name, plan_id, plan_expires_at and seat_limit.
 */
function summarise(team, plan, used, now = new Date()) {
  const enforced = enforcing()
  const state = rules.teamPlanState(team, now)
  const allowance = rules.seatAllowance(team, { enforced, now })
  return {
    team_id: team.id,
    team_name: team.name,
    // 'none' | 'active' | 'lapsed'. A lapsed plan is still named, so the owner can renew it.
    state,
    plan: state === 'none' ? null : presentPlan(plan) || { id: team.plan_id, key: null, name: 'Team Plan', name_ne: '', billing: null, purchasable: false },
    expires_at: state === 'none' ? null : iso(team.plan_expires_at),
    days_left: state === 'active' && team.plan_expires_at ? rules.wholeDaysLeft(team.plan_expires_at, now) : null,
    seats: {
      used,
      // The allowance that applies: the plan's seats, or the free allowance. Null: no cap.
      limit: allowance.limit,
      source: allowance.source,
      free: rules.FREE_TEAM_SEATS,
      // False: the figure is shown but nobody is refused (plan limits are not enforced yet).
      applied: allowance.applied,
      full: allowance.limit !== null && used >= allowance.limit,
      over: allowance.limit !== null && used > allowance.limit,
    },
    enforced,
    auto_renew: false,
  }
}

async function teamSummary(team, now = new Date()) {
  const [plan, used] = await Promise.all([loadPlan(prisma, team.plan_id), seatsUsed(prisma, team.id)])
  return summarise(team, plan, used, now)
}

/** What a member who is not the owner may see of their team's plan: its name, its date and the seats. Nothing about money. */
async function memberSummary(team, now = new Date()) {
  const full = await teamSummary(team, now)
  return {
    state: full.state,
    plan: full.plan ? { name: full.plan.name, name_ne: full.plan.name_ne } : null,
    expires_at: full.expires_at,
    seats: { used: full.seats.used, limit: full.seats.limit, source: full.seats.source, applied: full.seats.applied },
  }
}

/* ── Purchases of a team ──────────────────────────────────────────────────── */

const WITH_PLAN = { plan: { select: { key: true } }, payments: true }

/** The fields a TEAM purchase adds to a purchase as its buyer or an admin sees it. Nothing for an account purchase. */
function teamPurchaseFields(purchase) {
  if (!purchase?.team_id) return {}
  return {
    team: { id: purchase.team_id, name: purchase.team_name || null },
    seats: purchase.seats,
    billing_period: purchase.billing_period,
    kind: purchase.kind,
    list_amount: purchase.list_amount,
    proration_credit: purchase.proration_credit || 0,
    line: rules.teamPurchaseLine(purchase),
  }
}

/** Puts `team_name` on the purchases that have a team (one query for the lot). The rows are changed in place and returned. */
async function attachTeamNames(rows) {
  const list = Array.isArray(rows) ? rows : [rows]
  const ids = [...new Set(list.filter((row) => row?.team_id).map((row) => row.team_id))]
  if (!ids.length) return rows
  const teams = await prisma.team.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
  const names = new Map(teams.map((team) => [team.id, team.name]))
  for (const row of list) if (row?.team_id) row.team_name = names.get(row.team_id) || null
  return rows
}

/** A team's purchase as its owner sees it: the buyer's view of any plan purchase, with the team's fields. */
function presentTeamPurchase(purchase, team) {
  const row = { ...purchase, team_name: team.name }
  return { ...purchases().presentPurchase(row), ...teamPurchaseFields(row) }
}

async function pendingOf(db, teamId) {
  return db.planPurchase.findFirst({ where: { team_id: teamId, status: 'PENDING' }, orderBy: { created_at: 'desc' }, include: WITH_PLAN })
}

/** The billing period of the period that is running: how the newest paid NEW / EXTEND purchase of this plan was bought. */
async function runningBilling(db, team) {
  const last = await db.planPurchase.findFirst({
    where: { team_id: team.id, plan_id: team.plan_id, status: 'PAID', kind: { in: ['NEW', 'EXTEND'] } },
    orderBy: [{ paid_at: 'desc' }, { id: 'desc' }],
    select: { billing_period: true },
  })
  return last?.billing_period === 'YEARLY' ? 'YEARLY' : 'MONTHLY'
}

/**
 * What extra seats would cost now, or why they cannot be bought online:
 * { available: true, unit_price, days_left, max } or { available: false, reason }.
 * Reasons: NO_PLAN (nothing is running), NO_CAP (the plan has no seat limit), NO_END (no end
 * date to charge up to), NOT_ON_SALE (a custom deal or a plan no longer sold: an admin sets seats).
 */
async function addSeatsTerms(db, team, plan, now = new Date()) {
  if (rules.teamPlanState(team, now) !== 'active') return { available: false, reason: 'NO_PLAN' }
  if (!Number.isInteger(team.seat_limit)) return { available: false, reason: 'NO_CAP' }
  if (!team.plan_expires_at) return { available: false, reason: 'NO_END' }
  if (!rules.isTeamPurchasable(plan)) return { available: false, reason: 'NOT_ON_SALE' }
  const max = rules.MAX_TEAM_SEATS - team.seat_limit
  if (max < 1) return { available: false, reason: 'MAX_SEATS' }
  return {
    available: true,
    unit_price: rules.seatRate(plan, await runningBilling(db, team)),
    days_left: rules.wholeDaysLeft(team.plan_expires_at, now),
    max,
  }
}

/**
 * The figures for one request ({ action: 'BUY', plan_id, seats, billing_period, months } or
 * { action: 'ADD_SEATS', seats }) against the team as `db` sees it now. Throws when it cannot
 * be bought. Used for the quote and, inside the creating transaction, for the purchase itself.
 */
async function buildQuote(db, team, body, now = new Date()) {
  const used = await seatsUsed(db, team.id)

  if (body.action === 'ADD_SEATS') {
    const plan = await loadPlan(db, team.plan_id)
    const terms = await addSeatsTerms(db, team, plan, now)
    if (!terms.available) {
      const why = {
        NO_PLAN: 'This team has no team plan running, so there are no seats to add to. Buy a team plan first.',
        NO_CAP: 'This team\'s plan has no limit on members, so there are no seats to add.',
        NO_END: 'This team\'s plan has no end date, so extra seats cannot be priced here. Contact QRCard to change the seats.',
        NOT_ON_SALE: 'Seats for this plan are set by QRCard. Contact us to add seats.',
        MAX_SEATS: `A team can have up to ${rules.MAX_TEAM_SEATS} seats bought online. Contact QRCard for a larger team.`,
      }
      throw fail(409, why[terms.reason], `ADD_SEATS_${terms.reason}`)
    }
    if (body.seats > terms.max) throw fail(400, `You can add up to ${terms.max} more seats online. Contact QRCard for a larger team.`, 'MAX_SEATS', { max: terms.max })
    const price = rules.seatProration({ unitPrice: terms.unit_price, seats: body.seats, daysLeft: terms.days_left })
    if (!price) throw fail(409, 'The plan ends too soon to add seats to it. Renew it instead.', 'ADD_SEATS_NO_PLAN')
    return {
      action: 'ADD_SEATS',
      kind: 'SEATS',
      plan: presentPlan(plan),
      plan_name: plan.name,
      billing_period: 'MONTHLY',
      ...price,
      full_amount: price.list_amount,
      saving: 0,
      used,
      seat_limit_now: team.seat_limit,
      seat_limit_after: team.seat_limit + body.seats,
      starts_at: iso(now),
      ends_at: iso(team.plan_expires_at),
    }
  }

  const plan = await loadPlan(db, body.plan_id)
  if (!plan) throw fail(404, 'Plan not found', 'PLAN_NOT_FOUND')
  if (!rules.isTeamPurchasable(plan)) {
    throw fail(409, plan.kind === 'TEAM' && plan.billing === 'CUSTOM'
      ? 'This plan is arranged with QRCard directly and cannot be bought online. Contact us.'
      : 'This plan is not on sale', 'PLAN_NOT_PURCHASABLE')
  }
  const relation = rules.teamRelation(team, plan.id, now)
  if (relation === 'indefinite') throw fail(409, `This team already has the ${plan.name} plan with no end date, so there is nothing to buy.`, 'ALREADY_ON_PLAN')
  if (relation === 'other') {
    throw fail(409, 'This team is on another team plan that is still running. A team plan is not swapped online: buy this one when the current plan ends, or contact QRCard to change it now.', 'TEAM_PLAN_RUNNING', { expires_at: iso(team.plan_expires_at) })
  }
  if (relation === 'extend' && Number.isInteger(team.seat_limit)) {
    // A renewal continues the period that is running, for the seats it has. Fewer would take
    // away seats already paid for; more would be given the rest of this period for nothing.
    if (team.seat_limit < used) {
      throw fail(409, `This team has ${used} people and ${team.seat_limit} seats. Add seats first, then renew.`, 'ADD_SEATS_FIRST', { used, seat_limit: team.seat_limit })
    }
    if (body.seats !== team.seat_limit) {
      throw fail(409, `A renewal while the plan is running keeps its ${team.seat_limit} seats. To have more, add seats first; to have fewer, renew after the plan ends.`, 'RENEW_KEEPS_SEATS', { seat_limit: team.seat_limit })
    }
  }
  if (body.seats < rules.minSeats(used)) {
    throw fail(409, `This team has ${used} people (members and pending invitations), so it needs at least ${used} seats.`, 'SEATS_BELOW_MEMBERS', { used })
  }
  const price = rules.teamTermPrice(plan, body, body.seats)
  if (!price) throw fail(400, 'That period is not on sale for this plan. Refresh and choose again.', 'TERM_NOT_ON_SALE')

  const kind = relation === 'extend' ? 'EXTEND' : 'NEW'
  const effect = rules.teamActivation(team, { kind, plan_id: plan.id, seats: body.seats, months: price.months }, now)
  return {
    action: 'BUY',
    kind,
    plan: presentPlan(plan),
    plan_name: plan.name,
    ...price,
    proration_credit: 0,
    days_left: null,
    used,
    seat_limit_now: rules.teamPlanState(team, now) === 'active' ? team.seat_limit : null,
    seat_limit_after: effect.team.seat_limit,
    // As it would be if paid this moment; the period really starts when the payment is confirmed.
    starts_at: iso(effect.starts_at),
    ends_at: iso(effect.ends_at),
  }
}

/** POST /api/teams/:id/plan/quote. `team` is the caller's own (the route found it by owner). */
async function quoteTeamPurchase(team, body, now = new Date()) {
  const quote = await buildQuote(prisma, team, body, now)
  delete quote.plan_name
  return quote
}

/**
 * POST /api/teams/:id/plan/purchases: a PENDING purchase for the team with the amount worked
 * out here. It is then paid like any plan purchase (POST /api/payments/initiate
 * { plan_purchase_id, provider }, or a transfer slip an admin confirms).
 */
async function createTeamPurchase(ownerId, team, body, now = new Date()) {
  await purchases().expireStale(ownerId, now)
  // What cannot be bought at all is said first; it is worked out again under the lock below.
  await buildQuote(prisma, team, body, now)
  const method = body.payment_method
  const config = providerConfig(method)
  if (!config?.available) {
    throw fail(503, `${config?.label || 'This payment method'} is not set up yet. Choose another payment method.`, 'PROVIDER_UNAVAILABLE')
  }

  const created = await prisma.$transaction(async (tx) => {
    await lockTeam(tx, team.id)
    const current = await tx.team.findFirst({ where: { id: team.id, owner_id: ownerId } })
    if (!current) throw fail(404, 'Team workspace not found')
    if (await tx.planPurchase.count({ where: { team_id: team.id, status: 'PENDING' } })) {
      throw fail(409, 'This team already has a purchase waiting for payment. Finish or cancel it before starting another.', 'PURCHASE_PENDING')
    }
    const quote = await buildQuote(tx, current, body, now)
    if (method === 'KHALTI' && quote.amount <= KHALTI_MIN) throw fail(400, 'Khalti only accepts payments above Rs. 10')
    return tx.planPurchase.create({
      data: {
        user_id: ownerId,
        plan_id: quote.plan.id,
        team_id: team.id,
        seats: quote.seats,
        months: quote.months,
        billing_period: quote.billing_period,
        kind: quote.kind,
        unit_price: quote.unit_price,
        list_amount: quote.list_amount,
        proration_credit: quote.proration_credit,
        amount: quote.amount,
        plan_name: quote.plan_name,
        payment_method: method,
      },
      include: WITH_PLAN,
    })
  })
  return presentTeamPurchase(created, team)
}

/** GET /api/teams/:id/plan/purchases: the team's purchases, newest first. */
async function listTeamPurchases(team, now = new Date()) {
  await purchases().expireStale(team.owner_id, now)
  const rows = await prisma.planPurchase.findMany({
    where: { team_id: team.id },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    take: 50,
    include: WITH_PLAN,
  })
  return rows.map((row) => presentTeamPurchase(row, team))
}

/**
 * GET /api/teams/:id/plan: everything the owner's Team Plan card and its checkout need. The
 * plans on sale carry their per-member terms; totals come from the quote route.
 */
async function ownerView(team, now = new Date()) {
  await purchases().expireStale(team.owner_id, now)
  const [plan, used, onSale, pending, history] = await Promise.all([
    loadPlan(prisma, team.plan_id),
    seatsUsed(prisma, team.id),
    prisma.plan.findMany({ where: { is_active: true, kind: 'TEAM' }, select: PLAN_FIELDS }),
    pendingOf(prisma, team.id),
    prisma.planPurchase.findMany({ where: { team_id: team.id }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: 20, include: WITH_PLAN }),
  ])
  const summary = summarise(team, plan, used, now)
  const addSeats = await addSeatsTerms(prisma, team, plan, now)
  return {
    ...summary,
    min_seats: rules.minSeats(used),
    max_seats: rules.MAX_TEAM_SEATS,
    stale_days: purchaseRules.STALE_PENDING_DAYS,
    // What "Renew" continues: the running plan at its own seats. Null when nothing is running or it cannot be bought online.
    renew: summary.state === 'active' && team.plan_expires_at && rules.isTeamPurchasable(plan)
      ? { plan_id: plan.id, seats: Number.isInteger(team.seat_limit) ? team.seat_limit : null }
      : null,
    add_seats: addSeats,
    plans: onSale.filter(rules.isTeamPurchasable).sort(planRules.byLandingOrder).map((item) => {
      const marketing = planRules.resolveMarketing(item.marketing)
      return {
        id: item.id,
        key: item.key,
        name: item.name,
        name_ne: marketing.name_ne,
        description: item.description || '',
        description_ne: marketing.description_ne,
        badge: item.badge || null,
        price_monthly: item.price_monthly,
        // Per member per month, each term: { billing_period, months, unit_price }.
        terms: rules.teamTerms(item),
        // new | extend | indefinite | other (see teamRelation).
        relation: rules.teamRelation(team, item.id, now),
      }
    }),
    methods: listProviders(),
    pending: pending ? presentTeamPurchase(pending, team) : null,
    purchases: history.map((row) => presentTeamPurchase(row, team)),
  }
}

/* ── Activation: called inside plan.purchase.activate.js's transaction ────── */

/**
 * A TEAM purchase has just been flipped to PAID inside `tx`: puts it on the team.
 * Resolves { activated, until, notice }: the purchase with its period, the team's new expiry and
 * the notification for the owner (sent by the caller after the transaction commits).
 */
async function activateTeamPurchase(tx, purchase, { now = new Date() } = {}) {
  await lockTeam(tx, purchase.team_id)
  const team = await tx.team.findUnique({ where: { id: purchase.team_id } })
  if (!team) {
    // The team was deleted while its purchase was being paid: the money is recorded, nothing can be activated.
    console.error(`[plans] Team plan purchase ${purchase.id} was paid but its team no longer exists. It needs a refund.`)
    return { activated: purchase, until: null, notice: null }
  }
  const effect = rules.teamActivation(team, purchase, now)
  const activated = await tx.planPurchase.update({ where: { id: purchase.id }, data: { starts_at: effect.starts_at, ends_at: effect.ends_at } })
  const after = Object.keys(effect.team).length ? await tx.team.update({ where: { id: team.id }, data: effect.team }) : team
  if (effect.lapsed) console.error(`[plans] Seats purchase ${purchase.id} was paid after the plan of team ${team.id} had ended. Check it by hand.`)
  const told = { purchase: activated, team, until: after.plan_expires_at, seatLimit: after.seat_limit }
  return {
    activated,
    until: after.plan_expires_at,
    notice: purchase.kind === 'SEATS' ? notices.teamSeatsAdded({ ...told, lapsed: effect.lapsed }) : notices.teamPlanActivated(told),
  }
}

/* ── The seat check: teams.routes.js calls it before adding a person ──────── */

/**
 * Inside a transaction: takes the team's lock and throws 409 SEAT_LIMIT ({ used, limit, source })
 * when `adding` more people do not fit. Nothing is refused while plan limits are not enforced.
 */
async function assertSeatsFree(tx, teamId, adding = 1, now = new Date()) {
  await lockTeam(tx, teamId)
  const team = await tx.team.findUnique({ where: { id: teamId }, select: { plan_id: true, plan_expires_at: true, seat_limit: true } })
  if (!team) return
  const allowance = rules.seatAllowance(team, { enforced: enforcing(), now })
  if (!allowance.applied) return
  const refusal = rules.seatRefusal(allowance, await seatsUsed(tx, teamId), adding)
  if (!refusal) return
  throw fail(409, refusal.source === 'plan'
    ? `Your team plan covers ${refusal.limit} ${refusal.limit === 1 ? 'seat' : 'seats'} and ${refusal.used} ${refusal.used === 1 ? 'is' : 'are'} in use. Add seats to bring in more people.`
    : `A team without a team plan can have up to ${refusal.limit} people, and this team has ${refusal.used}. Buy a team plan to add more.`,
  'SEAT_LIMIT', refusal)
}

/* ── Admin ────────────────────────────────────────────────────────────────── */

/** The TEAM plans an admin can put a team on, custom (enterprise) ones included. */
async function assignablePlans() {
  const plans = await prisma.plan.findMany({ where: { is_active: true, kind: 'TEAM' }, select: PLAN_FIELDS })
  return plans.sort(planRules.byLandingOrder).map((plan) => ({ id: plan.id, key: plan.key, name: plan.name, billing: plan.billing, badge: plan.badge || null }))
}

/** The team plan summaries of several teams at once, by team id (the admin list). `used` maps team id to seats in use. */
async function summariesFor(teams, used, now = new Date()) {
  const ids = [...new Set(teams.map((team) => team.plan_id).filter(Boolean))]
  const plans = ids.length ? await prisma.plan.findMany({ where: { id: { in: ids } }, select: PLAN_FIELDS }) : []
  const byId = new Map(plans.map((plan) => [plan.id, plan]))
  return new Map(teams.map((team) => [team.id, summarise(team, byId.get(team.plan_id) || null, used.get(team.id) || 0, now)]))
}

/**
 * An admin sets a team's plan by hand, for an enterprise deal or a correction:
 * { plan_id | null, expires_at | null, seat_limit | null, note }. Nothing is charged and no
 * purchase is made. The owner is told, with the admin's note. The acting admin has already
 * been confirmed by the route (admin.reauth.js).
 */
async function adminSetTeamPlan(teamId, { plan_id: planId, expires_at: expiresAt, seat_limit: seatLimit, note }, admin, now = new Date()) {
  const plan = planId ? await loadPlan(prisma, planId) : null
  if (planId && !plan) throw fail(404, 'Plan not found', 'PLAN_NOT_FOUND')
  if (plan && !rules.isTeamAssignable(plan)) throw fail(422, 'Only an active team plan can be put on a team', 'NOT_A_TEAM_PLAN')
  const until = plan && expiresAt ? new Date(expiresAt) : null
  if (until && until.getTime() <= new Date(now).getTime()) throw fail(400, 'The expiry date must be in the future. To end a plan now, choose No Team Plan.', 'EXPIRY_PAST')
  const data = plan
    ? { plan_id: plan.id, plan_expires_at: until, seat_limit: seatLimit ?? null }
    : { plan_id: null, plan_expires_at: null, seat_limit: null }

  const team = await prisma.$transaction(async (tx) => {
    await lockTeam(tx, teamId)
    const found = await tx.team.findUnique({ where: { id: teamId }, select: { id: true } })
    if (!found) throw fail(404, 'Team not found', 'NOT_FOUND')
    return tx.team.update({ where: { id: teamId }, data })
  })
  console.log(`[plans] Team plan of ${team.id} set by admin ${admin?.id || 'unknown'}: ${plan ? plan.key : 'none'}, until ${iso(until) || 'no end date'}, seats ${data.seat_limit ?? 'no cap'}`)
  await notify(team.owner_id, notices.teamPlanSetByAdmin({ team, plan, expiresAt: until, seatLimit: data.seat_limit, note, adminId: admin?.id || null, at: now }))
  return team
}

/* ── Reminders ────────────────────────────────────────────────────────────── */

const MAX_TEAMS = 5000

/** Whole Nepal calendar days from the day of `now` to the day of `expiresAt` (0 = it ends today). */
function daysUntil(expiresAt, now = new Date()) {
  return Math.round((nepalDayStart(nepalDateKey(expiresAt)).getTime() - nepalDayStart(nepalDateKey(now)).getTime()) / DAY_MS)
}

/** What one team's owner is due: the payload for notify(), or null. Pure. */
function teamReminderFor(team, plan, now = new Date()) {
  if (!plan || !team?.plan_expires_at) return null
  const expiresAt = new Date(team.plan_expires_at)
  const canRenew = rules.isTeamPurchasable(plan)
  if (expiresAt.getTime() <= new Date(now).getTime()) {
    return -daysUntil(expiresAt, now) <= purchaseRules.LAPSED_LOOKBACK_DAYS ? notices.teamPlanEnded({ team, plan, expiresAt, canRenew }) : null
  }
  const daysLeft = daysUntil(expiresAt, now)
  return daysLeft <= purchaseRules.REMINDER_DAYS ? notices.teamPlanExpiringSoon({ team, plan, expiresAt, daysLeft, canRenew }) : null
}

/**
 * "Your team's plan ends soon / has ended", to the team's owner: for everyone (the hourly job)
 * or for one owner (their own notification list). Once per team and expiry date. Resolves how many were made.
 */
async function generateTeamPlanReminders({ userId, now = new Date() } = {}) {
  const today = nepalDateKey(now)
  const teams = await prisma.team.findMany({
    where: {
      ...(userId ? { owner_id: userId } : {}),
      owner: { is_active: true },
      plan_id: { not: null },
      plan_expires_at: { gte: nepalDayStart(addDays(today, -purchaseRules.LAPSED_LOOKBACK_DAYS)), lt: nepalDayStart(addDays(today, purchaseRules.REMINDER_DAYS + 1)) },
    },
    select: { id: true, name: true, owner_id: true, plan_id: true, plan_expires_at: true },
    take: MAX_TEAMS,
  })
  if (!teams.length) return 0
  const plans = await prisma.plan.findMany({ where: { id: { in: [...new Set(teams.map((team) => team.plan_id))] } }, select: PLAN_FIELDS })
  const byId = new Map(plans.map((plan) => [plan.id, plan]))
  const due = teams.map((team) => ({ team, payload: teamReminderFor(team, byId.get(team.plan_id), now) })).filter((item) => item.payload)
  if (!due.length) return 0

  const known = await prisma.notification.findMany({
    where: { user_id: { in: due.map((item) => item.team.owner_id) }, dedupe_key: { in: [...new Set(due.map((item) => item.payload.dedupeKey))] } },
    select: { user_id: true, dedupe_key: true },
  })
  const seen = new Set(known.map((row) => `${row.user_id}|${row.dedupe_key}`))
  let made = 0
  for (const { team, payload } of due) {
    if (seen.has(`${team.owner_id}|${payload.dedupeKey}`)) continue
    if (await notify(team.owner_id, payload)) made += 1
  }
  return made
}

module.exports = {
  fail,
  lockTeam,
  seatsUsed,
  summarise,
  teamSummary,
  memberSummary,
  teamPurchaseFields,
  attachTeamNames,
  quoteTeamPurchase,
  createTeamPurchase,
  listTeamPurchases,
  ownerView,
  activateTeamPurchase,
  assertSeatsFree,
  assignablePlans,
  summariesFor,
  adminSetTeamPlan,
  teamReminderFor,
  generateTeamPlanReminders,
}
