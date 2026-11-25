/*
 * Individual plans against the database: reading the plan an account is really on, and the
 * admin's changes (create, edit, default, activate, delete, starter pair, assignment, usage report).
 * The rules themselves are in plan.rules.js.
 */
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const { LIMITS, FEATURES, COUNTER_KEYS, KINDS, BILLINGS, BADGES, MARKETING_MAX, CTA_TARGETS, TIME_ZONE, enforcing } = require('./plan.config')
const { LANDING_PLANS } = require('./plan.landing-seed')
const rules = require('./plan.rules')
const usage = require('./plan.usage')
const { listProviders } = require('../../config/payments')

function fail(status, message, code) {
  const err = new Error(message)
  err.status = status
  err.adminCode = code
  return err
}

const refuse = (status, refusal) => fail(status, refusal.message, refusal.code)
const iso = (d) => (d ? new Date(d).toISOString() : null)

// Only an ACCOUNT plan can be the default; pricing-page entries (PRODUCT, TEAM) never apply to an account.
const findDefaultPlan = () => prisma.plan.findFirst({ where: { is_default: true, kind: 'ACCOUNT' }, orderBy: { created_at: 'asc' } })

/* ── The plan of one account ──────────────────────────────────────────────── */

/**
 * Everything the guards and the plan cards need about one account:
 * { user, plan, source, reason, expires_at, limits, features, exempt }. Null when the account is gone.
 */
async function planContext(userId, now = new Date()) {
  const [user, defaultPlan] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, plan_id: true, plan_expires_at: true, plan_note: true, plan: true },
    }),
    findDefaultPlan(),
  ])
  if (!user) return null
  const effective = rules.effectivePlan(user, defaultPlan, now)
  return {
    user,
    ...effective,
    limits: rules.resolveLimits(effective.plan.limits),
    features: rules.resolveFeatures(effective.plan.features),
    // Admins are never refused anything; their use is still counted.
    exempt: user.role === 'ADMIN',
  }
}

/**
 * The account plans an account can buy today (plan.purchase.rules.js decides), for the upgrade
 * hint of a refusal. Read on each refusal, so a plan put on sale is suggested at once.
 */
async function onSalePlans() {
  const { isPurchasable } = require('./plan.purchase.rules')
  const plans = await prisma.plan.findMany({ where: { is_active: true, kind: 'ACCOUNT' } })
  return plans.filter((plan) => isPurchasable(plan))
}

/** The plan to suggest to this account for one limit or switch, or null (rules.upgradeHint). */
async function upgradeFor(context, key, plans) {
  const onSale = plans || await onSalePlans()
  return rules.upgradeHint(key, { plan_id: context.plan.id, limits: context.limits, features: context.features }, onSale)
}

/** The monthly allowances of a context with this month's use: [{ key, label, unit, limit, used, remaining, over }]. */
async function allowancesFor(context, now = new Date()) {
  const used = await usage.usageFor(context.user.id, rules.periodFor(now))
  return LIMITS.filter((l) => l.kind === 'counter').map((l) => ({
    key: l.key,
    label: l.label,
    unit: l.unit,
    ...rules.allowance(context.limits[l.key], used[l.key], { exempt: context.exempt }),
  }))
}

/** GET /api/plans/me */
async function myPlan(userId, now = new Date()) {
  const context = await planContext(userId, now)
  if (!context) throw fail(404, 'Account not found', 'NOT_FOUND')
  const period = rules.periodFor(now)
  // For each limit or switch a plan on sale would improve: the plan to suggest. Admins need none.
  const onSale = context.exempt ? [] : await onSalePlans()
  const upgrades = {}
  for (const key of [...LIMITS.map((l) => l.key), ...FEATURES.map((f) => f.key)]) {
    const hint = await upgradeFor(context, key, onSale)
    if (hint) upgrades[key] = hint
  }
  return {
    enforced: enforcing(),
    exempt: context.exempt,
    upgrades,
    // Can a plan be paid for at all right now? (No names or settings: one yes or no.)
    payments_ready: listProviders().some((method) => method.available),
    plan: {
      key: context.plan.key,
      name: context.plan.name,
      description: context.plan.description || null,
      source: context.source,
      expires_at: iso(context.expires_at),
    },
    period,
    resets_at: iso(rules.periodResetAt(period)),
    time_zone: TIME_ZONE,
    allowances: await allowancesFor(context, now),
    caps: Object.fromEntries(LIMITS.filter((l) => l.kind === 'cap').map((l) => [l.key, context.limits[l.key]])),
    features: context.features,
  }
}

