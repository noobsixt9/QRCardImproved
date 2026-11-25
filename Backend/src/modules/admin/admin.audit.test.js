/*
 * The admin audit log without a database: what is kept out of a line, which route is which
 * action, the Audit Log page's filter and CSV, and THE COVERAGE GUARD, which walks the live
 * route table and fails when an admin route that changes something or hands data out is not
 * in the log.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const audit = require('./admin.audit')
const rules = require('./admin.audit.rules')
const { listRoutes } = require('../../utils/routeTable')

const ADMIN = '/api/admin'
// A GET that hands a file or a whole table out. Reads of a page of rows are not logged.
const EXPORTING_GET = /(export|download|\.csv|\.pdf|print-file|receipt|payment-proof|\/proof)/i

/** The guard itself, on any list of routes: the problems, as sentences. */
function coverageProblems(routes, table = audit.AUDIT_ROUTES, excluded = audit.AUDIT_EXCLUDED) {
  const problems = []
  const admin = routes.filter((route) => route.path === ADMIN || route.path.startsWith(`${ADMIN}/`))
  const keys = new Set(admin.map((route) => route.key))
  for (const route of admin) {
    const mustLog = route.method !== 'GET' || EXPORTING_GET.test(route.path)
    const listed = Boolean(table[route.key])
    const left = excluded[route.key]
    if (listed && left !== undefined) problems.push(`${route.key}: both audited and excluded`)
    if (left !== undefined && !(typeof left === 'string' && left.trim().length >= 20)) problems.push(`${route.key}: excluded without a reason`)
    if (mustLog && !listed && left === undefined) problems.push(`${route.key}: changes or exports data but is not in AUDIT_ROUTES (admin.audit.js) and has no AUDIT_EXCLUDED reason`)
    if (!route.chain.slice(0, -1).some((step) => step.name === 'auditAdminRequests')) problems.push(`${route.key}: the audit middleware does not run before its handler`)
  }
  for (const key of [...Object.keys(table), ...Object.keys(excluded)]) {
    if (!keys.has(key)) problems.push(`${key}: listed in admin.audit.js but the app has no such route`)
  }
  return problems
}

test('THE GUARD: every admin route that changes or exports something is in the audit log', () => {
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  const routes = listRoutes(require('../../app'))
  assert.ok(routes.filter((route) => route.path.startsWith(ADMIN)).length > 60, 'the admin routes were not found')
  assert.deepEqual(coverageProblems(routes), [])
})

test('the guard FAILS on a new route that is not listed, a stale entry, and an exclusion without a reason', () => {
  const chain = [{ name: 'auth' }, { name: 'requireRoleGuard' }, { name: 'auditAdminRequests' }, { name: 'handler' }]
  const routes = [
    { method: 'POST', path: `${ADMIN}/things`, key: `POST ${ADMIN}/things`, chain },
    { method: 'GET', path: `${ADMIN}/things`, key: `GET ${ADMIN}/things`, chain },
    { method: 'GET', path: `${ADMIN}/things/export.csv`, key: `GET ${ADMIN}/things/export.csv`, chain },
    { method: 'DELETE', path: `${ADMIN}/things/:id`, key: `DELETE ${ADMIN}/things/:id`, chain: [{ name: 'auth' }, { name: 'handler' }] },
  ]
  const problems = coverageProblems(routes, { [`DELETE ${ADMIN}/things/:id`]: ['THING_DELETED', 'THING'], [`POST ${ADMIN}/gone`]: ['X', 'Y'] }, { [`GET ${ADMIN}/things/export.csv`]: 'because' })
  assert.equal(problems.length, 4, problems.join('\n'))
  assert.match(problems.join('\n'), /POST \/api\/admin\/things: changes or exports data/)
  assert.match(problems.join('\n'), /export\.csv: excluded without a reason/)
  assert.match(problems.join('\n'), /DELETE \/api\/admin\/things\/:id: the audit middleware does not run/)
  assert.match(problems.join('\n'), /POST \/api\/admin\/gone: listed in admin\.audit\.js but the app has no such route/)
  // A plain page of rows is not logged, and that is not a problem.
  assert.ok(!problems.some((line) => line.startsWith(`GET ${ADMIN}/things:`)))
})

