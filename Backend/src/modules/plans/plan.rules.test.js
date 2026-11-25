// Run with: node --test src/modules/plans/plan.rules.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./plan.rules')
const config = require('./plan.config')
const { isCountedResult } = require('./plan.guard')
const { MAX_GALLERY } = require('../profile/profile.media')
const { MAX_NOTICES, MAX_BRANCHES } = require('../profile/profile.bizinfo')

const FREE = { id: 'f', key: 'FREE', name: 'Free', limits: { ai_bio: 10 }, features: {}, is_default: true, is_active: true }
const PRO = { id: 'p', key: 'PRO', name: 'Pro', limits: { ai_bio: 100 }, features: {}, is_default: false, is_active: true }
const NOW = new Date('2026-11-23T06:00:00Z')

test('the config lists only known kinds, and the cap ceilings are the profile code\'s own maxima', () => {
  const byKey = Object.fromEntries(config.LIMITS.map((l) => [l.key, l]))
  assert.deepEqual(config.COUNTER_KEYS, ['ai_bio', 'ai_followup', 'card_scan'])
  assert.deepEqual(config.CAP_KEYS, ['gallery_photos', 'links', 'branches', 'notices'])
  assert.equal(byKey.gallery_photos.ceiling, MAX_GALLERY)
  assert.equal(byKey.branches.ceiling, MAX_BRANCHES)
  assert.equal(byKey.notices.ceiling, MAX_NOTICES)
  assert.equal(byKey.links.ceiling, null)
  for (const item of [...config.LIMITS, ...config.FEATURES]) assert.ok(item.label && item.description, item.key)
  assert.deepEqual(config.FEATURE_KEYS.sort(), ['appointments', 'brochure_pdf', 'contacts_export', 'counter_stand', 'event_badges', 'private_feedback'])
})

test('enforcement is off unless the switch says on', () => {
  const before = process.env.ENFORCE_PLAN_LIMITS
  for (const [value, expected] of [[undefined, false], ['', false], ['false', false], ['0', false], ['off', false], ['true', true], ['TRUE', true], ['1', true], [' on ', true]]) {
    if (value === undefined) delete process.env.ENFORCE_PLAN_LIMITS
    else process.env.ENFORCE_PLAN_LIMITS = value
    assert.equal(config.enforcing(), expected, String(value))
  }
  if (before === undefined) delete process.env.ENFORCE_PLAN_LIMITS
  else process.env.ENFORCE_PLAN_LIMITS = before
})

test('effective plan: assigned while active and not expired, otherwise default, otherwise the allow-all fallback', () => {
  const on = (user, def = FREE) => rules.effectivePlan(user, def, NOW)

  assert.deepEqual(on({ plan: null, plan_expires_at: null }), { plan: FREE, source: 'default', reason: 'none', expires_at: null })
  assert.equal(on({ plan: PRO, plan_expires_at: null }).plan, PRO)
  assert.equal(on({ plan: PRO, plan_expires_at: null }).source, 'assigned')

  const future = new Date(NOW.getTime() + 1000)
  assert.deepEqual(on({ plan: PRO, plan_expires_at: future }), { plan: PRO, source: 'assigned', reason: 'assigned', expires_at: future })

  // Expired at exactly the expiry instant, and after it.
  assert.deepEqual(on({ plan: PRO, plan_expires_at: NOW }), { plan: FREE, source: 'default', reason: 'expired', expires_at: null })
  assert.equal(on({ plan: PRO, plan_expires_at: new Date(NOW.getTime() - 1) }).reason, 'expired')

  // A deactivated plan no longer applies, expired or not.
  assert.equal(on({ plan: { ...PRO, is_active: false }, plan_expires_at: null }).reason, 'inactive')
  assert.equal(on({ plan: { ...PRO, is_active: false }, plan_expires_at: null }).plan, FREE)

  // No default plan: the fallback, which limits nothing.
  const none = on({ plan: null, plan_expires_at: null }, null)
  assert.equal(none.source, 'fallback')
  assert.equal(none.plan, rules.FALLBACK_PLAN)
  assert.equal(on({ plan: PRO, plan_expires_at: NOW }, null).source, 'fallback')
  const limits = rules.resolveLimits(none.plan.limits)
  assert.deepEqual([limits.ai_bio, limits.ai_followup, limits.card_scan, limits.links], [null, null, null, null])
  assert.equal(limits.gallery_photos, MAX_GALLERY)
  assert.ok(Object.values(rules.resolveFeatures(none.plan.features)).every((v) => v === true))
})

