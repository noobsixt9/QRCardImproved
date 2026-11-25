/*
 * Holds the route table (utils/routeTable.js) against the access policy (policy.js).
 *
 *   classify(routes, rules)    → { entries: [{ route, rule }], problems: [text] }
 *   checkAccess(app, rules?)   → { entries, problems, counts }   problems is empty when all is well
 *
 * A problem is any of:
 *   - a route no rule covers, or one that two rules cover
 *   - a rule naming a route that does not exist (a stale rule hides a renamed route)
 *   - a route with an id in its address under a signed-in area that is not listed by name
 *   - a route whose middleware does not enforce its class (no sign-in check, wrong roles,
 *     something running before the sign-in check, a public write with no rate limit ...)
 */
const { listRoutes } = require('../utils/routeTable')
const policy = require('./policy')

const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x) => b.includes(x))
const underPrefix = (path, prefix) => path === prefix || path.startsWith(`${prefix}/`)
const NEEDS_OWNERSHIP = ['owner-of-resource', 'team-owner', 'team-member']
const SIGNED_IN = ['user', ...NEEDS_OWNERSHIP]

/** Problems in the rules themselves, whatever the routes are. */
function ruleProblems(rules) {
  const problems = []
  const seen = new Map()
  rules.forEach((rule, index) => {
    const name = `rule #${index + 1} (${rule.class}${rule.prefix ? ` ${rule.prefix}` : ''})`
    if (!policy.CLASSES.includes(rule.class)) problems.push(`${name}: unknown class "${rule.class}"`)
    if (typeof rule.reason !== 'string' || rule.reason.trim().length < 10) problems.push(`${name}: needs a reason`)
    if (Boolean(rule.prefix) === Boolean(rule.routes)) problems.push(`${name}: needs either "prefix" or "routes"`)
    if (rule.prefix && !['user', 'admin'].includes(rule.class)) problems.push(`${name}: only user and admin areas may be given by prefix; list ${rule.class} routes by name`)
    if (rule.class === 'public' || rule.class === 'identity') {
      if (!Array.isArray(rule.protect) || !rule.protect.length) problems.push(`${name}: a ${rule.class} rule must say what protects it`)
      for (const p of rule.protect || []) if (!policy.PROTECTIONS.includes(p)) problems.push(`${name}: unknown protection "${p}"`)
    }
    if (NEEDS_OWNERSHIP.includes(rule.class) && (!rule.resource || !rule.check)) problems.push(`${name}: must name the resource and the ownership check`)
    for (const key of rule.routes || []) {
      if (seen.has(key)) problems.push(`${key}: listed by two rules (#${seen.get(key) + 1} and #${index + 1})`)
      seen.set(key, index)
    }
  })
  const prefixes = rules.filter((r) => r.prefix).map((r) => r.prefix)
  for (const a of prefixes) {
    for (const b of prefixes) if (a !== b && underPrefix(a, b)) problems.push(`prefix ${a} lies inside prefix ${b}: a route there would have two rules`)
  }
  if (new Set(prefixes).size !== prefixes.length) problems.push('the same prefix is given by two rules')
  return problems
}

/** The one rule for each route. A route listed by name is covered by that rule; otherwise by its area's prefix. */
function classify(routes, rules = policy.RULES) {
  const problems = ruleProblems(rules)
  const byKey = new Map()
  for (const rule of rules) for (const key of rule.routes || []) if (!byKey.has(key)) byKey.set(key, rule)

  const live = new Set(routes.map((r) => r.key))
  for (const [key, rule] of byKey) {
    if (!live.has(key) && !rule.optional) problems.push(`${key}: the policy lists this route but the app has no such route`)
  }

  const entries = []
  for (const route of routes) {
    const named = byKey.get(route.key)
    const areas = rules.filter((rule) => rule.prefix && underPrefix(route.path, rule.prefix))
    if (named) {
      entries.push({ route, rule: named })
    } else if (areas.length === 1) {
      const rule = areas[0]
      // An id in the address almost always names a record: say whose it must be.
      if (rule.class === 'user' && /[:*(]/.test(route.path)) {
        problems.push(`${route.key}: has a parameter in its address, so it must be listed by name in the access policy (owner-of-resource, team-owner, or user with the reason the parameter is not a record id)`)
      }
      entries.push({ route, rule })
    } else if (areas.length > 1) {
      problems.push(`${route.key}: covered by ${areas.length} prefix rules`)
    } else {
      problems.push(`${route.key}: no access rule covers this route. Add it to src/access/policy.js`)
    }
  }
  return { entries, problems }
}

/** Does the route's middleware enforce what its rule says? Returns the problems found. */
function guardProblems(route, rule) {
  const problems = []
  const say = (text) => problems.push(`${route.key} [${rule.class}]: ${text}`)
  const g = route.guards

  if (rule.class === 'public') {
    if (g.auth || g.roles) say('is declared public but sits behind a sign-in or role check')
    const writes = !['GET', 'HEAD', 'OPTIONS'].includes(route.method)
    if ((writes || rule.protect?.includes('rate-limit')) && !g.rateLimited) say('a public route needs a rate limiter in its middleware')
    return problems
  }

  if (!g.auth) {
    say('no sign-in check (middleware/auth.js) runs before the handler')
    return problems
  }
  if (g.beforeAuth.length) say(`runs ${g.beforeAuth.join(', ')} before the sign-in check; only a rate limiter may come first`)

  if (rule.class === 'identity') {
    if (g.roles) say('is declared identity (no account yet) but has a role check')
    return problems
  }

  const wanted = rule.class === 'admin' ? policy.ADMIN_ROLES : policy.USER_ROLES
  if (!g.roles) say(`no role check (requireRole) runs before the handler; needs ${wanted.join(' or ')}`)
  else if (!sameSet(g.roles, wanted)) say(`lets in ${g.roles.join(', ') || 'nobody'} but the policy says ${wanted.join(', ')}`)
  if (g.roles && g.roleIndex < g.authIndex) say('the role check runs before the sign-in check')

  // Nothing but the guards themselves (and rate limiters) may run before the role check:
  // no upload, no body validation, no handler.
  const early = route.chain.slice(0, Math.max(g.roleIndex, 0)).filter((m) => !['auth', 'role', 'account', 'rate-limit'].includes(m.kind))
  if (g.roles && early.length) say(`runs ${early.map((m) => m.name).join(', ')} before the role check`)
  return problems
}

function checkAccess(app, rules = policy.RULES) {
  const routes = listRoutes(app)
  const { entries, problems } = classify(routes, rules)
  for (const { route, rule } of entries) problems.push(...guardProblems(route, rule))
  const counts = Object.fromEntries(policy.CLASSES.map((name) => [name, 0]))
  for (const { rule } of entries) counts[rule.class] = (counts[rule.class] || 0) + 1
  return { routes, entries, problems, counts }
}

module.exports = { checkAccess, classify, guardProblems, ruleProblems, SIGNED_IN, NEEDS_OWNERSHIP }
