/*
 * A USERNAME IS PERMANENT. It is chosen when the account is made and nothing changes it
 * afterwards: not its owner, not an administrator, not a team. A card's address, the QR codes
 * and every printed card are built from it.
 *
 * This file is the guard. No database: it reads the live route table, the source and the
 * schemas, and asks the running app over HTTP, so it runs in every `node --test`.
 * (The signed-in half is in account.integration.test.js: "a username is permanent".)
 *
 * It fails when
 *   - a route appears whose address says it works on a username (other than the "is it free"
 *     check of the sign-up page);
 *   - any code writes `username` in an UPDATE of the User table;
 *   - a new place creates accounts with a username, or updates the User table with data
 *     built elsewhere, without being listed below with its reason;
 *   - a schema of the profile or of the admin panel starts to carry a username into a write.
 *
 * Not covered, on purpose: the address of an ADDITIONAL card (UserCard.username,
 * modules/cards). That is a card's own address, not the account's username.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const BACKEND = path.join(__dirname, '..', '..', '..')

/* ── The route table ─────────────────────────────────────────────────────── */

// The only routes whose address has the word "username" in it (a ":username" in a public
// card's address is the card being read, never something being changed).
const USERNAME_ROUTES = {
  'GET /api/auth/username-available': 'the sign-up page asks whether a name is free; it reads only',
}
const REMOVED = ['GET /api/auth/username', 'POST /api/auth/username', 'PATCH /api/auth/username/forwarding']

test('no route changes a username: the route table has none, and the policy names none', () => {
  const { listRoutes } = require('../../utils/routeTable')
  const policy = require('../../access/policy')
  const routes = listRoutes(require('../../app'))
  assert.ok(routes.length >= 180, 'the route table is not reading the app')
  const keys = new Set(routes.map((route) => route.key))
  for (const key of REMOVED) assert.ok(!keys.has(key), `${key} is back: a username cannot be changed`)
  // Literal words of the address only: ":username" names a parameter.
  const named = routes.filter((route) => route.path.split('/').some((part) => !part.startsWith(':') && /username/i.test(part)))
  assert.deepEqual(named.map((route) => route.key).sort(), Object.keys(USERNAME_ROUTES).sort(), 'a route about usernames was added: a username is permanent')
  assert.ok(!JSON.stringify(policy.RULES || policy).includes('/api/auth/username\''), 'the access policy still names a username route')
  assert.ok(!fs.existsSync(path.join(__dirname, 'username.service.js')), 'modules/account/username.service.js is back')
})

test('the removed addresses answer 404 from the running app, while a real one answers 401', async () => {
  const app = require('../../app')
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  try {
    const base = `http://127.0.0.1:${server.address().port}`
    const ask = async (method, address, body) => (await fetch(base + address, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })).status
    assert.equal(await ask('POST', '/api/auth/username', { username: 'new_name', password: 'x' }), 404)
    assert.equal(await ask('PATCH', '/api/auth/username/forwarding', { forward: true }), 404)
    assert.equal(await ask('GET', '/api/auth/username'), 404)
    assert.equal(await ask('PUT', '/api/auth/username', { username: 'new_name' }), 404)
    // The control: an address that exists refuses a caller with no session, it is not "404".
    assert.equal(await ask('POST', '/api/auth/change-password', { current_password: 'x', new_password: 'y' }), 401)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

/* ── The source ──────────────────────────────────────────────────────────── */

function sourceFiles() {
  const out = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'migrations') walk(full)
      } else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js')) out.push(full)
    }
  }
  for (const dir of ['src', 'prisma', 'scripts']) if (fs.existsSync(path.join(BACKEND, dir))) walk(path.join(BACKEND, dir))
  out.push(path.join(BACKEND, 'server.js'))
  return out.filter((file) => fs.existsSync(file))
}

/** The text between the bracket at `open` and the one that closes it (strings are plain here). */
function balanced(text, open) {
  const pairs = { '(': ')', '{': '}' }
  const close = pairs[text[open]]
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === text[open]) depth += 1
    else if (text[i] === close) { depth -= 1; if (depth === 0) return text.slice(open + 1, i) }
  }
  return text.slice(open + 1)
}

