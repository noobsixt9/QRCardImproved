/*
 * How analytics numbers are counted, in one place. A person's own Analytics page
 * (analytics.routes.js) and the team owner's dashboard (teams.routes.js) both build their
 * queries from the pieces here, so "a visit", "a unique visitor", "a contact saved" and
 * "a link click" can never mean two different things. The meaning of each is written at the
 * top of analytics.routes.js.
 */
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')

const TIMEZONE = process.env.ANALYTICS_TIMEZONE || 'Asia/Kathmandu'

const DAY_MS = 86400000

// The clock in TIMEZONE for a moment in time, as numbers.
function zoneParts(date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
}

// How far TIMEZONE is ahead of UTC at that moment, in milliseconds.
function zoneOffsetMs(date) {
  const p = zoneParts(date)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/**
 * The reporting window: `range` whole days ending today (in TIMEZONE), and the same
 * length of time before it for the comparison. `days` are the day labels, oldest first.
 */
function buildWindow(range, now = new Date()) {
  const today = zoneParts(now)
  const firstDayUtc = Date.UTC(today.year, today.month - 1, today.day - (range - 1))
  const startCurrent = new Date(firstDayUtc - zoneOffsetMs(now))
  const startPrevious = new Date(startCurrent.getTime() - range * DAY_MS)
  const days = Array.from({ length: range }, (_, i) => new Date(firstDayUtc + i * DAY_MS).toISOString().slice(0, 10))
  return { startCurrent, startPrevious, days }
}

const dayNumber = (iso) => {
  const [year, month, day] = String(iso).split('-').map(Number)
  return Date.UTC(year, month - 1, day)
}
const dayLabel = (utcMs) => new Date(utcMs).toISOString().slice(0, 10)

/** Today's calendar day in TIMEZONE, as "YYYY-MM-DD". */
function zoneToday(now = new Date()) {
  const p = zoneParts(now)
  return dayLabel(Date.UTC(p.year, p.month - 1, p.day))
}

/** A calendar day moved by `count` days: shiftDay("2024-03-01", -1) is "2024-02-29". */
const shiftDay = (iso, count) => dayLabel(dayNumber(iso) + count * DAY_MS)

/** How many calendar days `from`..`to` covers, both ends included. */
const daysBetween = (from, to) => Math.round((dayNumber(to) - dayNumber(from)) / DAY_MS) + 1

// The moment a calendar day begins in TIMEZONE.
function zoneMidnight(iso) {
  const guess = dayNumber(iso)
  return new Date(guess - zoneOffsetMs(new Date(guess)))
}

/**
 * A reporting window between two calendar days in TIMEZONE, both included, for a range the
 * reader picked. The same shape as buildWindow, plus:
 *
 *   end                      the first moment AFTER the window (midnight after `to`); a query
 *                            must add `created_at < end`, because unlike buildWindow's window
 *                            this one does not run up to "now"
 *   from, to                 the days asked for
 *   previousFrom, previousTo the comparison: the same number of days immediately before
 *                            `from`, so it ends the day before `from`. It is the stretch
 *                            startPrevious (included) to startCurrent (not included).
 *
 * `from` and `to` must already be valid "YYYY-MM-DD" days with from <= to.
 */
function buildCustomWindow(from, to) {
  const length = daysBetween(from, to)
  const previousFrom = shiftDay(from, -length)
  return {
    startCurrent: zoneMidnight(from),
    startPrevious: zoneMidnight(previousFrom),
    end: zoneMidnight(shiftDay(to, 1)),
    days: Array.from({ length }, (_, i) => shiftDay(from, i)),
    from,
    to,
    previousFrom,
    previousTo: shiftDay(from, -1),
  }
}

// created_at is stored as UTC without a zone; compare it with a plain UTC timestamp.
const sqlTime = (date) => Prisma.sql`${date.toISOString().replace('Z', '')}::timestamp`
const LOCAL_TIME = Prisma.sql`(created_at AT TIME ZONE 'UTC' AT TIME ZONE ${TIMEZONE})`
// Who a visit belongs to: the visitor key, or the old hashed address on rows from before it.
const VISITOR = Prisma.sql`COALESCE(visitor_key, ip_hash)`

// The four headline counts, over whatever rows the query selects.
const COUNT_COLUMNS = Prisma.sql`
  COUNT(*) FILTER (WHERE event_type = 'SCAN')::int AS scans,
  COUNT(DISTINCT ${VISITOR}) FILTER (WHERE event_type = 'SCAN')::int AS uniq,
  COUNT(*) FILTER (WHERE event_type = 'LINK_CLICK')::int AS clicks,
  COUNT(*) FILTER (WHERE event_type IN ('CONTACT_SAVE', 'CONTACT_EXCHANGE'))::int AS saves`

const RANGES = [7, 30, 90]
const readRange = (value) => (RANGES.includes(Number(value)) ? Number(value) : 30)

const counts = (row) => ({ scans: row?.scans || 0, unique: row?.uniq || 0, clicks: row?.clicks || 0, saves: row?.saves || 0 })

/**
 * The same counts for several accounts at once, over the same window a person's own
 * Analytics page uses for `range`. Counts only: no visitor, city, device or contact leaves here.
 *
 *   byUser   Map of user id → { scans, unique, clicks, saves, last_activity }. Each entry
 *            equals that user's own Analytics totals for the range. `last_activity` is the
 *            time of their newest counted event of any age, or null.
 *   totals   The accounts together. `unique` counts a visitor once however many of the
 *            accounts they visited, so it can be lower than the sum of the rows.
 *   series   One row per day of the window for the accounts together.
 */
async function groupCounts(userIds, range, now = new Date()) {
  const { startCurrent, days } = buildWindow(range, now)
  const empty = { ...counts(null) }
  if (!userIds.length) {
    return { byUser: new Map(), totals: empty, series: days.map((date) => ({ date, ...empty })) }
  }
  const ids = Prisma.sql`ARRAY[${Prisma.join(userIds)}]::uuid[]`

  const [perUser, overall, daily, latest] = await Promise.all([
    prisma.$queryRaw`
      SELECT user_id::text AS user_id, ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE user_id = ANY(${ids}) AND created_at >= ${sqlTime(startCurrent)}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE user_id = ANY(${ids}) AND created_at >= ${sqlTime(startCurrent)}`,
    prisma.$queryRaw`
      SELECT to_char(${LOCAL_TIME}, 'YYYY-MM-DD') AS day, ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE user_id = ANY(${ids}) AND created_at >= ${sqlTime(startCurrent)}
      GROUP BY 1`,
    prisma.scanEvent.groupBy({ by: ['user_id'], where: { user_id: { in: userIds } }, _max: { created_at: true } }),
  ])

  const lastSeen = new Map(latest.map((row) => [row.user_id, row._max.created_at]))
  const rows = new Map(perUser.map((row) => [row.user_id, row]))
  const byUser = new Map(userIds.map((id) => [id, { ...counts(rows.get(id)), last_activity: lastSeen.get(id) || null }]))

  const byDay = new Map(daily.map((row) => [row.day, row]))
  return {
    byUser,
    totals: counts(overall[0]),
    series: days.map((date) => ({ date, ...counts(byDay.get(date)) })),
  }
}

module.exports = { TIMEZONE, RANGES, readRange, buildWindow, buildCustomWindow, zoneToday, shiftDay, daysBetween, sqlTime, LOCAL_TIME, VISITOR, COUNT_COLUMNS, groupCounts }
