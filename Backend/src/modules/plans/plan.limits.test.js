// Run with: node --test src/modules/plans/plan.limits.test.js
// Enforcement readiness, with no database: the upgrade hint, the shape of a refusal, the
// start-up self-check and the public projection of a plan.
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./plan.rules')
const { LIMITS, FEATURES, FEATURE_KEYS } = require('./plan.config')
const { isPurchasable } = require('./plan.purchase.rules')

const LIMIT_KEYS = LIMITS.map((l) => l.key)
const ALL_KEYS = [...LIMIT_KEYS, ...FEATURE_KEYS]

const plan = (over = {}) => ({
  id: over.key || 'id', key: 'PLUS', name: 'Plus', kind: 'ACCOUNT', billing: 'MONTHLY', badge: null, price_monthly: 9900, price_yearly: 0,
  is_active: true, is_default: false, sort_order: 5, limits: {}, features: {}, marketing: {}, ...over,
})
const allOff = Object.fromEntries(FEATURE_KEYS.map((key) => [key, false]))
const allTwo = Object.fromEntries(LIMIT_KEYS.map((key) => [key, 2]))
const onFree = { plan_id: 'FREE', limits: rules.resolveLimits(allTwo), features: rules.resolveFeatures(allOff) }

test('arePlanLimitsEnforced follows ENFORCE_PLAN_LIMITS on every call', () => {
  const before = process.env.ENFORCE_PLAN_LIMITS
  try {
    for (const [value, expected] of [['true', true], ['1', true], ['on', true], ['YES', true], ['false', false], ['0', false], ['', false], [undefined, false], ['maybe', false]]) {
      if (value === undefined) delete process.env.ENFORCE_PLAN_LIMITS
      else process.env.ENFORCE_PLAN_LIMITS = value
      assert.equal(rules.arePlanLimitsEnforced(), expected, String(value))
      assert.equal(require('./plan.guard').arePlanLimitsEnforced(), expected, `guard: ${value}`)
    }
  } finally {
    if (before === undefined) delete process.env.ENFORCE_PLAN_LIMITS
    else process.env.ENFORCE_PLAN_LIMITS = before
  }
})

test('raisesLimit: more is more, no limit beats any number, and nothing beats no limit', () => {
  assert.equal(rules.raisesLimit(5, 2), true)
  assert.equal(rules.raisesLimit(2, 2), false)
  assert.equal(rules.raisesLimit(1, 2), false)
  assert.equal(rules.raisesLimit(null, 2), true)
  assert.equal(rules.raisesLimit(null, 0), true)
  assert.equal(rules.raisesLimit(9, null), false)
  assert.equal(rules.raisesLimit(null, null), false)
})