test('resolved limits: counters null = no limit, caps never above the system ceiling, junk ignored', () => {
  const limits = rules.resolveLimits({ ai_bio: 3, ai_followup: null, card_scan: 0, gallery_photos: 99, branches: 2, notices: -1, links: 500, made_up: 7 })
  assert.deepEqual(limits, { ai_bio: 3, ai_followup: null, card_scan: 0, gallery_photos: MAX_GALLERY, links: 500, branches: 2, notices: MAX_NOTICES })
  assert.deepEqual(rules.resolveLimits(null).branches, MAX_BRANCHES)
  assert.deepEqual(rules.resolveLimits('x').ai_bio, null)
  assert.deepEqual(rules.resolveLimits({ ai_bio: '5', card_scan: 1.5 }).ai_bio, null)
  assert.deepEqual(rules.resolveFeatures({ appointments: false, brochure_pdf: 'no', nope: false }), {
    appointments: false, private_feedback: true, brochure_pdf: true, event_badges: true, counter_stand: true, contacts_export: true,
  })
})

test('allowance: remaining, over, no limit, and the admin exemption', () => {
  assert.deepEqual(rules.allowance(10, 3), { limit: 10, used: 3, remaining: 7, over: false })
  assert.deepEqual(rules.allowance(10, 10), { limit: 10, used: 10, remaining: 0, over: true })
  assert.deepEqual(rules.allowance(10, 14), { limit: 10, used: 14, remaining: 0, over: true })
  assert.deepEqual(rules.allowance(0, 0), { limit: 0, used: 0, remaining: 0, over: true })
  assert.deepEqual(rules.allowance(null, 50), { limit: null, used: 50, remaining: null, over: false })
  assert.deepEqual(rules.allowance(1, 50, { exempt: true }), { limit: null, used: 50, remaining: null, over: false })
})

test('the period is the calendar month in Nepal (UTC+05:45), also around month and year boundaries', () => {
  // 18:14:59 UTC on the 30th is 23:59:59 in Kathmandu; one second later it is December there.
  assert.equal(rules.periodFor(new Date('2026-11-30T18:14:59Z')), '2026-11')
  assert.equal(rules.periodFor(new Date('2026-11-30T18:15:00Z')), '2026-12')
  // Still October in UTC, already November in Nepal.
  assert.equal(rules.periodFor(new Date('2026-10-31T18:15:00Z')), '2026-11')
  assert.equal(rules.periodFor(new Date('2026-10-31T18:14:59.999Z')), '2026-10')
  // New year.
  assert.equal(rules.periodFor(new Date('2026-12-31T18:14:59Z')), '2026-12')
  assert.equal(rules.periodFor(new Date('2026-12-31T18:15:00Z')), '2027-01')
  // Leap day.
  assert.equal(rules.periodFor(new Date('2028-02-29T18:14:59Z')), '2028-02')
  assert.equal(rules.periodFor(new Date('2028-02-29T18:15:00Z')), '2028-03')

  assert.equal(rules.periodResetAt('2026-11').toISOString(), '2026-11-30T18:15:00.000Z')
  assert.equal(rules.periodResetAt('2026-12').toISOString(), '2026-12-31T18:15:00.000Z')
  // The reset instant is the first instant of the next period, and the one before it is the last of this one.
  for (const period of ['2026-01', '2026-11', '2026-12', '2028-02']) {
    const reset = rules.periodResetAt(period)
    assert.equal(rules.periodFor(new Date(reset.getTime() - 1)), period)
    assert.notEqual(rules.periodFor(reset), period)
  }
  // Agrees with the platform's own time-zone data.
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: config.TIME_ZONE, year: 'numeric', month: '2-digit' })
  for (const at of ['2026-11-30T18:14:59Z', '2026-11-30T18:15:00Z', '2026-06-15T00:00:00Z', '2026-12-31T23:00:00Z']) {
    assert.equal(rules.periodFor(new Date(at)), fmt.format(new Date(at)).slice(0, 7), at)
  }

  assert.equal(rules.isPeriod('2026-11'), true)
  for (const bad of ['2026-13', '2026-00', '2026-1', '26-11', '2026-11-01', '', null, 202611]) assert.equal(rules.isPeriod(bad), false, String(bad))
})

