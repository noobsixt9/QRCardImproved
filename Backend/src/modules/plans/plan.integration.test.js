/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/plans/plan.integration.test.js
 *
 * Plans end to end: the real app on its own port (PLAN_TEST_PORT, default 5141) against the
 * database in DATABASE_URL (a local one only). The AI provider is NEVER called: the Groq
 * client is replaced with a fake before the app loads, and the AI burst limiter is switched
 * off for this process so the plan limits are what is being tested.
 *
 * It works whether or not plans already exist. It only ever creates, changes and deletes
 * plans under its own throwaway keys (T<tag>…), makes one of them the default for the length
 * of the run, and puts the default plan back to what it was at the end. Every account, plan
 * and usage row it makes is deleted. (On a database with no plans at all it also runs the
 * "Create the Landing Page Plans" action once and removes those six again.)
 * Skipped unless RUN_DB_TESTS=1 is set.
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const enabled = process.env.RUN_DB_TESTS === '1'
const PORT = Number(process.env.PLAN_TEST_PORT || 5141)
const BASE = `http://127.0.0.1:${PORT}`
const tag = crypto.randomBytes(4).toString('hex')
// Throwaway plan keys: T<TAG>_FREE, T<TAG>_PRO, …
const K = (name) => `T${tag}_${name}`.toUpperCase()
const FREE_KEY = K('FREE')
const PRO_KEY = K('PRO')
const madeUsers = []

// The fake AI: counts calls, and answers, fails or returns nothing as the test asks.
const ai = { calls: 0, mode: 'ok' }
const fakeGroq = {
  chat: {
    completions: {
      create: async (request) => {
        ai.calls += 1
        if (ai.mode === 'fail') throw new Error('provider down (test)')
        if (ai.mode === 'empty') return { choices: [{ message: { content: '' } }] }
        const vision = Array.isArray(request.messages?.[1]?.content)
        return { choices: [{ message: { content: vision ? JSON.stringify({ name: 'Ram Thapa', phone: '9800000000' }) : 'A warm, specific piece of text.' } }] }
      },
    },
  },
}

const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const enforce = (on) => { process.env.ENFORCE_PLAN_LIMITS = on ? 'true' : 'false' }

