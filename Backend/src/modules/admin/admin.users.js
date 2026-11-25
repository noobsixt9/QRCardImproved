/*
 * Admin: accounts. The filtered list, its Audience counts and its CSV export; creating an
 * account, the full detail of one, and the two changes that can take access away (active
 * state and role). Mounted at /api/admin/users by admin.routes.js, which already requires a
 * signed-in admin.
 *
 *   GET /             one page of accounts matching the filters, with the total
 *   GET /facets       counts over the matching accounts (gender, age band, profile type,
 *                     top professions and companies), plus totals over every account
 *   GET /export.csv   every matching account as a CSV file (personal data; logged)
 *
 * The filters, the SQL they become and the export's columns are in admin.users.filters.js.
 *
 * A role or status change takes effect on the user's very next request: middleware/auth.js
 * reads `role` and `is_active` from the database every time, never from the token.
 */
const express = require('express')
const bcrypt = require('bcrypt')
const { z } = require('zod')
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const { registerSchema } = require('../auth/auth.schema')
const identityStore = require('../../utils/identityStore')
const orderService = require('../orders/order.service')
// Visits and unique visitors are counted exactly as the Analytics page counts them.
const { COUNT_COLUMNS, groupCounts } = require('../analytics/analytics.queries')
const { guardAdminChange } = require('./admin.rules')
const { confirmActingAdmin, reauthLimiter } = require('./admin.reauth')
const { recordAdminAction } = require('./admin.audit')
const { validated, handle, fail } = require('./admin.http')
const verificationRules = require('../verification/verification.rules')
const { publicCareer } = require('../profile/profile.career')
const { nepalToday, dayKey, ageOn } = require('../profile/profile.private')
const { paginationMeta } = require('../../utils/pagination')
const { nepalTime } = require('./admin.orders.rules')
const filters = require('./admin.users.filters')

const router = express.Router()

/* ── List, Audience and export ───────────────────────────────────────────── */

const LIST_SELECT = {
  id: true, email: true, phone: true, username: true, role: true, is_active: true, is_verified: true, created_at: true,
  plan_id: true, plan_expires_at: true,
  plan: { select: { id: true, key: true, name: true } },
  profile: {
    select: {
      completeness_score: true, full_name: true, job_title: true, company: true, address: true, phone: true,
      public_email: true, profile_type: true, is_public: true, student: true, verification: true, career: true,
      date_of_birth: true, gender: true,
    },
  },
  team_members: {
    where: { status: { in: filters.JOINED_STATUSES } },
    orderBy: { created_at: 'asc' },
    take: 1,
    select: { team: { select: { id: true, name: true } } },
  },
  _count: { select: { orders: true, contacts: true, links: true } },
}

/** The plan every account without one of its own is on, or null when no plan is marked as the default. */
const findDefaultPlan = () => prisma.plan.findFirst({ where: { is_default: true }, select: { id: true, key: true, name: true } })

/**
 * One account as the list and the export show it: plain values. `context` carries the Nepal
 * day ages are counted on, the instant plans are judged at and the default plan.
 */
function presentUser(user, { today, now, defaultPlan = null, scans = 0, credit = 0 }) {
  const p = user.profile
  const ownPlan = user.plan && (!user.plan_expires_at || new Date(user.plan_expires_at) > now) ? user.plan : null
  const plan = ownPlan || defaultPlan
  const team = user.team_members?.[0]?.team || null
  return {
    id: user.id,
    email: user.email,
    // The number the account signs in with (null for none); `phone` below is the one on the card.
    account_phone: user.phone || null,
    username: user.username,
    role: user.role,
    is_active: user.is_active,
    is_verified: user.is_verified,
    profile_completion: p?.completeness_score ?? 0,
    full_name: p?.full_name || '',
    job_title: p?.job_title || '',
    company: p?.company || '',
    address: p?.address || '',
    phone: p?.phone || '',
    public_email: p?.public_email || '',
    profile_type: p?.profile_type || 'PERSONAL',
    is_public: p ? p.is_public !== false : true,
    verified_work: p ? verificationRules.badgeIsActive(p, 'WORK') : false,
    verified_student: p ? verificationRules.badgeIsActive(p, 'STUDENT') : false,
    open_to_work: Boolean(p && publicCareer(p)),
    // Private details the owner chose to give. Admin eyes only.
    gender: p?.gender || null,
    date_of_birth: dayKey(p?.date_of_birth),
    age: ageOn(p?.date_of_birth, today),
    // The plan in force: the account's own while it lasts, otherwise the default plan.
    plan_id: plan?.id || null,
    plan_name: plan?.name || 'Default',
    plan_is_own: Boolean(ownPlan),
    team_id: team?.id || null,
    team_name: team?.name || '',
    order_count: user._count.orders,
    contact_count: user._count.contacts,
    link_count: user._count.links,
    scan_count: scans,
    credit_balance: credit,
    created_at: user.created_at,
  }
}