/* ── Admin: the plans ─────────────────────────────────────────────────────── */

function presentPlan(plan, accounts) {
  return {
    id: plan.id,
    key: plan.key,
    name: plan.name,
    description: plan.description || '',
    price_monthly: plan.price_monthly,
    price_yearly: plan.price_yearly,
    // As stored (what the edit form shows) and as applied (every key, ceilings filled in).
    limits: plan.limits && typeof plan.limits === 'object' ? plan.limits : {},
    features: plan.features && typeof plan.features === 'object' ? plan.features : {},
    resolved_limits: rules.resolveLimits(plan.limits),
    resolved_features: rules.resolveFeatures(plan.features),
    kind: plan.kind,
    billing: plan.billing,
    badge: plan.badge || null,
    show_on_landing: plan.show_on_landing,
    marketing: rules.resolveMarketing(plan.marketing),
    is_default: plan.is_default,
    is_active: plan.is_active,
    sort_order: plan.sort_order,
    ...(accounts === undefined ? {} : { accounts }),
    created_at: plan.created_at,
    updated_at: plan.updated_at,
  }
}

/**
 * Every plan with the number of accounts really on it. An account counts for its assigned plan
 * only while that plan is active and the assignment has not expired; every other account counts
 * for the default plan (or as `fallback_accounts` when there is none).
 */
async function listPlans(now = new Date()) {
  const [plans, total, onPlan, assignedRows] = await Promise.all([
    prisma.plan.findMany({ orderBy: [{ sort_order: 'asc' }, { name: 'asc' }] }),
    prisma.user.count(),
    prisma.user.groupBy({
      by: ['plan_id'],
      where: { plan_id: { not: null }, plan: { is_active: true, kind: 'ACCOUNT' }, OR: [{ plan_expires_at: null }, { plan_expires_at: { gt: now } }] },
      _count: { _all: true },
    }),
    // Assigned at all (expired or not): what blocks a delete.
    prisma.user.groupBy({ by: ['plan_id'], where: { plan_id: { not: null } }, _count: { _all: true } }),
  ])
  const live = new Map(onPlan.map((row) => [row.plan_id, row._count._all]))
  const assigned = new Map(assignedRows.map((row) => [row.plan_id, row._count._all]))
  const liveTotal = [...live.values()].reduce((sum, n) => sum + n, 0)
  const rest = total - liveTotal
  const hasDefault = plans.some((p) => p.is_default && p.kind === 'ACCOUNT')
  return {
    enforced: enforcing(),
    enforce_env: 'ENFORCE_PLAN_LIMITS',
    time_zone: TIME_ZONE,
    period: rules.periodFor(now),
    config: { limits: LIMITS, features: FEATURES, kinds: KINDS, billings: BILLINGS, badges: BADGES, marketing_max: MARKETING_MAX, cta_targets: CTA_TARGETS },
    has_default: hasDefault,
    total_accounts: total,
    // Accounts no plan applies to: everything is allowed for them, as before plans existed.
    fallback_accounts: hasDefault ? 0 : rest,
    plans: plans.map((plan) => ({
      ...presentPlan(plan, (live.get(plan.id) || 0) + (plan.is_default && plan.kind === 'ACCOUNT' ? rest : 0)),
      assigned_accounts: assigned.get(plan.id) || 0,
    })),
  }
}

async function findPlan(id) {
  const plan = await prisma.plan.findUnique({ where: { id } })
  if (!plan) throw fail(404, 'Plan not found', 'NOT_FOUND')
  return plan
}

