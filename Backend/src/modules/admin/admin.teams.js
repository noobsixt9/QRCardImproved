/*
 * Admin: team workspaces. A searchable list, one team with its members and bulk orders,
 * and one action: changing the plan for a company that paid offline. Mounted at
 * /api/admin/teams by admin.routes.js, which already requires a signed-in admin.
 *
 * Two different things are called a plan here:
 *   - `plan` (STARTER | GROWTH | ENTERPRISE) is the OLD label, kept for display. PATCH /:id/plan
 *     changes it; it limits nothing.
 *   - `team_plan` is the team's real plan: a TEAM entry of the Plans table with an expiry and a
 *     seat limit (plans/plan.team.service.js). A team owner buys it; PUT /:id/team-plan sets it
 *     by hand for an enterprise deal or a correction, and asks for the acting admin's password.
 */
const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const orderService = require('../orders/order.service')
const { notify } = require('../notifications/notification.service')
const { teamPlanChanged } = require('./admin.notices')
const { validated, handle, fail } = require('./admin.http')
const { confirmActingAdmin, reauthLimiter } = require('./admin.reauth')
const teamPlans = require('../plans/plan.team.service')
const { adminTeamPlanSchema, SEAT_STATUSES } = require('../plans/plan.team.rules')

const router = express.Router()

const PLANS = ['STARTER', 'GROWTH', 'ENTERPRISE']
// Every status the teams module gives a member (teams/team.public.js).
const MEMBER_STATUSES = ['ACTIVE', 'INVITED', 'DEACTIVATED', 'DECLINED', 'LEFT']

const OWNER_SELECT = { id: true, username: true, email: true, phone: true, is_active: true, profile: { select: { full_name: true } } }

const presentOwner = (owner) => (owner
  ? { id: owner.id, username: owner.username, email: owner.email, phone: owner.phone || null, is_active: owner.is_active, full_name: owner.profile?.full_name || '' }
  : null)

/** { active, invited, deactivated, declined, left, other, total } from rows of { status, count }. */
function seatCounts(rows) {
  const seats = Object.fromEntries(MEMBER_STATUSES.map((status) => [status.toLowerCase(), 0]))
  seats.other = 0
  seats.total = 0
  for (const { status, count } of rows) {
    const key = MEMBER_STATUSES.includes(status) ? status.toLowerCase() : 'other'
    seats[key] += count
    seats.total += count
  }
  return seats
}

const listQuerySchema = z.object({
  // Control characters are dropped: Postgres cannot take a NUL byte in a text value.
  // eslint-disable-next-line no-control-regex
  q: z.preprocess((v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) : undefined), z.string().optional()),
  plan: z.preprocess((v) => (typeof v === 'string' && v ? v.trim().toUpperCase() : undefined), z.enum(PLANS, { errorMap: () => ({ message: 'Plan must be STARTER, GROWTH or ENTERPRISE' }) }).optional()),
  // A page number the database cannot skip to is a bad request, not a server error.
  page: z.coerce.number().int('page must be a whole number').min(1).max(100000).default(1),
  limit: z.coerce.number().int('limit must be a whole number').min(1).max(50).default(20),
})

async function listTeams(query = {}) {
  const { page, limit, skip } = parsePagination(query, 20, 50)
  const q = query.q || ''
  const contains = { contains: q, mode: 'insensitive' }
  const where = {
    ...(query.plan ? { plan: query.plan } : {}),
    ...(q
      ? { OR: [
        { name: contains },
        { owner: { username: contains } },
        { owner: { email: contains } },
        { owner: { phone: contains } },
        { owner: { profile: { full_name: contains } } },
      ] }
      : {}),
  }

  const [total, teams, byPlan] = await Promise.all([
    prisma.team.count({ where }),
    prisma.team.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip, take: limit, include: { owner: { select: OWNER_SELECT } } }),
    // Across every team, whatever the search: the tiles above the list.
    prisma.team.groupBy({ by: ['plan'], _count: { _all: true } }),
  ])
  const ids = teams.map((team) => team.id)
  const [memberRows, orderRows] = ids.length
    ? await Promise.all([
      prisma.teamMember.groupBy({ by: ['team_id', 'status'], where: { team_id: { in: ids } }, _count: { _all: true } }),
      prisma.printingOrder.groupBy({ by: ['team_id'], where: { team_id: { in: ids } }, _count: { _all: true } }),
    ])
    : [[], []]
  const orders = new Map(orderRows.map((row) => [row.team_id, row._count._all]))
  // Seats in use (active and invited members) and each team's real plan, for the Team Plan column.
  const used = new Map()
  for (const row of memberRows) if (SEAT_STATUSES.includes(row.status)) used.set(row.team_id, (used.get(row.team_id) || 0) + row._count._all)
  const teamPlan = await teamPlans.summariesFor(teams, used)

  const plans = Object.fromEntries(PLANS.map((plan) => [plan, 0]))
  let allTeams = 0
  for (const row of byPlan) {
    allTeams += row._count._all
    if (row.plan in plans) plans[row.plan] += row._count._all
  }

  return {
    items: teams.map((team) => ({
      id: team.id,
      name: team.name,
      plan: team.plan,
      team_plan: teamPlan.get(team.id),
      created_at: team.created_at,
      owner: presentOwner(team.owner),
      seats: seatCounts(memberRows.filter((row) => row.team_id === team.id).map((row) => ({ status: row.status, count: row._count._all }))),
      order_count: orders.get(team.id) || 0,
    })),
    totals: { teams: allTeams, by_plan: plans },
    meta: paginationMeta(total, page, limit),
  }
}