/** The accounts with these ids, in that order. */
async function loadUsers(ids) {
  if (ids.length === 0) return []
  const rows = await prisma.user.findMany({ where: { id: { in: ids } }, select: LIST_SELECT })
  const byId = new Map(rows.map((row) => [row.id, row]))
  return ids.map((id) => byId.get(id)).filter(Boolean)
}

/** One page of the accounts matching the validated `query`. Resolves { users, meta }. */
async function listUsers(query, now = new Date()) {
  const { page, limit, sort } = query
  const context = { today: nepalToday(now), now }
  const where = filters.usersWhere(query, context)

  const [countRows, idRows, defaultPlan] = await Promise.all([
    prisma.$queryRaw`SELECT count(*)::int AS total ${filters.FROM} WHERE ${where}`,
    prisma.$queryRaw`SELECT u.id ${filters.FROM} WHERE ${where} ORDER BY ${filters.orderSql(sort)} LIMIT ${limit} OFFSET ${(page - 1) * limit}`,
    findDefaultPlan(),
  ])
  const ids = idRows.map((row) => row.id)
  const [users, scanRows, creditRows] = ids.length
    ? await Promise.all([
      loadUsers(ids),
      prisma.scanEvent.groupBy({ by: ['user_id'], where: { user_id: { in: ids }, event_type: 'SCAN' }, _count: { _all: true } }),
      prisma.credit.groupBy({ by: ['user_id'], where: { user_id: { in: ids } }, _sum: { amount: true } }),
    ])
    : [[], [], []]
  const scans = new Map(scanRows.map((row) => [row.user_id, row._count._all]))
  const credit = new Map(creditRows.map((row) => [row.user_id, row._sum.amount || 0]))

  return {
    users: users.map((user) => presentUser(user, { ...context, defaultPlan, scans: scans.get(user.id) || 0, credit: credit.get(user.id) || 0 })),
    meta: paginationMeta(countRows[0]?.total || 0, page, limit),
  }
}

/**
 * The Audience of the accounts matching the validated `query` (all of them when no filter is
 * set), the plans a filter can name, and a few totals over EVERY account for the page's tiles.
 */
async function getFacets(query, now = new Date()) {
  const today = nepalToday(now)
  const where = filters.usersWhere(query, { today, now })
  const [audienceRows, professions, companies, plans, totalRows, orders] = await Promise.all([
    prisma.$queryRaw(filters.audienceSql(where, today)),
    prisma.$queryRaw(filters.topValuesSql('job_title', where)),
    prisma.$queryRaw(filters.topValuesSql('company', where)),
    prisma.plan.findMany({ orderBy: [{ sort_order: 'asc' }, { name: 'asc' }], select: { id: true, key: true, name: true, is_default: true, is_active: true } }),
    prisma.$queryRaw`
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE u.is_active)::int AS active,
        count(*) FILTER (WHERE ${filters.anyBadgeSql()})::int AS badged,
        COALESCE(round(avg(COALESCE(p.completeness_score, 0))), 0)::int AS average_completion
      ${filters.FROM}`,
    prisma.printingOrder.count(),
  ])
  const totals = totalRows[0] || {}
  return {
    ...filters.shapeAudience(audienceRows[0]),
    professions: professions.map((row) => ({ value: row.value, count: row.count })),
    companies: companies.map((row) => ({ value: row.value, count: row.count })),
    plans,
    as_of: today,
    totals: {
      users: totals.total || 0,
      active: totals.active || 0,
      deactivated: (totals.total || 0) - (totals.active || 0),
      badged: totals.badged || 0,
      average_completion: totals.average_completion || 0,
      orders,
    },
  }
}

