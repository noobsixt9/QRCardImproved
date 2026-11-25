/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/plans/plan.enforcement.integration.test.js
 *
 * Is it safe to switch ENFORCE_PLAN_LIMITS on? This file walks EVERY limit and switch of
 * plan.config.js through the real app (its own port: PLAN_LIMITS_TEST_PORT, default 5143) and
 * holds, for each one:
 *   - ON: over-limit use is refused with the one refusal shape, naming the cheapest plan on sale
 *     that would lift it (or null when none is on sale);
 *   - OFF: nothing is refused;
 *   - admins are never refused; a paid plan that has lapsed falls back to the default plan;
 *   - a use is counted once when it succeeds and not at all when it fails;
 *   - N requests racing for the last place: exactly one gets it.
 * A switch that only the app can apply (`enforced_on: 'app'`) has no server route to refuse; the
 * test holds that the account is TOLD it is off (GET /plans/me), which is all the server can do.
 *
 * The switch is set inside this process only. The AI provider is never called (a fake client).
 * It creates three throwaway plans (L<tag>_…), lends the default flag to one of them for the
 * length of the run and puts it back; every plan, account, link and counter it makes is deleted.
 * Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const PORT = Number(process.env.PLAN_LIMITS_TEST_PORT || 5143)
const BASE = `http://127.0.0.1:${PORT}`
const tag = crypto.randomBytes(4).toString('hex')
const K = (name) => `L${tag}_${name}`.toUpperCase()
const madeUsers = []

const ai = { calls: 0, mode: 'ok' }
const fakeGroq = {
  chat: {
    completions: {
      create: async (request) => {
        ai.calls += 1
        if (ai.mode === 'fail') throw new Error('provider down (test)')
        const vision = Array.isArray(request.messages?.[1]?.content)
        return { choices: [{ message: { content: vision ? JSON.stringify({ name: 'Ram Thapa', phone: '9800000000' }) : 'A warm, specific piece of text.' } }] }
      },
    },
  },
}

const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const enforce = (on) => { process.env.ENFORCE_PLAN_LIMITS = on ? 'true' : 'false' }
const REFUSAL_KEYS = ['code', 'feature', 'kind', 'limit', 'message', 'plan', 'plan_key', 'resets_at', 'success', 'upgrade', 'used']
// What the default plan of this run allows of everything.
const LIMIT = 2