test('saving a plan: only known keys, whole numbers, caps within the system ceiling', () => {
  const base = { key: 'pro', name: ' Pro ' }
  const parsed = rules.createPlanSchema.parse({ ...base, limits: { ai_bio: 5, ai_followup: null, gallery_photos: MAX_GALLERY, links: 20 }, features: { appointments: false } })
  assert.equal(parsed.key, 'PRO')
  assert.equal(parsed.name, 'Pro')
  // null (no limit) is not stored at all.
  assert.deepEqual(parsed.limits, { ai_bio: 5, gallery_photos: MAX_GALLERY, links: 20 })
  assert.deepEqual(parsed.features, { appointments: false })

  const bad = (body) => assert.equal(rules.createPlanSchema.safeParse({ ...base, ...body }).success, false, JSON.stringify(body))
  bad({ limits: { made_up: 1 } })
  bad({ features: { made_up: true } })
  bad({ features: { appointments: 'yes' } })
  bad({ limits: { gallery_photos: MAX_GALLERY + 1 } })
  bad({ limits: { branches: MAX_BRANCHES + 1 } })
  bad({ limits: { notices: MAX_NOTICES + 1 } })
  bad({ limits: { links: config.MAX_OPEN_CAP + 1 } })
  bad({ limits: { ai_bio: -1 } })
  bad({ limits: { ai_bio: 1.5 } })
  bad({ limits: { ai_bio: '5' } })
  bad({ limits: { ai_bio: config.MAX_COUNTER + 1 } })
  bad({ price_monthly: -1 })
  bad({ price_monthly: 99.5 })
  bad({ key: '1PRO' })
  bad({ key: 'P' })
  bad({ key: 'has space' })
  bad({ name: '' })
  bad({ name: 'x'.repeat(61) })
  bad({ is_default: true })
  bad({ is_active: false })

  const message = rules.createPlanSchema.safeParse({ ...base, limits: { gallery_photos: MAX_GALLERY + 1 } }).error.errors[0].message
  assert.match(message, new RegExp(`cannot be more than ${MAX_GALLERY}`))

  // Editing: the key cannot change, an empty body is refused, and a field not sent is left alone.
  assert.equal(rules.updatePlanSchema.safeParse({ key: 'OTHER', name: 'x' }).success, false)
  assert.equal(rules.updatePlanSchema.safeParse({}).success, false)
  assert.deepEqual(rules.updatePlanSchema.parse({ price_monthly: 49900 }), { price_monthly: 49900 })
  assert.deepEqual(rules.updatePlanSchema.parse({ description: '' }), { description: null })
  assert.deepEqual(rules.updatePlanSchema.parse({ limits: {} }), { limits: {} })
})

