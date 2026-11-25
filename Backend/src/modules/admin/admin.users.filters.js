/*
 * Admin Users list: its filters, its "Audience" counts and the columns of its export.
 * Everything here is pure (no database, no request), so admin.users.filters.test.js covers
 * it without a connection. admin.users.js runs what is built here.
 *
 * The filters become ONE SQL condition over  "User" u LEFT JOIN "Profile" p . It is built
 * with Prisma.sql only: every value an admin types travels as a bound parameter and is never
 * joined into the SQL text, so `%' OR 1=1 --` is just a job title nobody has.
 *
 * Age is worked out by the database from Profile.date_of_birth against "today" in Nepal
 * (Asia/Kathmandu); `today` is passed in, so tests can stand on any day.
 */
const { z } = require('zod')
const { Prisma } = require('@prisma/client')
const { GENDERS, MIN_AGE, MAX_AGE, nepalToday, dayKey, isRealDay, ageOn } = require('../profile/profile.private')
const { csvLine, nepalTime } = require('./admin.orders.rules')

const PROFILE_TYPES = ['PERSONAL', 'BUSINESS', 'STUDENT']
const ROLES = ['USER', 'ADMIN']
const GENDER_FILTERS = [...GENDERS, 'NOT_GIVEN']
const SORTS = ['newest', 'oldest', 'name']
// A member who joined a team, as everywhere else (teams/team.public.js JOINED_STATUSES).
const JOINED_STATUSES = ['ACTIVE', 'DEACTIVATED']
const TEXT_MAX = 100
const PAGE_MAX = 50

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/* ── What the routes accept ──────────────────────────────────────────────── */

const blankToUndefined = (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value)

// Control characters are refused outright: Postgres rejects a NUL inside a text value, which
// would otherwise surface as a server error instead of a clean 400.
const NO_CONTROL = /^[^\u0000-\u001f\u007f]*$/
const text = (label) => z.preprocess(
  blankToUndefined,
  z.string().trim()
    .max(TEXT_MAX, `${label} is too long (at most ${TEXT_MAX} characters)`)
    .regex(NO_CONTROL, `${label} contains characters that are not allowed`)
    .optional(),
)

const choice = (allowed, label, change = (value) => value.toUpperCase()) => z.preprocess(
  (value) => (typeof value === 'string' ? change(value.trim()) || undefined : value),
  z.enum(allowed, { errorMap: () => ({ message: `${label} must be one of: ${allowed.join(', ')}` }) }).optional(),
)
const lower = (value) => value.toLowerCase()
const yesNo = (label) => choice(['yes', 'no'], label, lower)

const age = (label) => z.preprocess(
  blankToUndefined,
  z.coerce
    .number({ invalid_type_error: `${label} must be a whole number` })
    .int(`${label} must be a whole number`)
    .min(MIN_AGE, `${label} must be ${MIN_AGE} or more`)
    .max(MAX_AGE, `${label} must be ${MAX_AGE} or less`)
    .optional(),
)

const day = (label) => z.preprocess(
  blankToUndefined,
  z.string().trim().refine(isRealDay, `${label} must be a real date like 2026-01-31`).optional(),
)

/** Every filter, all optional. Together they must all hold (AND). */
const filterShape = {
  q: text('Search text'),
  profession: text('Profession'),
  company: text('Company'),
  city: text('City or address'),
  profile_type: choice(PROFILE_TYPES, 'Profile type'),
  gender: choice(GENDER_FILTERS, 'Gender'),
  age_min: age('Minimum age'),
  age_max: age('Maximum age'),
  role: choice(ROLES, 'Role'),
  status: choice(['active', 'deactivated'], 'Status', lower),
  email_verified: yesNo('Email verified'),
  badge: yesNo('Verified badge'),
  open_to_work: yesNo('Open to work'),
  // A plan's id, or "default" for accounts on no plan of their own (none assigned, or it ran out).
  plan: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toLowerCase() || undefined : value),
    z.union([z.literal('default'), z.string().uuid()], { errorMap: () => ({ message: 'Plan must be a plan id or "default"' }) }).optional(),
  ),
  joined_from: day('Joined from'),
  joined_to: day('Joined to'),
  has_order: yesNo('Has placed an order'),
  team: choice(['in', 'none'], 'Team membership', lower),
}

function crossChecks(filters, ctx) {
  if (filters.age_min !== undefined && filters.age_max !== undefined && filters.age_min > filters.age_max) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['age_max'], message: 'Maximum age must not be below the minimum age' })
  }
  if (filters.joined_from && filters.joined_to && filters.joined_from > filters.joined_to) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['joined_to'], message: '"Joined to" must not be before "Joined from"' })
  }
}

