/*
 * Admin: plans. ACCOUNT plans are what individual accounts are on; PRODUCT and TEAM entries
 * are pricing-section entries only (a team's own plan is set in admin.teams.js).
 * Mounted on the admin router itself by admin.routes.js, which already requires a signed-in admin.
 *
 *   GET    /plans                 every plan with its account count, the config the form is built
 *                                 from, and whether limits are enforced (read-only: an env switch)
 *   GET    /plans/readiness       enforcement, payment methods set up or not, plans on sale and
 *                                 Coming Soon, mail, configuration warnings. No secret values.
 *   POST   /plans                 create
 *   POST   /plans/landing-seed    create the six landing page plans (only when no plans exist)
 *   PUT    /plans/reorder         { ids: every plan id, in the order wanted } → sort_order
 *   GET    /plans/usage           ?period=YYYY-MM  totals per feature and the top 20 accounts
 *   POST   /plans/assign          { user_ids[≤200], plan_id | null, expires_at | null, note }
 *   PUT    /plans/:id             edit (the key cannot change)
 *   POST   /plans/:id/default     make it the one default plan
 *   PATCH  /plans/:id/active      { is_active }
 *   DELETE /plans/:id
 *   GET    /users/:id/plan        one account's plan, why, and this month's use
 *   PATCH  /users/:id/plan        { plan_id | null, expires_at | null, note }
 *
 * An admin can assign a plan by hand here (a customer who paid offline, a correction). Accounts
 * can also buy a plan themselves: those purchases are in admin.purchases.js.
 */
const express = require('express')
const { z } = require('zod')
const { parseUuid } = require('../../utils/uuid')
const { validated, handle } = require('./admin.http')
const plans = require('../plans/plan.service')
const { createPlanSchema, updatePlanSchema, periodFor, isPeriod } = require('../plans/plan.rules')

const router = express.Router()

const assignFields = {
  plan_id: z.string().uuid('Choose a plan').nullable(),
  expires_at: z
    .union([z.string().trim().max(40), z.null()])
    .optional()
    .refine((v) => !v || !Number.isNaN(Date.parse(v)), { message: 'Expiry must be a date' })
    .transform((v) => (v ? new Date(v) : null)),
  note: z.string().trim().max(200, 'Note must be 200 characters or fewer').nullable().optional().transform((v) => v || null),
}
const assignSchema = z.object(assignFields).strict()
const bulkAssignSchema = z
  .object({
    ...assignFields,
    user_ids: z.array(z.string().uuid('Invalid user id')).min(1, 'Choose at least one account').max(200, 'Assign at most 200 accounts at a time'),
  })
  .strict()

const activeSchema = z.object({ is_active: z.boolean({ required_error: 'is_active must be true or false', invalid_type_error: 'is_active must be true or false' }) }).strict()

const reorderSchema = z.object({ ids: z.array(z.string().uuid('Invalid plan id')).min(1, 'Send every plan id in order').max(500) }).strict()

const usageQuerySchema = z.object({
  period: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined),
    z.string().refine(isPeriod, { message: 'Period must look like 2026-11' }).optional(),
  ),
})

const ok = (res, data, status = 200) => res.status(status).json({ success: true, data })

router.get('/plans', handle(async (_req, res) => ok(res, await plans.listPlans())))
// Read-only: is the product ready to sell plans and enforce limits? Booleans and names only (plan.readiness.js).
router.get('/plans/readiness', handle(async (_req, res) => ok(res, await require('../plans/plan.readiness').readiness())))
router.post('/plans', validated(createPlanSchema), handle(async (req, res) => ok(res, await plans.createPlan(req.body), 201)))
router.post('/plans/landing-seed', handle(async (_req, res) => ok(res, await plans.createLandingPlans(), 201)))
router.put('/plans/reorder', validated(reorderSchema), handle(async (req, res) => ok(res, await plans.reorderPlans(req.body.ids))))
router.get('/plans/usage', validated(usageQuerySchema, 'query'), handle(async (req, res) => ok(res, await plans.usageReport(req.query.period || periodFor()))))
router.post('/plans/assign', validated(bulkAssignSchema), handle(async (req, res) => ok(res, await plans.assignPlanBulk(req.body))))

router.put('/plans/:id', validated(updatePlanSchema), handle(async (req, res) => ok(res, await plans.updatePlan(parseUuid(req.params.id), req.body))))
router.post('/plans/:id/default', handle(async (req, res) => ok(res, await plans.setDefaultPlan(parseUuid(req.params.id)))))
router.patch('/plans/:id/active', validated(activeSchema), handle(async (req, res) => ok(res, await plans.setPlanActive(parseUuid(req.params.id), req.body.is_active))))
router.delete('/plans/:id', handle(async (req, res) => ok(res, await plans.deletePlan(parseUuid(req.params.id)))))

router.get('/users/:id/plan', handle(async (req, res) => ok(res, await plans.userPlan(parseUuid(req.params.id)))))
router.patch('/users/:id/plan', validated(assignSchema), handle(async (req, res) => ok(res, await plans.assignPlan(parseUuid(req.params.id), req.body))))

module.exports = router