test('delete, deactivate and assignment rules', () => {
  assert.equal(rules.deleteRefusal({ is_default: true }, 0).code, 'PLAN_IS_DEFAULT')
  assert.equal(rules.deleteRefusal({ is_default: false }, 2).code, 'PLAN_IN_USE')
  assert.match(rules.deleteRefusal({ is_default: false }, 1).message, /1 account is assigned/)
  assert.equal(rules.deleteRefusal({ is_default: false }, 0), null)
  assert.equal(rules.deactivateRefusal({ is_default: true }).code, 'PLAN_IS_DEFAULT')
  assert.equal(rules.deactivateRefusal({ is_default: false }), null)

  assert.equal(rules.assignRefusal({ is_active: false }, null, NOW).code, 'PLAN_INACTIVE')
  assert.equal(rules.assignRefusal({ is_active: true }, NOW, NOW).code, 'EXPIRY_PAST')
  assert.equal(rules.assignRefusal({ is_active: true }, new Date(NOW.getTime() - 86400000), NOW).code, 'EXPIRY_PAST')
  assert.equal(rules.assignRefusal({ is_active: true }, new Date(NOW.getTime() + 1), NOW), null)
  assert.equal(rules.assignRefusal({ is_active: true }, null, NOW), null)
  assert.equal(rules.assignRefusal(null, null, NOW), null)
})

test('a profile save against caps and switches: refused only for going further over', () => {
  const limits = rules.resolveLimits({ gallery_photos: 2, branches: 1, notices: 1 })
  const features = rules.resolveFeatures({ appointments: false, private_feedback: false })
  const use = (b) => rules.businessUse(b)
  const nothing = use(null)
  assert.deepEqual(nothing, { gallery_photos: 0, branches: 0, notices: 0, appointments: false, private_feedback: false })

  const three = { gallery: [{}, {}, {}] }
  assert.deepEqual(rules.checkBusinessSave(use(three), nothing, limits, features), { type: 'cap', key: 'gallery_photos', limit: 2, count: 3 })
  assert.equal(rules.checkBusinessSave(use({ gallery: [{}, {}] }), nothing, limits, features), null)
  // Already holding three (from before the cap): keeping or reducing is fine, a fourth is not.
  assert.equal(rules.checkBusinessSave(use(three), use(three), limits, features), null)
  assert.equal(rules.checkBusinessSave(use({ gallery: [{}, {}, {}, {}] }), use(three), limits, features).key, 'gallery_photos')
  assert.equal(rules.checkBusinessSave(use({ branches: [{}, {}] }), nothing, limits, features).key, 'branches')
  assert.equal(rules.checkBusinessSave(use({ notices: [{}, {}] }), nothing, limits, features).key, 'notices')

  assert.deepEqual(rules.checkBusinessSave(use({ appointments: { enabled: true } }), nothing, limits, features), { type: 'feature', key: 'appointments' })
  assert.deepEqual(rules.checkBusinessSave(use({ feedback_enabled: true }), nothing, limits, features), { type: 'feature', key: 'private_feedback' })
  // Already on: not refused. Services listed but switched off: not refused.
  assert.equal(rules.checkBusinessSave(use({ appointments: { enabled: true } }), use({ appointments: { enabled: true } }), limits, features), null)
  assert.equal(rules.checkBusinessSave(use({ appointments: { enabled: false, services: ['x'] } }), nothing, limits, features), null)
  // A plan that allows it all.
  assert.equal(rules.checkBusinessSave(use({ gallery: Array(8).fill({}), appointments: { enabled: true }, feedback_enabled: true }), nothing, rules.resolveLimits({}), rules.resolveFeatures({})), null)

  assert.match(rules.capMessage('branches', 1, 'Free'), /Free.*up to 1 branches/)
  assert.match(rules.featureMessage('appointments', 'Free'), /Appointment Requests is not included in your plan \(Free\)/)
})

test('only a real AI result is counted', () => {
  const res = (statusCode) => ({ statusCode })
  assert.equal(isCountedResult('ai_bio', res(200), { success: true, data: { bio: 'x' } }), true)
  assert.equal(isCountedResult('ai_bio', res(502), { success: false }), false)
  assert.equal(isCountedResult('ai_bio', res(200), { success: false }), false)
  assert.equal(isCountedResult('ai_bio', res(200), undefined), false)
  assert.equal(isCountedResult('ai_followup', res(200), { success: true, data: { provider: 'groq' } }), true)
  assert.equal(isCountedResult('ai_followup', res(200), { success: true, data: { provider: 'template' } }), false)
  assert.equal(isCountedResult('card_scan', res(200), { success: true, data: { name: 'x' } }), true)
  assert.equal(isCountedResult('card_scan', res(422), { success: false, code: 'CARD_SCAN_EMPTY' }), false)
})

