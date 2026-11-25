/*
 * Run with: node --test src/modules/admin/admin.users.filters.test.js
 * No database is touched: the admin Users filters (what is accepted and the SQL condition
 * built from it), the Audience counts on fixtures and the export's columns and escaping.
 * The same SQL is run against a real database by the end-to-end checks.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const f = require('./admin.users.filters')
const { ageOn, nepalToday } = require('../profile/profile.private')

const TODAY = '2026-11-23'
const NOW = new Date('2026-11-23T06:00:00.000Z')
const CONTEXT = { today: TODAY, now: NOW }

const parse = (query) => f.listQuerySchema.parse(query)
/** The condition for a raw query string object: { text, values } as Postgres receives them. */
const built = (query, context = CONTEXT) => {
  const sql = f.usersWhere(f.filterSchema.parse(query), context)
  return { text: sql.text.replace(/\s+/g, ' ').trim(), values: sql.values }
}

/* ── What is accepted ────────────────────────────────────────────────────── */

test('no filter at all: page 1, 20 a page, newest first, and a condition that is simply TRUE', () => {
  assert.deepEqual(parse({}), { sort: 'newest', page: 1, limit: 20 })
  assert.deepEqual(built({}), { text: 'TRUE', values: [] })
  assert.deepEqual(f.userConditions({}, CONTEXT), [])
})

test('blank values mean "not filtered", so a form sent whole still works', () => {
  const blank = Object.fromEntries(Object.keys(f.filterShape).map((key) => [key, '  ']))
  assert.deepEqual(f.activeFilters(f.filterSchema.parse(blank)), {})
  assert.deepEqual(f.userConditions(f.filterSchema.parse(blank), CONTEXT), [])
})

test('choices are read without regard to letter case', () => {
  const filters = f.filterSchema.parse({ profile_type: 'student', gender: 'not_given', role: 'admin', status: 'ACTIVE', badge: 'YES', team: 'IN', plan: 'DEFAULT' })
  assert.deepEqual(filters, { profile_type: 'STUDENT', gender: 'NOT_GIVEN', role: 'ADMIN', status: 'active', badge: 'yes', team: 'in', plan: 'default' })
})

test('every unknown choice is refused with a sentence that names the field', () => {
  const bad = {
    profile_type: 'COMPANY', gender: 'ROBOT', role: 'OWNER', status: 'blocked', email_verified: 'maybe', badge: '1',
    open_to_work: 'true', plan: 'pro', has_order: 'some', team: 'yes', joined_from: '2026-02-30', joined_to: '31/01/2026',
    age_min: '12', age_max: '121',
  }
  for (const [key, value] of Object.entries(bad)) {
    const result = f.filterSchema.safeParse({ [key]: value })
    assert.equal(result.success, false, `${key}=${value}`)
    assert.equal(result.error.errors[0].path[0], key)
    assert.ok(result.error.errors[0].message.length > 10)
  }
  for (const value of ['abc', '18.5', '1e2x']) assert.equal(f.filterSchema.safeParse({ age_min: value }).success, false, value)
  assert.equal(f.filterSchema.safeParse({ q: 'x'.repeat(101) }).success, false)
  assert.equal(f.filterSchema.safeParse({ profession: 'x'.repeat(101) }).success, false)
})

test('a range the wrong way round is refused', () => {
  assert.equal(f.filterSchema.safeParse({ age_min: '40', age_max: '30' }).success, false)
  assert.equal(f.filterSchema.safeParse({ age_min: '30', age_max: '30' }).success, true)
  assert.equal(f.filterSchema.safeParse({ joined_from: '2026-03-02', joined_to: '2026-03-01' }).success, false)
  assert.equal(f.filterSchema.safeParse({ joined_from: '2026-03-01', joined_to: '2026-03-01' }).success, true)
})

test('paging and sorting are bounded', () => {
  assert.deepEqual(parse({ page: '3', limit: '50', sort: 'NAME' }), { sort: 'name', page: 3, limit: 50 })
  for (const query of [{ page: '0' }, { page: '-1' }, { page: 'two' }, { limit: '0' }, { limit: '51' }, { limit: '1.5' }, { sort: 'visits' }]) {
    assert.equal(f.listQuerySchema.safeParse(query).success, false, JSON.stringify(query))
  }
})