test('plans: usage counting, enforcement on and off, admin rules', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  // Stubs first: the modules below read these when they load.
  require('../../config/groq').getGroqClient = () => fakeGroq
  require('../../middleware/rateLimiter').aiLimiter = (_req, _res, next) => next()
  const prisma = require('../../config/db')
  const { signToken } = require('../../utils/jwt')
  const usage = require('./plan.usage')
  const service = require('./plan.service')
  const rules = require('./plan.rules')
  const app = require('../../app')

  // Counters of real accounts only: other integration tests run at the same time and their
  // throwaway accounts (all on @qrcard.test) come and go with counters of their own.
  // Other test files add throwaway plans too; they take turns with this one, which counts the plans (plan.test-lock.js).
  const endPlansTurn = await require('./plan.test-lock').takePlansTurn(prisma)
  const realCounters = () => prisma.usageCounter.count({ where: { user: { email: { not: { endsWith: '@qrcard.test' } } } } })
  const before = { plans: await prisma.plan.count(), counters: await realCounters() }
  const hadPlans = before.plans > 0
  // Put back at the end: the default plan as it was, and nothing else of the existing plans is touched.
  const defaultBefore = await prisma.plan.findFirst({ where: { is_default: true }, select: { id: true, key: true } })
  const existingBefore = await prisma.plan.findMany({ orderBy: { key: 'asc' } })

  const enforceBefore = process.env.ENFORCE_PLAN_LIMITS
  const server = await new Promise((resolve) => { const s = app.listen(PORT, '127.0.0.1', () => resolve(s)) })

  async function makeUser(label, role = 'USER') {
    const username = `plt${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: {
        email: `${username}@qrcard.test`, username, role, is_verified: true,
        profile: { create: { full_name: `Test ${label}`, job_title: 'Tester', profile_type: 'BUSINESS', notification_prefs: QUIET } },
      },
    })
    madeUsers.push(user.id)
    return { ...user, token: signToken(user) }
  }

  async function call(user, method, path, body) {
    const headers = { Authorization: `Bearer ${user.token}` }
    let payload
    if (body instanceof FormData) payload = body
    else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body) }
    const res = await fetch(`${BASE}${path}`, { method, headers, body: payload })
    return { status: res.status, body: await res.json().catch(() => null) }
  }

  const png = await require('sharp')({ create: { width: 40, height: 24, channels: 3, background: '#ffffff' } }).png().toBuffer()
  const cardPhoto = () => { const form = new FormData(); form.append('image', new Blob([png], { type: 'image/png' }), 'card.png'); return form }
  const used = async (user) => usage.usageFor(user.id)
  const me = async (user) => (await call(user, 'GET', '/api/plans/me')).body.data
  const allowanceOf = (data, key) => data.allowances.find((a) => a.key === key)

  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: madeUsers } } })
    await prisma.plan.deleteMany({ where: { key: { startsWith: `T${tag}_`.toUpperCase() } } })
    if (!hadPlans) await prisma.plan.deleteMany({ where: { key: { in: seedKeys } } })
    if (defaultBefore) {
      await prisma.$transaction([
        prisma.plan.updateMany({ where: { is_default: true, id: { not: defaultBefore.id } }, data: { is_default: false } }),
        prisma.plan.update({ where: { id: defaultBefore.id }, data: { is_default: true } }),
      ])
    }
    const existingAfter = await prisma.plan.findMany({ orderBy: { key: 'asc' } })
    const after = { plans: await prisma.plan.count(), counters: await realCounters() }
    const leftUsers = await prisma.user.count({ where: { id: { in: madeUsers } } })
    if (enforceBefore === undefined) delete process.env.ENFORCE_PLAN_LIMITS
    else process.env.ENFORCE_PLAN_LIMITS = enforceBefore
    await endPlansTurn()
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.deepEqual({ ...after, leftUsers }, { ...before, leftUsers: 0 }, 'the database is left as it was found')
    // (updated_at moves on the plan whose default flag was lent out and put back.)
    const comparable = (rows) => rows.map(({ updated_at: _updatedAt, ...row }) => row)
    assert.deepEqual(comparable(existingAfter), comparable(existingBefore), 'the plans that existed before are exactly as they were')
  })

  const admin = await makeUser('adm', 'ADMIN')
  const alice = await makeUser('ali')
  const bina = await makeUser('bin')
  const chandra = await makeUser('cha')
  let free
  let pro
  const seedKeys = require('./plan.landing-seed').LANDING_PLANS.map((p) => p.key)
  const PUBLIC_KEYS = ['badge', 'billing', 'description', 'features', 'key', 'kind', 'limits', 'marketing', 'name', 'price_monthly', 'price_yearly']
  const MARKETING_KEYS = ['cta_en', 'cta_href', 'cta_ne', 'description_ne', 'features_en', 'features_ne', 'name_ne']
  const publicList = async () => (await (await fetch(`${BASE}/api/plans/public`)).json()).data.plans

  await t.test('with no plans at all the app behaves as before, and use is still counted', { skip: hadPlans && 'plans already exist in this database' }, async () => {
    enforce(true)
    const data = await me(alice)
    assert.equal(data.plan.source, 'fallback')
    assert.equal(data.enforced, true)
    assert.deepEqual(data.allowances.map((a) => [a.key, a.limit, a.used]), [['ai_bio', null, 0], ['ai_followup', null, 0], ['card_scan', null, 0]])
    assert.ok(Object.values(data.features).every(Boolean))

    const bio = await call(alice, 'POST', '/api/ai/bio')
    assert.equal(bio.status, 200)
    assert.ok(bio.body.data.bio)
    assert.equal((await used(alice)).ai_bio, 1)
    const list = (await call(admin, 'GET', '/api/admin/plans')).body.data
    assert.equal(list.plans.length, 0)
    assert.equal(list.has_default, false)
    assert.equal(list.fallback_accounts, list.total_accounts)
    enforce(false)
  })

  await t.test('admin only, and every body is validated', async () => {
    assert.equal((await call(alice, 'GET', '/api/admin/plans')).status, 403)
    assert.equal((await call(alice, 'POST', '/api/admin/plans/landing-seed')).status, 403)
    assert.equal((await call(alice, 'PUT', '/api/admin/plans/reorder', { ids: [crypto.randomUUID()] })).status, 403)
    assert.equal((await call(alice, 'PATCH', `/api/admin/users/${alice.id}/plan`, { plan_id: null })).status, 403)
    assert.equal((await fetch(`${BASE}/api/plans/me`)).status, 401)

    const bad = async (body) => {
      const res = await call(admin, 'POST', '/api/admin/plans', { key: K('TEMP'), name: 'Temp', ...body })
      assert.equal(res.status, 400, JSON.stringify(body))
      return res.body.message
    }
    await bad({ limits: { made_up: 3 } })
    await bad({ features: { made_up: true } })
    assert.match(await bad({ limits: { gallery_photos: 9 } }), /cannot be more than 8/)
    await bad({ limits: { ai_bio: -2 } })
    await bad({ is_default: true })
    assert.equal(await prisma.plan.count(), before.plans)
    assert.equal((await call(admin, 'GET', '/api/admin/plans/usage?period=2026-13')).status, 400)
    assert.equal((await call(admin, 'PUT', '/api/admin/plans/not-a-uuid', { name: 'x' })).status, 400)
    assert.equal((await call(admin, 'PUT', `/api/admin/plans/${crypto.randomUUID()}`, { name: 'x' })).status, 404)
  })

  await t.test('create the landing page plans: the six entries, once only, and only when no plans exist', async () => {
    if (hadPlans) {
      const refused = await call(admin, 'POST', '/api/admin/plans/landing-seed')
      assert.deepEqual([refused.status, refused.body.code], [409, 'PLANS_EXIST'])
      assert.equal(await prisma.plan.count(), before.plans)
      return
    }
    const [a, b] = await Promise.all([call(admin, 'POST', '/api/admin/plans/landing-seed'), call(admin, 'POST', '/api/admin/plans/landing-seed')])
    assert.deepEqual([a.status, b.status].sort(), [201, 409])
    assert.equal((await call(admin, 'POST', '/api/admin/plans/landing-seed')).body.code, 'PLANS_EXIST')
    const list = (await call(admin, 'GET', '/api/admin/plans')).body.data
    assert.deepEqual(
      list.plans.map((p) => [p.key, p.kind, p.billing, p.price_monthly, p.price_yearly, p.badge, p.is_default, p.show_on_landing]),
      [
        ['FREE', 'ACCOUNT', 'FREE', 0, 0, null, true, true],
        ['PRINT_PACK', 'PRODUCT', 'ONE_TIME', 79900, 0, 'BEST_VALUE', false, true],
        ['PRO', 'ACCOUNT', 'MONTHLY', 19900, 0, 'COMING_SOON', false, true],
        ['TEAM_STARTER', 'TEAM', 'PER_MEMBER', 14900, 11900, 'COMING_SOON', false, true],
        ['TEAM_GROWTH', 'TEAM', 'PER_MEMBER', 24900, 19900, 'COMING_SOON', false, true],
        ['TEAM_ENTERPRISE', 'TEAM', 'CUSTOM', 0, 0, 'COMING_SOON', false, true],
      ],
    )
    assert.equal(list.plans[0].accounts, list.total_accounts)
    const shown = await publicList()
    assert.deepEqual(shown.map((p) => p.key), seedKeys)
    for (const plan of shown) {
      assert.ok(plan.marketing.name_ne && plan.marketing.description_ne && plan.marketing.cta_en && plan.marketing.cta_ne, plan.key)
      assert.equal(plan.marketing.features_en.length, plan.marketing.features_ne.length)
      assert.equal(plan.marketing.cta_href, '/register')
    }
    // Reordering sets sort_order for every entry at once.
    const reversed = [...list.plans].reverse().map((p) => p.id)
    assert.equal((await call(admin, 'PUT', '/api/admin/plans/reorder', { ids: reversed })).status, 200)
    assert.deepEqual((await publicList()).map((p) => p.key), [...seedKeys].reverse())
    // Removed again: this test made them, on a database that had none.
    await prisma.plan.deleteMany({ where: { key: { in: seedKeys } } })
  })

  await t.test('throwaway account plans for the rest of the run, one of them the default', async () => {
    const madeFree = await call(admin, 'POST', '/api/admin/plans', { key: FREE_KEY, name: 'Free', limits: { ai_bio: 10, ai_followup: 10, card_scan: 5 } })
    const madePro = await call(admin, 'POST', '/api/admin/plans', { key: PRO_KEY.toLowerCase(), name: 'Pro', limits: { ai_bio: 100, ai_followup: 200, card_scan: 100 } })
    assert.deepEqual([madeFree.status, madePro.status], [201, 201])
    assert.equal((await call(admin, 'POST', `/api/admin/plans/${madeFree.body.data.id}/default`)).status, 200)

    const list = (await call(admin, 'GET', '/api/admin/plans')).body.data
    free = list.plans.find((p) => p.key === FREE_KEY)
    pro = list.plans.find((p) => p.key === PRO_KEY)
    assert.deepEqual([free.kind, free.billing, free.is_default, free.is_active, free.show_on_landing, free.badge], ['ACCOUNT', 'MONTHLY', true, true, false, null])
    assert.deepEqual(free.limits, { ai_bio: 10, ai_followup: 10, card_scan: 5 })
    assert.equal(free.resolved_limits.gallery_photos, 8)
    assert.ok(pro.sort_order > free.sort_order, 'a new entry goes last')
    assert.equal(list.plans.filter((p) => p.is_default).length, 1)
    // Every account is on exactly one plan.
    assert.equal(list.plans.reduce((sum, p) => sum + p.accounts, 0), list.total_accounts)
    assert.equal(pro.accounts, 0)
    assert.equal(list.fallback_accounts, 0)
    assert.equal(list.enforced, false)
    assert.ok(list.config.limits.length === 7 && list.config.features.length === 6 && list.config.kinds.length === 3)
    assert.equal((await call(admin, 'POST', '/api/admin/plans', { key: FREE_KEY, name: 'Dup' })).status, 409)
    // A plan not marked for the landing page is not public.
    assert.ok(!(await publicList()).some((p) => p.key === FREE_KEY))
    if (hadPlans) {
      // On a database with plans, the first subtest did not run: one bio so the counts below start the same way.
      enforce(false)
      assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 200)
    }
  })

  await t.test('consume is atomic: no lost counts, and a limit is never passed', async () => {
    await Promise.all(Array.from({ length: 25 }, () => usage.consume(chandra.id, 'ai_followup')))
    assert.equal((await used(chandra)).ai_followup, 25)

    const results = await Promise.all(Array.from({ length: 25 }, () => usage.consume(chandra.id, 'card_scan', { limit: 7 })))
    assert.equal(results.filter((r) => r !== null).length, 7)
    assert.deepEqual(results.filter((r) => r !== null).sort((x, y) => x - y), [1, 2, 3, 4, 5, 6, 7])
    assert.equal((await used(chandra)).card_scan, 7)
    assert.equal(await usage.consume(chandra.id, 'card_scan', { limit: 7 }), null)
    assert.equal(await usage.consume(chandra.id, 'card_scan', { limit: 0 }), null)

    await Promise.all(Array.from({ length: 10 }, () => usage.release(chandra.id, 'card_scan')))
    assert.equal((await used(chandra)).card_scan, 0, 'never below zero')
    await assert.rejects(usage.consume(chandra.id, 'made_up'))
    // One row per account, feature and month.
    assert.equal(await prisma.usageCounter.count({ where: { user_id: chandra.id } }), 2)
    // A use is counted in the Nepal month it happened in.
    await usage.consume(chandra.id, 'ai_bio', { now: new Date('2031-01-31T18:15:00Z') })
    assert.equal((await usage.usageFor(chandra.id, '2031-02')).ai_bio, 1)
    assert.equal((await usage.usageFor(chandra.id, '2031-01')).ai_bio, 0)

    // The same through the route: 8 bios at once, 8 counted.
    const beforeBio = (await used(bina)).ai_bio
    const answers = await Promise.all(Array.from({ length: 8 }, () => call(bina, 'POST', '/api/ai/bio')))
    assert.ok(answers.every((r) => r.status === 200))
    assert.equal((await used(bina)).ai_bio, beforeBio + 8)
  })

  await t.test('only successful AI results are counted', async () => {
    const start = await used(alice)

    ai.mode = 'fail'
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 502)
    const fallback = await call(alice, 'POST', '/api/ai/followup', { name: 'Sita Rai' })
    assert.equal(fallback.status, 200)
    assert.equal(fallback.body.data.provider, 'template')
    assert.equal(fallback.body.data.plan_limit, undefined)
    assert.equal((await call(alice, 'POST', '/api/contacts/scan-card', cardPhoto())).status, 502)

    ai.mode = 'empty'
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 502)
    assert.equal((await call(alice, 'POST', '/api/ai/followup', { name: 'Sita Rai' })).body.data.provider, 'template')
    assert.equal((await call(alice, 'POST', '/api/contacts/scan-card', cardPhoto())).status, 502)

    ai.mode = 'ok'
    // Refused before the AI is reached: no name, no photo.
    const callsBefore = ai.calls
    assert.equal((await call(alice, 'POST', '/api/ai/followup', {})).status, 400)
    assert.equal((await call(alice, 'POST', '/api/contacts/scan-card')).status, 400)
    assert.equal(ai.calls, callsBefore)
    assert.deepEqual(await used(alice), start)

    const followup = await call(alice, 'POST', '/api/ai/followup', { name: 'Sita Rai', channel: 'email' })
    assert.equal(followup.body.data.provider, 'groq')
    const scan = await call(alice, 'POST', '/api/contacts/scan-card', cardPhoto())
    assert.equal(scan.status, 200)
    assert.equal(scan.body.data.name, 'Ram Thapa')
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 200)
    assert.deepEqual(await used(alice), { ai_bio: start.ai_bio + 1, ai_followup: start.ai_followup + 1, card_scan: start.card_scan + 1 })
  })

  await t.test('monthly allowances: counted but not refused when the switch is off, refused before the AI when on', async () => {
    // Alice has used 2 bios, 1 follow-up and 1 scan. Make the default plan's allowances exactly that.
    const now = await used(alice)
    const edit = await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: { ai_bio: now.ai_bio, ai_followup: now.ai_followup, card_scan: now.card_scan } })
    assert.equal(edit.status, 200)

    enforce(false)
    let data = await me(alice)
    assert.equal(data.enforced, false)
    assert.equal(data.plan.key, FREE_KEY)
    assert.equal(data.plan.source, 'default')
    assert.deepEqual(allowanceOf(data, 'ai_bio'), { key: 'ai_bio', label: 'AI Bio Writer', unit: 'bios per month', limit: now.ai_bio, used: now.ai_bio, remaining: 0, over: true })
    assert.equal(data.resets_at, rules.periodResetAt(rules.periodFor()).toISOString())
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 200)
    assert.equal((await call(alice, 'POST', '/api/ai/followup', { name: 'Sita Rai' })).body.data.provider, 'groq')
    assert.equal((await call(alice, 'POST', '/api/contacts/scan-card', cardPhoto())).status, 200)
    const over = await used(alice)
    assert.deepEqual(over, { ai_bio: now.ai_bio + 1, ai_followup: now.ai_followup + 1, card_scan: now.card_scan + 1 })

    enforce(true)
    const callsBefore = ai.calls
    const bio = await call(alice, 'POST', '/api/ai/bio')
    assert.equal(bio.status, 429)
    assert.equal(bio.body.code, 'PLAN_LIMIT')
    assert.deepEqual(
      [bio.body.feature, bio.body.limit, bio.body.used, bio.body.resets_at, bio.body.plan],
      ['ai_bio', now.ai_bio, over.ai_bio, rules.periodResetAt(rules.periodFor()).toISOString(), 'Free'],
    )
    const scan = await call(alice, 'POST', '/api/contacts/scan-card', cardPhoto())
    assert.equal(scan.status, 429)
    assert.deepEqual([scan.body.code, scan.body.feature, scan.body.limit], ['PLAN_LIMIT', 'card_scan', now.card_scan])
    // The follow-up writer answers with its template instead of refusing, and says why.
    const followup = await call(alice, 'POST', '/api/ai/followup', { name: 'Sita Rai', channel: 'email' })
    assert.equal(followup.status, 200)
    assert.equal(followup.body.data.provider, 'template')
    assert.ok(followup.body.data.message.includes('Sita'))
    assert.deepEqual([followup.body.data.plan_limit.feature, followup.body.data.plan_limit.limit], ['ai_followup', now.ai_followup])
    assert.equal(ai.calls, callsBefore, 'the AI was not called for any refused request')
    assert.deepEqual(await used(alice), over, 'a refused request is not counted')
    data = await me(alice)
    assert.equal(data.enforced, true)

    // An account under its allowance is served, up to the allowance and not past it.
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: { ai_bio: over.ai_bio + 2, ai_followup: 0, card_scan: 0 } })
    const burst = await Promise.all(Array.from({ length: 6 }, () => call(alice, 'POST', '/api/ai/bio')))
    assert.deepEqual(burst.map((r) => r.status).sort(), [200, 200, 429, 429, 429, 429])
    assert.equal((await used(alice)).ai_bio, over.ai_bio + 2)
    // A failed generation gives the use back, so it can be tried again.
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: { ai_bio: over.ai_bio + 3 } })
    ai.mode = 'fail'
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 502)
    ai.mode = 'ok'
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 200)
    assert.equal((await call(alice, 'POST', '/api/ai/bio')).status, 429)
  })

  await t.test('admins are exempt from limits, and their use is still counted', async () => {
    enforce(true)
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: { ai_bio: 0, ai_followup: 0, card_scan: 0, links: 0 }, features: { brochure_pdf: false } })
    assert.equal((await call(admin, 'POST', '/api/ai/bio')).status, 200)
    assert.equal((await call(admin, 'POST', '/api/ai/followup', { name: 'Sita Rai' })).body.data.provider, 'groq')
    assert.equal((await call(admin, 'POST', '/api/contacts/scan-card', cardPhoto())).status, 200)
    assert.deepEqual(await used(admin), { ai_bio: 1, ai_followup: 1, card_scan: 1 })
    const data = await me(admin)
    assert.equal(data.exempt, true)
    assert.deepEqual(allowanceOf(data, 'ai_bio'), { key: 'ai_bio', label: 'AI Bio Writer', unit: 'bios per month', limit: null, used: 1, remaining: null, over: false })
    const link = await call(admin, 'POST', '/api/links', { title: 'Admin link', url: 'example.com' })
    assert.equal(link.status, 201)
    // Not refused by the plan: it gets as far as "no file".
    const brochure = await call(admin, 'POST', '/api/profile/brochure')
    assert.equal(brochure.status, 400)
    assert.notEqual(brochure.body.code, 'PLAN_FEATURE')
    assert.equal((await call(bina, 'POST', '/api/ai/bio')).status, 429)
  })

  await t.test('assigning a plan: active plans only, expiry in the future, and the reason is reported', async () => {
    enforce(true)
    const path = `/api/admin/users/${bina.id}/plan`
    const inAWeek = new Date(Date.now() + 7 * 86400000).toISOString()

    let view = (await call(admin, 'GET', path)).body.data
    assert.deepEqual([view.effective.key, view.effective.source, view.effective.reason, view.assigned], [FREE_KEY, 'default', 'none', null])

    assert.equal((await call(admin, 'PATCH', path, { plan_id: pro.id, expires_at: new Date(Date.now() - 1000).toISOString() })).body.code, 'EXPIRY_PAST')
    assert.equal((await call(admin, 'PATCH', path, { plan_id: pro.id, expires_at: 'soon' })).status, 400)
    assert.equal((await call(admin, 'PATCH', path, { plan_id: pro.id, note: 'x'.repeat(201) })).status, 400)
    assert.equal((await call(admin, 'PATCH', path, { plan_id: crypto.randomUUID() })).status, 404)
    assert.equal((await call(admin, 'PATCH', path, { plan_id: pro.id, extra: 1 })).status, 400)
    assert.equal((await call(admin, 'PATCH', `/api/admin/users/${crypto.randomUUID()}/plan`, { plan_id: pro.id })).status, 404)

    const assigned = await call(admin, 'PATCH', path, { plan_id: pro.id, expires_at: inAWeek, note: 'Paid by bank transfer' })
    assert.equal(assigned.status, 200)
    view = assigned.body.data
    assert.deepEqual([view.effective.key, view.effective.source, view.expires_at, view.note], [PRO_KEY, 'assigned', inAWeek, 'Paid by bank transfer'])
    assert.equal(view.allowances.find((a) => a.key === 'ai_bio').limit, 100)
    const mine = await me(bina)
    assert.deepEqual([mine.plan.key, mine.plan.source, mine.plan.expires_at], [PRO_KEY, 'assigned', inAWeek])
    assert.equal(mine.plan_note, undefined, 'the admin note is not shown to the customer')
    assert.equal((await call(bina, 'POST', '/api/ai/bio')).status, 200)

    let list = (await call(admin, 'GET', '/api/admin/plans')).body.data
    assert.equal(list.plans.find((p) => p.key === PRO_KEY).accounts, 1)
    assert.equal(list.plans.reduce((sum, p) => sum + p.accounts, 0), list.total_accounts)

    // The expiry passes: back on the default plan, and counted there.
    await prisma.user.update({ where: { id: bina.id }, data: { plan_expires_at: new Date(Date.now() - 60000) } })
    view = (await call(admin, 'GET', path)).body.data
    assert.deepEqual([view.effective.key, view.effective.source, view.effective.reason, view.assigned.key], [FREE_KEY, 'default', 'expired', PRO_KEY])
    assert.equal((await call(bina, 'POST', '/api/ai/bio')).status, 429)
    list = (await call(admin, 'GET', '/api/admin/plans')).body.data
    assert.deepEqual([list.plans.find((p) => p.key === PRO_KEY).accounts, list.plans.find((p) => p.key === PRO_KEY).assigned_accounts], [0, 1])
    assert.equal(list.plans.reduce((sum, p) => sum + p.accounts, 0), list.total_accounts)

    // An inactive plan cannot be assigned, and accounts on it fall back to the default.
    await call(admin, 'PATCH', path, { plan_id: pro.id })
    assert.equal((await call(admin, 'PATCH', `/api/admin/plans/${pro.id}/active`, { is_active: false })).status, 200)
    assert.equal((await call(admin, 'PATCH', `/api/admin/users/${chandra.id}/plan`, { plan_id: pro.id })).body.code, 'PLAN_INACTIVE')
    view = (await call(admin, 'GET', path)).body.data
    assert.deepEqual([view.effective.key, view.effective.reason], [FREE_KEY, 'inactive'])
    assert.equal((await call(admin, 'POST', `/api/admin/plans/${pro.id}/default`)).body.code, 'PLAN_INACTIVE')
    assert.equal((await call(admin, 'PATCH', `/api/admin/plans/${pro.id}/active`, { is_active: true })).status, 200)

    // Clearing the assignment clears the expiry with it.
    const cleared = await call(admin, 'PATCH', path, { plan_id: null, expires_at: inAWeek })
    assert.deepEqual([cleared.body.data.assigned, cleared.body.data.expires_at, cleared.body.data.effective.key], [null, null, FREE_KEY])

    // Bulk: all or nothing, at most 200.
    const bulkPath = '/api/admin/plans/assign'
    assert.equal((await call(admin, 'POST', bulkPath, { user_ids: [], plan_id: pro.id })).status, 400)
    assert.equal((await call(admin, 'POST', bulkPath, { user_ids: Array.from({ length: 201 }, () => crypto.randomUUID()), plan_id: pro.id })).status, 400)
    const missing = await call(admin, 'POST', bulkPath, { user_ids: [bina.id, crypto.randomUUID()], plan_id: pro.id })
    assert.deepEqual([missing.status, missing.body.code], [404, 'USERS_NOT_FOUND'])
    assert.equal((await prisma.user.findUnique({ where: { id: bina.id } })).plan_id, null)
    const bulk = await call(admin, 'POST', bulkPath, { user_ids: [bina.id, chandra.id, bina.id], plan_id: pro.id, note: 'Launch offer' })
    assert.deepEqual([bulk.status, bulk.body.data.updated], [200, 2])
    assert.equal((await prisma.user.count({ where: { plan_id: pro.id, plan_note: 'Launch offer' } })), 2)
  })

  await t.test('caps on save: refused with 400 naming the plan only when the switch is on', async () => {
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: { branches: 1, notices: 1, links: 1 }, features: {} })
    const business = (branches, notices) => ({
      business: {
        branches: Array.from({ length: branches }, (_, i) => ({ name: `Branch ${i + 1}`, address: 'Kathmandu' })),
        notices: Array.from({ length: notices }, (_, i) => ({ kind: 'OFFER', title: `Notice ${i + 1}`, ends_on: '2031-01-01' })),
      },
    })

    enforce(true)
    const tooMany = await call(alice, 'PUT', '/api/profile', business(2, 0))
    assert.equal(tooMany.status, 400)
    assert.deepEqual([tooMany.body.code, tooMany.body.cap, tooMany.body.limit], ['PLAN_CAP', 'branches', 1])
    assert.match(tooMany.body.message, /Your plan \(Free\) allows up to 1 branches/)
    assert.equal((await call(alice, 'PUT', '/api/profile/draft', business(1, 2))).body.cap, 'notices')
    assert.equal((await call(alice, 'PUT', '/api/profile', business(1, 1))).status, 200)
    // Above the product's own maximum is still the schema's answer, plan or no plan.
    assert.equal((await call(alice, 'PUT', '/api/profile', business(7, 0))).body.code, undefined)

    assert.equal((await call(alice, 'POST', '/api/links', { title: 'One', url: 'example.com' })).status, 201)
    const second = await call(alice, 'POST', '/api/links', { title: 'Two', url: 'example.org' })
    assert.deepEqual([second.status, second.body.code, second.body.cap, second.body.limit], [400, 'PLAN_CAP', 'links', 1])

    enforce(false)
    assert.equal((await call(alice, 'PUT', '/api/profile', business(2, 2))).status, 200)
    assert.equal((await call(alice, 'PUT', '/api/profile/draft', business(3, 3))).status, 200)
    assert.equal((await call(alice, 'POST', '/api/links', { title: 'Two', url: 'example.org' })).status, 201)

    // Switched on later: what the account already has can be kept and edited, not grown.
    enforce(true)
    assert.equal((await call(alice, 'PUT', '/api/profile', business(2, 2))).status, 200)
    assert.equal((await call(alice, 'PUT', '/api/profile', business(3, 3))).status, 200, 'three are already in the draft')
    assert.equal((await call(alice, 'PUT', '/api/profile', business(4, 0))).body.code, 'PLAN_CAP')
    assert.equal((await call(alice, 'POST', '/api/links', { title: 'Three', url: 'example.net' })).body.code, 'PLAN_CAP')
    // A plan with room (PRO has the system ceilings).
    await call(admin, 'PATCH', `/api/admin/users/${alice.id}/plan`, { plan_id: pro.id })
    assert.equal((await call(alice, 'PUT', '/api/profile', business(6, 3))).status, 200)
    assert.equal((await call(alice, 'POST', '/api/links', { title: 'Three', url: 'example.net' })).status, 201)
    await call(admin, 'PATCH', `/api/admin/users/${alice.id}/plan`, { plan_id: null })
  })

  await t.test('feature switches: 403 PLAN_FEATURE on the write routes only when the switch is on', async () => {
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { limits: {}, features: { appointments: false, private_feedback: false, brochure_pdf: false } })
    await prisma.user.update({ where: { id: chandra.id }, data: { plan_id: null } })
    const wants = (appointments, feedback) => ({ business: { appointments: { enabled: appointments }, feedback_enabled: feedback } })

    enforce(true)
    const appts = await call(chandra, 'PUT', '/api/profile', wants(true, false))
    assert.deepEqual([appts.status, appts.body.code, appts.body.feature], [403, 'PLAN_FEATURE', 'appointments'])
    const feedback = await call(chandra, 'PUT', '/api/profile/draft', wants(false, true))
    assert.deepEqual([feedback.status, feedback.body.code, feedback.body.feature], [403, 'PLAN_FEATURE', 'private_feedback'])
    const brochure = await call(chandra, 'POST', '/api/profile/brochure')
    assert.deepEqual([brochure.status, brochure.body.code, brochure.body.feature], [403, 'PLAN_FEATURE', 'brochure_pdf'])
    assert.equal((await call(chandra, 'PUT', '/api/profile', wants(false, false))).status, 200)
    assert.deepEqual([(await me(chandra)).features.appointments, (await me(chandra)).features.event_badges], [false, true])

    enforce(false)
    assert.equal((await call(chandra, 'PUT', '/api/profile', wants(true, true))).status, 200)
    const open = await call(chandra, 'POST', '/api/profile/brochure')
    assert.equal(open.status, 400)
    assert.equal(open.body.code, undefined)

    // Already on when the switch arrives: the rest of the profile can still be saved.
    enforce(true)
    assert.equal((await call(chandra, 'PUT', '/api/profile', { ...wants(true, true), company: 'Chandra Traders' })).status, 200)
  })

  await t.test('default, deactivate and delete rules', async () => {
    const defaults = async () => (await prisma.plan.findMany({ where: { is_default: true }, select: { key: true } })).map((p) => p.key)
    assert.deepEqual(await defaults(), [FREE_KEY])

    const del = await call(admin, 'DELETE', `/api/admin/plans/${free.id}`)
    assert.deepEqual([del.status, del.body.code], [409, 'PLAN_IS_DEFAULT'])
    const off = await call(admin, 'PATCH', `/api/admin/plans/${free.id}/active`, { is_active: false })
    assert.deepEqual([off.status, off.body.code], [409, 'PLAN_IS_DEFAULT'])

    // Bina is assigned to PRO: it cannot be deleted, only deactivated.
    await call(admin, 'PATCH', `/api/admin/users/${bina.id}/plan`, { plan_id: pro.id })
    const inUse = await call(admin, 'DELETE', `/api/admin/plans/${pro.id}`)
    assert.deepEqual([inUse.status, inUse.body.code], [409, 'PLAN_IN_USE'])
    assert.match(inUse.body.message, /1 account is assigned/)

    // Two admins choosing a default at the same moment: still exactly one.
    const extra = (await call(admin, 'POST', '/api/admin/plans', { key: K('EXTRA'), name: 'Extra', limits: { ai_bio: 1 } })).body.data
    for (let round = 0; round < 3; round += 1) {
      const answers = await Promise.all([pro.id, extra.id, free.id].map((id) => call(admin, 'POST', `/api/admin/plans/${id}/default`)))
      assert.ok(answers.every((r) => r.status === 200), JSON.stringify(answers.map((r) => r.body)))
      assert.equal((await defaults()).length, 1)
    }
    assert.equal((await call(admin, 'POST', `/api/admin/plans/${pro.id}/default`)).status, 200)
    assert.deepEqual(await defaults(), [PRO_KEY])
    // The old default can now go; the new one cannot.
    assert.equal((await call(admin, 'DELETE', `/api/admin/plans/${pro.id}`)).body.code, 'PLAN_IS_DEFAULT')
    assert.equal((await call(admin, 'DELETE', `/api/admin/plans/${extra.id}`)).status, 200)
    assert.equal((await call(admin, 'DELETE', `/api/admin/plans/${extra.id}`)).status, 404)
    assert.equal((await call(admin, 'POST', `/api/admin/plans/${free.id}/default`)).status, 200)
    await call(admin, 'PATCH', `/api/admin/users/${bina.id}/plan`, { plan_id: null })
    await prisma.user.updateMany({ where: { id: { in: madeUsers } }, data: { plan_id: null } })
    assert.equal((await call(admin, 'DELETE', `/api/admin/plans/${pro.id}`)).status, 200)
  })

  await t.test('products and team tiers are pricing entries only: never assigned, never the default, no limits', async () => {
    const product = await call(admin, 'POST', '/api/admin/plans', {
      key: K('PACK'), name: 'Pack', kind: 'PRODUCT', billing: 'ONE_TIME', price_monthly: 79900,
      limits: { ai_bio: 3 }, features: { appointments: false },
    })
    assert.equal(product.status, 201)
    assert.deepEqual([product.body.data.kind, product.body.data.limits, product.body.data.features], ['PRODUCT', {}, {}])
    const tier = (await call(admin, 'POST', '/api/admin/plans', { key: K('TIER'), name: 'Tier', kind: 'TEAM', billing: 'PER_MEMBER', price_monthly: 14900, price_yearly: 11900 })).body.data

    for (const entry of [product.body.data, tier]) {
      const assign = await call(admin, 'PATCH', `/api/admin/users/${bina.id}/plan`, { plan_id: entry.id })
      assert.deepEqual([assign.status, assign.body.code], [409, 'NOT_ACCOUNT_PLAN'])
      const bulk = await call(admin, 'POST', '/api/admin/plans/assign', { user_ids: [bina.id], plan_id: entry.id })
      assert.deepEqual([bulk.status, bulk.body.code], [409, 'NOT_ACCOUNT_PLAN'])
      const def = await call(admin, 'POST', `/api/admin/plans/${entry.id}/default`)
      assert.deepEqual([def.status, def.body.code], [409, 'NOT_ACCOUNT_PLAN'])
    }
    assert.equal((await prisma.user.findUnique({ where: { id: bina.id } })).plan_id, null)
    assert.deepEqual((await prisma.plan.findMany({ where: { is_default: true }, select: { key: true } })).map((p) => p.key), [FREE_KEY])
    // Limits sent later for a pricing entry are dropped too.
    const edited = await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { limits: { ai_bio: 1 } })
    assert.deepEqual([edited.status, edited.body.data.limits], [200, {}])

    // The default plan must stay an account plan; so must a plan with accounts on it.
    const turn = await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { kind: 'PRODUCT' })
    assert.deepEqual([turn.status, turn.body.code], [409, 'NOT_ACCOUNT_PLAN'])
    const held = (await call(admin, 'POST', '/api/admin/plans', { key: K('HELD'), name: 'Held' })).body.data
    await call(admin, 'PATCH', `/api/admin/users/${bina.id}/plan`, { plan_id: held.id })
    assert.equal((await call(admin, 'PUT', `/api/admin/plans/${held.id}`, { kind: 'TEAM' })).body.code, 'PLAN_IN_USE')
    await call(admin, 'PATCH', `/api/admin/users/${bina.id}/plan`, { plan_id: null })
    assert.equal((await call(admin, 'PUT', `/api/admin/plans/${held.id}`, { kind: 'TEAM' })).status, 200)
    // Even if a row ends up pointing at a pricing entry, it never applies to the account.
    await prisma.user.update({ where: { id: bina.id }, data: { plan_id: tier.id } })
    assert.equal((await me(bina)).plan.key, FREE_KEY)
    const counted = (await call(admin, 'GET', '/api/admin/plans')).body.data
    assert.equal(counted.plans.find((p) => p.id === tier.id).accounts, 0)
    assert.equal(counted.plans.reduce((sum, p) => sum + p.accounts, 0), counted.total_accounts)
    await prisma.user.update({ where: { id: bina.id }, data: { plan_id: null } })

    // Free billing means a price of 0; the new fields are validated.
    const bad = async (body) => (await call(admin, 'POST', '/api/admin/plans', { key: K('BAD'), name: 'Bad', ...body }))
    assert.deepEqual([(await bad({ billing: 'FREE', price_monthly: 100 })).status, (await bad({ billing: 'FREE', price_monthly: 100 })).body.code], [400, 'FREE_HAS_PRICE'])
    assert.equal((await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { billing: 'FREE' })).body.code, 'FREE_HAS_PRICE')
    for (const body of [{ kind: 'OTHER' }, { billing: 'WEEKLY' }, { badge: 'HOT' }, { show_on_landing: 'yes' }, { marketing: { made_up: 'x' } },
      { marketing: { name_ne: 'x'.repeat(61) } }, { marketing: { description_ne: 'x'.repeat(161) } }, { description: 'x'.repeat(161) },
      { marketing: { features_en: Array(9).fill('line') } }, { marketing: { features_ne: ['x'.repeat(81)] } }, { marketing: { cta_en: 'x'.repeat(41) } },
      { marketing: { cta_href: 'https://evil.example' } }, { marketing: { cta_href: '//evil.example' } }, { marketing: { cta_href: 'javascript:alert(1)' } },
      { marketing: { cta_href: 'register' } }, { marketing: { cta_href: '/\\evil.example' } }]) {
      assert.equal((await bad(body)).status, 400, JSON.stringify(body))
    }
    assert.equal(await prisma.plan.count({ where: { key: K('BAD') } }), 0)
  })

  await t.test('the public pricing endpoint: only public fields, in order, and it follows every admin change', async () => {
    const res = await fetch(`${BASE}/api/plans/public`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('cache-control'), 'public, max-age=60')

    const tier = (await call(admin, 'GET', '/api/admin/plans')).body.data.plans.find((p) => p.key === K('TIER'))
    const marketing = {
      name_ne: 'टियर', description_ne: 'परीक्षणका लागि।', features_en: ['Up to 10 members', 'One shared design'], features_ne: ['10 जनासम्म सदस्य', 'एउटै डिजाइन'],
      cta_en: 'Join the Waitlist', cta_ne: 'नाम लेखाउनुहोस्', cta_href: '/register',
    }
    // (The throwaway Pro was deleted by the delete rules above.)
    const plus = (await call(admin, 'POST', '/api/admin/plans', { key: K('PLUS'), name: 'Pro', price_monthly: 19900 })).body.data
    const shown = await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { show_on_landing: true, badge: 'COMING_SOON', description: 'For small teams.', sort_order: 998, marketing })
    assert.equal(shown.status, 200)
    await call(admin, 'PUT', `/api/admin/plans/${plus.id}`, { show_on_landing: true, sort_order: 998, marketing: { features_en: ['Everything in Free'], cta_href: '/printing-order' } })
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { show_on_landing: true, sort_order: 997, billing: 'FREE' })

    let list = await publicList()
    // Nothing but the public fields, for every entry (the real ones too).
    for (const plan of list) {
      assert.deepEqual(Object.keys(plan).sort(), PUBLIC_KEYS, plan.key)
      assert.deepEqual(Object.keys(plan.marketing).sort(), MARKETING_KEYS, plan.key)
    }
    const text = JSON.stringify(list)
    // Limits and switches ARE public now (the comparison table), but only the keys of plan.config.js, resolved.
    for (const secret of ['is_default', 'is_active', 'accounts', 'plan_note', 'sort_order', 'show_on_landing', '"id"', 'created_at', free.id, bina.id]) assert.ok(!text.includes(secret), secret)
    const { LIMITS: CONFIG_LIMITS, FEATURE_KEYS: CONFIG_FEATURES } = require('./plan.config')
    for (const plan of list) {
      if (plan.kind !== 'ACCOUNT') { assert.deepEqual([plan.limits, plan.features], [null, null], plan.key); continue }
      assert.deepEqual(Object.keys(plan.limits).sort(), CONFIG_LIMITS.map((l) => l.key).sort(), plan.key)
      assert.deepEqual(Object.keys(plan.features).sort(), [...CONFIG_FEATURES].sort(), plan.key)
    }
    // sort_order first, then name: Free (997), then Pro before Tier (both 998).
    const mine = list.filter((p) => p.key.startsWith(K('')))
    assert.deepEqual(mine.map((p) => p.key), [FREE_KEY, K('PLUS'), K('TIER')])
    assert.deepEqual(mine[2], {
      key: K('TIER'), kind: 'TEAM', billing: 'PER_MEMBER', name: 'Tier', description: 'For small teams.',
      price_monthly: 14900, price_yearly: 11900, badge: 'COMING_SOON', marketing, limits: null, features: null,
    })
    assert.deepEqual([mine[0].billing, mine[0].price_monthly, mine[0].badge, mine[0].marketing.cta_href, mine[0].marketing.features_en], ['FREE', 0, null, '', []])
    assert.equal(mine[1].marketing.cta_href, '/printing-order')

    // An admin edits the price and a Nepali feature line: the landing data follows at once.
    const lines = ['20 जनासम्म सदस्य', 'एउटै डिजाइन']
    assert.equal((await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { price_monthly: 17900, price_yearly: 14300, marketing: { ...marketing, features_ne: lines } })).status, 200)
    list = await publicList()
    const after = list.find((p) => p.key === K('TIER'))
    assert.deepEqual([after.price_monthly, after.price_yearly, after.marketing.features_ne, after.marketing.features_en], [17900, 14300, lines, marketing.features_en])

    // Hidden from the landing page: gone. Shown again but deactivated: gone.
    await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { show_on_landing: false })
    assert.ok(!(await publicList()).some((p) => p.key === K('TIER')))
    await call(admin, 'PUT', `/api/admin/plans/${tier.id}`, { show_on_landing: true })
    assert.ok((await publicList()).some((p) => p.key === K('TIER')))
    assert.equal((await call(admin, 'PATCH', `/api/admin/plans/${tier.id}/active`, { is_active: false })).status, 200)
    assert.ok(!(await publicList()).some((p) => p.key === K('TIER')))

    // A stored target that is not an in-app path (written around the API) is never handed out.
    await prisma.plan.update({ where: { id: plus.id }, data: { marketing: { cta_href: 'https://evil.example', features_en: ['ok', 7, ''] } } })
    const tampered = (await publicList()).find((p) => p.key === K('PLUS'))
    assert.deepEqual([tampered.marketing.cta_href, tampered.marketing.features_en], ['', ['ok']])

    // Reordering needs every plan, exactly once.
    const all = (await call(admin, 'GET', '/api/admin/plans')).body.data.plans.map((p) => p.id)
    for (const ids of [all.slice(1), [...all, crypto.randomUUID()], [...all.slice(1), all[1]]]) {
      const refused = await call(admin, 'PUT', '/api/admin/plans/reorder', { ids })
      assert.deepEqual([refused.status, refused.body.code], [409, 'PLANS_CHANGED'])
    }
    await call(admin, 'PUT', `/api/admin/plans/${free.id}`, { show_on_landing: false, billing: 'MONTHLY' })
    await call(admin, 'PUT', `/api/admin/plans/${plus.id}`, { show_on_landing: false })
  })

  await t.test('the usage report: totals per feature and the top accounts, from the counted rows', async () => {
    const period = rules.periodFor()
    const report = (await call(admin, 'GET', `/api/admin/plans/usage?period=${period}`)).body.data
    const rows = await prisma.usageCounter.findMany({ where: { period } })
    const sum = (feature) => rows.filter((r) => r.feature === feature).reduce((n, r) => n + r.count, 0)
    assert.deepEqual(report.features.map((f) => [f.key, f.total]), [['ai_bio', sum('ai_bio')], ['ai_followup', sum('ai_followup')], ['card_scan', sum('card_scan')]])
    assert.equal(report.total, rows.reduce((n, r) => n + r.count, 0))
    assert.ok(report.top_users.length <= 20)
    for (let i = 1; i < report.top_users.length; i += 1) assert.ok(report.top_users[i - 1].total >= report.top_users[i].total)
    const top = report.top_users.find((u) => u.id === chandra.id)
    assert.equal(top.used.ai_followup, 25)
    assert.equal(top.total, top.used.ai_bio + top.used.ai_followup + top.used.card_scan)
    assert.equal(top.username, chandra.username)
    assert.equal(top.password_hash, undefined)

    const past = (await call(admin, 'GET', '/api/admin/plans/usage?period=2020-01')).body.data
    assert.deepEqual([past.total, past.top_users.length, past.features.map((f) => f.total)], [0, 0, [0, 0, 0]])
    const noPeriod = (await call(admin, 'GET', '/api/admin/plans/usage')).body.data
    assert.equal(noPeriod.period, period)
    assert.equal(typeof service.usageReport, 'function')
  })
})