/** The facets and the export: filters only. */
const filterSchema = z.object(filterShape).superRefine(crossChecks)

/** The list: filters, a sort and a page. */
const listQuerySchema = z.object({
  ...filterShape,
  sort: choice(SORTS, 'Sort', lower).default('newest'),
  page: z.coerce.number({ invalid_type_error: 'page must be a whole number' }).int('page must be a whole number').min(1, 'page must be 1 or more').max(100000).default(1),
  limit: z.coerce.number({ invalid_type_error: 'limit must be a whole number' }).int('limit must be a whole number').min(1, 'limit must be 1 or more').max(PAGE_MAX, `limit must be ${PAGE_MAX} or less`).default(20),
}).superRefine(crossChecks)

/** Only the filters that are set, for the export's audit line. */
function activeFilters(filters = {}) {
  const out = {}
  for (const key of Object.keys(filterShape)) {
    if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '') out[key] = filters[key]
  }
  return out
}

/* ── SQL pieces ──────────────────────────────────────────────────────────── */

/** Typed text as a LIKE pattern that matches it literally: % _ and \ lose their meaning. */
function likePattern(value) {
  return `%${String(value).replace(/[\\%_]/g, (char) => `\\${char}`)}%`
}

const contains = (column, value) => Prisma.sql`${column} ILIKE ${likePattern(value)} ESCAPE '\\'`

/** An instant as a UTC timestamp, whatever time zone the database session is in (the columns hold UTC). */
const utc = (date) => Prisma.sql`(${new Date(date).toISOString()}::timestamptz AT TIME ZONE 'UTC')`

/** The instant a Nepal calendar day ("YYYY-MM-DD") begins. */
const nepalDayStart = (key) => new Date(Date.parse(`${key}T00:00:00.000Z`) - NEPAL_OFFSET_MS)
const nextDay = (key) => new Date(Date.parse(`${key}T00:00:00.000Z`) + DAY_MS).toISOString().slice(0, 10)

/** Completed years on `today` (Nepal). NULL without a date of birth. */
const ageSql = (today) => Prisma.sql`date_part('year', age(${today}::date, p.date_of_birth))`

const WS = Prisma.sql`E' \\t\\n\\r'`

/**
 * verification.rules.js badgeIsActive, in SQL: a stored badge (earned by email with a domain,
 * or granted by an admin) whose `for` is still the company (WORK) or, on a Student profile,
 * the institution (STUDENT), compared trimmed and without letter case.
 */
function badgeSql(kind) {
  const entry = kind === 'STUDENT' ? Prisma.sql`p.verification->'student'` : Prisma.sql`p.verification->'work'`
  const subject = kind === 'STUDENT'
    ? Prisma.sql`CASE WHEN p.profile_type = 'STUDENT' THEN p.student->>'institution' ELSE NULL END`
    : Prisma.sql`p.company`
  return Prisma.sql`COALESCE((
    jsonb_typeof(${entry}) = 'object'
    AND jsonb_typeof(${entry}->'for') = 'string'
    AND btrim(${entry}->>'for', ${WS}) <> ''
    AND (
      ${entry}->>'method' = 'ADMIN'
      OR (
        ((${entry}->'method') IS NULL OR ${entry}->>'method' = 'EMAIL')
        AND jsonb_typeof(${entry}->'domain') = 'string'
        AND btrim(${entry}->>'domain', ${WS}) <> ''
      )
    )
    AND lower(btrim(${entry}->>'for', ${WS})) = lower(btrim(COALESCE(${subject}, ''), ${WS}))
  ), false)`
}

const anyBadgeSql = () => Prisma.sql`(${badgeSql('WORK')} OR ${badgeSql('STUDENT')})`

/** profile.career.js publicCareer: switched on, on a Personal or Student profile. */
const openToWorkSql = () => Prisma.sql`COALESCE((
  COALESCE(p.profile_type, 'PERSONAL') IN ('PERSONAL', 'STUDENT')
  AND jsonb_typeof(p.career) = 'object'
  AND p.career->'open_to_work' = 'true'::jsonb
), false)`

/** An account's own plan still counts: one is assigned and it has not run out. */
const planLiveSql = (now) => Prisma.sql`(u.plan_id IS NOT NULL AND (u.plan_expires_at IS NULL OR u.plan_expires_at > ${utc(now)}))`

