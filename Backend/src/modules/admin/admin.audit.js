/*
 * The admin audit log: one append-only line per thing an admin did (AdminAuditLog).
 *
 *   await recordAdminAction(req, { action, targetType, targetId, summary, detail })
 *   await recordAdminAction(req, { ... }, tx)     // inside prisma.$transaction: commits with the action
 *
 *  - NEVER throws. A logging failure must not fail the admin action: it is written to the
 *    server log (console.error, without the detail) and the function returns null.
 *    One exception by design: called with a transaction client, a failed INSERT aborts that
 *    Postgres transaction whatever we do here, so the action and its line fail together.
 *  - `detail` is passed through sanitizeDetail(): any key named like a password, token,
 *    secret, hash, one-time code, key, cookie or session is dropped (at any depth), long
 *    strings are cut, depth and size are capped. Callers still should not hand secrets in.
 *  - Who: req.user.id and the account's email (read once per request and remembered). An
 *    event without a signed-in admin (a failed admin sign-in) passes `actor: { id, email }`.
 *  - Where from: req.ip, which follows the app's "trust proxy" setting (app.js), so a
 *    forwarded address is believed only when it comes from the host's own proxy. The user
 *    agent is cut to 240 characters.
 *
 * Routes are covered in three layers, so a route cannot be missed:
 *   auditAdminRequests            ONE middleware on the whole /api/admin router (admin.routes.js).
 *                                 After a successful answer to any request that is not a GET,
 *                                 and to the GETs listed in AUDIT_ROUTES (exports, downloads),
 *                                 it writes a line: the action named in AUDIT_ROUTES, the
 *                                 record's id from the address, the sanitized body or filter.
 *                                 A route missing from the table is still logged, as
 *                                 ADMIN_ACTION_UNLISTED. It also logs every failed step-up
 *                                 confirmation (a wrong password on a guarded action).
 *   req.audit.set({ summary, detail, targetId })
 *                                 a handler that knows the before/after facts adds them to
 *                                 that line.
 *   recordAdminAction(req, ..., tx)
 *                                 a handler writes the line itself, inside its transaction;
 *                                 the middleware then writes nothing more for that request.
 * admin.audit.coverage.test.js walks the live route table and fails when a state-changing or
 * exporting /api/admin route is neither in AUDIT_ROUTES nor, with a reason, in AUDIT_EXCLUDED
 * (and when either table names a route that no longer exists).
 *
 * There is no way to edit or delete a line: no route, and nothing in the code calls
 * update/delete on this model (a test holds both).
 */
const prisma = require('../../config/db')

const MAX_STRING = 500
const MAX_SUMMARY = 300
const MAX_KEYS = 40
const MAX_ARRAY = 25
const MAX_DEPTH = 4
const MAX_DETAIL_BYTES = 8000
const MAX_USER_AGENT = 240

// A key is refused when its name contains any of these (case-insensitive, separators ignored).
const SECRET_KEY = /pass(word|wd|code)?|pwd|token|secret|hash|otp|totp|recovery|credential|authorization|cookie|session|signature|api[_-]?key|private[_-]?key|\bkey\b|_key$|^key_|salt|pin\b|cvv|card[_-]?number/i

function isSecretKey(name) {
  return SECRET_KEY.test(String(name))
}

function sanitizeValue(value, depth) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value
  if (typeof value === 'bigint') return value.toString()
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
  if (Buffer.isBuffer(value)) return `[${value.length} bytes]`
  if (typeof value === 'function' || typeof value === 'symbol') return undefined
  if (depth >= MAX_DEPTH) return '[…]'
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ARRAY).map((item) => sanitizeValue(item, depth + 1)).filter((item) => item !== undefined)
    if (value.length > MAX_ARRAY) out.push(`[+${value.length - MAX_ARRAY} more]`)
    return out
  }
  if (typeof value === 'object') {
    // Prisma Decimal and friends: anything that knows how to print itself as a plain value.
    if (typeof value.toJSON === 'function' && Object.getPrototypeOf(value) !== Object.prototype) {
      try { return sanitizeValue(value.toJSON(), depth + 1) } catch { return null }
    }
    const out = {}
    let kept = 0
    for (const [key, inner] of Object.entries(value)) {
      if (isSecretKey(key)) continue
      if (kept >= MAX_KEYS) { out['…'] = 'more fields left out'; break }
      const clean = sanitizeValue(inner, depth + 1)
      if (clean === undefined) continue
      out[String(key).slice(0, 80)] = clean
      kept += 1
    }
    return out
  }
  return undefined
}

