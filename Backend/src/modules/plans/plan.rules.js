/*
 * The rules of individual plans, with no database: which plan an account is really on,
 * what that plan allows, the month a use is counted in, and what an admin may save.
 */
const { z } = require('zod')
const {
  LIMITS, FEATURES, COUNTER_KEYS, FEATURE_KEYS, MAX_COUNTER, MAX_OPEN_CAP, NEPAL_OFFSET_MS,
  KIND_KEYS, BILLING_KEYS, BADGE_KEYS, MARKETING_MAX, enforcing,
} = require('./plan.config')

/**
 * ARE PLAN LIMITS ENFORCED RIGHT NOW? The one question other modules ask before refusing
 * anything because of a plan (the guards here, team seat rules, …). Read on every call, so the
 * switch (ENFORCE_PLAN_LIMITS) takes effect without touching code. False = count, never refuse.
 */
const arePlanLimitsEnforced = () => enforcing()

const LIMIT_BY_KEY = Object.fromEntries(LIMITS.map((l) => [l.key, l]))
const isCount = (v) => Number.isInteger(v) && v >= 0

/* ── Period (calendar month in Nepal) ─────────────────────────────────────── */

/** "YYYY-MM" of the Nepal calendar month `now` falls in. */
function periodFor(now = new Date()) {
  return new Date(new Date(now).getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 7)
}

/** The instant a period ends and the next begins: midnight in Nepal on the 1st of the following month. */
function periodResetAt(period = periodFor()) {
  const [year, month] = period.split('-').map(Number)
  return new Date(Date.UTC(year, month, 1) - NEPAL_OFFSET_MS)
}

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
const isPeriod = (value) => typeof value === 'string' && PERIOD.test(value)

/* ── What a plan allows ───────────────────────────────────────────────────── */

/**
 * Stored `limits` JSON → a value for every known key. Counters: a whole number, or null for
 * no limit. Caps: a whole number never above the system ceiling; null/missing = the ceiling
 * (which is itself null when the product has no maximum). Unknown keys are ignored.
 */
function resolveLimits(stored) {
  const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  const out = {}
  for (const limit of LIMITS) {
    const value = isCount(raw[limit.key]) ? raw[limit.key] : null
    if (limit.kind === 'counter') out[limit.key] = value
    else if (value === null) out[limit.key] = limit.ceiling
    else out[limit.key] = limit.ceiling === null ? value : Math.min(value, limit.ceiling)
  }
  return out
}

/** Stored `features` JSON → true/false for every known switch. Only an explicit false switches one off. */
function resolveFeatures(stored) {
  const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  return Object.fromEntries(FEATURE_KEYS.map((key) => [key, raw[key] !== false]))
}

/** Used when no plan applies at all: everything allowed, exactly as before plans existed. */
const FALLBACK_PLAN = Object.freeze({
  id: null,
  key: null,
  name: 'No Plan',
  description: null,
  price_monthly: 0,
  price_yearly: 0,
  limits: {},
  features: {},
  is_default: false,
  is_active: true,
})

/** Is this row a plan an account can be on? (Rows from before `kind` existed count as ACCOUNT.) */
const isAccountPlan = (plan) => Boolean(plan) && (plan.kind === undefined || plan.kind === null || plan.kind === 'ACCOUNT')

/**
 * The plan an account is really on, and why.
 *   source 'assigned'  the plan an admin gave it, active and not expired
 *   source 'default'   the default plan  (reason: none | expired | inactive)
 *   source 'fallback'  no default plan exists: everything allowed (same reasons)
 * `user` needs plan_expires_at and its `plan` row (or null); `defaultPlan` is the is_default row or null.
 */
