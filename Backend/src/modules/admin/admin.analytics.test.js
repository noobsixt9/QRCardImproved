/*
 * Run with: node --test src/modules/admin/admin.analytics.test.js
 *
 * The custom date range of the admin Platform Analytics page: the window maths (Nepal
 * calendar days, both ends included, the comparison period before it) and the rules a range
 * must pass. These run anywhere.
 *
 * With RUN_DB_TESTS=1 it also counts against the database in DATABASE_URL (a local one
 * only): throwaway accounts, visits and orders are placed on known days in March 2021, every
 * figure is compared with a direct database count, and everything is deleted at the end.
 * With ANALYTICS_E2E_URL=http://localhost:<port> as well, the same checks are made over HTTP
 * against a server running there (plus the 400, 401 and 403 answers).
 */
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const { buildWindow, buildCustomWindow, zoneToday, shiftDay, daysBetween } = require('../analytics/analytics.queries')
const { MIN_FROM, MAX_DAYS, readSelection, limits, isRealDay } = require('./admin.analytics.range')

const iso = (date) => date.toISOString()
// 14:00 in Nepal on 23 Nov 2026.
const NOW = new Date('2026-11-23T08:15:00Z')

test('a Nepal day starts at 18:15 UTC the evening before, and both ends are included', () => {
  const w = buildCustomWindow('2026-10-01', '2026-10-31')
  assert.equal(iso(w.startCurrent), '2026-09-30T18:15:00.000Z')
  assert.equal(iso(w.end), '2026-10-31T18:15:00.000Z')
  assert.equal(w.days.length, 31)
  assert.equal(w.days[0], '2026-10-01')
  assert.equal(w.days[30], '2026-10-31')
  assert.deepEqual([w.from, w.to], ['2026-10-01', '2026-10-31'])
})

test('the comparison is the same number of days immediately before, ending the day before from', () => {
  const w = buildCustomWindow('2026-10-01', '2026-10-31')
  assert.equal(w.previousFrom, '2026-08-31')
  assert.equal(w.previousTo, '2026-09-30')
  assert.equal(iso(w.startPrevious), '2026-08-30T18:15:00.000Z')
  assert.equal(daysBetween(w.previousFrom, w.previousTo), 31)
  // The two periods touch and do not overlap: previous ends where current starts.
  assert.equal(w.startCurrent.getTime() - w.startPrevious.getTime(), 31 * 86400000)
})

test('a single day is one day, compared with the day before', () => {
  const w = buildCustomWindow('2026-11-23', '2026-11-23')
  assert.deepEqual(w.days, ['2026-11-23'])
  assert.equal(iso(w.startCurrent), '2026-11-22T18:15:00.000Z')
  assert.equal(iso(w.end), '2026-11-23T18:15:00.000Z')
  assert.equal(w.previousFrom, '2026-11-22')
  assert.equal(w.previousTo, '2026-11-22')
})