/** A copy of `detail` that is safe to keep: no secrets, no huge values. Null for nothing. */
function sanitizeDetail(detail) {
  if (detail === null || detail === undefined) return null
  let clean
  try {
    clean = sanitizeValue(detail, 0)
  } catch {
    return { note: 'detail could not be recorded' }
  }
  if (clean === undefined || clean === null) return null
  if (typeof clean !== 'object' || Array.isArray(clean)) clean = { value: clean }
  if (!Object.keys(clean).length) return null
  let size = 0
  try { size = Buffer.byteLength(JSON.stringify(clean)) } catch { return { note: 'detail could not be recorded' } }
  if (size > MAX_DETAIL_BYTES) return { note: 'detail too large to record', keys: Object.keys(clean).slice(0, MAX_KEYS) }
  return clean
}

const clip = (value, max) => {
  if (value === null || value === undefined) return null
  // Control characters (new lines included) never reach a one-line field.
  // eslint-disable-next-line no-control-regex
  const text = String(value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  return text ? text.slice(0, max) : null
}

/** The caller's address as the app's trusted-proxy setting sees it (never a raw header). */
function requestIp(req) {
  return clip(req?.ip || req?.socket?.remoteAddress || '', 64)
}

async function actorOf(req, given, client) {
  if (given && (given.id || given.email)) return { id: given.id || null, email: clip(given.email, 254) }
  const id = req?.user?.id || null
  if (!id) return { id: null, email: null }
  if (req.auditActorEmail !== undefined) return { id, email: req.auditActorEmail }
  let email = clip(req.user.email, 254)
  if (!email) {
    try {
      // With the caller's transaction client when there is one: a second connection is never
      // waited for while the first is held.
      const row = await (client || prisma).user.findUnique({ where: { id }, select: { email: true, username: true } })
      email = clip(row?.email || row?.username, 254)
    } catch { email = null }
  }
  req.auditActorEmail = email
  return { id, email }
}

/**
 * Writes one audit line. Never throws; returns the new row's id or null.
 * `entry`: { action, targetType?, targetId?, summary, detail?, actor? }.
 * `tx`: an optional Prisma transaction client, so the line commits with the action.
 */
async function recordAdminAction(req, entry, tx) {
  // The database test suites drive hundreds of admin requests as throwaway admins. Outside
  // production, and only while RUN_DB_TESTS=1, those lines are not written unless the test
  // asks for them (AUDIT_LOG_IN_TESTS=1), so a test run leaves the log as it found it.
  // In production this is never true: nothing can switch the log off there.
  if (process.env.NODE_ENV !== 'production' && process.env.RUN_DB_TESTS === '1' && process.env.AUDIT_LOG_IN_TESTS !== '1') {
    if (req && typeof req === 'object') req.auditRecorded = true
    return null
  }
  try {
    const { action, targetType, targetId, summary, detail, actor } = entry || {}
    const name = clip(action, 60)
    if (!name) throw new Error('recordAdminAction needs an action')
    const who = await actorOf(req, actor, tx)
    const data = {
      actor_id: who.id,
      actor_email: who.email,
      action: name.toUpperCase().replace(/[^A-Z0-9_]/g, '_'),
      target_type: clip(targetType, 30)?.toUpperCase() || null,
      target_id: clip(targetId, 80),
      summary: clip(summary, MAX_SUMMARY) || name,
      detail: sanitizeDetail(detail) ?? undefined,
      ip: requestIp(req),
      user_agent: clip(req?.headers?.['user-agent'], MAX_USER_AGENT),
    }
    // Marked before the write: a handler's own line replaces the middleware's generic one.
    if (req && typeof req === 'object') req.auditRecorded = true
    const row = await (tx || prisma).adminAuditLog.create({ data, select: { id: true } })
    return row.id
  } catch (err) {
    // The detail is deliberately not printed: the server log is read by more people.
    console.error(`[audit] could not record ${String(entry?.action || 'an admin action').slice(0, 60)}: ${err?.message || err}`)
    return null
  }
}

/* ── The route table ─────────────────────────────────────────────────────── */

const A = '/api/admin'
/**
 * Every /api/admin route that changes something or hands data out: `METHOD path` (as
 * utils/routeTable.js prints it) → [action, target type]. Add a line here with a new route;
 * the coverage test fails until you do.
 */
const AUDIT_ROUTES = {
  // Orders
  [`GET ${A}/orders/export.csv`]: ['ORDERS_EXPORTED', 'ORDER'],
  [`GET ${A}/orders/:id/print-file`]: ['ORDER_PRINT_FILE_DOWNLOADED', 'ORDER'],
  [`GET ${A}/orders/:id/receipt`]: ['ORDER_RECEIPT_DOWNLOADED', 'ORDER'],
  [`GET ${A}/orders/:id/payment-proof`]: ['ORDER_PAYMENT_PROOF_VIEWED', 'ORDER'],
  [`POST ${A}/orders/:id/send-to-vendor`]: ['ORDER_VENDOR_ASSIGNED', 'ORDER'],
  [`POST ${A}/orders/:id/print-file`]: ['ORDER_ARTWORK_UPLOADED', 'ORDER'],
  [`POST ${A}/orders/:id/mark-refunded`]: ['ORDER_REFUNDED', 'ORDER'],
  [`POST ${A}/orders/:id/reject-proof`]: ['ORDER_PAYMENT_PROOF_REJECTED', 'ORDER'],
  [`POST ${A}/orders/:id/notes`]: ['ORDER_NOTE_ADDED', 'ORDER'],
  [`PATCH ${A}/orders/:id/status`]: ['ORDER_STATUS_CHANGED', 'ORDER'],
  [`PATCH ${A}/orders/:id/tracking`]: ['ORDER_TRACKING_CHANGED', 'ORDER'],
  [`POST ${A}/orders/:id/mark-paid`]: ['ORDER_MARKED_PAID', 'ORDER'],
  [`POST ${A}/payments/attempts/:reference/recheck`]: ['PAYMENT_RECHECKED', 'PAYMENT'],
  // Coupons
  [`POST ${A}/coupons`]: ['COUPON_CREATED', 'COUPON'],
  [`PATCH ${A}/coupons/:id`]: ['COUPON_UPDATED', 'COUPON'],
  [`DELETE ${A}/coupons/:id`]: ['COUPON_DELETED', 'COUPON'],
  // Users
  [`GET ${A}/users/export.csv`]: ['USERS_EXPORTED', 'USER'],
  [`POST ${A}/users`]: ['USER_CREATED', 'USER'],
  [`PATCH ${A}/users/:id/status`]: ['USER_STATUS_CHANGED', 'USER'],
  [`PATCH ${A}/users/:id/role`]: ['USER_ROLE_CHANGED', 'USER'],
  [`POST ${A}/users/:id/two-step/reset`]: ['USER_TWO_STEP_RESET', 'USER'],
  [`POST ${A}/users/:id/credit/adjust`]: ['USER_CREDIT_ADJUSTED', 'USER'],
  [`POST ${A}/users/:id/verification/grant`]: ['USER_VERIFICATION_GRANTED', 'USER'],
  [`DELETE ${A}/users/:id/verification/:kind`]: ['USER_VERIFICATION_REVOKED', 'USER'],
  [`PATCH ${A}/users/:id/plan`]: ['USER_PLAN_ASSIGNED', 'USER'],
  // Teams, testimonials
  [`PATCH ${A}/teams/:id/plan`]: ['TEAM_PLAN_CHANGED', 'TEAM'],
  [`PUT ${A}/teams/:id/team-plan`]: ['TEAM_PLAN_ASSIGNED', 'TEAM'],
  [`PATCH ${A}/feedback/:id/unpublish`]: ['TESTIMONIAL_UNPUBLISHED', 'FEEDBACK'],
  // Plans and plan purchases
  [`POST ${A}/plans`]: ['PLAN_CREATED', 'PLAN'],
  [`POST ${A}/plans/landing-seed`]: ['PLANS_SEEDED', 'PLAN'],
  [`PUT ${A}/plans/reorder`]: ['PLANS_REORDERED', 'PLAN'],
  [`POST ${A}/plans/assign`]: ['PLAN_ASSIGNED_BULK', 'PLAN'],
  [`PUT ${A}/plans/:id`]: ['PLAN_UPDATED', 'PLAN'],
  [`POST ${A}/plans/:id/default`]: ['PLAN_MADE_DEFAULT', 'PLAN'],
  [`PATCH ${A}/plans/:id/active`]: ['PLAN_ACTIVE_CHANGED', 'PLAN'],
  [`DELETE ${A}/plans/:id`]: ['PLAN_DELETED', 'PLAN'],
  [`GET ${A}/plan-purchases/:id/payment-proof`]: ['PURCHASE_PAYMENT_PROOF_VIEWED', 'PURCHASE'],
  [`POST ${A}/plan-purchases/:id/mark-paid`]: ['PURCHASE_MARKED_PAID', 'PURCHASE'],
  [`POST ${A}/plan-purchases/:id/reject-proof`]: ['PURCHASE_PAYMENT_PROOF_REJECTED', 'PURCHASE'],
  [`POST ${A}/plan-purchases/:id/refund`]: ['PURCHASE_REFUNDED', 'PURCHASE'],
  // Blog, messages, vendors
  [`POST ${A}/blog`]: ['BLOG_POST_CREATED', 'BLOG'],
  [`POST ${A}/blog/images`]: ['BLOG_IMAGE_UPLOADED', 'BLOG'],
  [`PUT ${A}/blog/:id`]: ['BLOG_POST_UPDATED', 'BLOG'],
  [`POST ${A}/blog/:id/publish`]: ['BLOG_POST_PUBLISHED', 'BLOG'],
  [`POST ${A}/blog/:id/unpublish`]: ['BLOG_POST_UNPUBLISHED', 'BLOG'],
  [`DELETE ${A}/blog/:id`]: ['BLOG_POST_DELETED', 'BLOG'],
  [`PATCH ${A}/site-messages/:id`]: ['MESSAGE_UPDATED', 'MESSAGE'],
  [`DELETE ${A}/site-messages/:id`]: ['MESSAGE_DELETED', 'MESSAGE'],
  [`POST ${A}/vendors`]: ['VENDOR_CREATED', 'VENDOR'],
  [`PUT ${A}/vendors/:id`]: ['VENDOR_UPDATED', 'VENDOR'],
  [`DELETE ${A}/vendors/:id`]: ['VENDOR_DEACTIVATED', 'VENDOR'],
  // The log's own export
  [`GET ${A}/audit-log/export.csv`]: ['AUDIT_LOG_EXPORTED', 'SYSTEM'],
  // Which kinds of work the admin's own bell tells them about (admin.alerts.routes.js)
  [`PUT ${A}/notification-preferences`]: ['ADMIN_NOTIFICATION_PREFS_CHANGED', 'SYSTEM'],
}

/**
 * /api/admin routes that change something, or hand data out, and are deliberately NOT in the
 * log: `METHOD path` → the reason. The coverage test fails on a route that is neither in
 * AUDIT_ROUTES nor here.
 */
const BELL_REASON = 'The admin\'s own bell (admin.alerts.routes.js): it marks or removes one of their own notifications. Nothing about the site, a customer or another admin changes, and a line for every click would bury the log.'
const AUDIT_EXCLUDED = {
  [`POST ${A}/notifications/read-all`]: BELL_REASON,
  [`DELETE ${A}/notifications/read`]: BELL_REASON,
  [`PATCH ${A}/notifications/:id/read`]: BELL_REASON,
  [`DELETE ${A}/notifications/:id`]: BELL_REASON,
}

// Events that are written by hand, not by a route of /api/admin.
const OTHER_ACTIONS = ['ADMIN_SIGN_IN', 'ADMIN_SIGN_IN_FAILED', 'STEP_UP_FAILED', 'STEP_UP_LOCKED', 'ADMIN_ACTION_UNLISTED']
const KNOWN_ACTIONS = [...new Set([...Object.values(AUDIT_ROUTES).map(([action]) => action), ...OTHER_ACTIONS])].sort()
const TARGET_TYPES = [...new Set([...Object.values(AUDIT_ROUTES).map(([, type]) => type), 'SYSTEM'])].sort()

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Fixed paths are tried before ones with a ":param", so "/plans/reorder" is never read as "/plans/:id".
const matcherFor = (key) => {
  const [method, path] = key.split(' ')
  const names = []
  const source = path.split('/').map((part) => {
    if (!part.startsWith(':')) return escapeRegex(part)
    names.push(part.slice(1))
    return '([^/]+)'
  }).join('/')
  return { key, method, names, regex: new RegExp(`^${source}/?$`) }
}
const MATCHERS = Object.entries(AUDIT_ROUTES)
  .map(([key, [action, targetType]]) => ({ ...matcherFor(key), action, targetType }))
  .sort((a, b) => a.names.length - b.names.length)
const EXCLUDED_MATCHERS = Object.keys(AUDIT_EXCLUDED).map(matcherFor)

/** Whether a request falls under AUDIT_EXCLUDED: a route that is deliberately not logged. */
function isAuditExcluded(method, path) {
  const clean = String(path || '').split('?')[0]
  return EXCLUDED_MATCHERS.some((matcher) => matcher.method === method && matcher.regex.test(clean))
}

/** The AUDIT_ROUTES entry a request falls under: { key, action, targetType, params } or null. */
function matchAuditRoute(method, path) {
  const clean = String(path || '').split('?')[0]
  for (const matcher of MATCHERS) {
    if (matcher.method !== method) continue
    const found = matcher.regex.exec(clean)
    if (!found) continue
    const params = {}
    matcher.names.forEach((name, index) => {
      let value = found[index + 1]
      try { value = decodeURIComponent(value) } catch { /* kept as sent */ }
      params[name] = value
    })
    return { key: matcher.key, action: matcher.action, targetType: matcher.targetType, params }
  }
  return null
}

// What admin.reauth.js answers when the acting admin fails to prove it is them.
const STEP_UP_FAILURE_CODES = ['PASSWORD_INCORRECT', 'USERNAME_INCORRECT', 'REAUTH_FAILED', 'TOTP_INCORRECT', 'CODE_INCORRECT']
const STEP_UP_LOCKED_CODES = ['TOO_MANY_ATTEMPTS']

const words = (action) => String(action).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase())