function effectivePlan(user, defaultPlan, now = new Date()) {
  const assigned = user?.plan || null
  let reason = 'none'
  // Only an ACCOUNT plan can be the plan of an account; pricing-page entries never apply.
  if (defaultPlan && !isAccountPlan(defaultPlan)) defaultPlan = null
  if (assigned && !isAccountPlan(assigned)) reason = 'inactive'
  else if (assigned) {
    const expired = Boolean(user.plan_expires_at) && new Date(user.plan_expires_at).getTime() <= new Date(now).getTime()
    if (!assigned.is_active) reason = 'inactive'
    else if (expired) reason = 'expired'
    else return { plan: assigned, source: 'assigned', reason: 'assigned', expires_at: user.plan_expires_at || null }
  }
  if (defaultPlan) return { plan: defaultPlan, source: 'default', reason, expires_at: null }
  return { plan: FALLBACK_PLAN, source: 'fallback', reason, expires_at: null }
}

/**
 * One counter's state. `limit` null = no limit.
 * `exempt` (admins) never runs out; the use is still counted.
 */
function allowance(limit, used, { exempt = false } = {}) {
  const unlimited = exempt || limit === null || limit === undefined
  return {
    limit: unlimited ? null : limit,
    used,
    remaining: unlimited ? null : Math.max(0, limit - used),
    over: unlimited ? false : used >= limit,
  }
}

/* ── What a profile save uses of the caps and switches ────────────────────── */

const listLength = (value) => (Array.isArray(value) ? value.length : 0)

/** What a `business` object (as saved in a profile) uses. */
function businessUse(business) {
  const b = business && typeof business === 'object' && !Array.isArray(business) ? business : {}
  return {
    gallery_photos: listLength(b.gallery),
    branches: listLength(b.branches),
    notices: listLength(b.notices),
    appointments: Boolean(b.appointments?.enabled),
    private_feedback: b.feedback_enabled === true,
  }
}

/**
 * A save of `next` over what is `stored` (both from businessUse) against a plan.
 * Returns the first problem, or null. A save is only refused for going FURTHER over than the
 * account already is: after a downgrade the owner can still edit the rest of the profile and
 * remove things, but cannot add more or switch a feature back on.
 *   { type: 'cap', key, limit, count }  |  { type: 'feature', key }
 */
function checkBusinessSave(next, stored, limits, features) {
  for (const key of ['gallery_photos', 'branches', 'notices']) {
    const limit = limits[key]
    if (limit !== null && next[key] > limit && next[key] > stored[key]) return { type: 'cap', key, limit, count: next[key] }
  }
  for (const key of ['appointments', 'private_feedback']) {
    if (features[key] === false && next[key] && !stored[key]) return { type: 'feature', key }
  }
  return null
}

const capMessage = (key, limit, planName) => {
  const { label, unit } = LIMIT_BY_KEY[key]
  return `Your plan (${planName}) allows up to ${limit} ${unit}. Remove some ${label.toLowerCase()} or ask QRCard to change your plan.`
}

const featureMessage = (key, planName) => {
  const feature = FEATURES.find((f) => f.key === key)
  return `${feature ? feature.label : key} is not included in your plan (${planName}).`
}

/* ── The upgrade hint of a refusal ────────────────────────────────────────── */

const isLimitKey = (key) => Object.prototype.hasOwnProperty.call(LIMIT_BY_KEY, key)

/** Does a plan allow more of a limit than `current` does? null = no limit, which nothing can raise. */
function raisesLimit(candidate, current) {
  if (current === null || current === undefined) return false
  return candidate === null || candidate === undefined || candidate > current
}

/**
 * The plan to suggest when `key` (a limit or a switch of plan.config.js) is what stopped an
 * account: the CHEAPEST plan on sale that raises that limit, or switches that feature on.
 *   current   { plan_id, limits, features }  what the account has now (resolved)
 *   onSale    the plan rows an account can buy today (plan.purchase.rules.js isPurchasable)
 * Returns { key, name, name_ne, price_monthly, limit } or null when no plan on sale would help.
 * `limit` is what that plan allows for a limit key (null = no limit); it is absent for a switch.
 * Ties on price go to the landing order, so the answer never depends on the database's order.
 */