/* ── Kinds, the landing page text and the public payload ──────────────────── */

const { LANDING_PLANS } = require('./plan.landing-seed')

test('only an ACCOUNT plan applies to an account, is assignable or can be the default', () => {
  const PACK = { ...PRO, key: 'PACK', kind: 'PRODUCT' }
  const TIER = { ...PRO, key: 'TIER', kind: 'TEAM' }
  for (const entry of [PACK, TIER]) {
    // Assigned around the rules: ignored, the default applies.
    const result = rules.effectivePlan({ plan: entry, plan_expires_at: null }, FREE, NOW)
    assert.equal(result.plan, FREE)
    assert.equal(result.source, 'default')
    // A pricing entry marked default is ignored too.
    assert.equal(rules.effectivePlan({ plan: null }, { ...entry, is_default: true }, NOW).source, 'fallback')
    assert.equal(rules.assignRefusal(entry, null, NOW).code, 'NOT_ACCOUNT_PLAN')
    assert.equal(rules.defaultRefusal(entry).code, 'NOT_ACCOUNT_PLAN')
    assert.equal(rules.planProblem({ ...entry, billing: 'MONTHLY', price_monthly: 1, price_yearly: 0, is_default: true }).code, 'NOT_ACCOUNT_PLAN')
  }
  assert.equal(rules.effectivePlan({ plan: { ...PRO, kind: 'ACCOUNT' }, plan_expires_at: null }, FREE, NOW).source, 'assigned')
  assert.equal(rules.defaultRefusal({ ...PRO, kind: 'ACCOUNT' }), null)
  assert.equal(rules.defaultRefusal({ ...PRO, kind: 'ACCOUNT', is_active: false }).code, 'PLAN_INACTIVE')
  assert.equal(rules.assignRefusal({ ...PRO, kind: 'ACCOUNT' }, null, NOW), null)
})

test('free billing needs a price of 0', () => {
  const plan = { kind: 'ACCOUNT', billing: 'FREE', price_monthly: 0, price_yearly: 0, is_default: false }
  assert.equal(rules.planProblem(plan), null)
  assert.equal(rules.planProblem({ ...plan, price_monthly: 100 }).code, 'FREE_HAS_PRICE')
  assert.equal(rules.planProblem({ ...plan, price_yearly: 100 }).code, 'FREE_HAS_PRICE')
  assert.equal(rules.planProblem({ ...plan, billing: 'CUSTOM', price_monthly: 100 }), null)
})

test('a button target is an in-app path and nothing else', () => {
  for (const good of ['/', '/register', '/printing-order', '/#pricing', '/u/aarav?src=qr', '/a/b-c_d.e~f']) assert.equal(rules.isInAppPath(good), true, good)
  for (const bad of [
    'https://evil.example', 'http://evil.example', '//evil.example', '///evil.example', 'javascript:alert(1)', 'JAVASCRIPT:alert(1)',
    '/\\evil.example', '\\\\evil.example', 'register', '', ' /register', '/a b', '/a\nb', '/x:y', 'mailto:a@b.c', 'data:text/html,x',
    `/${'a'.repeat(config.MARKETING_MAX.href)}`, null, undefined, 5,
  ]) assert.equal(rules.isInAppPath(bad), false, String(bad))

  const withHref = (cta_href) => rules.createPlanSchema.safeParse({ key: 'PRO', name: 'Pro', marketing: { cta_href } })
  assert.equal(withHref('/register').success, true)
  assert.equal(withHref('').success, true)
  for (const bad of ['https://evil.example', '//evil.example', 'javascript:alert(1)']) {
    const result = withHref(bad)
    assert.equal(result.success, false, bad)
    assert.match(result.error.errors[0].message, /path inside the app/)
  }
})