/**
 * The one middleware on the /api/admin router (after auth + requireRole, so req.user is an
 * admin). It gives handlers `req.audit.set(...)` and, when the answer has gone out, writes
 * the line for the request. Nothing here can fail the request.
 */
function auditAdminRequests(req, res, next) {
  try {
    const path = `${req.baseUrl || ''}${req.path || ''}`
    const route = matchAuditRoute(req.method, path)
    const extra = {}
    req.audit = {
      action: route?.action || null,
      /** Adds the facts only the handler knows. Later calls add to earlier ones. */
      set(more) { if (more && typeof more === 'object') Object.assign(extra, more) },
    }

    // The refusal code of a failed step-up is only in the body, so it is read on the way out.
    let answerCode = null
    // The id of a record this request created, read from the answer (`data.id`).
    let answeredId = null
    const json = res.json
    res.json = function auditJson(body) {
      if (body && typeof body === 'object' && typeof body.code === 'string') answerCode = body.code
      if (body && typeof body === 'object' && body.data && typeof body.data === 'object' && typeof body.data.id === 'string') answeredId = body.data.id
      return json.call(this, body)
    }

    res.on('finish', () => {
      const status = res.statusCode
      const targetId = extra.targetId ?? route?.params?.id ?? route?.params?.reference ?? answeredId ?? null
      if (STEP_UP_FAILURE_CODES.includes(answerCode) || (status === 429 && STEP_UP_LOCKED_CODES.includes(answerCode))) {
        const locked = status === 429
        recordAdminAction(req, {
          action: locked ? 'STEP_UP_LOCKED' : 'STEP_UP_FAILED',
          targetType: route?.targetType || 'SYSTEM',
          targetId,
          summary: locked
            ? `Too many wrong confirmations: ${words(route?.action || 'an admin action')} was refused`
            : `Wrong confirmation for: ${words(route?.action || 'an admin action')}`,
          // Never what was typed.
          detail: { attempted: route?.action || `${req.method} ${path}`, reason: answerCode },
        })
        return
      }
      if (req.auditRecorded) return
      if (status < 200 || status >= 400) return
      // A listed route always wins; an excluded one writes nothing.
      if (!route && isAuditExcluded(req.method, path)) return
      if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
        if (!route) return
      }
      const input = req.method === 'GET' ? req.query : req.body
      const hasInput = input && typeof input === 'object' && Object.keys(input).length > 0
      recordAdminAction(req, {
        action: route?.action || 'ADMIN_ACTION_UNLISTED',
        targetType: route?.targetType || 'SYSTEM',
        targetId,
        summary: extra.summary || `${words(route?.action || `${req.method} ${path}`)}${targetId ? ` (${String(targetId).slice(0, 36)})` : ''}`,
        detail: extra.detail ?? {
          ...(route ? {} : { route: `${req.method} ${path}` }),
          ...(route && Object.keys(route.params).length ? { params: route.params } : {}),
          ...(hasInput ? { [req.method === 'GET' ? 'filter' : 'input']: input } : {}),
        },
      })
    })
  } catch (err) {
    console.error(`[audit] middleware could not be set up: ${err?.message || err}`)
  }
  next()
}