function upgradeHint(key, current, onSale) {
  const limitKey = isLimitKey(key)
  if (!limitKey && !FEATURE_KEYS.includes(key)) return null
  const helps = (Array.isArray(onSale) ? onSale : [])
    .filter((plan) => plan && isAccountPlan(plan) && plan.id !== current?.plan_id)
    .map((plan) => ({ plan, limits: resolveLimits(plan.limits), features: resolveFeatures(plan.features) }))
    .filter((c) => (limitKey ? raisesLimit(c.limits[key], current?.limits?.[key]) : c.features[key] === true && current?.features?.[key] === false))
    .sort((a, b) => a.plan.price_monthly - b.plan.price_monthly || byLandingOrder(a.plan, b.plan))
  if (!helps.length) return null
  const { plan, limits } = helps[0]
  return {
    key: plan.key,
    name: plan.name,
    name_ne: resolveMarketing(plan.marketing).name_ne,
    price_monthly: plan.price_monthly,
    ...(limitKey ? { limit: limits[key] } : {}),
  }
}

/**
 * A plan refusal as the API answers it: the same fields whatever was refused, so one piece of
 * the app can explain all of them.
 *   code       PLAN_LIMIT (a monthly allowance) | PLAN_CAP (how many may be kept) | PLAN_FEATURE (a switch)
 *   feature    the key in plan.config.js
 *   kind       counter | cap | feature
 *   used/limit numbers for a counter or a cap, null for a switch
 *   resets_at  when a monthly allowance starts again (ISO), null for caps and switches
 *   plan       the name of the plan the account is on; plan_key its key
 *   upgrade    upgradeHint(), or null when no plan on sale would help
 */
function refusalBody({ code, key, used = null, limit = null, resetsAt = null, plan, upgrade = null, message }) {
  const kind = code === 'PLAN_FEATURE' ? 'feature' : code === 'PLAN_CAP' ? 'cap' : 'counter'
  return {
    success: false,
    code,
    message,
    feature: key,
    kind,
    used,
    limit,
    resets_at: resetsAt ? new Date(resetsAt).toISOString() : null,
    plan: plan?.name ?? null,
    plan_key: plan?.key ?? null,
    upgrade,
    // The name this field had before refusals were made uniform.
    ...(code === 'PLAN_CAP' ? { cap: key } : {}),
  }
}

/* ── Is the configuration ready for enforcement? ──────────────────────────── */

const hasOwn = (stored, key) => Boolean(stored) && typeof stored === 'object' && !Array.isArray(stored) && stored[key] !== undefined && stored[key] !== null

/**
 * What an owner should know before (or while) limits are enforced, as plain sentences. Never throws.
 *   plans      every plan row
 *   isOnSale   (plan) => can an account buy it today
 * One line per limit or switch of plan.config.js that neither the default plan nor any plan on
 * sale sets: such a key limits nobody, whatever the pricing page says.
 */
function selfCheck(plans, isOnSale = () => false) {
  const rows = Array.isArray(plans) ? plans.filter(Boolean) : []
  const account = rows.filter((plan) => isAccountPlan(plan) && plan.is_active !== false)
  const defaultPlan = account.find((plan) => plan.is_default) || null
  const onSale = account.filter((plan) => { try { return isOnSale(plan) } catch { return false } })
  const relevant = [...new Set([defaultPlan, ...onSale].filter(Boolean))]
  const warnings = []
  if (!defaultPlan) warnings.push({ code: 'NO_DEFAULT_PLAN', key: null, message: 'There is no default account plan: accounts without an assigned plan are not limited at all.' })
  for (const limit of LIMITS) {
    if (!relevant.some((plan) => hasOwn(plan.limits, limit.key))) {
      const effect = limit.kind === 'counter' ? 'nobody has a monthly limit for it' : limit.ceiling === null ? 'nobody is capped' : `everyone gets the product maximum (${limit.ceiling})`
      warnings.push({ code: 'LIMIT_NOT_SET', key: limit.key, message: `Limit "${limit.key}" (${limit.label}) is not set by the default plan or by any plan on sale: ${effect}.` })
    }
  }
  for (const feature of FEATURES) {
    if (!relevant.some((plan) => hasOwn(plan.features, feature.key))) {
      warnings.push({ code: 'FEATURE_NOT_SET', key: feature.key, message: `Switch "${feature.key}" (${feature.label}) is not set by the default plan or by any plan on sale: it is on for everyone.` })
    }
  }
  return warnings
}