test('a plan is a plan id or "default"', () => {
  const id = '3f2a9c1b-0000-4000-8000-000000000001'
  assert.equal(f.filterSchema.parse({ plan: id }).plan, id)
  assert.equal(f.filterSchema.parse({ plan: 'default' }).plan, 'default')
  assert.equal(f.filterSchema.safeParse({ plan: `${id}' OR '1'='1` }).success, false)
})

/* ── Each filter alone ───────────────────────────────────────────────────── */

test('search looks in the username, the email, the sign-in mobile number and both names', () => {
  const { text, values } = built({ q: 'Sita' })
  assert.equal(text, "(u.username ILIKE $1 ESCAPE '\\' OR u.email ILIKE $2 ESCAPE '\\' OR u.phone ILIKE $3 ESCAPE '\\' OR p.full_name ILIKE $4 ESCAPE '\\' OR p.full_name_ne ILIKE $5 ESCAPE '\\')")
  assert.deepEqual(values, ['%Sita%', '%Sita%', '%Sita%', '%Sita%', '%Sita%'])
})

test('profession, company and city are "contains", without regard to case', () => {
  assert.deepEqual(built({ profession: 'engineer' }), { text: "p.job_title ILIKE $1 ESCAPE '\\'", values: ['%engineer%'] })
  assert.deepEqual(built({ company: 'Himal' }), { text: "p.company ILIKE $1 ESCAPE '\\'", values: ['%Himal%'] })
  assert.deepEqual(built({ city: 'Pokhara' }), { text: "p.address ILIKE $1 ESCAPE '\\'", values: ['%Pokhara%'] })
})

test('profile type: an account with no profile row counts as Personal', () => {
  assert.deepEqual(built({ profile_type: 'BUSINESS' }), { text: "COALESCE(p.profile_type, 'PERSONAL') = $1", values: ['BUSINESS'] })
})