const keyTaken = (err) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'

/** Limits and switches belong to ACCOUNT plans only: a pricing-page entry stores none. */
const forKind = (plan) => (plan.kind === 'ACCOUNT' ? plan : { ...plan, limits: {}, features: {} })

async function createPlan(data) {
  const plan = forKind({
    key: data.key,
    name: data.name,
    description: data.description ?? null,
    price_monthly: data.price_monthly ?? 0,
    price_yearly: data.price_yearly ?? 0,
    limits: data.limits ?? {},
    features: data.features ?? {},
    kind: data.kind ?? 'ACCOUNT',
    billing: data.billing ?? 'MONTHLY',
    badge: data.badge ?? null,
    show_on_landing: data.show_on_landing ?? false,
    marketing: data.marketing ?? {},
    sort_order: data.sort_order ?? (await nextSortOrder()),
  })
  const problem = rules.planProblem(plan)
  if (problem) throw refuse(400, problem)
  try {
    return presentPlan(await prisma.plan.create({ data: plan }), 0)
  } catch (err) {
    if (keyTaken(err)) throw fail(409, `A plan with the key ${data.key} already exists.`, 'KEY_TAKEN')
    throw err
  }
}

/** A new entry goes last. */
async function nextSortOrder() {
  const last = await prisma.plan.aggregate({ _max: { sort_order: true } })
  return last._max.sort_order === null ? 0 : Math.min(999, last._max.sort_order + 1)
}

async function updatePlan(id, data) {
  const existing = await findPlan(id)
  const merged = forKind({ ...existing, ...data })
  const problem = rules.planProblem(merged)
  if (problem) throw refuse(problem.code === 'NOT_ACCOUNT_PLAN' ? 409 : 400, problem)
  if (existing.kind === 'ACCOUNT' && merged.kind !== 'ACCOUNT') {
    // An account plan with accounts on it cannot quietly stop being one.
    const accounts = await prisma.user.count({ where: { plan_id: id } })
    if (accounts > 0) {
      throw fail(409, `${accounts} ${accounts === 1 ? 'account is' : 'accounts are'} assigned to this plan, so it must stay an account plan. Move them to another plan first.`, 'PLAN_IN_USE')
    }
  }
  const write = { ...data }
  if (merged.kind !== 'ACCOUNT') { write.limits = {}; write.features = {} }
  const plan = await prisma.plan.update({ where: { id }, data: write })
  return presentPlan(plan)
}

/**
 * Sets the order of every entry at once: `ids` is all of them, in the order wanted.
 * Refused when the list is not exactly the plans that exist (someone added or deleted one meanwhile).
 */
async function reorderPlans(ids) {
  const existing = await prisma.plan.findMany({ select: { id: true } })
  const known = new Set(existing.map((p) => p.id))
  if (new Set(ids).size !== ids.length || ids.length !== known.size || ids.some((id) => !known.has(id))) {
    throw fail(409, 'The list of plans has changed since this page loaded. Refresh and try again.', 'PLANS_CHANGED')
  }
  await prisma.$transaction(ids.map((id, index) => prisma.plan.update({ where: { id }, data: { sort_order: index } })))
  return listPlans()
}

/** Makes one plan the default and no other, in one serializable transaction. */
async function setDefaultPlan(id) {
  const plan = await findPlan(id)
  const refusal = rules.defaultRefusal(plan)
  if (refusal) throw refuse(409, refusal)
  for (let attempt = 0; ; attempt += 1) {
    try {
      await prisma.$transaction(
        [
          prisma.plan.updateMany({ where: { is_default: true, id: { not: id } }, data: { is_default: false } }),
          prisma.plan.update({ where: { id }, data: { is_default: true } }),
        ],
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      )
      break
    } catch (err) {
      // Two admins choosing a default at the same moment: one is retried after the other.
      const conflict = err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034'
      if (!conflict || attempt >= 3) throw err
    }
  }
  return presentPlan(await findPlan(id))
}