/* ── What an admin may save ───────────────────────────────────────────────── */

const limitValue = (limit) => {
  const max = limit.kind === 'counter' ? MAX_COUNTER : (limit.ceiling ?? MAX_OPEN_CAP)
  const over = limit.kind === 'cap' && limit.ceiling !== null
    ? `${limit.label} cannot be more than ${max}: that is the most the product allows`
    : `${limit.label} cannot be more than ${max}`
  return z
    .union([
      z.null(),
      z.number({ invalid_type_error: `${limit.label} must be a whole number or empty` })
        .int(`${limit.label} must be a whole number`)
        .min(0, `${limit.label} cannot be negative`)
        .max(max, over),
    ])
    .optional()
}

const limitsSchema = z
  .object(Object.fromEntries(LIMITS.map((limit) => [limit.key, limitValue(limit)])))
  .strict('Unknown limit')
  // Stored without the empty ones: a missing key already means "no limit".
  .transform((limits) => Object.fromEntries(Object.entries(limits).filter(([, v]) => v !== null && v !== undefined)))

const featuresSchema = z
  .object(Object.fromEntries(FEATURE_KEYS.map((key) => [key, z.boolean({ invalid_type_error: `${key} must be on or off` }).optional()])))
  .strict('Unknown feature switch')
  .transform((features) => Object.fromEntries(Object.entries(features).filter(([, v]) => v !== undefined)))

const price = (label) => z
  .number({ invalid_type_error: `${label} must be a number of paisa` })
  .int(`${label} must be a whole number of paisa`)
  .min(0, `${label} cannot be negative`)
  .max(100000000, `${label} is too large`)

/* ── Landing page text ────────────────────────────────────────────────────── */

/**
 * A pricing card's button may only lead somewhere inside the app: a path that starts with one
 * "/" and holds nothing but ordinary path, query and fragment characters. So no scheme
 * ("https:", "javascript:"), no "//host", no backslash, no spaces or control characters.
 */
const IN_APP_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%]*$/
const isInAppPath = (value) => typeof value === 'string' && value.length <= MARKETING_MAX.href && IN_APP_PATH.test(value)

const marketingText = (label, max) => z
  .string({ invalid_type_error: `${label} must be text` })
  .trim()
  .max(max, `${label} must be ${max} characters or fewer`)
  .nullable()
  .optional()

const featureLines = (label) => z
  .array(
    z.string({ invalid_type_error: `${label} must be text` }).trim().min(1, `${label}: remove the empty line`).max(MARKETING_MAX.feature, `${label}: each line must be ${MARKETING_MAX.feature} characters or fewer`),
    { invalid_type_error: `${label} must be a list` },
  )
  .max(MARKETING_MAX.features, `${label}: at most ${MARKETING_MAX.features} lines`)
  .optional()

const MARKETING_KEYS = ['name_ne', 'description_ne', 'features_en', 'features_ne', 'cta_en', 'cta_ne', 'cta_href']

const marketingSchema = z
  .object({
    name_ne: marketingText('Nepali name', MARKETING_MAX.name),
    description_ne: marketingText('Nepali description', MARKETING_MAX.description),
    features_en: featureLines('English features'),
    features_ne: featureLines('Nepali features'),
    cta_en: marketingText('Button label', MARKETING_MAX.cta),
    cta_ne: marketingText('Nepali button label', MARKETING_MAX.cta),
    cta_href: z
      .string({ invalid_type_error: 'Button target must be an in-app path' })
      .trim()
      .refine((v) => v === '' || isInAppPath(v), { message: 'Button target must be a path inside the app that starts with a single "/", such as /register' })
      .nullable()
      .optional(),
  })
  .strict('Unknown landing page field')
  // Stored without the empty ones.
  .transform((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : Boolean(v)))))