const EXPORT_BATCH = 500

/**
 * Every account matching the validated filters as CSV text, newest first, up to
 * EXPORT_MAX_ROWS. Resolves { csv, rows, total, truncated }.
 */
async function exportUsers(query, now = new Date()) {
  const context = { today: nepalToday(now), now }
  const where = filters.usersWhere(query, context)
  const [countRows, idRows, defaultPlan] = await Promise.all([
    prisma.$queryRaw`SELECT count(*)::int AS total ${filters.FROM} WHERE ${where}`,
    prisma.$queryRaw`SELECT u.id ${filters.FROM} WHERE ${where} ORDER BY ${filters.orderSql('newest')} LIMIT ${filters.EXPORT_MAX_ROWS}`,
    findDefaultPlan(),
  ])
  const ids = idRows.map((row) => row.id)
  const users = []
  for (let start = 0; start < ids.length; start += EXPORT_BATCH) {
    const batch = await loadUsers(ids.slice(start, start + EXPORT_BATCH))
    for (const user of batch) users.push(presentUser(user, { ...context, defaultPlan }))
  }
  const total = countRows[0]?.total || 0
  return { csv: filters.exportCsvText(users), rows: users.length, total, truncated: total > users.length }
}

/* ── Create ──────────────────────────────────────────────────────────────── */

// The same username, email and password rules as public sign-up (auth.schema.js, which takes
// them from utils/identity.js), plus the role. An admin cannot create a reserved or look-alike
// name either, and both values are stored in lower case.
const createUserSchema = registerSchema
  .pick({ email: true, username: true, password: true })
  .extend({
    password: registerSchema.shape.password.max(128, 'Password must be at most 128 characters'),
    role: z.enum(['USER', 'ADMIN'], { errorMap: () => ({ message: 'Role must be USER or ADMIN' }) }).default('USER'),
  })
  .strict()

/**
 * Creates an account that can sign in at once (already verified). Email and username must
 * be free, and the username must not be a card address a team has given one of its members,
 * exactly as at sign-up.
 */
async function createUser({ email, username, password, role }) {
  const password_hash = await bcrypt.hash(password, 12)
  try {
    // The email column has no unique rule in the database: checked and written together,
    // under a lock on the mailbox and on the name (utils/identityStore.js).
    return await prisma.$transaction(async (tx) => {
      await identityStore.lockEmail(tx, email)
      await identityStore.lockUsername(tx, username)
      // By mailbox: another letter case, or another Gmail spelling, is the same account.
      if (await identityStore.findUserByEmail(email, tx)) throw fail(409, 'An account with this email address already exists.', 'EMAIL_TAKEN')

      const name = await identityStore.usernameAvailability(username, tx)
      if (!name.available && name.reason === 'taken') {
        if (await identityStore.usernameExists(username, tx)) throw fail(409, 'This username is already taken.', 'USERNAME_TAKEN')
        throw fail(409, 'This username is reserved: it is the card address of a team member. Choose another.', 'USERNAME_RESERVED')
      }
      if (!name.available) throw fail(400, name.message, 'USERNAME_INVALID')

      return tx.user.create({
        data: { email, email_key: require('../../utils/identity').emailIdentityKey(email), username: name.username, password_hash, role, is_active: true, is_verified: true, profile: { create: {} } },
        select: { id: true, email: true, username: true, role: true, is_active: true, created_at: true },
      })
    })
  } catch (err) {
    // Two requests for the same username at once: the database's unique rule decides.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw fail(409, 'This username is already taken.', 'USERNAME_TAKEN')
    }
    throw err
  }
}

