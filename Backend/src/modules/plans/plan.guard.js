/*
 * The guards other modules put on their routes: one call each.
 *
 *   meter('ai_bio')                   counts a use of a metered feature when the request succeeds
 *   meter('ai_followup', { soft })    same, but over the allowance the route still runs (template only)
 *   profileSaveGuard                  caps and switches inside a profile's `business` on save
 *   linksGuard                        the cap on custom links
 *   requireFeature('brochure_pdf')    a feature switch on a write route
 *
 * Nothing is ever refused unless ENFORCE_PLAN_LIMITS is on (plan.config.js: enforcing()), and
 * admins are never refused. Uses are counted either way. All of them run after `auth`.
 *
 * Every refusal has the same shape (plan.rules.js refusalBody): code PLAN_LIMIT (429) |
 * PLAN_CAP (400) | PLAN_FEATURE (403), the `feature` key, `used`, `limit`, `resets_at`, and
 * `upgrade`: the cheapest plan on sale that would lift it, or null.
 */
const prisma = require('../../config/db')
const { LIMITS, enforcing } = require('./plan.config')
const rules = require('./plan.rules')
const usage = require('./plan.usage')
const { planContext, upgradeFor } = require('./plan.service')

const LABEL = Object.fromEntries(LIMITS.map((l) => [l.key, l.label]))

/**
 * Did the response carry a real AI result? Only then is the use kept.
 * A failed or empty generation answers with an error status; the follow-up writer's own
 * template (provider 'template') is not an AI result either.
 */
function isCountedResult(feature, res, body) {
  if (res.statusCode >= 300 || !body || body.success !== true) return false
  if (feature === 'ai_followup') return body.data?.provider !== 'template'
  return true
}

/** What a used-up monthly allowance looks like in an answer (the same fields as any plan refusal). */
async function limitInfo(feature, limit, used, context, now) {
  return rules.refusalBody({
    code: 'PLAN_LIMIT',
    key: feature,
    used,
    limit,
    resetsAt: rules.periodResetAt(rules.periodFor(now)),
    plan: context.plan,
    upgrade: await hintFor(context, feature),
    message: `You have used all ${limit} of this month's ${LABEL[feature]} allowance on your plan (${context.plan.name}).`,
  })
}

/** The plan to suggest. A failure here never turns a refusal into an error: the hint is just left out. */
async function hintFor(context, key) {
  try {
    return await upgradeFor(context, key)
  } catch (err) {
    console.error('Plan upgrade hint failed:', err.message)
    return null
  }
}

function meter(feature, { soft = false } = {}) {
  return async function planMeter(req, res, next) {
    try {
      const now = new Date()
      const context = await planContext(req.user.id, now)
      if (!context) return next()
      const limit = enforcing() && !context.exempt ? context.limits[feature] : null

      // The use is taken up front, in one statement, so two requests at once cannot both
      // have the last one; it is given back below unless the request produces a result.
      const count = await usage.consume(req.user.id, feature, { limit, now })
      if (count === null) {
        const used = (await usage.usageFor(req.user.id, rules.periodFor(now)))[feature]
        const refusal = await limitInfo(feature, limit, used, context, now)
        if (!soft) return res.status(429).json(refusal)
        // Soft: the route runs without the AI and says why in its answer.
        const { success: _success, message: _message, ...info } = refusal
        req.planLimit = info
        const send = res.json.bind(res)
        res.json = (body) => send(body && body.success === true && body.data && typeof body.data === 'object' ? { ...body, data: { ...body.data, plan_limit: info } } : body)
        return next()
      }

      let settled = false
      const giveBack = () => usage.release(req.user.id, feature, { now }).catch((err) => console.error('Plan usage release failed:', err.message))
      const send = res.json.bind(res)
      res.json = (body) => {
        if (settled) return send(body)
        settled = true
        if (isCountedResult(feature, res, body)) return send(body)
        giveBack().finally(() => send(body))
        return res
      }
      // The connection went away before any answer: nothing was delivered, nothing is counted.
      res.on('close', () => {
        if (!settled) {
          settled = true
          giveBack()
        }
      })
      next()
    } catch (err) {
      next(err)
    }
  }
}