test('the new fields: enums, and landing page text trimmed and capped', () => {
  const base = { key: 'PRO', name: 'Pro' }
  const parsed = rules.createPlanSchema.parse({
    ...base, kind: 'TEAM', billing: 'PER_MEMBER', badge: 'COMING_SOON', show_on_landing: true, sort_order: 4,
    marketing: { name_ne: '  प्रो ', description_ne: '', features_en: [' One ', 'Two'], features_ne: [], cta_en: 'Go', cta_ne: null, cta_href: '/register' },
  })
  assert.deepEqual([parsed.kind, parsed.billing, parsed.badge, parsed.show_on_landing, parsed.sort_order], ['TEAM', 'PER_MEMBER', 'COMING_SOON', true, 4])
  // Trimmed, and the empty ones are not stored.
  assert.deepEqual(parsed.marketing, { name_ne: 'प्रो', features_en: ['One', 'Two'], cta_en: 'Go', cta_href: '/register' })
  assert.equal(rules.createPlanSchema.parse({ ...base, badge: null }).badge, null)

  const M = config.MARKETING_MAX
  const bad = (body) => assert.equal(rules.createPlanSchema.safeParse({ ...base, ...body }).success, false, JSON.stringify(body).slice(0, 80))
  bad({ kind: 'OTHER' })
  bad({ billing: 'WEEKLY' })
  bad({ badge: 'HOT' })
  bad({ show_on_landing: 1 })
  bad({ sort_order: -1 })
  bad({ sort_order: 1.5 })
  bad({ description: 'x'.repeat(M.description + 1) })
  bad({ marketing: { unknown: 'x' } })
  bad({ marketing: { name_ne: 'x'.repeat(M.name + 1) } })
  bad({ marketing: { description_ne: 'x'.repeat(M.description + 1) } })
  bad({ marketing: { features_en: Array(M.features + 1).fill('line') } })
  bad({ marketing: { features_ne: ['x'.repeat(M.feature + 1)] } })
  bad({ marketing: { features_en: ['ok', '   '] } })
  bad({ marketing: { features_en: 'one line' } })
  bad({ marketing: { cta_en: 'x'.repeat(M.cta + 1) } })
  bad({ marketing: { cta_ne: 'x'.repeat(M.cta + 1) } })
  assert.equal(rules.createPlanSchema.safeParse({ ...base, marketing: { features_en: Array(M.features).fill('x'.repeat(M.feature)), name_ne: 'x'.repeat(M.name), cta_en: 'x'.repeat(M.cta) } }).success, true)
})

test('the public payload has the public fields and nothing else', () => {
  const row = {
    id: 'secret-id', key: 'PRO', kind: 'ACCOUNT', billing: 'MONTHLY', name: 'Pro', description: null, price_monthly: 19900, price_yearly: 0,
    limits: { ai_bio: 100 }, features: { appointments: false }, badge: 'COMING_SOON', show_on_landing: true, is_default: true, is_active: true, sort_order: 2,
    marketing: { name_ne: 'प्रो', features_en: ['One', 5, '', '  '], cta_href: 'https://evil.example', extra: 'x' },
    created_at: new Date(), updated_at: new Date(), users: [{ id: 'u' }],
  }
  const out = rules.publicPlan(row)
  assert.deepEqual(Object.keys(out).sort(), ['badge', 'billing', 'description', 'features', 'key', 'kind', 'limits', 'marketing', 'name', 'price_monthly', 'price_yearly'])
  assert.deepEqual(Object.keys(out.marketing).sort(), [...rules.MARKETING_KEYS].sort())
  assert.deepEqual(out, {
    key: 'PRO', kind: 'ACCOUNT', billing: 'MONTHLY', name: 'Pro', description: '', price_monthly: 19900, price_yearly: 0, badge: 'COMING_SOON',
    marketing: { name_ne: 'प्रो', description_ne: '', features_en: ['One'], features_ne: [], cta_en: '', cta_ne: '', cta_href: '' },
    limits: rules.resolveLimits(row.limits),
    features: rules.resolveFeatures(row.features),
  })
  // Unknown stored values fall back to safe ones.
  const odd = rules.publicPlan({ ...row, kind: 'X', billing: 'Y', badge: 'Z', marketing: 'nope' })
  assert.deepEqual([odd.kind, odd.billing, odd.badge, odd.marketing.features_en], ['ACCOUNT', 'MONTHLY', null, []])

  // Order: sort_order, then name.
  const order = [{ name: 'Pro', sort_order: 2 }, { name: 'Zed', sort_order: 1 }, { name: 'Alpha', sort_order: 2 }, { name: 'Free', sort_order: 0 }]
  assert.deepEqual(order.sort(rules.byLandingOrder).map((p) => p.name), ['Free', 'Zed', 'Alpha', 'Pro'])
})