/* ── Detail ──────────────────────────────────────────────────────────────── */

const RECENT_ORDERS = 5
const ACTIVITY_RANGE_DAYS = 30

/** All-time visits and unique visitors of one account, with the Analytics page's own definitions. */
async function allTimeCounts(userId) {
  const rows = await prisma.$queryRaw`SELECT ${COUNT_COLUMNS} FROM "ScanEvent" WHERE user_id = ${userId}::uuid`
  const row = rows[0] || {}
  return { visits: row.scans || 0, unique_visitors: row.uniq || 0, link_clicks: row.clicks || 0, contact_saves: row.saves || 0 }
}

async function getUserDetail(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      // Without the design JSON: its preview images made this response tens of kilobytes.
      orders: { orderBy: { created_at: 'desc' }, take: RECENT_ORDERS, omit: { design_config: true, profile_snapshot: true, team_members: true } },
      team_members: { include: { team: { select: { id: true, name: true, plan: true, owner_id: true } } }, orderBy: { created_at: 'asc' } },
      _count: { select: { orders: true, contacts: true, links: true, cards: true } },
    },
  })
  if (!user) throw fail(404, 'User not found', 'NOT_FOUND')

  const [allTime, recent, activeLinks] = await Promise.all([
    allTimeCounts(userId),
    groupCounts([userId], ACTIVITY_RANGE_DAYS),
    prisma.profileLink.count({ where: { user_id: userId, active: true } }),
  ])
  const inRange = recent.byUser.get(userId) || {}

  // Never in an answer: the hashes, the Google id, and everything two-step sign-in stores.
  // eslint-disable-next-line no-unused-vars
  const { firebase_uid, password_hash, reset_token, reset_expires, totp_secret_enc, totp_recovery_hashes, totp_last_step, totp_enabled_at, email_key, token_version, orders, team_members, _count, profile, ...account } = user
  let safeProfile = null
  if (profile) {
    const { draft, draft_updated_at, ...published } = profile
    const draftKeys = draft && typeof draft === 'object' && !Array.isArray(draft) ? Object.keys(draft) : []
    safeProfile = {
      ...published,
      // Edits the owner saved but has not published. Their content stays private; only that they exist is shown.
      has_unpublished_draft: draftKeys.length > 0,
      draft_updated_at: draftKeys.length > 0 ? draft_updated_at : null,
    }
  }

  return {
    ...account,
    // How this account signs in. Never the hash or the Google id themselves.
    sign_in: { password: Boolean(password_hash), google: Boolean(firebase_uid), two_step: Boolean(totp_enabled_at && totp_secret_enc), two_step_since: totp_enabled_at && totp_secret_enc ? totp_enabled_at : null },
    profile: safeProfile,
    activity: {
      range_days: ACTIVITY_RANGE_DAYS,
      visits: allTime.visits,
      unique_visitors: allTime.unique_visitors,
      visits_in_range: inRange.scans || 0,
      unique_visitors_in_range: inRange.unique || 0,
      last_activity: inRange.last_activity || null,
      contacts: _count.contacts,
      links: _count.links,
      active_links: activeLinks,
      cards: _count.cards,
    },
    teams: team_members.map((member) => ({
      member_id: member.id,
      team_id: member.team_id,
      team_name: member.team?.name || '',
      plan: member.team?.plan || null,
      role: member.role,
      status: member.status,
      is_owner: member.team?.owner_id === userId,
      joined_at: member.joined_at,
    })),
    order_count: _count.orders,
    // The newest few, without each order's editable design, which can be megabytes.
    orders: orders.map((order) => orderService.presentOrder(order)),
  }
}

/* ── Role and active state ───────────────────────────────────────────────── */

const ACCOUNT_SELECT = { id: true, email: true, phone: true, username: true, role: true, is_active: true, created_at: true }

/**
 * Applies `{ role }` or `{ is_active }` to an account, inside the transaction `tx`. It
 * first locks every admin row (and the target), so two admins acting at the same moment
 * can never leave the site without an active admin: the second one waits, then counts again.
 */