const joinedTeamSql = () => Prisma.sql`EXISTS (SELECT 1 FROM "TeamMember" tm WHERE tm.user_id = u.id AND tm.status IN (${Prisma.join(JOINED_STATUSES)}))`

const not = (wanted, condition) => (wanted === 'yes' ? condition : Prisma.sql`NOT ${condition}`)

/**
 * The conditions for a set of validated filters, as a list of Prisma.sql parts that must all
 * hold. `today` is the Nepal day ages are counted on; `now` the instant plans are judged at.
 */
function userConditions(filters = {}, { today = nepalToday(), now = new Date() } = {}) {
  const parts = []
  if (filters.q) {
    parts.push(Prisma.sql`(${contains(Prisma.sql`u.username`, filters.q)} OR ${contains(Prisma.sql`u.email`, filters.q)} OR ${contains(Prisma.sql`u.phone`, filters.q)} OR ${contains(Prisma.sql`p.full_name`, filters.q)} OR ${contains(Prisma.sql`p.full_name_ne`, filters.q)})`)
  }
  if (filters.profession) parts.push(contains(Prisma.sql`p.job_title`, filters.profession))
  if (filters.company) parts.push(contains(Prisma.sql`p.company`, filters.company))
  if (filters.city) parts.push(contains(Prisma.sql`p.address`, filters.city))
  if (filters.profile_type) parts.push(Prisma.sql`COALESCE(p.profile_type, 'PERSONAL') = ${filters.profile_type}`)
  if (filters.gender === 'NOT_GIVEN') parts.push(Prisma.sql`(p.gender IS NULL OR p.gender NOT IN (${Prisma.join(GENDERS)}))`)
  else if (filters.gender) parts.push(Prisma.sql`p.gender = ${filters.gender}`)
  // No date of birth, no age: such accounts match neither bound.
  if (filters.age_min !== undefined) parts.push(Prisma.sql`(p.date_of_birth IS NOT NULL AND ${ageSql(today)} >= ${filters.age_min})`)
  if (filters.age_max !== undefined) parts.push(Prisma.sql`(p.date_of_birth IS NOT NULL AND ${ageSql(today)} <= ${filters.age_max})`)
  if (filters.role) parts.push(Prisma.sql`u.role::text = ${filters.role}`)
  if (filters.status) parts.push(Prisma.sql`u.is_active = ${filters.status === 'active'}`)
  if (filters.email_verified) parts.push(Prisma.sql`u.is_verified = ${filters.email_verified === 'yes'}`)
  if (filters.badge) parts.push(not(filters.badge, anyBadgeSql()))
  if (filters.open_to_work) parts.push(not(filters.open_to_work, openToWorkSql()))
  if (filters.plan === 'default') parts.push(Prisma.sql`NOT ${planLiveSql(now)}`)
  else if (filters.plan) parts.push(Prisma.sql`(u.plan_id = ${filters.plan}::uuid AND ${planLiveSql(now)})`)
  // Joined between two Nepal calendar days, both included.
  if (filters.joined_from) parts.push(Prisma.sql`u.created_at >= ${utc(nepalDayStart(filters.joined_from))}`)
  if (filters.joined_to) parts.push(Prisma.sql`u.created_at < ${utc(nepalDayStart(nextDay(filters.joined_to)))}`)
  if (filters.has_order) parts.push(not(filters.has_order, Prisma.sql`EXISTS (SELECT 1 FROM "PrintingOrder" o WHERE o.user_id = u.id)`))
  if (filters.team) parts.push(not(filters.team === 'in' ? 'yes' : 'no', joinedTeamSql()))
  return parts
}

