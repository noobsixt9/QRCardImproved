/*
 * The access policy held against the live route table. No database: it only loads the app and
 * reads its routes, so it runs in every `node --test`.
 *
 * It fails when a route exists that src/access/policy.js does not cover, or when a route's
 * middleware does not enforce the class the policy gives it. That is the guard against a new
 * route shipping with no access rule.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const rateLimit = require('express-rate-limit')

const auth = require('../middleware/auth')
const requireRole = require('../middleware/requireRole')
const requireUser = require('../middleware/requireUser')
const { listRoutes } = require('../utils/routeTable')
const { checkAccess, ruleProblems } = require('./check')
const policy = require('./policy')

const handler = (_req, res) => res.json({})
const limiter = () => rateLimit({ windowMs: 1000, max: 5 })

/** A small app shaped like the real one, plus whatever `extra` mounts. */
function appWith(extra) {
  const app = express()
  const admin = express.Router()
  admin.use(auth, requireRole('ADMIN'))
  admin.get('/dashboard', handler)
  const links = express.Router()
  links.use(auth, requireRole('USER', 'ADMIN'))
  links.get('/', handler)
  app.use('/api/admin', admin)
  app.use('/api/links', links)
  extra?.({ app, admin, links })
  return app
}
const RULES = [
  { class: 'admin', prefix: '/api/admin', reason: 'the admin panel' },
  { class: 'user', prefix: '/api/links', reason: 'the caller\'s own links' },
]
const problemsOf = (extra, rules = RULES) => checkAccess(appWith(extra), rules).problems

test('the guards carry what the route table reads', () => {
  assert.deepEqual(auth.accessRule, { kind: 'auth' })
  assert.deepEqual(requireUser.accessRule, { kind: 'account' })
  assert.deepEqual({ ...requireRole('ADMIN').accessRule, roles: [...requireRole('ADMIN').accessRule.roles] }, { kind: 'role', roles: ['ADMIN'] })
  assert.deepEqual([...requireRole('USER', 'ADMIN').accessRule.roles], ['USER', 'ADMIN'])
  // The tag is a description only: it cannot be changed to widen a route.
  assert.throws(() => { 'use strict'; requireRole('ADMIN').accessRule.roles.push('USER') })
})

test('requireRole still refuses: no user 401, wrong role 403, right role passes', () => {
  const run = (roles, user) => {
    let status = null
    let passed = false
    const res = { status(code) { status = code; return this }, json() { return this } }
    requireRole(...roles)({ user }, res, () => { passed = true })
    return passed ? 'next' : status
  }
  assert.equal(run(['ADMIN'], undefined), 401)
  assert.equal(run(['ADMIN'], { role: 'USER' }), 403)
  assert.equal(run(['ADMIN'], { role: 'ADMIN' }), 'next')
  assert.equal(run(['USER', 'ADMIN'], { role: 'USER' }), 'next')
  // A role that is not a known one never passes, whatever it is.
  assert.equal(run(['USER', 'ADMIN'], { role: 'OWNER' }), 403)
  assert.equal(run(['USER', 'ADMIN'], { role: undefined }), 403)
})

test('the route table lists nested routers, mount paths with parameters, and what runs before each handler', () => {
  const app = express()
  const inner = express.Router({ mergeParams: true })
  inner.post('/adjust', handler)
  const users = express.Router()
  users.get('/open', handler)
  users.use(auth, requireRole('ADMIN'))
  users.get('/:id', limiter(), handler)
  users.use('/:id/credit', inner)
  app.use('/api/users', users)
  app.get('/health', handler)

  const routes = listRoutes(app)
  assert.deepEqual(routes.map((r) => r.key), ['GET /api/users/open', 'GET /api/users/:id', 'POST /api/users/:id/credit/adjust', 'GET /health'])
  const [open, one, adjust] = routes
  // Middleware added with router.use() does not cover what was declared before it.
  assert.equal(open.guards.auth, false)
  assert.equal(open.guards.roles, null)
  assert.deepEqual(one.chain.map((m) => m.kind), ['auth', 'role', 'rate-limit', null])
  assert.deepEqual(one.guards.roles, ['ADMIN'])
  assert.equal(one.guards.rateLimited, true)
  // A router mounted inside a guarded router is guarded too.
  assert.equal(adjust.guards.auth, true)
  assert.deepEqual(adjust.guards.roles, ['ADMIN'])
})