async function applyAccountChange(tx, userId, change, actingAdminId, req = null) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE role = 'ADMIN' OR id = ${userId}::uuid ORDER BY id FOR UPDATE`
  const target = await tx.user.findUnique({ where: { id: userId }, select: ACCOUNT_SELECT })
  if (!target) throw fail(404, 'User not found', 'NOT_FOUND')
  const activeAdminCount = await tx.user.count({ where: { role: 'ADMIN', is_active: true } })

  const verdict = guardAdminChange({ target, change, actingAdminId, activeAdminCount })
  if (!verdict.ok) throw fail(verdict.status, verdict.message, verdict.code)

  const data = {}
  if (change.role !== undefined && change.role !== target.role) data.role = change.role
  if (change.is_active !== undefined && change.is_active !== target.is_active) data.is_active = change.is_active
  if (Object.keys(data).length === 0) return { user: target, changed: false }
  // In the same statement as the change: every session of the account ends. A deactivated
  // account's tokens stay dead after it is switched back on, and a promoted or demoted
  // account signs in again under its new role.
  data.token_version = { increment: 1 }
  const user = await tx.user.update({ where: { id: userId }, data, select: ACCOUNT_SELECT })
  // The audit line commits with the change itself (admin.audit.js).
  if (req) {
    const roleChange = data.role !== undefined
    await recordAdminAction(req, {
      action: roleChange ? 'USER_ROLE_CHANGED' : 'USER_STATUS_CHANGED',
      targetType: 'USER',
      targetId: userId,
      summary: roleChange
        ? `Role of ${target.username} changed: ${target.role} → ${user.role}`
        : `Account ${target.username} ${user.is_active ? 'reactivated' : 'deactivated'}`,
      detail: {
        username: target.username,
        email: target.email,
        before: roleChange ? { role: target.role } : { is_active: target.is_active },
        after: roleChange ? { role: user.role } : { is_active: user.is_active },
        sessions_ended: true,
      },
    }, tx)
  }
  return { user, changed: true }
}

const changeAccount = (userId, change, actingAdminId, req = null) =>
  prisma.$transaction((tx) => applyAccountChange(tx, userId, change, actingAdminId, req))

const statusSchema = z.object({ is_active: z.boolean({ required_error: 'is_active is required', invalid_type_error: 'is_active must be true or false' }) }).strict()
// Besides the new role: the acting admin's own password (or, for an admin who only signs in
// with Google, their own username), checked by admin.reauth.js before anything changes.
const roleSchema = z.object({
  role: z.enum(['USER', 'ADMIN'], { errorMap: () => ({ message: 'Role must be USER or ADMIN' }) }),
  password: z.string().max(200).optional(),
  username: z.string().max(60).optional(),
}).strict()

/* ── Routes ──────────────────────────────────────────────────────────────── */

// The three fixed paths come before "/:id", so "facets" and "export.csv" are never read as an id.
router.get('/', validated(filters.listQuerySchema, 'query'), handle(async (req, res) => {
  const { users, meta } = await listUsers(req.query)
  res.status(200).json({ success: true, data: users, meta })
}))

router.get('/facets', validated(filters.filterSchema, 'query'), handle(async (req, res) => {
  res.status(200).json({ success: true, data: await getFacets(req.query) })
}))

router.get('/export.csv', validated(filters.filterSchema, 'query'), handle(async (req, res) => {
  const { csv, rows, total, truncated } = await exportUsers(req.query)
  // The file holds personal details. There is no audit table yet, so every export leaves this line in the server log.
  console.log(filters.exportAuditLine({ adminId: req.user.id, filters: req.query, rows, total, truncated }))
  // And one in the audit log: the filter and the count, never the rows.
  req.audit?.set({ summary: `Users exported to CSV: ${rows} of ${total} rows`, detail: { filter: req.query, rows, total, truncated } })
  const body = Buffer.from(csv, 'utf-8')
  const stamp = nepalTime(new Date()).slice(0, 10)
  res.status(200).set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Length': body.length,
    'Content-Disposition': `attachment; filename="qrcard-users-${stamp}.csv"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Export-Rows': String(rows),
    'X-Export-Total': String(total),
    'X-Export-Truncated': truncated ? '1' : '0',
    'Access-Control-Expose-Headers': 'X-Export-Rows, X-Export-Total, X-Export-Truncated, Content-Disposition',
  })
  res.end(body)
}))