/** The whole condition, ready to follow WHERE. "TRUE" when no filter is set. */
function usersWhere(filters, context) {
  const parts = userConditions(filters, context)
  return parts.length ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`
}

const FROM = Prisma.sql`FROM "User" u LEFT JOIN "Profile" p ON p.user_id = u.id`

/** ORDER BY for a sort; the id settles ties so pages never overlap. */
function orderSql(sort) {
  if (sort === 'oldest') return Prisma.sql`u.created_at ASC, u.id ASC`
  if (sort === 'name') return Prisma.sql`lower(COALESCE(NULLIF(btrim(p.full_name), ''), u.username)) ASC, u.id ASC`
  return Prisma.sql`u.created_at DESC, u.id DESC`
}

/* ── Audience (facets) ───────────────────────────────────────────────────── */

const AGE_BANDS = [
  { id: '13-17', label: '13–17', min: 13, max: 17 },
  { id: '18-24', label: '18–24', min: 18, max: 24 },
  { id: '25-34', label: '25–34', min: 25, max: 34 },
  { id: '35-44', label: '35–44', min: 35, max: 44 },
  { id: '45-54', label: '45–54', min: 45, max: 54 },
  { id: '55+', label: '55+', min: 55, max: null },
]
const NOT_GIVEN = 'NOT_GIVEN'

/** The band an age falls in; NOT_GIVEN for no age (or one below the youngest band). */
function ageBand(years) {
  if (!Number.isInteger(years)) return NOT_GIVEN
  const band = AGE_BANDS.find((item) => years >= item.min && (item.max === null || years <= item.max))
  return band ? band.id : NOT_GIVEN
}

/** One row of counts over the accounts matching `where`: a column per gender, profile type and age band. */
function audienceSql(where, today) {
  const years = ageSql(today)
  const band = (item) => (item.max === null
    ? Prisma.sql`count(*) FILTER (WHERE p.date_of_birth IS NOT NULL AND ${years} >= ${item.min})::int`
    : Prisma.sql`count(*) FILTER (WHERE p.date_of_birth IS NOT NULL AND ${years} BETWEEN ${item.min} AND ${item.max})::int`)
  return Prisma.sql`
    SELECT
      count(*)::int AS total,
      ${Prisma.join(GENDERS.map((gender) => Prisma.sql`count(*) FILTER (WHERE p.gender = ${gender})::int AS ${Prisma.raw(`gender_${gender.toLowerCase()}`)}`))},
      ${Prisma.join(PROFILE_TYPES.map((type) => Prisma.sql`count(*) FILTER (WHERE COALESCE(p.profile_type, 'PERSONAL') = ${type})::int AS ${Prisma.raw(`type_${type.toLowerCase()}`)}`))},
      ${Prisma.join(AGE_BANDS.map((item, index) => Prisma.sql`${band(item)} AS ${Prisma.raw(`band_${index}`)}`))},
      count(*) FILTER (WHERE p.date_of_birth IS NOT NULL AND ${years} >= ${AGE_BANDS[0].min})::int AS age_given
    ${FROM}
    WHERE ${where}`
}

/** The most common values of a text column among the matching accounts, spelling differences in case and spacing merged. */
function topValuesSql(column, where, limit = 20) {
  const name = Prisma.raw(column === 'company' ? 'p.company' : 'p.job_title')
  return Prisma.sql`
    SELECT mode() WITHIN GROUP (ORDER BY btrim(${name})) AS value, count(*)::int AS count
    ${FROM}
    WHERE ${where} AND btrim(COALESCE(${name}, '')) <> ''
    GROUP BY lower(btrim(${name}))
    ORDER BY count DESC, value ASC
    LIMIT ${limit}`
}

const GENDER_LABELS = { FEMALE: 'Female', MALE: 'Male', OTHER: 'Other', UNDISCLOSED: 'Prefer Not to Say', NOT_GIVEN: 'Not Given' }
const TYPE_LABELS = { PERSONAL: 'Personal', BUSINESS: 'Business', STUDENT: 'Student' }

const whole = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0)

/**
 * The Audience answer from the one row audienceSql returns. Every figure is a count of real
 * rows; "Not Given" is whatever is left, so each group adds up to `total`.
 */
function shapeAudience(row = {}) {
  const total = whole(row.total)
  const gender = GENDERS.map((id) => ({ id, label: GENDER_LABELS[id], count: whole(row[`gender_${id.toLowerCase()}`]) }))
  const answered = gender.reduce((sum, item) => sum + item.count, 0)
  gender.push({ id: NOT_GIVEN, label: GENDER_LABELS.NOT_GIVEN, count: Math.max(0, total - answered) })

  const bands = AGE_BANDS.map((item, index) => ({ id: item.id, label: item.label, count: whole(row[`band_${index}`]) }))
  const ageGiven = whole(row.age_given)
  bands.push({ id: NOT_GIVEN, label: GENDER_LABELS.NOT_GIVEN, count: Math.max(0, total - ageGiven) })

  return {
    total,
    gender,
    profile_type: PROFILE_TYPES.map((id) => ({ id, label: TYPE_LABELS[id], count: whole(row[`type_${id.toLowerCase()}`]) })),
    age_band: bands,
    // How many of these accounts the age and gender figures actually describe.
    age_given: ageGiven,
    // Female, Male or Other. "Prefer Not to Say" is an answer, but it says nothing about gender.
    gender_given: gender.filter((item) => ['FEMALE', 'MALE', 'OTHER'].includes(item.id)).reduce((sum, item) => sum + item.count, 0),
    gender_undisclosed: whole(row.gender_undisclosed),
  }
}

/** The same Audience answer counted in JavaScript from rows of { gender, date_of_birth, profile_type }: the reference the SQL is tested against. */
function countAudience(rows, today) {
  const row = { total: rows.length, age_given: 0 }
  for (const user of rows) {
    if (GENDERS.includes(user.gender)) row[`gender_${user.gender.toLowerCase()}`] = (row[`gender_${user.gender.toLowerCase()}`] || 0) + 1
    const type = PROFILE_TYPES.includes(user.profile_type) ? user.profile_type : 'PERSONAL'
    row[`type_${type.toLowerCase()}`] = (row[`type_${type.toLowerCase()}`] || 0) + 1
    const band = ageBand(ageOn(user.date_of_birth, today))
    if (band !== NOT_GIVEN) {
      row.age_given += 1
      const index = AGE_BANDS.findIndex((item) => item.id === band)
      row[`band_${index}`] = (row[`band_${index}`] || 0) + 1
    }
  }
  return shapeAudience(row)
}

/* ── Export ──────────────────────────────────────────────────────────────── */

const EXPORT_MAX_ROWS = 10000

const EXPORT_COLUMNS = [
  'Name', 'Email', 'Username', 'Role', 'Status', 'Joined (Nepal Time)', 'Profile Type', 'Profession', 'Company',
  'City/Address', 'Phone', 'Public Email', 'Gender', 'Age', 'Date of Birth', 'Plan', 'Email Verified',
  'Verified Badge', 'Open to Work', 'Orders Count', 'Team', 'Sign-In Mobile',
]

const yes = (value) => (value ? 'Yes' : 'No')

/**
 * One account as a row of EXPORT_COLUMNS. `user` is a row as admin.users.js presents it
 * (presentUser): plain values only. Cells are made safe by csvLine (admin.orders.rules.js).
 */
function exportRow(user) {
  const badges = [user.verified_work && 'Work', user.verified_student && 'Student'].filter(Boolean)
  return [
    user.full_name || '',
    user.email || '',
    user.username || '',
    user.role === 'ADMIN' ? 'Admin' : 'User',
    user.is_active ? 'Active' : 'Deactivated',
    nepalTime(user.created_at),
    TYPE_LABELS[user.profile_type] || TYPE_LABELS.PERSONAL,
    user.job_title || '',
    user.company || '',
    user.address || '',
    user.phone || '',
    user.public_email || '',
    GENDERS.includes(user.gender) ? GENDER_LABELS[user.gender] : '',
    Number.isInteger(user.age) ? user.age : '',
    dayKey(user.date_of_birth) || '',
    user.plan_name || '',
    yes(user.is_verified),
    badges.length ? badges.join(' + ') : 'None',
    yes(user.open_to_work),
    whole(user.order_count),
    user.team_name || '',
    // The number the account signs in with; for an account with no email it is the only contact.
    user.account_phone || '',
  ]
}

/** The whole file: a byte order mark (so Excel reads Nepali names as UTF-8), the header, then the rows. */
function exportCsvText(users) {
  const lines = [csvLine(EXPORT_COLUMNS), ...users.map((user) => csvLine(exportRow(user)))]
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

/** The structured line written to the server log for every export (there is no audit table yet). */
function exportAuditLine({ adminId, at = new Date(), filters, rows, total, truncated }) {
  return JSON.stringify({
    event: 'admin.users.export',
    admin_id: adminId,
    at: new Date(at).toISOString(),
    filters: activeFilters(filters),
    rows,
    total,
    truncated: Boolean(truncated),
  })
}

module.exports = {
  PROFILE_TYPES, ROLES, GENDER_FILTERS, SORTS, JOINED_STATUSES, PAGE_MAX,
  filterShape, filterSchema, listQuerySchema, activeFilters,
  likePattern, userConditions, usersWhere, orderSql, badgeSql, anyBadgeSql, openToWorkSql, planLiveSql, FROM,
  AGE_BANDS, NOT_GIVEN, ageBand, audienceSql, topValuesSql, shapeAudience, countAudience, GENDER_LABELS, TYPE_LABELS,
  EXPORT_MAX_ROWS, EXPORT_COLUMNS, exportRow, exportCsvText, exportAuditLine,
  nepalDayStart,
}