test('the landing page seed: six entries, both languages filled, and every one passes the save rules', () => {
  assert.deepEqual(
    LANDING_PLANS.map((p) => [p.key, p.kind, p.billing, p.price_monthly, p.price_yearly, p.badge, p.is_default, p.sort_order]),
    [
      ['FREE', 'ACCOUNT', 'FREE', 0, 0, null, true, 0],
      ['PRINT_PACK', 'PRODUCT', 'ONE_TIME', 79900, 0, 'BEST_VALUE', false, 1],
      ['PRO', 'ACCOUNT', 'MONTHLY', 19900, 0, 'COMING_SOON', false, 2],
      ['TEAM_STARTER', 'TEAM', 'PER_MEMBER', 14900, 11900, 'COMING_SOON', false, 3],
      ['TEAM_GROWTH', 'TEAM', 'PER_MEMBER', 24900, 19900, 'COMING_SOON', false, 4],
      ['TEAM_ENTERPRISE', 'TEAM', 'CUSTOM', 0, 0, 'COMING_SOON', false, 5],
    ],
  )
  const DEVANAGARI = /[ऀ-ॿ]/
  for (const plan of LANDING_PLANS) {
    assert.equal(plan.show_on_landing, true)
    const m = plan.marketing
    assert.ok(plan.name && plan.description && m.name_ne && m.description_ne && m.cta_en && m.cta_ne, plan.key)
    assert.ok(m.features_en.length >= 5 && m.features_en.length === m.features_ne.length, plan.key)
    assert.ok(DEVANAGARI.test(m.description_ne) && DEVANAGARI.test(m.cta_ne) && m.features_ne.every((line) => DEVANAGARI.test(line)), plan.key)
    assert.ok(!DEVANAGARI.test(plan.description) && m.features_en.every((line) => !DEVANAGARI.test(line)), plan.key)
    assert.equal(m.cta_href, '/register')
    // Exactly what an admin could have typed into the dialog.
    const { is_default: _isDefault, ...body } = plan
    const parsed = rules.createPlanSchema.safeParse(body)
    assert.equal(parsed.success, true, `${plan.key}: ${parsed.success ? '' : parsed.error.errors[0].message}`)
    assert.deepEqual(parsed.data.marketing, m)
    assert.equal(rules.planProblem(plan), null)
    if (plan.kind !== 'ACCOUNT') assert.deepEqual([plan.limits, plan.features], [{}, {}])
  }
  // The annual figures are what the page's Annual toggle showed: 20% off, rounded to the rupee.
  for (const plan of LANDING_PLANS.filter((p) => p.price_yearly)) assert.equal(plan.price_yearly, Math.round((plan.price_monthly / 100) * 0.8) * 100)
  assert.deepEqual(LANDING_PLANS.filter((p) => p.kind === 'ACCOUNT').map((p) => p.limits), [{ ai_bio: 10, ai_followup: 10, card_scan: 5 }, { ai_bio: 100, ai_followup: 200, card_scan: 100 }])
  assert.equal(LANDING_PLANS.filter((p) => p.is_default).length, 1)
})