test('two role checks in a row let through only what both allow', () => {
  const app = express()
  const router = express.Router()
  router.use(auth, requireRole('USER', 'ADMIN'))
  router.get('/x', requireRole('ADMIN'), handler)
  app.use('/api', router)
  assert.deepEqual(listRoutes(app)[0].guards.roles, ['ADMIN'])
})

test('THE GUARD: every route of the real app has exactly one access rule, and its middleware enforces it', () => {
  const app = require('../app')
  const { routes, entries, problems, counts } = checkAccess(app)
  assert.deepEqual(problems, [], `\n${problems.join('\n')}\n`)
  assert.equal(entries.length, routes.length)
  assert.ok(routes.length >= 180, `only ${routes.length} routes were found: the route table is not reading the app`)
  // Every class is in use, and the admin panel is where it is expected.
  for (const name of policy.CLASSES) assert.ok(counts[name] > 0, `no route has the class ${name}`)
  for (const { route, rule } of entries) {
    assert.equal(route.path.startsWith('/api/admin'), rule.class === 'admin', `${route.key} is ${rule.class}`)
    if (rule.class === 'admin') assert.deepEqual(route.guards.roles, ['ADMIN'], route.key)
  }
})

test('the policy file itself is well formed', () => {
  assert.deepEqual(ruleProblems(policy.RULES), [])
  assert.ok(ruleProblems([{ class: 'user', prefix: '/api/x' }]).some((p) => p.includes('needs a reason')))
  assert.ok(ruleProblems([{ class: 'public', routes: ['GET /x'], reason: 'something public here' }]).some((p) => p.includes('what protects it')))
  assert.ok(ruleProblems([{ class: 'owner-of-resource', routes: ['GET /x/:id'], reason: 'one of the caller\'s things' }]).some((p) => p.includes('ownership check')))
  assert.ok(ruleProblems([{ class: 'public', prefix: '/api/open', reason: 'a whole public area', protect: ['rate-limit'] }]).some((p) => p.includes('list public routes by name')))
  assert.ok(ruleProblems([...RULES, { class: 'user', prefix: '/api/admin/extra', reason: 'inside the admin area' }]).some((p) => p.includes('lies inside')))
  const twice = [{ class: 'user', routes: ['GET /a'], reason: 'first rule for it' }, { class: 'admin', routes: ['GET /a'], reason: 'second rule for it' }]
  assert.ok(ruleProblems(twice).some((p) => p.includes('listed by two rules')))
})

test('a well-guarded app has no problems', () => {
  assert.deepEqual(problemsOf(), [])
})

test('FAILS: a new router mounted with no rule in the policy', () => {
  const problems = problemsOf(({ app }) => {
    const reports = express.Router()
    reports.get('/all-users', auth, requireRole('ADMIN'), handler)
    app.use('/api/reports', reports)
  })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /GET \/api\/reports\/all-users: no access rule covers this route/)
})

test('FAILS: a route added to a signed-in area without the sign-in check', () => {
  const problems = problemsOf(({ app }) => {
    const more = express.Router()
    more.get('/export', handler)
    app.use('/api/links', more)
  })
  assert.ok(problems.some((p) => /GET \/api\/links\/export \[user\]: no sign-in check/.test(p)), problems.join('\n'))
})