test('the log is read-only: no route writes to it, and no code updates or deletes a line', () => {
  process.env.DISABLE_NOTIFICATION_JOB = '1'
  const routes = listRoutes(require('../../app')).filter((route) => route.path.startsWith(`${ADMIN}/audit-log`))
  assert.deepEqual(routes.map((route) => route.key).sort(), [
    `GET ${ADMIN}/audit-log`, `GET ${ADMIN}/audit-log/:id`, `GET ${ADMIN}/audit-log/export.csv`, `GET ${ADMIN}/audit-log/facets`,
  ])
  assert.ok(routes.every((route) => route.method === 'GET'))

  // Nothing but create and reads on the model, anywhere outside the tests.
  const offenders = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full); continue }
      if (!entry.name.endsWith('.js') || entry.name.endsWith('.test.js')) continue
      const text = fs.readFileSync(full, 'utf-8')
      if (/adminAuditLog\s*\.\s*(update|updateMany|delete|deleteMany|upsert)\b/.test(text)) offenders.push(full)
      if (/(UPDATE|DELETE\s+FROM|TRUNCATE)\s+"AdminAuditLog"/i.test(text)) offenders.push(full)
    }
  }
  walk(path.join(__dirname, '../..'))
  walk(path.join(__dirname, '../../../prisma'))
  assert.deepEqual(offenders, [])
})

test('every listed route has an action and a target type, and one request matches one route', () => {
  for (const [key, value] of Object.entries(audit.AUDIT_ROUTES)) {
    assert.match(key, /^(GET|POST|PUT|PATCH|DELETE) \/api\/admin\//)
    assert.match(value[0], /^[A-Z][A-Z0-9_]+$/)
    assert.match(value[1], /^[A-Z_]+$/)
  }
  const id = '2b0f7a52-3c7f-4b0e-9a55-0f6a3d1c9e11'
  assert.equal(audit.matchAuditRoute('PUT', `${ADMIN}/plans/reorder`).action, 'PLANS_REORDERED')
  assert.deepEqual(audit.matchAuditRoute('PUT', `${ADMIN}/plans/${id}`), { key: `PUT ${ADMIN}/plans/:id`, action: 'PLAN_UPDATED', targetType: 'PLAN', params: { id } })
  assert.equal(audit.matchAuditRoute('POST', `${ADMIN}/plans/assign`).action, 'PLAN_ASSIGNED_BULK')
  assert.equal(audit.matchAuditRoute('GET', `${ADMIN}/orders/export.csv?status=PAID`).action, 'ORDERS_EXPORTED')
  assert.deepEqual(audit.matchAuditRoute('DELETE', `${ADMIN}/users/${id}/verification/WORK/`).params, { id, kind: 'WORK' })
  assert.equal(audit.matchAuditRoute('GET', `${ADMIN}/orders`), null)
  assert.equal(audit.matchAuditRoute('POST', `${ADMIN}/orders/${id}/status`), null)
})

test('a line never keeps a secret: keys named like one are dropped at any depth, long text is cut', () => {
  const clean = audit.sanitizeDetail({
    email: 'a@example.com',
    password: 'hunter2hunter2',
    new_password: 'x',
    currentPassword: 'x',
    token: 't',
    reset_token: 't',
    token_version: 3,
    password_hash: '$2b$12$abc',
    totp_secret_enc: 's',
    totp_recovery_hashes: ['a'],
    otp: '123456',
    api_key: 'k',
    apiKey: 'k',
    authorization: 'Bearer x',
    cookie: 'c',
    session: 's',
    signature: 's',
    email_key: 'k',
    nested: { secret: 'no', fine: 'yes', list: [{ token: 'no', ok: 1 }] },
    note: 'n'.repeat(900),
    when: new Date('2026-01-02T03:04:05Z'),
    fn() {},
    big: 12n,
  })
  const text = JSON.stringify(clean)
  for (const banned of ['hunter2', '$2b$12', 'Bearer', '123456', '"token', 'secret', 'hash', 'otp', 'cookie', 'session', 'signature', 'api_key', 'apiKey', 'email_key', 'authorization']) {
    assert.ok(!text.includes(banned), `${banned} was kept: ${text}`)
  }
  assert.equal(clean.email, 'a@example.com')
  assert.deepEqual(clean.nested, { fine: 'yes', list: [{ ok: 1 }] })
  assert.equal(clean.note.length, 501)
  assert.equal(clean.when, '2026-01-02T03:04:05.000Z')
  assert.equal(clean.big, '12')
  assert.equal('fn' in clean, false)

  assert.equal(audit.sanitizeDetail(null), null)
  assert.equal(audit.sanitizeDetail({}), null)
  assert.equal(audit.sanitizeDetail({ password: 'x' }), null)
  assert.deepEqual(audit.sanitizeDetail('plain'), { value: 'plain' })
  // Depth, width and size are all capped.
  const deep = audit.sanitizeDetail({ a: { b: { c: { d: { e: { f: 1 } } } } } })
  assert.equal(JSON.stringify(deep).includes('"f"'), false)
  const wide = audit.sanitizeDetail(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i])))
  assert.ok(Object.keys(wide).length <= 41)
  const huge = audit.sanitizeDetail(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, 'x'.repeat(480)])))
  assert.equal(huge.note, 'detail too large to record')
  // A circular value cannot crash it.
  const loop = { name: 'x' }
  loop.self = loop
  assert.doesNotThrow(() => audit.sanitizeDetail(loop))
})