/** The inline object given for `key:` in `args`, 'dynamic' when it is built elsewhere, or null when absent. */
function part(args, key) {
  const at = args.search(new RegExp(`(^|[\\s{,])${key}\\s*(:|,|\\s*\\}|$)`))
  if (at < 0) return null
  const rest = args.slice(at).replace(/^[\s{,]*/, '').slice(key.length)
  const literal = rest.match(/^\s*:\s*\{/)
  return literal ? balanced(rest, rest.indexOf('{')) : 'dynamic'
}

/** Does this object text write a `username` key at its top level or in what it spreads? Nested `profile: { create }` blocks are other tables. */
const writesUsername = (object) => /(^|[\s{,])username\s*(:|,|\}|$)/.test(object.replace(/\b(profile|cards|links|membership)\s*:\s*\{[\s\S]*$/, ''))

/** Every write to the User table through the Prisma client, as { file, method, kind }. */
function userWrites() {
  const found = []
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8')
    const pattern = /\.user\.(create|createMany|update|updateMany|upsert)\s*\(/g
    let match
    while ((match = pattern.exec(text))) {
      const args = balanced(text, match.index + match[0].length - 1)
      const method = match[1]
      const created = method === 'upsert' ? part(args, 'create') : method.startsWith('create') ? part(args, 'data') : null
      const updated = method === 'upsert' ? part(args, 'update') : method.startsWith('update') ? part(args, 'data') : null
      found.push({
        file: path.relative(BACKEND, file),
        method,
        createsWithUsername: Boolean(created && created !== 'dynamic' && writesUsername(created)),
        updatesUsername: Boolean(updated && updated !== 'dynamic' && writesUsername(updated)),
        dynamic: created === 'dynamic' || updated === 'dynamic',
      })
    }
  }
  return found
}

// Where an account is MADE with its username. Nowhere else may write the column.
const ACCOUNT_CREATION = {
  'src/modules/auth/auth.signup.service.js': 'sign-up with an email address: the account is made when the emailed link is confirmed',
  'src/modules/auth/auth.phone.service.js': 'sign-up with a mobile number: the account is made when the SMS code is confirmed',
  'src/modules/auth/auth.service.js': 'a first sign-in with Google or Firebase makes the account (two paths, one per provider)',
  'src/modules/admin/admin.users.js': 'an administrator makes an account (Add User); there is no route to edit one\'s username',
  'prisma/seed.js': 'the first admin of a new installation',
  'prisma/seed-dev.js': 'test accounts for local development; refuses to run in production',
  'prisma/create-admin.js': 'a script run by hand to make an admin; an existing account is found BY its username and keeps it',
}

// Updates of the User table whose data is built in a variable, so the scan above cannot read
// its keys. Each was read by hand: none of them can carry a username.
const DYNAMIC_UPDATES = {
  'src/modules/admin/admin.users.js': 'applyAccountChange: only role, is_active and token_version are ever put in `data`',
  'src/modules/plans/plan.service.js': 'assignData / the bulk plan change: plan_id, plan_expires_at and plan_note only',
}

test('the only writes of User.username are the places an account is made', () => {
  const writes = userWrites()
  assert.ok(writes.length >= 25, `only ${writes.length} writes to the User table were found: the scan is not reading the source`)

  const updating = writes.filter((write) => write.updatesUsername)
  assert.deepEqual(updating, [], 'an UPDATE of the User table writes `username`: a username is permanent')

  const creating = [...new Set(writes.filter((write) => write.createsWithUsername).map((write) => write.file))].sort()
  assert.deepEqual(creating, Object.keys(ACCOUNT_CREATION).sort(), 'the places that make an account changed: list the new one in ACCOUNT_CREATION with its reason, or remove the stale entry')

  const dynamic = [...new Set(writes.filter((write) => write.dynamic).map((write) => write.file))].sort()
  assert.deepEqual(dynamic, Object.keys(DYNAMIC_UPDATES).sort(), 'a write to the User table builds its data elsewhere: read it, then list it in DYNAMIC_UPDATES with what it can contain')

  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8')
    const name = path.relative(BACKEND, file)
    // Raw SQL, and the column that only the removed feature wrote.
    assert.ok(!/UPDATE\s+"User"\s+SET[^;`]*\busername\b\s*=/i.test(text), `${name} sets username in raw SQL`)
    assert.ok(!/username_changed_at/.test(text) || name === 'src/modules/account/export.service.js', `${name} uses username_changed_at: a username is permanent`)
    assert.ok(!/USERNAME_HOLD/.test(text), `${name} uses a username hold: there is nothing to hold`)
    // A write to a model chosen at run time could reach User.username unseen.
    if (/prisma\[[^\]]+\]\.(update|updateMany|upsert)\s*\(/.test(text)) {
      assert.equal(name, 'prisma/normalize-identities.js', `${name} writes to a model chosen at run time`)
    }
  }
})

test('the dynamic updates really cannot carry a username', () => {
  const read = (file) => fs.readFileSync(path.join(BACKEND, file), 'utf8')
  // admin.users.js: the keys ever assigned to `data` in applyAccountChange.
  const admin = read('src/modules/admin/admin.users.js')
  const body = admin.slice(admin.indexOf('async function applyAccountChange'), admin.indexOf('const changeAccount'))
  assert.deepEqual([...new Set([...body.matchAll(/\bdata\.(\w+)\s*=/g)].map((m) => m[1]))].sort(), ['is_active', 'role', 'token_version'])
  // plan.service.js: both updates take what assignData returns, and it never names the column.
  const plans = read('src/modules/plans/plan.service.js')
  const builder = plans.slice(plans.indexOf('async function assignData'), plans.indexOf('async function assignPlan('))
  assert.ok(builder.includes('plan_id') && !/username/.test(builder), 'assignData names a username')
  const users = plans.slice(plans.indexOf('async function assignPlan('), plans.indexOf('async function assignPlanBulk') + 900)
  assert.deepEqual([...users.matchAll(/\.user\.update(?:Many)?\(\{[^\n]*\bdata(?::\s*([^})]+))?/g)].map((m) => (m[1] || 'data').trim()), ['await assignData(body, now', 'data'])
})

/* ── The schemas ─────────────────────────────────────────────────────────── */

test('a profile save drops a username before anything is written', () => {
  const { updateProfileSchema, draftProfileSchema } = require('../profile/profile.schema')
  for (const [label, schema] of [['profile', updateProfileSchema], ['draft', draftProfileSchema]]) {
    const parsed = schema.safeParse({ full_name: 'Sita Sharma', username: 'another_name' })
    assert.ok(parsed.success, label)
    assert.ok(!('username' in parsed.data), `${label}: a username sent with a profile save must never reach the write`)
  }
  // The admin panel makes accounts (createUserSchema) and changes one in fixed ways (active,
  // role, plan, credit, verification, two-step reset). `username` in the role change and the
  // two-step reset is the ACTING admin proving who they are (admin.reauth.js); the source
  // scan above is what proves none of them writes the column.
  const { createUserSchema } = require('../admin/admin.users')
  assert.ok(createUserSchema.safeParse({}).success === false)
})