/** Stored `marketing` JSON → every key, with safe types: what the public endpoint and the admin form read. */
function resolveMarketing(stored) {
  const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  const text = (v) => (typeof v === 'string' ? v : '')
  const lines = (v) => (Array.isArray(v) ? v.filter((line) => typeof line === 'string' && line.trim()).slice(0, MARKETING_MAX.features) : [])
  return {
    name_ne: text(raw.name_ne),
    description_ne: text(raw.description_ne),
    features_en: lines(raw.features_en),
    features_ne: lines(raw.features_ne),
    cta_en: text(raw.cta_en),
    cta_ne: text(raw.cta_ne),
    // Checked again on the way out: a path that is not in-app is never handed to the landing page.
    cta_href: isInAppPath(raw.cta_href) ? raw.cta_href : '',
  }
}

/**
 * The ONLY fields of a plan the public pricing endpoint gives out. No counts, notes, ids,
 * flags or dates. `limits` and `features` are the resolved values of the keys listed in
 * plan.config.js and nothing else (whatever else the stored JSON holds is dropped); they are
 * null for an entry that is not an account plan, because a product or team tier carries none.
 */
function publicPlan(plan) {
  const kind = KIND_KEYS.includes(plan.kind) ? plan.kind : 'ACCOUNT'
  const account = kind === 'ACCOUNT'
  return {
    key: plan.key,
    kind,
    billing: BILLING_KEYS.includes(plan.billing) ? plan.billing : 'MONTHLY',
    name: plan.name,
    description: plan.description || '',
    price_monthly: plan.price_monthly,
    price_yearly: plan.price_yearly,
    badge: BADGE_KEYS.includes(plan.badge) ? plan.badge : null,
    marketing: resolveMarketing(plan.marketing),
    limits: account ? resolveLimits(plan.limits) : null,
    features: account ? resolveFeatures(plan.features) : null,
  }
}

/** The rows a comparison of plans is built from: keys, kinds and English labels only. */
const publicConfig = () => ({
  limits: LIMITS.map(({ key, kind, label, unit }) => ({ key, kind, label, unit })),
  features: FEATURES.map(({ key, label }) => ({ key, label })),
})

/** Landing order: `sort_order`, then name. */
const byLandingOrder = (a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'en')

/**
 * Rules that span fields, checked on the plan as it WILL be stored (an edit merged over the row).
 * Returns the first problem as { code, message }, or null.
 */
function planProblem(plan) {
  if (plan.billing === 'FREE' && (plan.price_monthly !== 0 || plan.price_yearly !== 0)) {
    return { code: 'FREE_HAS_PRICE', message: 'A plan billed as Free must have a price of 0. Change the billing wording or clear the prices.' }
  }
  if (plan.kind !== 'ACCOUNT' && plan.is_default) {
    return { code: 'NOT_ACCOUNT_PLAN', message: 'Only an account plan can be the default plan. Make another plan the default first.' }
  }
  return null
}

/** Why a plan cannot be made the default, or null. */
function defaultRefusal(plan) {
  if (!isAccountPlan(plan)) return { code: 'NOT_ACCOUNT_PLAN', message: 'Only an account plan can be the default plan. Products and team tiers are shown on the pricing section only.' }
  if (!plan.is_active) return { code: 'PLAN_INACTIVE', message: 'An inactive plan cannot be the default. Activate it first.' }
  return null
}

