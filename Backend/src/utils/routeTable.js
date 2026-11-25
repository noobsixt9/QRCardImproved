/*
 * The route table of the live Express app: every route with its method, its full path and
 * the middleware that runs before its handler. Built by walking the app's own router stack,
 * so it lists what the server really answers, not what a file appears to declare.
 *
 * Used by src/access (the access policy check and the access matrix test).
 *
 *   listRoutes(app) → [{ method, path, key, chain: [{ name, kind, roles }], guards }]
 *
 * `kind` is how a middleware matters for access: 'auth' (middleware/auth.js), 'role'
 * (requireRole, with its `roles`), 'account' (requireUser), 'rate-limit' (express-rate-limit),
 * or null for everything else. The last entry of `chain` is the handler.
 */

/** The mount path a router layer was given, recovered from the pattern Express compiled for it. */
function layerPath(layer) {
  if (layer.regexp?.fast_slash) return ''
  if (layer.regexp?.fast_star) return '*'
  let source = String(layer.regexp?.source || '')
  // Each ":param" was compiled to a capture group; put the names back in order.
  let index = 0
  source = source.replace(/\(\?:(\\\/)?\(\[\^\\?\/\]\+\?\)\)/g, (_all, slash) => `${slash ? '/' : ''}:${layer.keys?.[index++]?.name ?? 'param'}`)
  source = source
    .replace(/^\^/, '')
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, '')
    .replace(/\(\?=\\\/\|\$\)$/, '')
    .replace(/\\\/\?\$$/, '')
    .replace(/\$$/, '')
    .replace(/\\(.)/g, '$1')
  return source
}

function describe(fn) {
  const rule = fn?.accessRule
  let kind = rule?.kind || null
  // express-rate-limit's middleware carries these two helpers.
  if (!kind && typeof fn?.resetKey === 'function' && typeof fn?.getKey === 'function') kind = 'rate-limit'
  return { name: fn?.name || '<anonymous>', kind, roles: rule?.roles ? [...rule.roles] : null }
}

const joinPath = (prefix, part) => {
  const joined = `${prefix}${part === '/' ? '' : part}`.replace(/\/{2,}/g, '/')
  return joined.length > 1 ? joined.replace(/\/$/, '') : joined || '/'
}

function walk(stack, prefix, inherited, out, depth) {
  // Middleware added with router.use() only runs for what is declared after it.
  const before = [...inherited]
  for (const layer of stack) {
    if (layer.route) {
      const paths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path]
      for (const routePath of paths) {
        const methods = new Map()
        for (const item of layer.route.stack) {
          const method = (item.method || '_all').toUpperCase()
          if (!methods.has(method)) methods.set(method, [])
          methods.get(method).push(describe(item.handle))
        }
        const shared = methods.get('_ALL') || []
        for (const [method, own] of methods) {
          if (method === '_ALL' && methods.size > 1) continue
          const path = joinPath(prefix, String(routePath))
          const chain = [...before, ...(method === '_ALL' ? own : [...shared, ...own])]
          out.push({ method: method === '_ALL' ? 'ALL' : method, path, key: `${method === '_ALL' ? 'ALL' : method} ${path}`, chain })
        }
      }
    } else if (layer.name === 'router' && Array.isArray(layer.handle?.stack)) {
      walk(layer.handle.stack, joinPath(prefix, layerPath(layer) || '/'), before, out, depth + 1)
    } else if (depth > 0) {
      // A router's own middleware. (The app's global ones, such as helmet and the body parser,
      // run for everything and say nothing about access, so they are left out.)
      const at = layerPath(layer)
      before.push({ ...describe(layer.handle), ...(at ? { at: joinPath(prefix, at) } : {}) })
    }
  }
}

/** What guards a route, read off its chain. */
function guardsOf(chain) {
  const handlerIndex = chain.length - 1
  const authIndex = chain.findIndex((m) => m.kind === 'auth')
  const roleIndexes = chain.map((m, i) => (m.kind === 'role' ? i : -1)).filter((i) => i >= 0)
  const roleSets = roleIndexes.map((i) => chain[i].roles)
  // Several role checks in a row all have to pass, so what gets through is what they share.
  const roles = roleSets.length ? roleSets.reduce((kept, set) => kept.filter((r) => set.includes(r))) : null
  return {
    auth: authIndex >= 0 && authIndex < handlerIndex,
    authIndex,
    roleIndex: roleIndexes.length ? roleIndexes[0] : -1,
    roles,
    account: chain.some((m, i) => m.kind === 'account' && i < handlerIndex),
    rateLimited: chain.some((m, i) => m.kind === 'rate-limit' && i < handlerIndex),
    // Anything that runs before the sign-in check other than a rate limiter.
    beforeAuth: authIndex > 0 ? chain.slice(0, authIndex).filter((m) => m.kind !== 'rate-limit').map((m) => m.name) : [],
  }
}

function listRoutes(app) {
  const stack = app?._router?.stack
  if (!Array.isArray(stack)) throw new Error('listRoutes needs an Express 4 app that has routes')
  const out = []
  walk(stack, '', [], out, 0)
  return out.map((route) => ({ ...route, guards: guardsOf(route.chain) }))
}

module.exports = { listRoutes, guardsOf, layerPath }