test('gender: one of the four answers, or "Not Given" for no answer', () => {
  assert.deepEqual(built({ gender: 'FEMALE' }), { text: 'p.gender = $1', values: ['FEMALE'] })
  assert.deepEqual(built({ gender: 'UNDISCLOSED' }), { text: 'p.gender = $1', values: ['UNDISCLOSED'] })
  const notGiven = built({ gender: 'NOT_GIVEN' })
  assert.equal(notGiven.text, '(p.gender IS NULL OR p.gender NOT IN ($1,$2,$3,$4))')
  assert.deepEqual(notGiven.values, ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'])
})

test('age: counted by the database from the date of birth on today\'s date in Nepal; no date of birth, no match', () => {
  const min = built({ age_min: '18' })
  assert.equal(min.text, "(p.date_of_birth IS NOT NULL AND date_part('year', age($1::date, p.date_of_birth)) >= $2)")
  assert.deepEqual(min.values, [TODAY, 18])
  const max = built({ age_max: '24' })
  assert.equal(max.text, "(p.date_of_birth IS NOT NULL AND date_part('year', age($1::date, p.date_of_birth)) <= $2)")
  assert.deepEqual(max.values, [TODAY, 24])
  const both = built({ age_min: '18', age_max: '24' })
  assert.deepEqual(both.values, [TODAY, 18, TODAY, 24])
})

test('age: "today" is the day in Kathmandu, so the bound moves at 18:15 UTC', () => {
  const before = new Date('2026-11-23T18:14:59.000Z')
  const after = new Date('2026-11-23T18:15:00.000Z')
  assert.equal(built({ age_min: '18' }, { today: nepalToday(before), now: before }).values[0], '2026-11-23')
  assert.equal(built({ age_min: '18' }, { today: nepalToday(after), now: after }).values[0], '2026-11-24')
  // Someone born on 24 November 2008 is 17 until that moment and 18 from it.
  assert.equal(ageOn('2008-11-24', nepalToday(before)), 17)
  assert.equal(ageOn('2008-11-24', nepalToday(after)), 18)
})

test('role, status and email verified', () => {
  assert.deepEqual(built({ role: 'ADMIN' }), { text: 'u.role::text = $1', values: ['ADMIN'] })
  assert.deepEqual(built({ status: 'active' }), { text: 'u.is_active = $1', values: [true] })
  assert.deepEqual(built({ status: 'deactivated' }), { text: 'u.is_active = $1', values: [false] })
  assert.deepEqual(built({ email_verified: 'no' }), { text: 'u.is_verified = $1', values: [false] })
})

test('verified badge: a work or student badge that still matches, and its exact opposite', () => {
  const yes = built({ badge: 'yes' })
  assert.match(yes.text, /^\(COALESCE\(\( jsonb_typeof\(p\.verification->'work'\) = 'object'/)
  assert.match(yes.text, /p\.verification->'student'/)
  assert.match(yes.text, /CASE WHEN p\.profile_type = 'STUDENT' THEN p\.student->>'institution'/)
  assert.deepEqual(yes.values, [])
  assert.equal(built({ badge: 'no' }).text, `NOT ${yes.text}`)
})

test('open to work: switched on, on a Personal or Student profile', () => {
  const yes = built({ open_to_work: 'yes' })
  assert.match(yes.text, /p\.career->'open_to_work' = 'true'::jsonb/)
  assert.match(yes.text, /IN \('PERSONAL', 'STUDENT'\)/)
  assert.equal(built({ open_to_work: 'no' }).text, `NOT ${yes.text}`)
})

test('plan: a plan counts only while it has not run out; "default" is everyone else', () => {
  const id = '3f2a9c1b-0000-4000-8000-000000000001'
  const live = "(u.plan_id IS NOT NULL AND (u.plan_expires_at IS NULL OR u.plan_expires_at > ($X::timestamptz AT TIME ZONE 'UTC')))"
  const own = built({ plan: id })
  assert.equal(own.text, `(u.plan_id = $1::uuid AND ${live.replace('$X', '$2')})`)
  assert.deepEqual(own.values, [id, NOW.toISOString()])
  const fallback = built({ plan: 'default' })
  assert.equal(fallback.text, `NOT ${live.replace('$X', '$1')}`)
  assert.deepEqual(fallback.values, [NOW.toISOString()])
})

test('joined between two days: whole Nepal days, both included', () => {
  const { text, values } = built({ joined_from: '2026-03-01', joined_to: '2026-03-01' })
  assert.equal(text, "u.created_at >= ($1::timestamptz AT TIME ZONE 'UTC') AND u.created_at < ($2::timestamptz AT TIME ZONE 'UTC')")
  // 1 March in Kathmandu runs from 18:15 UTC on 28 February to 18:15 UTC on 1 March.
  assert.deepEqual(values, ['2026-02-28T18:15:00.000Z', '2026-03-01T18:15:00.000Z'])
  assert.deepEqual(built({ joined_to: '2026-12-31' }).values, ['2026-12-31T18:15:00.000Z'])
})

test('has placed an order, and team membership', () => {
  const order = 'EXISTS (SELECT 1 FROM "PrintingOrder" o WHERE o.user_id = u.id)'
  assert.equal(built({ has_order: 'yes' }).text, order)
  assert.equal(built({ has_order: 'no' }).text, `NOT ${order}`)
  const team = 'EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm.user_id = u.id AND tm.status IN ($1,$2))'
  assert.deepEqual(built({ team: 'in' }), { text: team, values: ['ACTIVE', 'DEACTIVATED'] })
  assert.deepEqual(built({ team: 'none' }), { text: `NOT ${team}`, values: ['ACTIVE', 'DEACTIVATED'] })
})

/* ── Combined ────────────────────────────────────────────────────────────── */

test('filters are combined with AND, each keeping its own parameters in order', () => {
  const { text, values } = built({ profession: 'engineer', company: 'Himal', gender: 'FEMALE', age_min: '25', age_max: '34', status: 'active' })
  assert.equal(
    text,
    "p.job_title ILIKE $1 ESCAPE '\\' AND p.company ILIKE $2 ESCAPE '\\' AND p.gender = $3"
    + " AND (p.date_of_birth IS NOT NULL AND date_part('year', age($4::date, p.date_of_birth)) >= $5)"
    + " AND (p.date_of_birth IS NOT NULL AND date_part('year', age($6::date, p.date_of_birth)) <= $7)"
    + ' AND u.is_active = $8',
  )
  assert.deepEqual(values, ['%engineer%', '%Himal%', 'FEMALE', TODAY, 25, TODAY, 34, true])
  assert.equal(text.includes(' OR '), false, 'nothing here can widen the result')
})

test('every filter at once still builds, and there is one condition per filter', () => {
  const all = {
    q: 'a', profession: 'b', company: 'c', city: 'd', profile_type: 'PERSONAL', gender: 'MALE', age_min: '20', age_max: '30',
    role: 'USER', status: 'active', email_verified: 'yes', badge: 'no', open_to_work: 'yes', plan: 'default',
    joined_from: '2026-01-01', joined_to: '2026-06-30', has_order: 'yes', team: 'none',
  }
  assert.deepEqual(Object.keys(all).sort(), Object.keys(f.filterShape).sort(), 'the test names every filter')
  const filters = f.filterSchema.parse(all)
  assert.equal(f.userConditions(filters, CONTEXT).length, Object.keys(all).length)
  const sql = f.usersWhere(filters, CONTEXT)
  assert.equal((sql.text.match(/\$\d+/g) || []).length, sql.values.length, 'a placeholder for every value')
})

/* ── Injection ───────────────────────────────────────────────────────────── */

const ATTACKS = ["%' OR 1=1 --", "'; DROP TABLE \"User\"; --", "x' UNION SELECT password_hash FROM \"User\" --", '\\', "%_%", "$1", "' ESCAPE '"]

test("an injection attempt in a text filter is a bound parameter, never part of the SQL", () => {
  for (const key of ['q', 'profession', 'company', 'city']) {
    const clean = built({ [key]: 'harmless' })
    for (const attack of ATTACKS) {
      const sql = f.usersWhere(f.filterSchema.parse({ [key]: attack }), CONTEXT)
      // The SQL text is identical to the one for a harmless word: what was typed changed nothing in it.
      assert.equal(sql.text.replace(/\s+/g, ' ').trim(), clean.text, `${key}: ${attack}`)
      // (A lone backslash is in the fixed text already, as the ESCAPE character.)
      if (attack.length > 2) assert.equal(sql.sql.includes(attack), false)
      assert.equal(sql.values.every((value) => value.includes(attack.replace(/[\\%_]/g, (char) => `\\${char}`))), true, 'the text arrives whole, as a value')
      assert.equal(sql.text.includes('1=1'), false)
      assert.equal(sql.text.includes('DROP'), false)
      for (const value of sql.values) assert.equal(typeof value, 'string')
    }
  }
})

test("`%' OR 1=1 --` as a profession: one parameter, with its % made literal", () => {
  const { text, values } = built({ profession: "%' OR 1=1 --" })
  assert.equal(text, "p.job_title ILIKE $1 ESCAPE '\\'")
  assert.deepEqual(values, ["%\\%' OR 1=1 --%"])
})

test('LIKE wildcards typed by the admin match themselves, not "anything"', () => {
  assert.equal(f.likePattern('100%'), '%100\\%%')
  assert.equal(f.likePattern('a_b'), '%a\\_b%')
  assert.equal(f.likePattern('back\\slash'), '%back\\\\slash%')
  assert.equal(f.likePattern('plain'), '%plain%')
})

test('choices and numbers cannot carry SQL: they are refused before any SQL is built', () => {
  for (const query of [{ gender: "FEMALE' OR '1'='1" }, { role: 'ADMIN; --' }, { age_min: '18 OR 1=1' }, { joined_from: "2026-01-01'; --" }, { sort: 'name; DROP TABLE x' }, { page: '1; --' }]) {
    assert.equal(f.listQuerySchema.safeParse(query).success, false, JSON.stringify(query))
  }
})

test('sorting is chosen from three fixed ORDER BY clauses', () => {
  assert.equal(f.orderSql('newest').text, 'u.created_at DESC, u.id DESC')
  assert.equal(f.orderSql('oldest').text, 'u.created_at ASC, u.id ASC')
  assert.match(f.orderSql('name').text, /^lower\(COALESCE\(NULLIF\(btrim\(p\.full_name\), ''\), u\.username\)\) ASC, u\.id ASC$/)
  assert.equal(f.orderSql("x; DROP TABLE y").text, 'u.created_at DESC, u.id DESC')
  for (const sort of f.SORTS) assert.deepEqual(f.orderSql(sort).values, [])
})

/* ── Audience ────────────────────────────────────────────────────────────── */

test('ageBand puts every age in exactly one band', () => {
  const expected = { 13: '13-17', 17: '13-17', 18: '18-24', 24: '18-24', 25: '25-34', 34: '25-34', 35: '35-44', 44: '35-44', 45: '45-54', 54: '45-54', 55: '55+', 120: '55+' }
  for (const [years, band] of Object.entries(expected)) assert.equal(f.ageBand(Number(years)), band, years)
  for (const none of [null, undefined, 12, 0, 18.5, '20']) assert.equal(f.ageBand(none), 'NOT_GIVEN')
  assert.deepEqual(f.AGE_BANDS.map((band) => band.label), ['13–17', '18–24', '25–34', '35–44', '45–54', '55+'])
})

const PEOPLE = [
  { gender: 'FEMALE', date_of_birth: '2000-11-23', profile_type: 'PERSONAL' }, // 26 today
  { gender: 'FEMALE', date_of_birth: '2000-11-24', profile_type: 'STUDENT' }, // 25, birthday tomorrow
  { gender: 'MALE', date_of_birth: '2008-11-24', profile_type: 'STUDENT' }, // 17, 18 tomorrow
  { gender: 'MALE', date_of_birth: null, profile_type: 'BUSINESS' },
  { gender: 'OTHER', date_of_birth: '1960-01-01', profile_type: 'PERSONAL' }, // 66
  { gender: 'UNDISCLOSED', date_of_birth: '1985-05-05', profile_type: 'BUSINESS' }, // 41
  { gender: null, date_of_birth: null, profile_type: null },
  { gender: null, date_of_birth: new Date('1975-12-01T00:00:00.000Z'), profile_type: 'PERSONAL' }, // 50
]

test('the Audience counts on fixtures: every group adds up to the total', () => {
  const audience = f.countAudience(PEOPLE, TODAY)
  assert.equal(audience.total, 8)
  assert.deepEqual(audience.gender.map((item) => [item.label, item.count]), [['Female', 2], ['Male', 2], ['Other', 1], ['Prefer Not to Say', 1], ['Not Given', 2]])
  assert.deepEqual(audience.profile_type.map((item) => [item.label, item.count]), [['Personal', 4], ['Business', 2], ['Student', 2]])
  assert.deepEqual(audience.age_band.map((item) => [item.label, item.count]), [['13–17', 1], ['18–24', 0], ['25–34', 2], ['35–44', 1], ['45–54', 1], ['55+', 1], ['Not Given', 2]])
  assert.equal(audience.age_given, 6)
  assert.equal(audience.gender_given, 5, 'Female, Male or Other')
  assert.equal(audience.gender_undisclosed, 1)
  for (const group of [audience.gender, audience.profile_type, audience.age_band]) {
    assert.equal(group.reduce((sum, item) => sum + item.count, 0), audience.total)
  }
})

test('the Audience counts move with the day', () => {
  const tomorrow = f.countAudience(PEOPLE, '2026-11-24')
  assert.deepEqual(tomorrow.age_band.slice(0, 3).map((item) => item.count), [0, 1, 2], 'the 17-year-old is 18 and the 25-year-old 26')
})

test('nobody at all reads as zero everywhere', () => {
  for (const audience of [f.countAudience([], TODAY), f.shapeAudience(undefined), f.shapeAudience({})]) {
    assert.equal(audience.total, 0)
    assert.equal(audience.age_given, 0)
    assert.equal(audience.gender_given, 0)
    for (const item of [...audience.gender, ...audience.profile_type, ...audience.age_band]) assert.equal(item.count, 0)
  }
})

test('the Audience SQL counts the same groups, with the day and the bands as parameters', () => {
  const sql = f.audienceSql(f.usersWhere(f.filterSchema.parse({ company: "O'Brien" }), CONTEXT), TODAY)
  const text = sql.text.replace(/\s+/g, ' ')
  for (const column of ['total', 'gender_female', 'gender_male', 'gender_other', 'gender_undisclosed', 'type_personal', 'type_business', 'type_student', 'band_0', 'band_5', 'age_given']) {
    assert.match(text, new RegExp(`AS ${column}\\b`), column)
  }
  assert.equal(text.includes("O'Brien"), false)
  assert.equal(sql.values.at(-1), "%O'Brien%")
  assert.equal((text.match(/\$\d+/g) || []).length, sql.values.length)
  const top = f.topValuesSql('job_title', f.usersWhere({}, CONTEXT))
  assert.match(top.text.replace(/\s+/g, ' '), /GROUP BY lower\(btrim\(p\.job_title\)\) ORDER BY count DESC, value ASC LIMIT \$1/)
  assert.deepEqual(top.values, [20])
  assert.match(f.topValuesSql('company', f.usersWhere({}, CONTEXT)).text, /p\.company/)
  assert.equal(f.topValuesSql("job_title; DROP TABLE x", f.usersWhere({}, CONTEXT)).text.includes('DROP'), false, 'the column is one of two fixed names')
})

/* ── Export ──────────────────────────────────────────────────────────────── */

const person = (overrides = {}) => ({
  full_name: 'Sita Gurung', email: 'sita@example.com', username: 'sita', role: 'USER', is_active: true, is_verified: true,
  created_at: new Date('2026-03-01T18:20:00.000Z'), profile_type: 'STUDENT', job_title: 'Civil Engineer', company: 'Himal Builders',
  address: 'Lakeside, Pokhara', phone: '+9779800000001', public_email: 'hello@sita.example.com', gender: 'FEMALE', age: 26,
  date_of_birth: '2000-11-23', plan_name: 'Pro', verified_work: true, verified_student: false, open_to_work: true, order_count: 3,
  team_name: 'Himal Group',
  ...overrides,
})

test('the export has exactly the columns asked for, in order', () => {
  assert.deepEqual(f.EXPORT_COLUMNS, [
    'Name', 'Email', 'Username', 'Role', 'Status', 'Joined (Nepal Time)', 'Profile Type', 'Profession', 'Company',
    'City/Address', 'Phone', 'Public Email', 'Gender', 'Age', 'Date of Birth', 'Plan', 'Email Verified',
    'Verified Badge', 'Open to Work', 'Orders Count', 'Team', 'Sign-In Mobile',
  ])
  assert.equal(f.EXPORT_MAX_ROWS, 10000)
})

test('one account as a row: joined in Nepal time, plain words for every state', () => {
  assert.deepEqual(f.exportRow(person()), [
    'Sita Gurung', 'sita@example.com', 'sita', 'User', 'Active', '2026-03-02 00:05', 'Student', 'Civil Engineer', 'Himal Builders',
    'Lakeside, Pokhara', '+9779800000001', 'hello@sita.example.com', 'Female', 26, '2000-11-23', 'Pro', 'Yes',
    'Work', 'Yes', 3, 'Himal Group', '',
  ])
  // An account made with a mobile number: no email, and the number it signs in with in the last column.
  const phoneOnly = f.exportRow(person({ email: null, account_phone: '+9779800000042' }))
  assert.equal(phoneOnly[1], '')
  assert.equal(phoneOnly[phoneOnly.length - 1], '+9779800000042')
  assert.equal(f.exportRow(person()).length, f.EXPORT_COLUMNS.length)
})

test('an account that gave nothing: blanks, never a guess', () => {
  const row = f.exportRow({ email: 'new@example.com', username: 'newuser', role: 'ADMIN', is_active: false, is_verified: false, created_at: '2026-01-01T00:00:00.000Z', plan_name: 'Default' })
  assert.deepEqual(row, ['', 'new@example.com', 'newuser', 'Admin', 'Deactivated', '2026-01-01 05:45', 'Personal', '', '', '', '', '', '', '', '', 'Default', 'No', 'None', 'No', 0, '', ''])
  assert.equal(f.exportRow(person({ gender: 'UNDISCLOSED' }))[12], 'Prefer Not to Say')
  assert.equal(f.exportRow(person({ gender: 'SOMETHING' }))[12], '')
  assert.equal(f.exportRow(person({ verified_student: true }))[17], 'Work + Student')
  assert.equal(f.exportRow(person({ date_of_birth: new Date('2000-11-23T00:00:00.000Z') }))[14], '2000-11-23')
})

test('the file: a byte order mark, CRLF lines, quotes around commas and line breaks', () => {
  const csv = f.exportCsvText([person({ full_name: 'Gurung, Sita "S"', address: 'Lakeside\nPokhara', company: 'हिमाल बिल्डर्स' })])
  assert.equal(csv.charCodeAt(0), 0xfeff)
  assert.equal(csv.endsWith('\r\n'), true)
  const lines = csv.slice(1).split('\r\n')
  assert.equal(lines[0], f.EXPORT_COLUMNS.join(','))
  assert.equal(lines[1].startsWith('"Gurung, Sita ""S""",sita@example.com,sita,User,Active,'), true)
  assert.equal(csv.includes('"Lakeside\nPokhara"'), true)
  assert.equal(csv.includes('हिमाल बिल्डर्स'), true)
  assert.equal(Buffer.from(csv, 'utf-8').subarray(0, 3).toString('hex'), 'efbbbf', 'the UTF-8 byte order mark')
})

test('a cell a spreadsheet would run as a formula is made plain text', () => {
  const csv = f.exportCsvText([person({ full_name: '=HYPERLINK("http://evil.example","Click")', job_title: '+cmd|calc', company: '-2+3', address: '@SUM(A1:A9)', team_name: '\t=1+1' })])
  const row = csv.slice(1).split('\r\n')[1]
  assert.equal(row.startsWith('"\'=HYPERLINK(""http://evil.example"",""Click"")",'), true)
  assert.equal(row.includes(",'+cmd|calc,"), true)
  assert.equal(row.includes(",'-2+3,"), true)
  assert.equal(row.includes(",'@SUM(A1:A9),"), true)
  // The last column (the sign-in mobile number) is empty for this account.
  assert.equal(row.endsWith(",'\t=1+1,"), true)
  // A phone number that starts with + is text too, so a spreadsheet cannot turn it into a sum.
  assert.equal(row.includes(",'+9779800000001,"), true)
})

test('an empty export is still a file with its header', () => {
  assert.equal(f.exportCsvText([]), `\uFEFF${f.EXPORT_COLUMNS.join(',')}\r\n`)
})

test('the audit line names the admin, the time, the filters in use and the row count', () => {
  const line = f.exportAuditLine({
    adminId: 'admin-1', at: new Date('2026-11-23T06:00:00.000Z'),
    filters: f.filterSchema.parse({ gender: 'female', age_min: '18', company: '' }), rows: 42, total: 42, truncated: false,
  })
  assert.deepEqual(JSON.parse(line), {
    event: 'admin.users.export', admin_id: 'admin-1', at: '2026-11-23T06:00:00.000Z',
    filters: { gender: 'FEMALE', age_min: 18 }, rows: 42, total: 42, truncated: false,
  })
  assert.equal(line.includes('\n'), false, 'one line')
  assert.deepEqual(JSON.parse(f.exportAuditLine({ adminId: 'a', filters: {}, rows: 10000, total: 12000, truncated: true })).truncated, true)
})