test('FAILS: an admin route that forgot the role check, or lets ordinary users in', () => {
  const noRole = problemsOf(({ app }) => {
    const extra = express.Router()
    extra.get('/secrets', auth, handler)
    app.use('/api/admin/extra', extra)
  })
  assert.ok(noRole.some((p) => /GET \/api\/admin\/extra\/secrets \[admin\]: no role check/.test(p)), noRole.join('\n'))

  const wrongRole = problemsOf(({ app }) => {
    const extra = express.Router()
    extra.get('/secrets', auth, requireRole('USER', 'ADMIN'), handler)
    app.use('/api/admin/extra', extra)
  })
  assert.ok(wrongRole.some((p) => /lets in USER, ADMIN but the policy says ADMIN/.test(p)), wrongRole.join('\n'))
})

test('FAILS: a route declared before the router\'s guards', () => {
  const app = express()
  const admin = express.Router()
  admin.get('/early', handler)
  admin.use(auth, requireRole('ADMIN'))
  admin.get('/dashboard', handler)
  app.use('/api/admin', admin)
  const { problems } = checkAccess(app, RULES)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /GET \/api\/admin\/early \[admin\]: no sign-in check/)
})

test('FAILS: an upload or handler running before the guards', () => {
  const upload = function upload(_req, _res, next) { next() }
  const beforeAuth = problemsOf(({ app }) => {
    const more = express.Router()
    more.post('/import', upload, auth, requireRole('USER', 'ADMIN'), handler)
    app.use('/api/links', more)
  })
  assert.ok(beforeAuth.some((p) => /runs upload before the sign-in check/.test(p)), beforeAuth.join('\n'))

  const beforeRole = problemsOf(({ app }) => {
    const more = express.Router()
    more.post('/import', auth, upload, requireRole('USER', 'ADMIN'), handler)
    app.use('/api/links', more)
  })
  assert.ok(beforeRole.some((p) => /runs upload before the role check/.test(p)), beforeRole.join('\n'))

  // A rate limiter first is fine.
  assert.deepEqual(problemsOf(({ app }) => {
    const more = express.Router()
    more.post('/import', limiter(), auth, requireRole('USER', 'ADMIN'), handler)
    app.use('/api/links', more)
  }), [])
})

test('FAILS: a route with an id in a signed-in area that the policy does not name', () => {
  const problems = problemsOf(({ links }) => links.delete('/:id', handler))
  assert.equal(problems.length, 1)
  assert.match(problems[0], /DELETE \/api\/links\/:id: has a parameter in its address, so it must be listed by name/)

  const named = [...RULES, { class: 'owner-of-resource', routes: ['DELETE /api/links/:id'], reason: 'one of the caller\'s links', resource: 'ProfileLink', check: 'where { id, user_id }' }]
  assert.deepEqual(problemsOf(({ links }) => links.delete('/:id', handler), named), [])
})

test('FAILS: public routes that are not what they say', () => {
  const open = (routes, protect = ['rate-limit']) => [...RULES, { class: 'public', routes, reason: 'a form for visitors', protect }]
  // A public write with no rate limiter.
  const unlimited = problemsOf(({ app }) => app.post('/api/open/form', handler), open(['POST /api/open/form'], ['write-only']))
  assert.ok(unlimited.some((p) => /a public route needs a rate limiter/.test(p)), unlimited.join('\n'))
  // Declared public but really behind sign-in: the policy would be lying.
  const guarded = problemsOf(({ app }) => app.post('/api/open/form', limiter(), auth, handler), open(['POST /api/open/form']))
  assert.ok(guarded.some((p) => /declared public but sits behind a sign-in/.test(p)), guarded.join('\n'))
  // Fine when limited and open.
  assert.deepEqual(problemsOf(({ app }) => app.post('/api/open/form', limiter(), handler), open(['POST /api/open/form'])), [])
})

test('FAILS: a rule left behind for a route that no longer exists', () => {
  const stale = [...RULES, { class: 'public', routes: ['GET /api/gone'], reason: 'a page that was removed', protect: ['public-data'] }]
  assert.ok(problemsOf(undefined, stale).some((p) => /GET \/api\/gone: the policy lists this route but the app has no such route/.test(p)))
  // A rule marked optional (a route that exists only with some configuration) may be absent.
  assert.deepEqual(problemsOf(undefined, [...RULES, { ...stale[2], optional: true }]), [])
})