test('upgradeHint, for EVERY key of plan.config.js: the cheapest plan on sale that helps, or null', () => {
  const plus = plan({ key: 'PLUS', name: 'Plus', price_monthly: 9900, limits: Object.fromEntries(LIMIT_KEYS.map((k) => [k, 5])), features: {}, marketing: { name_ne: 'प्लस' } })
  const max = plan({ key: 'MAX', name: 'Max', price_monthly: 29900, limits: {}, features: {} })
  const same = plan({ key: 'SAME', name: 'Same', price_monthly: 100, limits: allTwo, features: allOff })

  for (const key of ALL_KEYS) {
    const isLimit = LIMIT_KEYS.includes(key)
    // Nothing on sale, or nothing that helps: no hint.
    assert.equal(rules.upgradeHint(key, onFree, []), null, key)
    assert.equal(rules.upgradeHint(key, onFree, [same]), null, `${key}: a cheaper plan that does not raise it is not suggested`)
    // The cheapest that helps, whatever order the plans arrive in.
    for (const list of [[plus, max, same], [max, same, plus]]) {
      const hint = rules.upgradeHint(key, onFree, list)
      assert.equal(hint.key, 'PLUS', key)
      assert.deepEqual(Object.keys(hint).sort(), isLimit ? ['key', 'limit', 'name', 'name_ne', 'price_monthly'] : ['key', 'name', 'name_ne', 'price_monthly'], key)
      assert.deepEqual([hint.name, hint.name_ne, hint.price_monthly], ['Plus', 'प्लस', 9900])
    }
    // The plan the account is already on is never the suggestion.
    assert.equal(rules.upgradeHint(key, { ...onFree, plan_id: 'PLUS' }, [plus]), null, key)
    // An account that already has no limit / has the switch on needs no upgrade.
    const unlimited = { plan_id: 'X', limits: rules.resolveLimits({}), features: rules.resolveFeatures({}) }
    if (!isLimit || unlimited.limits[key] === null) assert.equal(rules.upgradeHint(key, unlimited, [plus, max]), null, key)
  }

  // What the suggested plan allows is in the hint: a number, or null for no limit.
  assert.equal(rules.upgradeHint('ai_bio', onFree, [plus]).limit, 5)
  assert.equal(rules.upgradeHint('ai_bio', onFree, [max]).limit, null)
  // A cap is never suggested above the product's own ceiling.
  const ceiling = LIMITS.find((l) => l.key === 'notices').ceiling
  assert.equal(rules.upgradeHint('notices', onFree, [max]).limit, ceiling)
  assert.equal(rules.upgradeHint('notices', { ...onFree, limits: { ...onFree.limits, notices: ceiling } }, [max]), null, 'already at the ceiling: nothing raises it')
  // A switch: only a plan that has it on helps.
  const without = plan({ key: 'LITE', price_monthly: 100, features: { appointments: false } })
  assert.equal(rules.upgradeHint('appointments', onFree, [without, max]).key, 'MAX')
  // Same price: the landing order decides, then the name.
  const a = plan({ key: 'A', name: 'Alpha', sort_order: 3 })
  const b = plan({ key: 'B', name: 'Beta', sort_order: 1 })
  assert.equal(rules.upgradeHint('ai_bio', onFree, [a, b]).key, 'B')
  // Pricing-page entries and unknown keys never produce a hint.
  assert.equal(rules.upgradeHint('ai_bio', onFree, [plan({ kind: 'TEAM' }), plan({ kind: 'PRODUCT' })]), null)
  assert.equal(rules.upgradeHint('nope', onFree, [max]), null)
  assert.equal(rules.upgradeHint('ai_bio', onFree, null), null)
  assert.equal(rules.upgradeHint('ai_bio', null, [max]), null, 'no known current limit: nothing to raise')
})

test('a refusal has the same fields whatever was refused', () => {
  const KEYS = ['code', 'feature', 'kind', 'limit', 'message', 'plan', 'plan_key', 'resets_at', 'success', 'upgrade', 'used']
  const free = { name: 'Free', key: 'FREE' }
  const limit = rules.refusalBody({ code: 'PLAN_LIMIT', key: 'ai_bio', used: 10, limit: 10, resetsAt: new Date('2026-11-30T18:15:00Z'), plan: free, upgrade: { key: 'PRO' }, message: 'm' })
  assert.deepEqual(Object.keys(limit).sort(), KEYS)
  assert.deepEqual(limit, { success: false, code: 'PLAN_LIMIT', message: 'm', feature: 'ai_bio', kind: 'counter', used: 10, limit: 10, resets_at: '2026-11-30T18:15:00.000Z', plan: 'Free', plan_key: 'FREE', upgrade: { key: 'PRO' } })
  const cap = rules.refusalBody({ code: 'PLAN_CAP', key: 'links', used: 3, limit: 3, plan: free, message: 'm' })
  assert.deepEqual(Object.keys(cap).sort(), [...KEYS, 'cap'].sort())
  assert.deepEqual([cap.kind, cap.cap, cap.feature, cap.resets_at, cap.upgrade], ['cap', 'links', 'links', null, null])
  const feature = rules.refusalBody({ code: 'PLAN_FEATURE', key: 'brochure_pdf', plan: free, message: 'm' })
  assert.deepEqual(Object.keys(feature).sort(), KEYS)
  assert.deepEqual([feature.kind, feature.used, feature.limit, feature.resets_at, feature.upgrade], ['feature', null, null, null, null])
})

