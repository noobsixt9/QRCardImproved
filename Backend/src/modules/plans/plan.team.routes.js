/*
 * A team's plan, for the team's owner. Mounted by teams/teams.routes.js under /api/teams,
 * after its sign-in check, so every route here is for a signed-in account.
 *
 *   GET  /:id/plan             the team's plan, expiry and seats; the team plans on sale with their
 *                              per-member terms; the payment methods; the pending purchase; the history
 *   POST /:id/plan/quote       { action: 'BUY', plan_id, seats, billing_period, months }
 *                              | { action: 'ADD_SEATS', seats } → the amount, worked out here
 *   POST /:id/plan/purchases   the same + payment_method → a PENDING purchase for the team
 *   GET  /:id/plan/purchases   the team's purchases
 *
 * Owner only: the team is found by { id, owner_id: caller } before anything else, so a member
 * of the team and an outsider both get 404. A purchase made here belongs to the owner's account
 * and is paid, cancelled and receipted through /api/plans/purchases/:id/* and
 * POST /api/payments/initiate like any other plan purchase.
 * A member who is not the owner sees the plan and the seats, read-only, in GET /api/teams/membership.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const prisma = require('../../config/db')
const validate = require('../../middleware/validate')
const { parseUuid } = require('../../utils/uuid')
const teamPlans = require('./plan.team.service')
const { teamQuoteSchema, teamPurchaseSchema } = require('./plan.team.rules')

const router = express.Router()

const limiter = (max, message) => rateLimit({
  windowMs: 10 * 60 * 1000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message },
})
const quoteLimiter = limiter(240, 'Too many price checks. Please try again in a few minutes')
const purchaseLimiter = limiter(20, 'Too many purchases started. Please try again in a few minutes')

/** The team in the address, only when the signed-in user owns it. Anything else is 404. */
async function ownedTeam(req) {
  let id = null
  try { id = parseUuid(req.params.id, 'team id') } catch { /* not an id: not found */ }
  const team = id ? await prisma.team.findFirst({ where: { id, owner_id: req.user.id } }) : null
  if (!team) throw teamPlans.fail(404, 'Team workspace not found')
  return team
}

const answer = (fn, status = 200) => async (req, res, next) => {
  try {
    const data = await fn(await ownedTeam(req), req)
    res.set('Cache-Control', 'no-store')
    res.status(status).json({ success: true, data })
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message, ...(err.code ? { code: err.code } : {}), ...(err.details || {}) })
    }
    next(err)
  }
}

router.get('/:id/plan', answer((team) => teamPlans.ownerView(team)))
router.post('/:id/plan/quote', quoteLimiter, validate(teamQuoteSchema), answer((team, req) => teamPlans.quoteTeamPurchase(team, req.body)))
router.get('/:id/plan/purchases', answer((team) => teamPlans.listTeamPurchases(team)))
router.post('/:id/plan/purchases', purchaseLimiter, validate(teamPurchaseSchema), answer((team, req) => teamPlans.createTeamPurchase(req.user.id, team, req.body), 201))

module.exports = router