const planFields = {
  key: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim().toUpperCase() : v),
    z.string({ required_error: 'A plan needs a key' }).regex(/^[A-Z][A-Z0-9_]{1,23}$/, 'Key must be 2 to 24 letters, digits or underscores, starting with a letter'),
  ),
  name: z.string({ required_error: 'A plan needs a name' }).trim().min(1, 'A plan needs a name').max(60, 'Name must be 60 characters or fewer'),
  description: z.string().trim().max(MARKETING_MAX.description, `Description must be ${MARKETING_MAX.description} characters or fewer`).nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
  price_monthly: price('Monthly price').optional(),
  price_yearly: price('Yearly price').optional(),
  limits: limitsSchema.optional(),
  features: featuresSchema.optional(),
  sort_order: z.number({ invalid_type_error: 'Order must be a whole number' }).int('Order must be a whole number').min(0, 'Order cannot be negative').max(999, 'Order must be 999 or less').optional(),
  kind: z.enum(KIND_KEYS, { errorMap: () => ({ message: `Kind must be one of ${KIND_KEYS.join(', ')}` }) }).optional(),
  billing: z.enum(BILLING_KEYS, { errorMap: () => ({ message: `Billing must be one of ${BILLING_KEYS.join(', ')}` }) }).optional(),
  badge: z.enum(BADGE_KEYS, { errorMap: () => ({ message: `Badge must be one of ${BADGE_KEYS.join(', ')}, or empty` }) }).nullable().optional(),
  show_on_landing: z.boolean({ invalid_type_error: 'Show on landing page must be on or off' }).optional(),
  marketing: marketingSchema.optional(),
}

const createPlanSchema = z.object(planFields).strict()
// The key is the plan's stable code: it is set once.
const updatePlanSchema = z.object({ ...planFields, name: planFields.name.optional() }).omit({ key: true }).strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change' })

/** Why a plan cannot be deleted, or null. */
function deleteRefusal(plan, accountsOnPlan) {
  if (plan.is_default) return { code: 'PLAN_IS_DEFAULT', message: 'The default plan cannot be deleted. Make another plan the default first.' }
  if (accountsOnPlan > 0) {
    return {
      code: 'PLAN_IN_USE',
      message: `${accountsOnPlan} ${accountsOnPlan === 1 ? 'account is' : 'accounts are'} assigned to this plan. Move them to another plan first, or deactivate the plan instead: that stops new assignments.`,
    }
  }
  return null
}

/** Why a plan cannot be deactivated, or null. */
function deactivateRefusal(plan) {
  return plan.is_default
    ? { code: 'PLAN_IS_DEFAULT', message: 'The default plan cannot be deactivated. Make another plan the default first.' }
    : null
}

/** Why an assignment is refused, or null. `plan` is the row being assigned (null clears the assignment). */
function assignRefusal(plan, expiresAt, now = new Date()) {
  if (plan && !isAccountPlan(plan)) return { code: 'NOT_ACCOUNT_PLAN', message: 'Only an account plan can be assigned to an account. Products and team tiers are shown on the pricing section only.' }
  if (plan && !plan.is_active) return { code: 'PLAN_INACTIVE', message: 'This plan is inactive and cannot be assigned. Activate it first.' }
  if (expiresAt && new Date(expiresAt).getTime() <= new Date(now).getTime()) return { code: 'EXPIRY_PAST', message: 'The expiry date must be in the future.' }
  return null
}

module.exports = {
  arePlanLimitsEnforced,
  raisesLimit,
  upgradeHint,
  refusalBody,
  selfCheck,
  publicConfig,
  COUNTER_KEYS,
  FALLBACK_PLAN,
  periodFor,
  periodResetAt,
  isPeriod,
  resolveLimits,
  resolveFeatures,
  effectivePlan,
  allowance,
  businessUse,
  checkBusinessSave,
  capMessage,
  featureMessage,
  createPlanSchema,
  updatePlanSchema,
  deleteRefusal,
  deactivateRefusal,
  assignRefusal,
  defaultRefusal,
  planProblem,
  isAccountPlan,
  isInAppPath,
  resolveMarketing,
  publicPlan,
  byLandingOrder,
  MARKETING_KEYS,
}