test('self-check: one warning per limit or switch that neither the default plan nor a plan on sale sets', () => {
  const free = plan({ key: 'FREE', billing: 'FREE', price_monthly: 0, is_default: true, limits: { ai_bio: 10 }, features: { appointments: true } })
  const pro = plan({ key: 'PRO', limits: { card_scan: 100, links: 0 }, features: { brochure_pdf: false } })
  const soon = plan({ key: 'SOON', badge: 'COMING_SOON', limits: allTwo, features: allOff })
  const team = plan({ key: 'TEAM', kind: 'TEAM', billing: 'PER_MEMBER', limits: allTwo, features: allOff })
  const inactive = plan({ key: 'OLD', is_active: false, limits: allTwo, features: allOff })

  const warnings = rules.selfCheck([free, pro, soon, team, inactive], isPurchasable)
  const set = ['ai_bio', 'card_scan', 'links', 'appointments', 'brochure_pdf']
  assert.deepEqual(warnings.map((w) => w.key).sort(), ALL_KEYS.filter((key) => !set.includes(key)).sort(), 'a plan that is Coming Soon, a team tier or inactive sets nothing')
  for (const warning of warnings) {
    assert.match(warning.code, /^(LIMIT|FEATURE)_NOT_SET$/)
    assert.ok(warning.message.includes(`"${warning.key}"`), warning.message)
  }
  // Everything set: nothing to say.
  assert.deepEqual(rules.selfCheck([plan({ is_default: true, limits: allTwo, features: allOff })], isPurchasable), [])
  // A limit of 0 and a switch that is on both count as set.
  assert.deepEqual(rules.selfCheck([plan({ is_default: true, limits: Object.fromEntries(LIMIT_KEYS.map((k) => [k, 0])), features: Object.fromEntries(FEATURE_KEYS.map((k) => [k, true])) })]), [])
  // No default plan is said first; every key is then unset.
  const none = rules.selfCheck([], isPurchasable)
  assert.equal(none[0].code, 'NO_DEFAULT_PLAN')
  assert.equal(none.length, 1 + ALL_KEYS.length)
  // Bad input never throws.
  for (const bad of [null, undefined, 'x', [null, undefined], [{}]]) assert.ok(Array.isArray(rules.selfCheck(bad, () => { throw new Error('boom') })))
})

test('the public projection: config keys only, resolved, and no internal field', () => {
  const row = {
    id: 'secret-id', key: 'PRO', kind: 'ACCOUNT', billing: 'MONTHLY', name: 'Pro', description: 'd', price_monthly: 19900, price_yearly: 0,
    limits: { ai_bio: 100, notices: 99, secret_limit: 7, links: 'many' }, features: { appointments: false, hidden_switch: true },
    badge: null, show_on_landing: true, is_default: true, is_active: true, sort_order: 2, marketing: {},
    created_at: new Date(), updated_at: new Date(), users: [{ id: 'u', email: 'a@b.c' }], plan_note: 'internal',
  }
  const out = rules.publicPlan(row)
  assert.deepEqual(Object.keys(out.limits).sort(), [...LIMIT_KEYS].sort())
  assert.deepEqual(Object.keys(out.features).sort(), [...FEATURE_KEYS].sort())
  assert.equal(out.limits.ai_bio, 100)
  assert.equal(out.limits.notices, LIMITS.find((l) => l.key === 'notices').ceiling, 'never above the product ceiling')
  assert.equal(out.limits.links, null, 'a value that is not a whole number is no limit')
  assert.equal(out.features.appointments, false)
  const text = JSON.stringify(out)
  for (const hidden of ['secret-id', 'secret_limit', 'hidden_switch', 'is_default', 'is_active', 'sort_order', 'show_on_landing', 'created_at', 'updated_at', 'users', 'plan_note', 'internal', 'a@b.c']) {
    assert.ok(!text.includes(hidden), hidden)
  }
  // Entries that are not account plans carry no limits at all, whatever is stored on the row.
  for (const kind of ['PRODUCT', 'TEAM']) {
    const entry = rules.publicPlan({ ...row, kind })
    assert.deepEqual([entry.limits, entry.features], [null, null], kind)
  }

  const config = rules.publicConfig()
  assert.deepEqual(Object.keys(config).sort(), ['features', 'limits'])
  assert.deepEqual(config.limits.map((l) => Object.keys(l).sort()), LIMITS.map(() => ['key', 'kind', 'label', 'unit']))
  assert.deepEqual(config.features.map((f) => Object.keys(f).sort()), FEATURES.map(() => ['key', 'label']))
  assert.deepEqual(config.limits.map((l) => l.key), LIMIT_KEYS)
  assert.deepEqual(config.features.map((f) => f.key), FEATURE_KEYS)
})