/* ── Admin sign-ins ──────────────────────────────────────────────────────── */

/**
 * Records an admin sign-in, or a failed one. Called (NOT awaited) by the sign-in controllers
 * with what happened; it decides whether it concerns an admin at all:
 *   success  the account that signed in is an ADMIN
 *   failure  the attempt was made at the admin address (split mode), or what was typed names
 *            an ADMIN account
 * Never the password. What was typed is kept only when it names a real account: a password
 * typed into the wrong box is not written down. Never throws.
 */
async function recordAdminSignIn(req, { ok, user = null, identifier = null, method = 'password', surface = null, reason = null } = {}) {
  try {
    if (ok) {
      if (!user || user.role !== 'ADMIN') return null
      return await recordAdminAction(req, {
        action: 'ADMIN_SIGN_IN',
        targetType: 'USER',
        targetId: user.id,
        summary: `Admin signed in (${method})`,
        detail: { method, surface: surface || 'single-address' },
        actor: { id: user.id, email: user.email || user.username },
      })
    }
    let account = null
    if (typeof identifier === 'string' && identifier.trim()) {
      // Required here: this file is loaded by the sign-in controllers too.
      const identity = require('../../utils/identity')
      const identityStore = require('../../utils/identityStore')
      const typed = identifier.trim().slice(0, 254)
      const who = identity.classifyLoginIdentifier(typed)
      let found = []
      if (who.kind === 'email') found = await identityStore.findUsersByEmail(who.email)
      else if (who.kind === 'phone') found = await prisma.user.findMany({ where: { phone: who.phone } })
      else if (who.kind === 'username') found = [await identityStore.findUserByUsername(typed)].filter(Boolean)
      account = found.find((row) => row.role === 'ADMIN') || found[0] || null
    }
    const concernsAdmin = surface === 'admin' || account?.role === 'ADMIN'
    if (!concernsAdmin) return null
    const isAdminAccount = account?.role === 'ADMIN'
    return await recordAdminAction(req, {
      action: 'ADMIN_SIGN_IN_FAILED',
      targetType: 'USER',
      targetId: isAdminAccount ? account.id : null,
      summary: isAdminAccount ? `Failed admin sign-in for ${account.email || account.username} (${method})` : `Failed sign-in at the admin address (${method})`,
      detail: { method, surface: surface || 'single-address', account: isAdminAccount ? 'admin' : account ? 'not an admin' : 'unknown', ...(reason ? { reason: String(reason).slice(0, 120) } : {}) },
      // The log's actor is who DID something. Nobody signed in, so there is none.
      actor: { id: null, email: isAdminAccount ? account.email || account.username : 'unknown' },
    })
  } catch (err) {
    console.error(`[audit] could not record a sign-in: ${err?.message || err}`)
    return null
  }
}

module.exports = {
  recordAdminAction,
  recordAdminSignIn,
  auditAdminRequests,
  matchAuditRoute,
  isAuditExcluded,
  sanitizeDetail,
  isSecretKey,
  requestIp,
  AUDIT_ROUTES,
  AUDIT_EXCLUDED,
  KNOWN_ACTIONS,
  TARGET_TYPES,
}