test('a leap day is a day of its own, and ranges cross month and year ends', () => {
  const leap = buildCustomWindow('2024-02-28', '2024-03-01')
  assert.deepEqual(leap.days, ['2024-02-28', '2024-02-29', '2024-03-01'])
  assert.equal(leap.previousFrom, '2024-02-25')
  const plain = buildCustomWindow('2025-02-28', '2025-03-01')
  assert.deepEqual(plain.days, ['2025-02-28', '2025-03-01'])
  const year = buildCustomWindow('2025-12-30', '2026-01-02')
  assert.deepEqual(year.days, ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-02'])
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29')
  assert.equal(daysBetween('2024-01-01', '2024-12-31'), 366)
  assert.equal(daysBetween('2025-01-01', '2025-12-31'), 365)
})

test('the series has exactly one label per day, with no gaps or repeats', () => {
  for (const [from, to] of [['2024-01-01', '2024-12-31'], ['2026-10-01', '2026-10-31'], ['2026-11-23', '2026-11-23']]) {
    const { days } = buildCustomWindow(from, to)
    assert.equal(days.length, daysBetween(from, to))
    assert.equal(new Set(days).size, days.length)
    days.forEach((day, i) => i && assert.equal(day, shiftDay(days[i - 1], 1)))
  }
})

test('"the last 30 days ending today" as a custom range starts where range=30 starts', () => {
  for (const now of [NOW, new Date('2026-11-23T18:14:59Z'), new Date('2026-11-23T18:15:00Z'), new Date('2024-02-29T20:00:00Z')]) {
    const today = zoneToday(now)
    const quick = buildWindow(30, now)
    const custom = buildCustomWindow(shiftDay(today, -29), today)
    assert.equal(iso(custom.startCurrent), iso(quick.startCurrent))
    assert.equal(iso(custom.startPrevious), iso(quick.startPrevious))
    assert.deepEqual(custom.days, quick.days)
    // A quick range has no end (it runs to "now"); the custom one ends after now.
    assert.equal(quick.end, undefined)
    assert.ok(custom.end > now)
  }
})

test('today in Nepal changes at 18:15 UTC', () => {
  assert.equal(zoneToday(new Date('2026-11-23T18:14:59Z')), '2026-11-23')
  assert.equal(zoneToday(new Date('2026-11-23T18:15:00Z')), '2026-11-24')
})

test('without from/to the quick range is read as before', () => {
  assert.deepEqual(readSelection({ range: '7' }, NOW), { ok: true, selection: { range: 7 } })
  assert.deepEqual(readSelection({ range: '90' }, NOW).selection, { range: 90 })
  assert.deepEqual(readSelection({ range: '13' }, NOW).selection, { range: 30 })
  assert.deepEqual(readSelection({}, NOW).selection, { range: 30 })
  assert.deepEqual(readSelection(undefined, NOW).selection, { range: 30 })
})

test('custom dates win over range, and the allowed edges are accepted', () => {
  assert.deepEqual(readSelection({ range: '7', from: '2026-10-01', to: '2026-10-31' }, NOW).selection, { from: '2026-10-01', to: '2026-10-31' })
  // To may be today in Nepal; a single day; the floor itself; exactly 366 days.
  assert.equal(readSelection({ from: '2026-11-23', to: '2026-11-23' }, NOW).ok, true)
  assert.equal(readSelection({ from: MIN_FROM, to: '2020-01-01' }, NOW).ok, true)
  assert.equal(readSelection({ from: '2024-01-01', to: '2024-12-31' }, NOW).ok, true)
  assert.equal(readSelection({ from: '2024-02-29', to: '2024-02-29' }, NOW).ok, true)
  // Late evening UTC is already tomorrow in Nepal.
  assert.equal(readSelection({ from: '2026-11-24', to: '2026-11-24' }, new Date('2026-11-23T18:15:00Z')).ok, true)
})

test('bad custom ranges are refused with the reason', () => {
  const refusal = (query, pattern, field) => {
    const read = readSelection(query, NOW)
    assert.equal(read.ok, false, JSON.stringify(query))
    assert.match(read.message, pattern)
    if (field) assert.equal(read.errors[0].field, field)
  }
  refusal({ from: '2026-10-01' }, /Choose a To date/, 'to')
  refusal({ to: '2026-10-01' }, /Choose a From date/, 'from')
  refusal({ from: '', to: '2026-10-01' }, /real date/, 'from')
  refusal({ from: '2026-02-30', to: '2026-03-01' }, /From date must be a real date/)
  refusal({ from: '2025-02-29', to: '2025-03-01' }, /real date/)
  refusal({ from: '01/10/2026', to: '2026-10-31' }, /YYYY-MM-DD/)
  refusal({ from: '2026-10-01', to: '2026-13-01' }, /To date must be a real date/)
  refusal({ from: ['2026-10-01', '2026-10-02'], to: '2026-10-31' }, /one From date/)
  refusal({ from: '2026-10-31', to: '2026-10-01' }, /on or before/, 'from')
  refusal({ from: '2026-11-01', to: '2026-11-24' }, /cannot be after today \(2026-11-23/, 'to')
  refusal({ from: '2019-12-31', to: '2020-01-05' }, /cannot be before 2020-01-01/, 'from')
  refusal({ from: '2025-01-01', to: '2026-01-02' }, /at most 366 days/, 'to')
  refusal({ from: "2026-10-01'; DROP TABLE x;--", to: '2026-10-31' }, /real date/)
  assert.equal(daysBetween('2025-01-01', '2026-01-01'), MAX_DAYS)
  assert.equal(readSelection({ from: '2025-01-01', to: '2026-01-01' }, NOW).ok, true)
  assert.equal(isRealDay('2024-02-29'), true)
  assert.equal(isRealDay('2023-02-29'), false)
})

test('the page is told the rules', () => {
  assert.deepEqual(limits(NOW), { min_from: '2020-01-01', max_to: '2026-11-23', max_days: 366, daily_chart_days: 92 })
})

/* ── Against the database ─────────────────────────────────────────────── */

const enabled = process.env.RUN_DB_TESTS === '1'
const baseUrl = (process.env.ANALYTICS_E2E_URL || '').replace(/\/$/, '')
const tag = crypto.randomBytes(4).toString('hex')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }

// A moment given as Nepal wall-clock time ("2021-03-10 00:00:00").
const npt = (text) => new Date(`${text.replace(' ', 'T')}+05:45`)
// Other test files write to the same database while this one runs, so two reads of "the last
// 30 days" taken a moment apart can differ by a row. Such a comparison is tried a few times.
async function eventually(compare, tries = 4) {
  for (let i = 1; ; i += 1) {
    try {
      return await compare()
    } catch (err) {
      if (i >= tries) throw err
      await new Promise((resolve) => setTimeout(resolve, 150 * i))
    }
  }
}

const FROM = '2021-03-10'
const TO = '2021-03-12'

test('a custom range counts exactly what happened on its days', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const { getPlatformAnalytics } = require('./admin.analytics')
  const { signToken } = require('../../utils/jwt')
  const made = []

  t.after(async () => {
    // Visits, orders and payments go with their account.
    await prisma.user.deleteMany({ where: { id: { in: made } } })
    await prisma.$disconnect()
  })

  const makeUser = async (label, createdAt, role = 'USER') => {
    const username = `ant${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: {
        email: `${username}@qrcard.test`, username, role, is_verified: true, created_at: createdAt,
        profile: { create: { full_name: `Test ${label}`, notification_prefs: QUIET } },
      },
    })
    made.push(user.id)
    return user
  }

  // Nothing else may sit in these old days, or "exactly those counts" cannot be told apart.
  const quietFrom = npt('2021-03-01 00:00:00')
  const quietTo = npt('2021-03-20 00:00:00')
  const quiet = { gte: quietFrom, lt: quietTo }
  const before = await Promise.all([
    prisma.scanEvent.count({ where: { created_at: quiet } }),
    prisma.user.count({ where: { created_at: quiet } }),
    prisma.printingOrder.count({ where: { OR: [{ created_at: quiet }, { paid_at: quiet }] } }),
  ])
  assert.deepEqual(before, [0, 0, 0], 'March 2021 must be empty before the test places rows there')

  const owner = await makeUser('in', npt('2021-03-11 09:30:00'))
  await makeUser('late', npt('2021-03-13 00:00:00'))
  const customer = await makeUser('usr', new Date())

  const visit = (when, visitor, event_type = 'SCAN', more = {}) => ({
    user_id: owner.id, event_type, visitor_key: visitor, created_at: npt(when), source: 'qr', device: 'Android', city: `Testpur ${tag}`, ...more,
  })
  await prisma.scanEvent.createMany({
    data: [
      visit('2021-03-09 23:59:59', 'v0'), // the last second of the day before: comparison period
      visit('2021-03-10 00:00:00', 'v1'), // the first second of the range
      visit('2021-03-11 12:00:00', 'v1'), // the same visitor on a second day: returning
      visit('2021-03-11 15:30:00', 'v2', 'SCAN', { source: 'link', device: 'iPhone' }),
      visit('2021-03-12 23:59:59', 'v3'), // the last second of the range
      visit('2021-03-13 00:00:00', 'v4'), // the first second after it
      visit('2021-03-11 12:01:00', 'v1', 'LINK_CLICK'),
      visit('2021-03-12 10:00:00', 'v2', 'CONTACT_SAVE'),
      visit('2021-03-13 00:00:01', 'v4', 'LINK_CLICK'),
      visit('2021-03-09 20:00:00', 'v0', 'CONTACT_EXCHANGE'),
    ],
  })

  const order = (createdAt, more = {}) => prisma.printingOrder.create({
    data: { user_id: owner.id, design_config: {}, qr_type: 'ONLINE', quantity: 100, total_amount: 150000, created_at: npt(createdAt), ...more },
  })
  await order('2021-03-10 11:00:00', { payment_status: 'PAID', paid_at: npt('2021-03-12 16:00:00') }) // placed and paid inside
  await order('2021-03-11 11:00:00', { status: 'CANCELLED' }) // cancelled: not an order
  await order('2021-03-09 11:00:00', { payment_status: 'PAID', paid_at: npt('2021-03-13 08:00:00'), total_amount: 70000 }) // placed before, paid after
  const sandbox = await order('2021-03-13 09:00:00', { payment_status: 'PAID', paid_at: npt('2021-03-11 10:00:00'), total_amount: 90000 })
  await prisma.payment.create({
    data: { order_id: sandbox.id, user_id: owner.id, provider: 'ESEWA', amount: 90000, status: 'PAID', reference: `ant-${tag}`, test_mode: true, paid_at: npt('2021-03-11 10:00:00') },
  })

  // What the database itself says for the range, counted here without the code under test.
  const start = npt(`${FROM} 00:00:00`)
  const end = npt('2021-03-13 00:00:00')
  const inRange = { gte: start, lt: end }
  const direct = {
    scans: await prisma.scanEvent.count({ where: { event_type: 'SCAN', created_at: inRange } }),
    unique: (await prisma.scanEvent.findMany({ where: { event_type: 'SCAN', created_at: inRange }, distinct: ['visitor_key'], select: { visitor_key: true } })).length,
    clicks: await prisma.scanEvent.count({ where: { event_type: 'LINK_CLICK', created_at: inRange } }),
    saves: await prisma.scanEvent.count({ where: { event_type: { in: ['CONTACT_SAVE', 'CONTACT_EXCHANGE'] }, created_at: inRange } }),
    signups: await prisma.user.count({ where: { created_at: inRange } }),
    orders: await prisma.printingOrder.count({ where: { created_at: inRange, status: { not: 'CANCELLED' } } }),
    revenue: (await prisma.printingOrder.aggregate({
      where: { payment_status: 'PAID', status: { not: 'CANCELLED' }, paid_at: inRange, NOT: { payments: { some: { status: 'PAID', test_mode: true } } } },
      _sum: { total_amount: true },
    }))._sum.total_amount || 0,
  }
  assert.deepEqual(direct, { scans: 4, unique: 3, clicks: 1, saves: 1, signups: 1, orders: 1, revenue: 150000 })

  const check = (data) => {
    assert.equal(data.range, null)
    assert.deepEqual(data.window, {
      custom: true, from: FROM, to: TO, days: 3, previous_from: '2021-03-07', previous_to: '2021-03-09', up_to_now: false, chart: 'day',
    })
    assert.deepEqual(data.all_time, ['adoption'])
    for (const key of Object.keys(direct)) assert.equal(data.totals[key], direct[key], key)
    assert.equal(data.totals.returning, 1)
    // The day before held 1 visit, 1 contact, 1 order and no sign-up or payment.
    assert.equal(data.totals.scansChange, 300)
    assert.equal(data.totals.savesChange, 0)
    assert.equal(data.totals.clicksChange, 100)
    assert.equal(data.totals.ordersChange, 0)
    assert.equal(data.totals.signupsChange, 100)
    assert.equal(data.totals.revenueChange, 100)
    assert.deepEqual(data.series, [
      { date: '2021-03-10', scans: 1, unique: 1, clicks: 0, saves: 0, signups: 0, orders: 1, revenue: 0 },
      { date: '2021-03-11', scans: 2, unique: 2, clicks: 1, saves: 0, signups: 1, orders: 0, revenue: 0 },
      { date: '2021-03-12', scans: 1, unique: 1, clicks: 0, saves: 1, signups: 0, orders: 0, revenue: 150000 },
    ])
    assert.equal(data.series_weekly, null)
    assert.deepEqual(data.cities, [{ city: `Testpur ${tag}`, scans: 4 }])
    assert.equal(data.sources.find((s) => s.key === 'qr').visits, 3)
    assert.equal(data.sources.find((s) => s.key === 'link').visits, 1)
    assert.deepEqual(data.devices, [{ name: 'iPhone', value: 1 }, { name: 'Android', value: 3 }, { name: 'Desktop', value: 0 }])
    assert.equal(data.hours.reduce((n, h) => n + h.scans, 0), 4)
    assert.deepEqual(data.hours.filter((h) => h.scans).map((h) => [h.hour, h.scans]), [[0, 1], [12, 1], [15, 1], [23, 1]])
    assert.equal(data.top_profiles.length, 1)
    assert.equal(data.top_profiles[0].user_id, owner.id)
    assert.deepEqual([data.top_profiles[0].scans, data.top_profiles[0].unique, data.top_profiles[0].clicks, data.top_profiles[0].saves], [4, 3, 1, 1])
    // All-time blocks do not follow the range: every account ever made is counted.
    assert.ok(data.adoption.users.total >= made.length)
  }

  await t.test('totals, series and breakdowns equal direct database counts; the days either side are left out', async () => {
    check(await getPlatformAnalytics({ from: FROM, to: TO }))
  })

  await t.test('a single day, and a day with nothing, are counted honestly', async () => {
    const one = await getPlatformAnalytics({ from: '2021-03-13', to: '2021-03-13' })
    assert.deepEqual([one.totals.scans, one.totals.clicks, one.totals.signups, one.totals.orders, one.totals.revenue], [1, 1, 1, 1, 70000])
    assert.equal(one.series.length, 1)
    const none = await getPlatformAnalytics({ from: '2021-03-18', to: '2021-03-19' })
    assert.deepEqual(none.series, ['18', '19'].map((d) => ({ date: `2021-03-${d}`, scans: 0, unique: 0, clicks: 0, saves: 0, signups: 0, orders: 0, revenue: 0 })))
    assert.deepEqual([none.totals.scans, none.totals.unique, none.totals.returning, none.totals.revenue], [0, 0, 0, 0])
    assert.equal(none.totals.scansChange, null)
    assert.deepEqual(none.top_profiles, [])
    assert.deepEqual(none.cities, [])
  })

  await t.test('a long range is zero-filled daily and also bucketed by week, with visitors counted once a week', async () => {
    const long = await getPlatformAnalytics({ from: '2021-03-10', to: '2021-06-30' })
    assert.equal(long.window.days, 113)
    assert.equal(long.window.chart, 'week')
    assert.equal(long.series.length, 113)
    assert.equal(long.series_weekly.length, 17)
    assert.deepEqual(long.series_weekly[0], {
      date: '2021-03-10', end_date: '2021-03-16', days: 7, scans: 5, unique: 4, clicks: 2, saves: 1, signups: 2, orders: 2, revenue: 220000,
    })
    assert.deepEqual([long.series_weekly[16].date, long.series_weekly[16].end_date, long.series_weekly[16].days], ['2021-06-30', '2021-06-30', 1])
    assert.equal(long.series_weekly.reduce((n, w) => n + w.days, 0), 113)
    for (const key of ['scans', 'clicks', 'saves', 'signups', 'orders', 'revenue']) {
      assert.equal(long.series_weekly.reduce((n, w) => n + w[key], 0), long.totals[key], key)
    }
    // v1 came on two days of the first week: 5 daily "unique" rows, 4 people.
    assert.equal(long.series.slice(0, 7).reduce((n, d) => n + d.unique, 0), 5)
    const ninetyTwo = await getPlatformAnalytics({ from: '2021-03-10', to: '2021-06-09' })
    assert.equal(ninetyTwo.window.days, 92)
    assert.equal(ninetyTwo.series_weekly, null)
  })

  await t.test('the last 30 days ending today, as a custom range, gives the same figures as range=30', async () => {
    const now = new Date()
    const today = zoneToday(now)
    const { quick, custom } = await eventually(async () => {
      const [quick, custom] = await Promise.all([
        getPlatformAnalytics(30, now),
        getPlatformAnalytics({ from: shiftDay(today, -29), to: today }, now),
      ])
      for (const block of ['totals', 'series', 'sources', 'devices', 'cities', 'hours', 'top_profiles']) {
        assert.deepEqual(custom[block], quick[block], block)
      }
      return { quick, custom }
    })
    assert.equal(quick.range, 30)
    assert.deepEqual(quick.window, { ...custom.window, custom: false, up_to_now: true })
    assert.equal(quick.series.length, 30)
    assert.equal((await getPlatformAnalytics('7', now)).series.length, 7)
    assert.equal((await getPlatformAnalytics('nonsense', now)).range, 30)
  })

  await t.test('over HTTP: the same counts, clean 400s, and admins only', { skip: !baseUrl && 'set ANALYTICS_E2E_URL to run' }, async (http) => {
    const get = async (query, token) => {
      const res = await fetch(`${baseUrl}/api/admin/analytics${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      return { status: res.status, body: await res.json() }
    }
    // An extra admin only for these requests: removed straight after, because other tests
    // count the admins that exist.
    const admin = await makeUser('adm', new Date(), 'ADMIN')
    const adminToken = signToken(admin)
    http.after(() => prisma.user.deleteMany({ where: { id: admin.id } }))

    assert.equal((await get(`?from=${FROM}&to=${TO}`)).status, 401)
    assert.equal((await get(`?from=${FROM}&to=${TO}`, 'not-a-token')).status, 401)
    assert.equal((await get(`?from=${FROM}&to=${TO}`, signToken(customer))).status, 403)
    assert.equal((await get('?range=30', signToken(customer))).status, 403)

    const ok = await get(`?from=${FROM}&to=${TO}`, adminToken)
    assert.equal(ok.status, 200)
    check(ok.body.data)
    // The custom dates win when both are given.
    const both = await get(`?range=7&from=${FROM}&to=${TO}`, adminToken)
    assert.deepEqual(both.body.data.window, ok.body.data.window)
    assert.deepEqual(both.body.data.totals, ok.body.data.totals)

    const quick = await get('?range=30', adminToken)
    assert.equal(quick.status, 200)
    assert.equal(quick.body.data.range, 30)
    assert.equal(quick.body.data.series.length, 30)
    assert.equal(quick.body.data.window.custom, false)
    const today = quick.body.data.limits.max_to
    await eventually(async () => {
      const [again, same] = await Promise.all([get('?range=30', adminToken), get(`?from=${shiftDay(today, -29)}&to=${today}`, adminToken)])
      assert.deepEqual(same.body.data.totals, again.body.data.totals)
      assert.deepEqual(same.body.data.series, again.body.data.series)
    })
    assert.equal((await get('', adminToken)).body.data.range, 30)
    assert.equal((await get('?range=90', adminToken)).body.data.series.length, 90)

    const tomorrow = shiftDay(today, 1)
    const refusals = [
      [`?from=${TO}&to=${FROM}`, /on or before/],
      [`?from=${today}&to=${tomorrow}`, /cannot be after today/],
      ['?from=2024-01-01&to=2025-01-01', /at most 366 days/],
      ['?from=2019-12-31&to=2020-01-02', /cannot be before 2020-01-01/],
      ['?from=2021-02-30&to=2021-03-02', /real date/],
      ['?from=abc&to=2021-03-02', /real date/],
      [`?from=${FROM}`, /Choose a To date/],
      [`?to=${TO}`, /Choose a From date/],
      [`?from=${FROM}&from=${TO}&to=${TO}`, /one From date/],
    ]
    for (const [query, pattern] of refusals) {
      const res = await get(query, adminToken)
      assert.equal(res.status, 400, query)
      assert.equal(res.body.success, false)
      assert.match(res.body.message, pattern, query)
      assert.ok(Array.isArray(res.body.errors) && res.body.errors[0].field)
    }
  })
})