async function setPlanActive(id, isActive) {
  const plan = await findPlan(id)
  if (!isActive) {
    const refusal = rules.deactivateRefusal(plan)
    if (refusal) throw refuse(409, refusal)
  }
  // The condition repeats the rule inside the write, so a plan made default a moment ago is not deactivated.
  const changed = await prisma.plan.updateMany({ where: isActive ? { id } : { id, is_default: false }, data: { is_active: isActive } })
  if (!changed.count) throw refuse(409, rules.deactivateRefusal({ is_default: true }))
  return presentPlan(await findPlan(id))
}

async function deletePlan(id) {
  await prisma.$transaction(async (tx) => {
    const plan = await tx.plan.findUnique({ where: { id } })
    if (!plan) throw fail(404, 'Plan not found', 'NOT_FOUND')
    const accounts = await tx.user.count({ where: { plan_id: id } })
    const refusal = rules.deleteRefusal(plan, accounts)
    if (refusal) throw refuse(409, refusal)
    // A team on this plan (Team.plan_id is not a foreign key) would be left pointing at nothing.
    const teams = await tx.team.count({ where: { plan_id: id } })
    if (teams) throw fail(409, `${teams} ${teams === 1 ? 'team is' : 'teams are'} on this plan. Change their plan with Set Team Plan on the Teams page first.`, 'PLAN_IN_USE')
    await tx.plan.delete({ where: { id } })
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  return { deleted: true }
}

/**
 * "Create the Landing Page Plans": the six entries of plan.landing-seed.js. Only when there are no plans at all.
 */
async function createLandingPlans() {
  const exist = () => fail(409, 'Plans already exist. The landing page plans are only created when there are none.', 'PLANS_EXIST')
  try {
    await prisma.$transaction(async (tx) => {
      if (await tx.plan.count()) throw exist()
      await tx.plan.createMany({ data: LANDING_PLANS })
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
  } catch (err) {
    if (keyTaken(err) || (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034')) throw exist()
    throw err
  }
  return listPlans()
}

/* ── Public: the landing page's pricing section ───────────────────────────── */

/** Active entries marked for the landing page, in order, with public fields only (rules.publicPlan). */
async function publicPlans() {
  const plans = await prisma.plan.findMany({ where: { is_active: true, show_on_landing: true } })
  return plans.sort(rules.byLandingOrder).map(rules.publicPlan)
}

/** The rows of the public plan comparison: the keys and English labels of plan.config.js. */
const publicPlanConfig = () => rules.publicConfig()

/* ── Admin: assignment ────────────────────────────────────────────────────── */

/** One account's plan for the admin's user sheet. */
async function userPlan(userId, now = new Date()) {
  const context = await planContext(userId, now)
  if (!context) throw fail(404, 'User not found', 'NOT_FOUND')
  const period = rules.periodFor(now)
  return {
    enforced: enforcing(),
    exempt: context.exempt,
    effective: {
      id: context.plan.id,
      key: context.plan.key,
      name: context.plan.name,
      // assigned | default | fallback, and for the last two why: none | expired | inactive
      source: context.source,
      reason: context.reason,
    },
    assigned: context.user.plan
      ? { id: context.user.plan.id, key: context.user.plan.key, name: context.user.plan.name, is_active: context.user.plan.is_active }
      : null,
    expires_at: iso(context.user.plan_expires_at),
    note: context.user.plan_note || '',
    period,
    resets_at: iso(rules.periodResetAt(period)),
    allowances: await allowancesFor(context, now),
    // The account's newest plan purchase (null when it never bought one): plan.purchase.service.js.
    last_purchase: await require('./plan.purchase.service').lastPurchaseOf(userId),
  }
}

async function assignData({ plan_id: planId, expires_at: expiresAt, note }, now) {
  const plan = planId ? await prisma.plan.findUnique({ where: { id: planId } }) : null
  if (planId && !plan) throw fail(404, 'Plan not found', 'PLAN_NOT_FOUND')
  const refusal = rules.assignRefusal(plan, plan ? expiresAt : null, now)
  if (refusal) throw refuse(refusal.code === 'EXPIRY_PAST' ? 400 : 409, refusal)
  // No plan means the default plan: an expiry has nothing to end.
  return { plan_id: plan ? plan.id : null, plan_expires_at: plan && expiresAt ? new Date(expiresAt) : null, plan_note: note || null }
}

async function assignPlan(userId, body, now = new Date()) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw fail(404, 'User not found', 'NOT_FOUND')
  await prisma.user.update({ where: { id: userId }, data: await assignData(body, now) })
  return userPlan(userId, now)
}

async function assignPlanBulk({ user_ids: userIds, ...body }, now = new Date()) {
  const ids = [...new Set(userIds)]
  const data = await assignData(body, now)
  const found = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } })
  if (found.length !== ids.length) {
    const missing = ids.length - found.length
    throw fail(404, `${missing} of the ${ids.length} accounts ${missing === 1 ? 'was' : 'were'} not found. Nothing was changed.`, 'USERS_NOT_FOUND')
  }
  const changed = await prisma.user.updateMany({ where: { id: { in: ids } }, data })
  return { updated: changed.count, plan_id: data.plan_id, expires_at: iso(data.plan_expires_at) }
}

/* ── Admin: who is using the AI budget ────────────────────────────────────── */

async function usageReport(period = rules.periodFor()) {
  const [totals, userTotals] = await Promise.all([
    prisma.usageCounter.groupBy({ by: ['feature'], where: { period, feature: { in: COUNTER_KEYS } }, _sum: { count: true }, _count: { _all: true } }),
    prisma.usageCounter.groupBy({
      by: ['user_id'],
      where: { period, feature: { in: COUNTER_KEYS }, count: { gt: 0 } },
      _sum: { count: true },
      orderBy: [{ _sum: { count: 'desc' } }, { user_id: 'asc' }],
      take: 20,
    }),
  ])
  const ids = userTotals.map((row) => row.user_id)
  const [users, rows, defaultPlan] = ids.length
    ? await Promise.all([
      prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, username: true, email: true, role: true, plan_expires_at: true, plan: true, profile: { select: { full_name: true } } },
      }),
      prisma.usageCounter.findMany({ where: { period, user_id: { in: ids }, feature: { in: COUNTER_KEYS } }, select: { user_id: true, feature: true, count: true } }),
      findDefaultPlan(),
    ])
    : [[], [], null]
  const userById = new Map(users.map((u) => [u.id, u]))
  const byFeature = new Map(totals.map((row) => [row.feature, row]))

  return {
    period,
    current_period: rules.periodFor(),
    features: LIMITS.filter((l) => l.kind === 'counter').map((l) => ({
      key: l.key,
      label: l.label,
      unit: l.unit,
      total: byFeature.get(l.key)?._sum.count || 0,
    })),
    total: totals.reduce((sum, row) => sum + (row._sum.count || 0), 0),
    top_users: userTotals.map((row) => {
      const user = userById.get(row.user_id)
      const used = Object.fromEntries(COUNTER_KEYS.map((key) => [key, 0]))
      for (const r of rows) if (r.user_id === row.user_id) used[r.feature] = r.count
      // The plan they are on today; the report does not know what they were on in a past month.
      const effective = user ? rules.effectivePlan(user, defaultPlan) : null
      return {
        id: row.user_id,
        username: user?.username || '',
        email: user?.email || '',
        full_name: user?.profile?.full_name || '',
        role: user?.role || 'USER',
        plan_name: effective ? effective.plan.name : '',
        total: row._sum.count || 0,
        used,
      }
    }),
  }
}

module.exports = {
  fail,
  planContext,
  onSalePlans,
  upgradeFor,
  publicPlanConfig,
  allowancesFor,
  myPlan,
  listPlans,
  createPlan,
  updatePlan,
  setDefaultPlan,
  setPlanActive,
  deletePlan,
  createLandingPlans,
  reorderPlans,
  publicPlans,
  userPlan,
  assignPlan,
  assignPlanBulk,
  usageReport,
}