test('recordAdminAction never throws, whatever it is given', async () => {
  const before = { ...process.env }
  // No database is reached: with nothing valid to write it logs and returns null.
  const quiet = console.error
  const seen = []
  console.error = (line) => seen.push(String(line))
  try {
    assert.equal(await audit.recordAdminAction(null, null), null)
    assert.equal(await audit.recordAdminAction({}, { action: '' }), null)
    // A transaction client whose insert fails: reported, not thrown.
    const failing = { adminAuditLog: { create: async () => { throw new Error('connection lost') } } }
    process.env.AUDIT_LOG_IN_TESTS = '1'
    const req = { user: { id: null }, headers: {} }
    assert.equal(await audit.recordAdminAction(req, { action: 'TEST_ACTION', summary: 'x', detail: { password: 'never-printed' } }, failing), null)
  } finally {
    console.error = quiet
    process.env = before
  }
  assert.ok(seen.some((line) => line.includes('TEST_ACTION') && line.includes('connection lost')))
  assert.ok(!seen.join('\n').includes('never-printed'), 'the detail was printed to the server log')
})

test('what a line records: the actor, the trusted address, a capped user agent, clean one-line fields', async () => {
  const before = { ...process.env }
  process.env.AUDIT_LOG_IN_TESTS = '1'
  const rows = []
  const tx = { adminAuditLog: { create: async ({ data }) => { rows.push(data); return { id: 'row-1' } } } }
  const req = {
    user: { id: '2b0f7a52-3c7f-4b0e-9a55-0f6a3d1c9e11', email: 'boss@example.com' },
    ip: '203.0.113.9',
    headers: { 'user-agent': `Mozilla ${'x'.repeat(600)}`, 'x-forwarded-for': '6.6.6.6' },
  }
  try {
    const id = await audit.recordAdminAction(req, { action: 'user role changed', targetType: 'user', targetId: 'abc', summary: 'Line one\nLine two\u0000', detail: { before: { role: 'USER' }, after: { role: 'ADMIN' }, password: 'x' } }, tx)
    assert.equal(id, 'row-1')
  } finally { process.env = before }
  const [row] = rows
  assert.equal(row.actor_id, req.user.id)
  assert.equal(row.actor_email, 'boss@example.com')
  assert.equal(row.action, 'USER_ROLE_CHANGED')
  assert.equal(row.target_type, 'USER')
  // req.ip (the app's trust-proxy answer), never the raw header.
  assert.equal(row.ip, '203.0.113.9')
  assert.equal(row.user_agent.length, 240)
  assert.equal(row.summary, 'Line one Line two')
  assert.deepEqual(row.detail, { before: { role: 'USER' }, after: { role: 'ADMIN' } })
  assert.equal(req.auditRecorded, true)
})