const TEAM_ORDERS_SHOWN = 20

async function getTeam(teamId) {
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      owner: { select: OWNER_SELECT },
      members: { include: { user: { select: { id: true, username: true } } } },
    },
  })
  if (!team) throw fail(404, 'Team not found', 'NOT_FOUND')

  const [teamPlan, assignable, planPurchases, orders, orderCount] = await Promise.all([
    teamPlans.teamSummary(team),
    teamPlans.assignablePlans(),
    teamPlans.listTeamPurchases(team),
    prisma.printingOrder.findMany({
      where: { team_id: teamId },
      orderBy: { created_at: 'desc' },
      take: TEAM_ORDERS_SHOWN,
      include: { user: { select: { id: true, username: true, email: true, phone: true } } },
    }),
    prisma.printingOrder.count({ where: { team_id: teamId } }),
  ])

  const members = [...team.members].sort((a, b) =>
    (a.role === 'OWNER' ? 0 : 1) - (b.role === 'OWNER' ? 0 : 1) || new Date(a.created_at) - new Date(b.created_at))

  return {
    id: team.id,
    name: team.name,
    plan: team.plan,
    // The real plan: { state, plan, expires_at, days_left, seats: { used, limit, source, applied }, enforced }.
    team_plan: { ...teamPlan, seat_limit: team.seat_limit },
    // What "Set Team Plan" offers, and the team's own plan purchases (newest first).
    assignable_plans: assignable,
    plan_purchases: planPurchases.slice(0, 10),
    created_at: team.created_at,
    owner: presentOwner(team.owner),
    seats: seatCounts(MEMBER_STATUSES.concat('OTHER').map((status) => ({
      status,
      count: team.members.filter((m) => (MEMBER_STATUSES.includes(m.status) ? m.status : 'OTHER') === status).length,
    }))),
    members: members.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      job_title: member.job_title || '',
      role: member.role,
      status: member.status,
      user_id: member.user?.id || null,
      // The address that opens today: their own username once joined, the company card while invited.
      card_address: member.user?.username || (member.status === 'INVITED' ? member.card_slug || null : null),
      joined_at: member.joined_at,
      invited_at: member.invited_at,
    })),
    order_count: orderCount,
    orders: orders.map((order) => {
      const shown = orderService.presentOrder(order)
      return {
        id: shown.id,
        status: shown.status,
        payment_status: shown.payment_status,
        payment_method: shown.payment_method,
        total_amount: shown.total_amount,
        quantity: shown.quantity,
        member_count: Array.isArray(order.team_members) ? order.team_members.length : 0,
        placed_by: order.user ? { id: order.user.id, username: order.user.username } : null,
        created_at: shown.created_at,
      }
    }),
  }
}

/** Sets the plan and tells the team's owner. Refused (409) when the team is already on it. */
async function changePlan(teamId, plan) {
  const team = await prisma.team.findUnique({ where: { id: teamId }, select: { id: true, name: true, plan: true, owner_id: true } })
  if (!team) throw fail(404, 'Team not found', 'NOT_FOUND')
  if (team.plan === plan) throw fail(409, 'This team is already on that plan.', 'SAME_PLAN')

  // Only the request that still sees the old plan changes it, so a double click tells the owner once.
  const changed = await prisma.team.updateMany({ where: { id: teamId, plan: team.plan }, data: { plan } })
  if (changed.count !== 1) throw fail(409, 'The plan was changed by someone else just now. Refresh and check it.', 'CHANGED')
  await notify(team.owner_id, teamPlanChanged({ team, from: team.plan, to: plan }))
  return getTeam(teamId)
}

const planSchema = z.object({
  plan: z.enum(PLANS, { errorMap: () => ({ message: 'Plan must be STARTER, GROWTH or ENTERPRISE' }) }),
}).strict()

router.get('/', validated(listQuerySchema, 'query'), handle(async (req, res) => {
  res.json({ success: true, data: await listTeams(req.query) })
}))

router.get('/:id', handle(async (req, res) => {
  res.json({ success: true, data: await getTeam(parseUuid(req.params.id, 'team id')) })
}))

router.patch('/:id/plan', validated(planSchema), handle(async (req, res) => {
  const data = await changePlan(parseUuid(req.params.id, 'team id'), req.body.plan)
  res.json({ success: true, message: 'Plan changed', data })
}))

// "Set Team Plan": the real plan, its expiry and its seats, by hand. The acting admin proves it is them first.
router.put('/:id/team-plan', reauthLimiter, validated(adminTeamPlanSchema), handle(async (req, res) => {
  const teamId = parseUuid(req.params.id, 'team id')
  await confirmActingAdmin(req.user.id, { password: req.body.password, username: req.body.username, code: req.get('x-two-step-code') })
  await teamPlans.adminSetTeamPlan(teamId, req.body, req.user)
  res.json({ success: true, message: 'Team plan set and the owner notified', data: await getTeam(teamId) })
}))

module.exports = router
module.exports.PLANS = PLANS
module.exports.MEMBER_STATUSES = MEMBER_STATUSES
module.exports.seatCounts = seatCounts
module.exports.listTeams = listTeams
module.exports.getTeam = getTeam
module.exports.changePlan = changePlan