router.post('/', validated(createUserSchema), handle(async (req, res) => {
  const user = await createUser(req.body)
  req.audit?.set({ targetId: user.id, summary: `User created: ${user.username} (${user.role})`, detail: { after: { username: user.username, email: user.email, role: user.role } } })
  res.status(201).json({ success: true, message: 'User created successfully', data: user })
}))

router.get('/:id', handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  res.json({ success: true, data: await getUserDetail(userId) })
}))

router.patch('/:id/status', validated(statusSchema), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  const { user, changed } = await changeAccount(userId, { is_active: req.body.is_active }, req.user.id, req)
  // Nothing changed, so nothing is logged.
  if (!changed) req.auditRecorded = true
  res.json({
    success: true,
    message: changed ? `Account ${user.is_active ? 'reactivated' : 'deactivated'}` : `The account is already ${user.is_active ? 'active' : 'deactivated'}`,
    data: user,
  })
}))

router.patch('/:id/role', reauthLimiter, validated(roleSchema), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  await confirmActingAdmin(req.user.id, { password: req.body.password, username: req.body.username, code: req.get('x-two-step-code') })
  const { user, changed } = await changeAccount(userId, { role: req.body.role }, req.user.id, req)
  if (!changed) req.auditRecorded = true
  res.json({
    success: true,
    message: changed ? `Role changed to ${user.role === 'ADMIN' ? 'Admin' : 'User'}` : `The account is already ${user.role === 'ADMIN' ? 'an admin' : 'a user'}`,
    data: user,
  })
}))

// "Reset Two-Step Sign-In": for an owner who lost their device AND their recovery codes and
// has proved to QRCard who they are. The acting admin confirms with their own password (and
// code); the account's two-step sign-in is turned off, every session of it ends, and the
// owner is told by email (modules/account/twostep.service.js adminReset).
const twoStepResetSchema = z.object({ password: z.string().max(200).optional(), username: z.string().max(60).optional() }).strict()
router.post('/:id/two-step/reset', reauthLimiter, validated(twoStepResetSchema), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  await confirmActingAdmin(req.user.id, { password: req.body.password, username: req.body.username, code: req.get('x-two-step-code') })
  const result = await require('../account/twostep.service').adminReset(userId).catch((err) => { throw err.code === 'NOT_FOUND' ? fail(404, 'User not found', 'NOT_FOUND') : err })
  if (result.changed) {
    await require('./admin.audit').recordAdminAction(req, {
      action: 'USER_TWO_STEP_RESET',
      targetType: 'USER',
      targetId: userId,
      summary: `Reset two-step sign-in for ${result.user.username}`,
      detail: { username: result.user.username, email: result.user.email, sessions_ended: true, owner_notified: Boolean(result.user.email) },
    })
  } else {
    req.auditRecorded = true // nothing changed, so nothing is logged
  }
  res.json({
    success: true,
    message: result.changed ? 'Two-step sign-in was turned off for this account. Every device was signed out and the owner was told.' : 'Two-step sign-in is not on for this account.',
    data: { changed: result.changed, two_step_enabled: false },
  })
}))

router.use('/:id/credit', require('./admin.credit'))
router.use('/:id/verification', require('./admin.verification'))

module.exports = router
module.exports.listUsers = listUsers
module.exports.getFacets = getFacets
module.exports.exportUsers = exportUsers
module.exports.presentUser = presentUser
module.exports.createUserSchema = createUserSchema
module.exports.createUser = createUser
module.exports.getUserDetail = getUserDetail
module.exports.changeAccount = changeAccount
module.exports.applyAccountChange = applyAccountChange