test('the Audit Log filter: strict, capped, and turned into a database filter', () => {
  const ok = (query) => rules.listQuerySchema.safeParse(query)
  assert.equal(ok({}).success, true)
  assert.deepEqual(ok({}).data, { page: 1, limit: 25 })
  assert.equal(ok({ limit: '500' }).success, false)
  assert.equal(ok({ page: '0' }).success, false)
  assert.equal(ok({ extra: '1' }).success, false)
  assert.equal(ok({ action: 'DROP TABLE;' }).success, false)
  assert.equal(ok({ from: '2026-02-30x' }).success, false)
  assert.equal(ok({ from: '2026-03-02', to: '2026-03-01' }).success, false)
  assert.equal(ok({ q: 'x'.repeat(101) }).success, false)
  assert.equal(rules.filterSchema.safeParse({ page: '2' }).success, false)

  assert.deepEqual(rules.auditWhere({}), {})
  const id = '2b0f7a52-3c7f-4b0e-9a55-0f6a3d1c9e11'
  assert.deepEqual(rules.auditWhere({ actor: id }), { AND: [{ actor_id: id }] })
  assert.deepEqual(rules.auditWhere({ actor: 'boss@' }), { AND: [{ actor_email: { contains: 'boss@', mode: 'insensitive' } }] })
  assert.deepEqual(rules.auditWhere({ action: 'user_role_changed', target_type: 'user' }), { AND: [{ action: 'USER_ROLE_CHANGED' }, { target_type: 'USER' }] })
  // Days are Nepal days: 2026-03-01 starts at 18:15 UTC the day before, and `to` includes its whole day.
  const range = rules.auditWhere({ from: '2026-03-01', to: '2026-03-01' }).AND[0].created_at
  assert.equal(range.gte.toISOString(), '2026-02-28T18:15:00.000Z')
  assert.equal(range.lt.toISOString(), '2026-03-01T18:15:00.000Z')
  assert.equal(rules.auditWhere({ q: 'role changed' }).AND[0].OR.length, 5)
})

test('a line as the page gets it, and the CSV: formulas are made plain text', () => {
  const row = { id: 'i', created_at: new Date('2026-03-01T08:20:00Z'), actor_id: 'a', actor_email: '=cmd|x!A1', action: 'USER_CREATED', target_type: 'USER', target_id: '@t', summary: '+SUM(1,2)\tx "q"', ip: '1.2.3.4', user_agent: '-ua', detail: { after: { role: 'ADMIN' } } }
  assert.deepEqual(Object.keys(rules.presentEntry(row)), rules.ENTRY_KEYS)
  const listed = rules.presentEntry(row, { withDetail: false })
  assert.equal('detail' in listed, false)
  assert.equal(listed.has_detail, true)

  const line = rules.csvLine(rules.csvRow(row))
  const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, ''))
  assert.equal(cells[0], '2026-03-01 14:05')
  assert.equal(cells[1], "'=cmd|x!A1")
  assert.equal(cells[5], "'@t")
  assert.equal(cells[6], '"\'+SUM(1,2)\tx ""q"""')
  assert.equal(cells[8], "'-ua")
  assert.equal(cells[9], '"{""after"":{""role"":""ADMIN""}}"')
  assert.equal(rules.CSV_COLUMNS.length, rules.csvRow(row).length)
})