test('plan enforcement readiness: every limit and switch, on and off', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  require('../../config/groq').getGroqClient = () => fakeGroq
  require('../../middleware/rateLimiter').aiLimiter = (_req, _res, next) => next()
  if (!process.env.APP_BASE_URL) process.env.APP_BASE_URL = BASE
  const prisma = require('../../config/db')
  const { signToken } = require('../../utils/jwt')
  const usage = require('./plan.usage')
  const rules = require('./plan.rules')
  const readiness = require('./plan.readiness')
  const { LIMITS, FEATURES, COUNTER_KEYS, CAP_KEYS, FEATURE_KEYS } = require('./plan.config')
  const app = require('../../app')

  const endPlansTurn = await require('./plan.test-lock').takePlansTurn(prisma)
  const realCounters = () => prisma.usageCounter.count({ where: { user: { email: { not: { endsWith: '@qrcard.test' } } } } })
  const before = { plans: await prisma.plan.count(), counters: await realCounters() }
  const defaultBefore = await prisma.plan.findFirst({ where: { is_default: true }, select: { id: true } })
  const existingBefore = await prisma.plan.findMany({ orderBy: { key: 'asc' } })
  const envBefore = Object.fromEntries(['ENFORCE_PLAN_LIMITS', 'ESEWA_SECRET_KEY', 'ESEWA_PRODUCT_CODE', 'ESEWA_MODE', 'KHALTI_SECRET_KEY', 'KHALTI_MODE', 'BANK_NAME', 'BANK_ACCOUNT_NUMBER', 'RESEND_API_KEY'].map((key) => [key, process.env[key]]))
  const server = await new Promise((resolve) => { const s = app.listen(PORT, '127.0.0.1', () => resolve(s)) })

  /* ── The three plans of this run ── */
  const LIMIT_KEYS = LIMITS.map((l) => l.key)
  const every = (keys, value) => Object.fromEntries(keys.map((key) => [key, value]))
  // The default plan: LIMIT of everything, every switch off.
  const free = await prisma.plan.create({ data: { key: K('FREE'), name: 'Limits Free', kind: 'ACCOUNT', billing: 'FREE', price_monthly: 0, sort_order: 990, limits: every(LIMIT_KEYS, LIMIT), features: every(FEATURE_KEYS, false) } })
  // On sale, one paisa: raises some limits and switches some features on, not all.
  const PLUS_RAISES = ['ai_bio', 'ai_followup', 'gallery_photos', 'links', 'notices']
  const PLUS_ENABLES = ['appointments', 'brochure_pdf', 'event_badges', 'contacts_export']
  const plus = await prisma.plan.create({
    data: {
      key: K('PLUS'), name: 'Limits Plus', kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 1, sort_order: 991, marketing: { name_ne: 'लिमिट्स प्लस' },
      limits: { ...every(LIMIT_KEYS, LIMIT), ai_bio: 5, gallery_photos: 4, links: 5, notices: 3, ai_followup: 50 },
      features: { ...every(FEATURE_KEYS, false), ...every(PLUS_ENABLES, true) },
    },
  })
  // On sale, two paisa: no limits, everything on. (Cheaper than any real plan, so the hints below are stable.)
  const max = await prisma.plan.create({ data: { key: K('MAX'), name: 'Limits Max', kind: 'ACCOUNT', billing: 'MONTHLY', price_monthly: 2, sort_order: 992, limits: {}, features: {} } })
  await prisma.$transaction([
    prisma.plan.updateMany({ where: { is_default: true, id: { not: free.id } }, data: { is_default: false } }),
    prisma.plan.update({ where: { id: free.id }, data: { is_default: true } }),
  ])
  const hintKeyFor = (key) => ([...PLUS_RAISES, ...PLUS_ENABLES].includes(key) ? plus.key : max.key)

  async function makeUser(label, { role = 'USER', plan = null, expires = null } = {}) {
    const username = `lim${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: {
        email: `${username}@qrcard.test`, username, role, is_verified: true, plan_id: plan?.id || null, plan_expires_at: expires,
        profile: { create: { full_name: `Test ${label}`, job_title: 'Tester', profile_type: 'BUSINESS', notification_prefs: QUIET } },
      },
    })
    madeUsers.push(user.id)
    return { ...user, token: signToken(user) }
  }

  async function call(user, method, path, body) {
    const headers = user ? { Authorization: `Bearer ${user.token}` } : {}
    let payload
    if (body instanceof FormData) payload = body
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
    const res = await fetch(`${BASE}${path}`, { method, headers, body: payload })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  const png = await require('sharp')({ create: { width: 40, height: 24, channels: 3, background: '#ffffff' } }).png().toBuffer()
  const cardPhoto = () => { const form = new FormData(); form.append('image', new Blob([png], { type: 'image/png' }), 'card.png'); return form }

  /* ── A business as a profile stores it, with `n` of each capped list ── */
  const photos = (user, n) => Array.from({ length: n }, (_, i) => ({ url: `${process.env.APP_BASE_URL.replace(/\/+$/, '')}/uploads/gallery/${user.id}-17000000000${String(i).padStart(2, '0')}-${'0123456789ab'}.webp` }))
  const branches = (n) => Array.from({ length: n }, (_, i) => ({ id: `b${i + 1}`, name: `Branch ${i + 1}`, address: 'Kathmandu' }))
  const notices = (n) => Array.from({ length: n }, (_, i) => ({ id: `n${i + 1}`, kind: 'OFFER', title: `Notice ${i + 1}`, ends_on: '2031-01-01' }))
  // Every save carries the whole lists, so a save of one never removes another.
  const business = (user, over = {}) => ({ business: { gallery: photos(user, over.gallery_photos ?? LIMIT), branches: branches(over.branches ?? LIMIT), notices: notices(over.notices ?? LIMIT), ...(over.extra || {}) } })

  /** Puts an account exactly AT the default plan's limit of everything, without going through the guards. */
  async function fill(user, upTo = LIMIT) {
    for (const key of COUNTER_KEYS) for (let i = 0; i < upTo; i += 1) await usage.consume(user.id, key)
    await prisma.profileLink.createMany({ data: Array.from({ length: upTo }, (_, i) => ({ user_id: user.id, title: `Link ${i + 1}`, url: `https://example.com/${i}`, position: i })) })
    await prisma.profile.update({ where: { user_id: user.id }, data: { business: business(user, { gallery_photos: upTo, branches: upTo, notices: upTo }).business } })
    return user
  }

  /**
   * ONE MORE use of each limit, and switching each switch on. `allowed(res)` / `refused(res)`
   * read the answer; a soft limit (ai_followup) still answers 200, with the refusal inside.
   */
  const hard = (okStatus, status, code) => ({
    allowed: (res) => res.status === okStatus,
    refusal: (res) => (res.status === status && res.body?.code === code ? res.body : null),
  })
  const USE = {
    ai_bio: { run: (u) => call(u, 'POST', '/api/ai/bio'), ...hard(200, 429, 'PLAN_LIMIT') },
    ai_followup: {
      run: (u) => call(u, 'POST', '/api/ai/followup', { name: 'Sita Rai' }),
      allowed: (res) => res.status === 200 && res.body.data.provider === 'groq' && res.body.data.plan_limit === undefined,
      // Soft: the built-in template is sent instead, and the answer carries the refusal.
      refusal: (res) => (res.status === 200 && res.body.data.provider === 'template' && res.body.data.plan_limit ? { success: false, message: '', ...res.body.data.plan_limit } : null),
    },
    card_scan: { run: (u) => call(u, 'POST', '/api/contacts/scan-card', cardPhoto()), ...hard(200, 429, 'PLAN_LIMIT') },
    links: { run: (u) => call(u, 'POST', '/api/links', { title: 'One more', url: 'example.org' }), ...hard(201, 400, 'PLAN_CAP') },
    branches: { run: (u) => call(u, 'PUT', '/api/profile/draft', business(u, { branches: LIMIT + 1 })), ...hard(200, 400, 'PLAN_CAP') },
    notices: { run: (u) => call(u, 'PUT', '/api/profile', business(u, { notices: LIMIT + 1 })), ...hard(200, 400, 'PLAN_CAP') },
    appointments: { run: (u) => call(u, 'PUT', '/api/profile/draft', business(u, { extra: { appointments: { enabled: true } } })), ...hard(200, 403, 'PLAN_FEATURE') },
    private_feedback: { run: (u) => call(u, 'PUT', '/api/profile', business(u, { extra: { feedback_enabled: true } })), ...hard(200, 403, 'PLAN_FEATURE') },
    // Last of the profile saves: no later save then drops a photo (the files named here do not exist).
    gallery_photos: { run: (u) => call(u, 'PUT', '/api/profile/draft', business(u, { gallery_photos: LIMIT + 1 })), ...hard(200, 400, 'PLAN_CAP') },
    // Allowed means "not stopped by the plan": with no file the route itself answers 400.
    brochure_pdf: {
      run: (u) => call(u, 'POST', '/api/profile/brochure'),
      allowed: (res) => res.status === 400 && res.body?.code !== 'PLAN_FEATURE',
      refusal: (res) => (res.status === 403 && res.body?.code === 'PLAN_FEATURE' ? res.body : null),
    },
  }
  // Switches the server has no route to refuse: the app hides the feature (plan-feature-gate.jsx).
  const APP_ONLY = FEATURES.filter((f) => f.enforced_on === 'app').map((f) => f.key)
  const kindOf = (key) => (COUNTER_KEYS.includes(key) ? 'counter' : CAP_KEYS.includes(key) ? 'cap' : 'feature')

  t.after(async () => {
    for (const [key, value] of Object.entries(envBefore)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await prisma.user.deleteMany({ where: { id: { in: madeUsers } } })
    await prisma.plan.deleteMany({ where: { key: { startsWith: K('') } } })
    if (defaultBefore) {
      await prisma.$transaction([
        prisma.plan.updateMany({ where: { is_default: true, id: { not: defaultBefore.id } }, data: { is_default: false } }),
        prisma.plan.update({ where: { id: defaultBefore.id }, data: { is_default: true } }),
      ])
    }
    const existingAfter = await prisma.plan.findMany({ orderBy: { key: 'asc' } })
    const after = { plans: await prisma.plan.count(), counters: await realCounters() }
    const leftUsers = await prisma.user.count({ where: { id: { in: madeUsers } } })
    await endPlansTurn()
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.deepEqual({ ...after, leftUsers }, { ...before, leftUsers: 0 }, 'the database is left as it was found')
    const comparable = (rows) => rows.map(({ updated_at: _updatedAt, ...row }) => row)
    assert.deepEqual(comparable(existingAfter), comparable(existingBefore), 'the plans that existed before are exactly as they were')
  })

  await t.test('the table covers every key of plan.config.js', () => {
    assert.deepEqual([...Object.keys(USE), ...APP_ONLY].sort(), [...LIMIT_KEYS, ...FEATURE_KEYS].sort(), 'a limit or switch was added to plan.config.js without a case here')
    // A switch marked as enforced by the server must have a route in the table.
    for (const feature of FEATURES) assert.equal(feature.enforced_on === 'server', Boolean(USE[feature.key]), feature.key)
  })

  await t.test('ON: every limit and switch refuses over-limit use, with one shape and the cheapest plan that lifts it', async () => {
    enforce(true)
    const user = await fill(await makeUser('on'))
    const resetsAt = rules.periodResetAt(rules.periodFor()).toISOString()
    for (const [key, use] of Object.entries(USE)) {
      const res = await use.run(user)
      const refusal = use.refusal(res)
      assert.ok(refusal, `${key}: expected a plan refusal, got ${res.status} ${JSON.stringify(res.body)}`)
      const kind = kindOf(key)
      assert.deepEqual(Object.keys(refusal).filter((k) => k !== 'cap').sort(), REFUSAL_KEYS, key)
      assert.deepEqual(
        { code: refusal.code, feature: refusal.feature, kind: refusal.kind, used: refusal.used, limit: refusal.limit, resets_at: refusal.resets_at, plan: refusal.plan, plan_key: refusal.plan_key },
        {
          code: { counter: 'PLAN_LIMIT', cap: 'PLAN_CAP', feature: 'PLAN_FEATURE' }[kind], feature: key, kind,
          used: kind === 'feature' ? null : LIMIT, limit: kind === 'feature' ? null : LIMIT,
          resets_at: kind === 'counter' ? resetsAt : null, plan: 'Limits Free', plan_key: free.key,
        },
        key,
      )
      const expected = hintKeyFor(key) === plus.key ? plus : max
      assert.deepEqual([refusal.upgrade?.key, refusal.upgrade?.name, refusal.upgrade?.price_monthly], [expected.key, expected.name, expected.price_monthly], `${key}: upgrade hint`)
      if (kind !== 'feature') assert.equal(refusal.upgrade.limit, rules.resolveLimits(expected.limits)[key], `${key}: what the suggested plan allows`)
      else assert.equal('limit' in refusal.upgrade, false, key)
    }
    assert.equal(USE.ai_bio.refusal(await USE.ai_bio.run(user)).upgrade.name_ne, 'लिमिट्स प्लस')
    // Nothing a refusal did was counted or stored.
    assert.deepEqual(await usage.usageFor(user.id), every(COUNTER_KEYS, LIMIT))
    assert.equal(await prisma.profileLink.count({ where: { user_id: user.id } }), LIMIT)
    const stored = await prisma.profile.findUnique({ where: { user_id: user.id }, select: { business: true, draft: true } })
    assert.deepEqual(rules.businessUse(stored.business), { gallery_photos: LIMIT, branches: LIMIT, notices: LIMIT, appointments: false, private_feedback: false })
    assert.equal(stored.draft?.business, undefined)

    // GET /plans/me says the same: what is used up, what is off, and what to upgrade to.
    const me = (await call(user, 'GET', '/api/plans/me')).body.data
    assert.equal(me.enforced, true)
    for (const key of COUNTER_KEYS) assert.deepEqual([me.allowances.find((a) => a.key === key).remaining, me.allowances.find((a) => a.key === key).over], [0, true], key)
    for (const key of CAP_KEYS) assert.equal(me.caps[key], LIMIT, key)
    for (const key of FEATURE_KEYS) assert.equal(me.features[key], false, key)
    // The switches only the app applies: the account is told they are off, and what would switch them on.
    assert.ok(APP_ONLY.length > 0)
    for (const key of [...LIMIT_KEYS, ...FEATURE_KEYS]) assert.equal(me.upgrades[key]?.key, hintKeyFor(key), `me.upgrades.${key}`)
    assert.equal(typeof me.payments_ready, 'boolean')
  })

  await t.test('ON, nothing on sale: the refusal says so with upgrade null', async () => {
    enforce(true)
    const user = await fill(await makeUser('nosale'))
    await prisma.plan.updateMany({ where: { id: { in: [plus.id, max.id] } }, data: { badge: 'COMING_SOON' } })
    try {
      // (A real plan may be on sale on this database; only then can a hint remain, and it is never one of ours.)
      for (const [key, use] of Object.entries(USE)) {
        const refusal = use.refusal(await use.run(user))
        assert.ok(refusal, key)
        assert.ok(refusal.upgrade === null || !refusal.upgrade.key.startsWith(K('')), `${key}: a plan marked Coming Soon is never suggested`)
      }
      const onSaleElsewhere = (await require('./plan.service').onSalePlans()).length > 0
      if (!onSaleElsewhere) {
        assert.equal(USE.links.refusal(await USE.links.run(user)).upgrade, null)
        assert.deepEqual((await call(user, 'GET', '/api/plans/me')).body.data.upgrades, {})
      }
    } finally {
      await prisma.plan.updateMany({ where: { id: { in: [plus.id, max.id] } }, data: { badge: null } })
    }
  })

  await t.test('OFF: the same over-limit uses are all allowed', async () => {
    enforce(false)
    const user = await fill(await makeUser('off'))
    for (const [key, use] of Object.entries(USE)) {
      const res = await use.run(user)
      assert.ok(use.allowed(res), `${key}: refused with enforcement off (${res.status} ${JSON.stringify(res.body)})`)
      assert.equal(use.refusal(res), null, key)
    }
    // Counted all the same.
    assert.deepEqual(await usage.usageFor(user.id), every(COUNTER_KEYS, LIMIT + 1))
    const me = (await call(user, 'GET', '/api/plans/me')).body.data
    assert.equal(me.enforced, false)
  })

  await t.test('ON: an admin is never refused, and the use is still counted', async () => {
    enforce(true)
    const admin = await fill(await makeUser('adm', { role: 'ADMIN' }))
    for (const [key, use] of Object.entries(USE)) {
      const res = await use.run(admin)
      assert.ok(use.allowed(res), `${key}: an admin was refused (${res.status} ${JSON.stringify(res.body)})`)
    }
    assert.deepEqual(await usage.usageFor(admin.id), every(COUNTER_KEYS, LIMIT + 1))
    const me = (await call(admin, 'GET', '/api/plans/me')).body.data
    assert.deepEqual([me.exempt, me.upgrades], [true, {}])
  })

  await t.test('ON: a paid plan in its term lifts every limit; once lapsed, the default plan applies again', async () => {
    enforce(true)
    const paid = await fill(await makeUser('paid', { plan: max, expires: new Date(Date.now() + 7 * 86400000) }))
    for (const [key, use] of Object.entries(USE)) {
      const res = await use.run(paid)
      assert.ok(use.allowed(res), `${key}: refused on a paid plan (${res.status} ${JSON.stringify(res.body)})`)
    }

    const lapsed = await fill(await makeUser('lapsed', { plan: max, expires: new Date(Date.now() - 60000) }))
    for (const [key, use] of Object.entries(USE)) {
      const refusal = use.refusal(await use.run(lapsed))
      assert.ok(refusal, `${key}: a lapsed plan was not held to the default plan's limits`)
      assert.deepEqual([refusal.plan_key, refusal.limit], [free.key, kindOf(key) === 'feature' ? null : LIMIT], key)
      // The plan that lapsed is on sale, so it can be the suggestion again.
      assert.ok(refusal.upgrade, key)
    }
    // The same account the moment its plan is deactivated instead of expired.
    const benched = await fill(await makeUser('bench', { plan: plus }))
    assert.ok(USE.ai_bio.allowed(await USE.ai_bio.run(benched)))
    await prisma.plan.update({ where: { id: plus.id }, data: { is_active: false } })
    try {
      assert.equal(USE.links.refusal(await USE.links.run(benched))?.plan_key, free.key)
    } finally {
      await prisma.plan.update({ where: { id: plus.id }, data: { is_active: true } })
    }
  })

  await t.test('counted once per successful use; a failed use is not counted and can be tried again', async () => {
    enforce(true)
    const user = await makeUser('count')
    const used = () => usage.usageFor(user.id)
    for (const key of COUNTER_KEYS) {
      const use = USE[key]
      ai.mode = 'fail'
      const failed = await use.run(user)
      // The follow-up writer falls back to its template when the AI fails; the others answer an error.
      assert.ok(key === 'ai_followup' ? failed.body.data.provider === 'template' : failed.status >= 500, `${key}: ${failed.status}`)
      assert.equal((await used())[key], 0, `${key}: a failed use was counted`)
      ai.mode = 'ok'
      assert.ok(use.allowed(await use.run(user)), key)
      assert.equal((await used())[key], 1, `${key}: one success, one count`)
      // A request the route itself refuses (bad input) is not a use either.
      if (key === 'ai_followup') assert.equal((await call(user, 'POST', '/api/ai/followup', { name: '' })).status, 400)
      if (key === 'card_scan') assert.equal((await call(user, 'POST', '/api/contacts/scan-card')).status, 400)
      assert.equal((await used())[key], 1, `${key}: a refused request was counted`)
      assert.ok(use.allowed(await use.run(user)), key)
      assert.equal((await used())[key], LIMIT)
      assert.ok(use.refusal(await use.run(user)), `${key}: the limit is reached after exactly ${LIMIT} successes`)
      assert.equal((await used())[key], LIMIT, `${key}: a refusal was counted`)
    }
    // Caps are counted from what is stored, so there is nothing to drift: a refused link leaves no row.
    assert.equal((await call(user, 'POST', '/api/links', { title: '', url: 'x' })).status, 400)
    assert.equal(await prisma.profileLink.count({ where: { user_id: user.id } }), 0)
  })

  await t.test('races: N requests at limit minus one, exactly one succeeds', async () => {
    enforce(true)
    const N = 6
    for (const key of [...COUNTER_KEYS, 'links']) {
      const user = await fill(await makeUser(`r${key.replace(/_/g, '').slice(0, 6)}`), LIMIT - 1)
      const answers = await Promise.all(Array.from({ length: N }, () => USE[key].run(user)))
      const won = answers.filter((res) => USE[key].allowed(res)).length
      const lost = answers.filter((res) => USE[key].refusal(res)).length
      assert.deepEqual([won, lost], [1, N - 1], `${key}: ${answers.map((a) => a.status).join(',')}`)
      if (key === 'links') assert.equal(await prisma.profileLink.count({ where: { user_id: user.id } }), LIMIT, 'no extra link is left behind')
      else assert.equal((await usage.usageFor(user.id))[key], LIMIT, `${key}: counted exactly once`)
    }
    // The lists inside a profile are saved whole, so a race cannot add up: every save that
    // asks for more than the cap is refused, and saves of exactly the cap leave exactly the cap.
    for (const key of ['gallery_photos', 'branches', 'notices']) {
      const user = await fill(await makeUser(`r${key.slice(0, 6)}`), LIMIT - 1)
      const over = await Promise.all(Array.from({ length: N }, () => call(user, 'PUT', '/api/profile/draft', business(user, { gallery_photos: LIMIT - 1, branches: LIMIT - 1, notices: LIMIT - 1, [key]: LIMIT + 1 }))))
      assert.deepEqual(over.map((res) => res.body?.code), Array(N).fill('PLAN_CAP'), key)
      const exact = await Promise.all(Array.from({ length: N }, () => call(user, 'PUT', '/api/profile/draft', business(user, { gallery_photos: LIMIT - 1, branches: LIMIT - 1, notices: LIMIT - 1, [key]: LIMIT }))))
      assert.deepEqual(exact.map((res) => res.status), Array(N).fill(200), key)
      const row = await prisma.profile.findUnique({ where: { user_id: user.id }, select: { draft: true } })
      assert.equal(rules.businessUse(row.draft.business)[key], LIMIT, key)
    }
  })

  await t.test('the public list: limits and switches of account plans, config keys only, nothing internal', async () => {
    await prisma.plan.updateMany({ where: { id: { in: [free.id, plus.id] } }, data: { show_on_landing: true } })
    const res = await fetch(`${BASE}/api/plans/public`)
    const { data } = await res.json()
    assert.equal(res.status, 200)
    assert.deepEqual(Object.keys(data).sort(), ['config', 'plans'])
    assert.deepEqual(data.config.limits.map((l) => l.key), LIMIT_KEYS)
    assert.deepEqual(data.config.features.map((f) => f.key), FEATURE_KEYS)
    const mine = data.plans.find((p) => p.key === plus.key)
    assert.deepEqual(mine.limits, rules.resolveLimits(plus.limits))
    assert.deepEqual(mine.features, rules.resolveFeatures(plus.features))
    for (const plan of data.plans) {
      assert.deepEqual(Object.keys(plan).sort(), ['badge', 'billing', 'description', 'features', 'key', 'kind', 'limits', 'marketing', 'name', 'price_monthly', 'price_yearly'], plan.key)
      if (plan.kind !== 'ACCOUNT') assert.deepEqual([plan.limits, plan.features], [null, null], plan.key)
    }
    const text = JSON.stringify(data)
    for (const hidden of [free.id, plus.id, '"id"', 'is_default', 'is_active', 'sort_order', 'show_on_landing', 'created_at', 'accounts', 'plan_note', 'enforced_on', 'description":"Bios written']) assert.ok(!text.includes(hidden), hidden)
    await prisma.plan.updateMany({ where: { id: { in: [free.id, plus.id] } }, data: { show_on_landing: false } })
  })

  await t.test('admin readiness: admin only, booleans and names, never a secret value', async () => {
    const admin = await makeUser('ready', { role: 'ADMIN' })
    const user = await makeUser('nosee')
    const SECRETS = { ESEWA_SECRET_KEY: `esewa-secret-${tag}`, KHALTI_SECRET_KEY: `khalti-secret-${tag}`, RESEND_API_KEY: `re_secret_${tag}`, BANK_ACCOUNT_NUMBER: `0099${tag}7711`, ESEWA_PRODUCT_CODE: `MERCHANT${tag}`.toUpperCase() }
    Object.assign(process.env, SECRETS, { ESEWA_MODE: 'test', KHALTI_MODE: 'live', BANK_NAME: 'Test Bank' })
    enforce(true)

    assert.equal((await call(null, 'GET', '/api/admin/plans/readiness')).status, 401)
    assert.equal((await call(user, 'GET', '/api/admin/plans/readiness')).status, 403)
    const res = await call(admin, 'GET', '/api/admin/plans/readiness')
    assert.equal(res.status, 200)
    const data = res.body.data
    assert.deepEqual(Object.keys(data).sort(), ['coming_soon', 'default_plan', 'enforce_env', 'enforced', 'mail', 'payment_methods', 'payments_ready', 'plans_on_sale', 'warnings'])
    assert.deepEqual([data.enforced, data.enforce_env, data.payments_ready], [true, 'ENFORCE_PLAN_LIMITS', true])
    assert.deepEqual(data.payment_methods, [
      { id: 'ESEWA', label: 'eSewa', configured: true, mode: 'test', test_mode: true, reason: null },
      { id: 'KHALTI', label: 'Khalti', configured: true, mode: 'live', test_mode: false, reason: null },
      { id: 'BANK_TRANSFER', label: 'Bank Transfer / Fonepay', configured: true, mode: 'manual', test_mode: false, reason: null },
    ])
    assert.deepEqual(data.mail, { provider: 'Resend', configured: true, sender_set: Boolean(String(process.env.EMAIL_FROM || '').trim()), redirected: data.mail.redirected })
    assert.equal(data.default_plan.key, free.key)
    assert.ok(data.plans_on_sale.some((p) => p.key === plus.key) && data.plans_on_sale.some((p) => p.key === max.key))
    assert.ok(!data.plans_on_sale.some((p) => p.key === free.key), 'the default plan is not for sale')
    assert.ok(data.coming_soon.every((p) => !p.key.startsWith(K(''))))
    // Our default plan sets every key, so there is nothing to warn about the plans.
    assert.deepEqual(data.warnings.filter((w) => w.key), [])
    const text = JSON.stringify(res.body)
    for (const [name, value] of Object.entries(SECRETS)) assert.ok(!text.includes(value), `${name} is in the answer`)
    assert.ok(!text.includes(free.id))

    // Nothing set up: each method says so, in words that name the setting, and the warning follows.
    Object.assign(process.env, { ESEWA_SECRET_KEY: '', KHALTI_SECRET_KEY: '', BANK_ACCOUNT_NUMBER: '', RESEND_API_KEY: '' })
    enforce(false)
    const bare = (await call(admin, 'GET', '/api/admin/plans/readiness')).body.data
    assert.deepEqual([bare.enforced, bare.payments_ready, bare.mail.configured], [false, false, false])
    assert.deepEqual(bare.payment_methods.map((m) => [m.id, m.configured, typeof m.reason]), [['ESEWA', false, 'string'], ['KHALTI', false, 'string'], ['BANK_TRANSFER', false, 'string']])
    assert.ok(bare.warnings.some((w) => w.code === 'NO_PAYMENT_METHOD'))
    assert.equal((await call(user, 'GET', '/api/plans/me')).body.data.payments_ready, false)
    // A plan cannot be started with a method that is not set up.
    const refused = await call(user, 'POST', '/api/plans/purchases', { plan_id: plus.id, months: 1, payment_method: 'ESEWA' })
    assert.ok(refused.status >= 400 && refused.status !== 404, `a purchase with no payment method set up answered ${refused.status}`)
    assert.equal(await prisma.planPurchase.count({ where: { user_id: user.id } }), 0)
  })

  await t.test('the start-up self-check: quiet when off, one line per unset key when on, and it never throws', async () => {
    const lines = []
    enforce(false)
    assert.deepEqual(await readiness.logSelfCheck((line) => lines.push(line)), [])
    assert.deepEqual(lines, [])

    enforce(true)
    // A default plan that sets nothing, and nothing on sale that sets anything either.
    await prisma.plan.update({ where: { id: free.id }, data: { limits: {}, features: {} } })
    await prisma.plan.updateMany({ where: { id: { in: [plus.id, max.id] } }, data: { is_active: false } })
    try {
      const expected = rules.selfCheck(await prisma.plan.findMany(), require('./plan.purchase.rules').isPurchasable)
      const warnings = await readiness.logSelfCheck((line) => lines.push(line))
      const unset = warnings.filter((w) => w.key)
      assert.deepEqual(unset.map((w) => w.key).sort(), expected.filter((w) => w.key).map((w) => w.key).sort())
      assert.ok(unset.length > 0)
      assert.equal(lines.length, warnings.length, 'one line per warning')
      for (const line of lines) assert.match(line, /^\[plans\] WARNING \(ENFORCE_PLAN_LIMITS is on\): /)
      for (const warning of unset) assert.ok(lines.some((line) => line.includes(`"${warning.key}"`)), warning.key)
    } finally {
      await prisma.plan.update({ where: { id: free.id }, data: { limits: every(LIMIT_KEYS, LIMIT), features: every(FEATURE_KEYS, false) } })
      await prisma.plan.updateMany({ where: { id: { in: [plus.id, max.id] } }, data: { is_active: true } })
    }
    // A logger that throws, and a database that fails: still no exception.
    assert.deepEqual(await readiness.logSelfCheck(() => { throw new Error('logger broke') }), [])
    const real = prisma.plan.findMany
    prisma.plan.findMany = async () => { throw new Error('database down (test)') }
    try {
      const said = []
      assert.deepEqual(await readiness.logSelfCheck((line) => said.push(line)), [])
      assert.equal(said.length, 1)
      assert.match(said[0], /could not be checked/)
    } finally {
      prisma.plan.findMany = real
    }
  })
})