/** The context of an account that can be refused something right now, or null (not enforcing, admin, gone). */
async function refusable(req) {
  if (!enforcing()) return null
  const context = await planContext(req.user.id)
  return context && !context.exempt ? context : null
}

/** `used`: how many the account has now. */
const refuseCap = async (res, context, key, limit, used) => res.status(400).json(rules.refusalBody({
  code: 'PLAN_CAP',
  key,
  used,
  limit,
  plan: context.plan,
  upgrade: await hintFor(context, key),
  message: rules.capMessage(key, limit, context.plan.name),
}))

const refuseFeature = async (res, context, key) => res.status(403).json(rules.refusalBody({
  code: 'PLAN_FEATURE',
  key,
  plan: context.plan,
  upgrade: await hintFor(context, key),
  message: rules.featureMessage(key, context.plan.name),
}))

/** PUT /api/profile and PUT /api/profile/draft, after validation: gallery, branches, notices, appointments, feedback. */
async function profileSaveGuard(req, res, next) {
  try {
    if (!req.body || req.body.business === undefined || req.body.business === null) return next()
    const context = await refusable(req)
    if (!context) return next()
    const profile = await prisma.profile.findUnique({ where: { user_id: req.user.id }, select: { business: true, draft: true } })
    // What the account already has, published or in its draft: keeping that is never refused.
    const published = rules.businessUse(profile?.business)
    const drafted = rules.businessUse(profile?.draft?.business)
    const stored = Object.fromEntries(Object.keys(published).map((key) => [
      key,
      typeof published[key] === 'boolean' ? published[key] || drafted[key] : Math.max(published[key], drafted[key]),
    ]))
    const problem = rules.checkBusinessSave(rules.businessUse(req.body.business), stored, context.limits, context.features)
    if (!problem) return next()
    return await (problem.type === 'cap' ? refuseCap(res, context, problem.key, problem.limit, stored[problem.key]) : refuseFeature(res, context, problem.key))
  } catch (err) {
    next(err)
  }
}

/**
 * After a link was created under a cap: is the account still within it? Decided one request at
 * a time per account (the account's row is locked), and a link that took the count over the
 * cap is removed again. Resolves true when the link stays.
 */
async function keepLinkWithinCap(userId, linkId, limit) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`
    const count = await tx.profileLink.count({ where: { user_id: userId } })
    if (count <= limit) return true
    await tx.profileLink.deleteMany({ where: { id: linkId, user_id: userId } })
    return false
  })
}

/**
 * POST /api/links: one more link only while under the plan's cap.
 * The count before the route runs refuses the ordinary case cheaply. Two requests at the same
 * moment can both pass it, so the answer of a successful create is held until
 * keepLinkWithinCap() has decided: of N requests racing for the last place, one keeps its link.
 */
async function linksGuard(req, res, next) {
  try {
    const context = await refusable(req)
    const limit = context ? context.limits.links : null
    if (limit === null) return next()
    const count = await prisma.profileLink.count({ where: { user_id: req.user.id } })
    if (count >= limit) return await refuseCap(res, context, 'links', limit, count)

    const send = res.json.bind(res)
    res.json = (body) => {
      res.json = send
      const linkId = res.statusCode < 300 && body && body.success === true ? body.data?.id : null
      if (!linkId) return send(body)
      keepLinkWithinCap(req.user.id, linkId, limit)
        .then((kept) => (kept ? send(body) : refuseCap(res, context, 'links', limit, limit)))
        .catch((err) => {
          // The link exists and the check could not be made: the answer the route gave stands.
          console.error('Plan link cap check failed:', err.message)
          send(body)
        })
      return res
    }
    return next()
  } catch (err) {
    return next(err)
  }
}

/** A write route of a switched feature. */
function requireFeature(key) {
  return async function planFeature(req, res, next) {
    try {
      const context = await refusable(req)
      return context && context.features[key] === false ? await refuseFeature(res, context, key) : next()
    } catch (err) {
      next(err)
    }
  }
}

module.exports = {
  meter,
  profileSaveGuard,
  linksGuard,
  requireFeature,
  isCountedResult,
  // The one question to ask before refusing anything because of a plan (also on plan.rules.js).
  arePlanLimitsEnforced: rules.arePlanLimitsEnforced,
}
