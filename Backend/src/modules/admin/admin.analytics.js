/*
 * Platform-wide analytics for the Admin panel (/api/admin/analytics).
 *
 * Uses the exact same time zone, reporting window and visit/visitor definitions as the
 * user Analytics page (modules/analytics/analytics.queries.js), aggregated across all
 * accounts on the platform, plus sign-up, order, revenue, verification, referral and
 * feature-adoption metrics across every user module.
 *
 * Two ways to pick the days (admin.analytics.range.js has the rules):
 *   ?range=7|30|90          that many days ending today, counted up to this moment
 *   ?from=…&to=…            whole Nepal calendar days, both included; wins over `range`
 *
 * What follows the chosen days and what does not:
 *   - `totals`, `series`, `series_weekly`, `sources`, `devices`, `cities`, `hours` and
 *     `top_profiles` count only what happened inside the window. The "…Change" figures
 *     compare it with the same number of days immediately before it (`window.previous_*`).
 *   - `adoption` is ALL TIME: what exists on the platform now, whatever days were asked for.
 *     The response lists these blocks in `all_time` so the page can label them.
 *
 * `series` is always one row per day, zero-filled. When the window is longer than
 * DAILY_CHART_DAYS the response also carries `series_weekly`: the same days in 7-day buckets
 * counted from `from` (the last one may be shorter). It is made here and not by adding up the
 * daily rows in the browser because unique visitors cannot be added: someone who came on
 * Monday and on Tuesday is one visitor that week, which only the database can tell.
 */
const express = require('express')
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const { SOURCES, SOURCE_LABELS } = require('../../utils/visitTracking')
const {
  TIMEZONE, readRange, buildWindow, buildCustomWindow, shiftDay, sqlTime, LOCAL_TIME, VISITOR, COUNT_COLUMNS,
} = require('../analytics/analytics.queries')
const { DAILY_CHART_DAYS, readSelection, limits } = require('./admin.analytics.range')
const verificationRules = require('../verification/verification.rules')
const { handle } = require('./admin.http')

const router = express.Router()

const DEVICES = ['iPhone', 'Android', 'Desktop']
const EMPTY_PERIOD = { scans: 0, uniq: 0, clicks: 0, saves: 0 }
const sourceKey = (source) => (SOURCES.includes(source) ? source : 'unknown')

function pctChange(curr, prev) {
  if (!prev) return curr > 0 ? 100 : null
  return Math.round(((curr - prev) / prev) * 100)
}

const WEEK = 7
const sum = (rows, key) => rows.reduce((total, row) => total + (row[key] || 0), 0)

/**
 * `selection` is a quick range (7, 30 or 90; anything else reads as 30) or an already
 * validated `{ from, to }` pair of Nepal calendar days (see readSelection).
 */
async function getPlatformAnalytics(selection, now = new Date()) {
  const custom = Boolean(selection && typeof selection === 'object' && selection.from && selection.to)
  const range = custom ? null : readRange(selection && typeof selection === 'object' ? selection.range : selection)
  const built = custom ? buildCustomWindow(selection.from, selection.to) : buildWindow(range, now)
  const { startCurrent, startPrevious, days } = built
  // A quick range runs up to this moment, as before; a custom one stops at the end of `to`.
  const end = built.end || null
  const from = days[0]
  const to = days[days.length - 1]
  const before = end ? Prisma.sql`AND created_at < ${sqlTime(end)}` : Prisma.empty
  const paidBefore = end ? Prisma.sql`AND o.paid_at < ${sqlTime(end)}` : Prisma.empty
  const inWindow = { gte: startCurrent, ...(end ? { lt: end } : {}) }
  const visitsInRange = { event_type: 'SCAN', created_at: inWindow }
  const weekly = days.length > DAILY_CHART_DAYS

  const [
    periods,
    dailyScans,
    returning,
    hourly,
    bySource,
    byDevice,
    byCity,
    topUsersRaw,
    signupsCurrent,
    signupsPrevious,
    dailySignups,
    ordersCurrent,
    ordersPrevious,
    dailyOrders,
    dailyRevenue,
    revenueCurrent,
    revenuePrevious,
    // Platform-wide adoption across user modules
    totalUsers,
    activeUsers,
    verifiedEmailUsers,
    googleUsers,
    profilesAll,
    contactsTotal,
    linksTotal,
    cardsTotal,
    accessTotal,
    accessPending,
    appointmentsTotal,
    appointmentsPending,
    feedbackAgg,
    teamsByPlan,
    teamMembersByStatus,
    referredUsers,
    referralCodesIssued,
    creditGroups,
    weeklyVisitors,
  ] = await Promise.all([
    prisma.$queryRaw`
      SELECT (created_at >= ${sqlTime(startCurrent)}) AS current,
             ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE created_at >= ${sqlTime(startPrevious)} ${before}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT to_char(${LOCAL_TIME}, 'YYYY-MM-DD') AS day,
             ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE created_at >= ${sqlTime(startCurrent)} ${before}
      GROUP BY 1`,
    prisma.$queryRaw`
      SELECT COUNT(*)::int AS visitors FROM (
        SELECT ${VISITOR} AS visitor
        FROM "ScanEvent"
        WHERE event_type = 'SCAN'
          AND created_at >= ${sqlTime(startCurrent)} ${before} AND ${VISITOR} IS NOT NULL
        GROUP BY 1
        HAVING COUNT(DISTINCT to_char(${LOCAL_TIME}, 'YYYY-MM-DD')) > 1
      ) seen`,
    prisma.$queryRaw`
      SELECT EXTRACT(HOUR FROM ${LOCAL_TIME})::int AS hour, COUNT(*)::int AS scans
      FROM "ScanEvent"
      WHERE event_type = 'SCAN' AND created_at >= ${sqlTime(startCurrent)} ${before}
      GROUP BY 1`,
    prisma.scanEvent.groupBy({ by: ['source'], where: visitsInRange, _count: { _all: true } }),
    prisma.scanEvent.groupBy({ by: ['device'], where: visitsInRange, _count: { _all: true } }),
    prisma.scanEvent.groupBy({ by: ['city'], where: visitsInRange, _count: { _all: true } }),
    prisma.$queryRaw`
      SELECT user_id::text AS user_id,
             ${COUNT_COLUMNS}
      FROM "ScanEvent"
      WHERE created_at >= ${sqlTime(startCurrent)} ${before}
      GROUP BY 1
      HAVING COUNT(*) FILTER (WHERE event_type = 'SCAN') > 0
      ORDER BY scans DESC, saves DESC
      LIMIT 10`,
    prisma.user.count({ where: { created_at: inWindow } }),
    prisma.user.count({ where: { created_at: { gte: startPrevious, lt: startCurrent } } }),
    prisma.$queryRaw`
      SELECT to_char((created_at AT TIME ZONE 'UTC' AT TIME ZONE ${TIMEZONE}), 'YYYY-MM-DD') AS day,
             COUNT(*)::int AS signups
      FROM "User"
      WHERE created_at >= ${sqlTime(startCurrent)} ${before}
      GROUP BY 1`,
    prisma.printingOrder.count({ where: { created_at: inWindow, status: { not: 'CANCELLED' } } }),
    prisma.printingOrder.count({ where: { created_at: { gte: startPrevious, lt: startCurrent }, status: { not: 'CANCELLED' } } }),
    prisma.$queryRaw`
      SELECT to_char((created_at AT TIME ZONE 'UTC' AT TIME ZONE ${TIMEZONE}), 'YYYY-MM-DD') AS day,
             COUNT(*) FILTER (WHERE status <> 'CANCELLED')::int AS orders
      FROM "PrintingOrder"
      WHERE created_at >= ${sqlTime(startCurrent)} ${before}
      GROUP BY 1`,
    // Revenue by the day it was PAID, without sandbox payments: the same orders as the
    // period total below (revenueCurrent), so the daily figures add up to the headline.
    prisma.$queryRaw`
      SELECT to_char((o.paid_at AT TIME ZONE 'UTC' AT TIME ZONE ${TIMEZONE}), 'YYYY-MM-DD') AS day,
             COALESCE(SUM(o.total_amount), 0)::bigint AS revenue
      FROM "PrintingOrder" o
      WHERE o.payment_status = 'PAID' AND o.status <> 'CANCELLED'
        AND o.paid_at >= ${sqlTime(startCurrent)} ${paidBefore}
        AND NOT EXISTS (
          SELECT 1 FROM "Payment" p WHERE p.order_id = o.id AND p.status = 'PAID' AND p.test_mode = true
        )
      GROUP BY 1`,
    prisma.printingOrder.aggregate({
      where: {
        payment_status: 'PAID',
        status: { not: 'CANCELLED' },
        paid_at: inWindow,
        NOT: { payments: { some: { status: 'PAID', test_mode: true } } },
      },
      _sum: { total_amount: true },
    }),
    prisma.printingOrder.aggregate({
      where: {
        payment_status: 'PAID',
        status: { not: 'CANCELLED' },
        paid_at: { gte: startPrevious, lt: startCurrent },
        NOT: { payments: { some: { status: 'PAID', test_mode: true } } },
      },
      _sum: { total_amount: true },
    }),
    prisma.user.count(),
    prisma.user.count({ where: { is_active: true } }),
    prisma.user.count({ where: { is_verified: true } }),
    prisma.user.count({ where: { firebase_uid: { not: null } } }),
    prisma.profile.findMany({
      select: {
        profile_type: true,
        is_public: true,
        completeness_score: true,
        company: true,
        student: true,
        career: true,
        event_mode: true,
        verification: true,
        payment_qr_url: true,
        brochure_url: true,
        cv_url: true,
      },
    }),
    prisma.contact.count(),
    prisma.profileLink.count(),
    prisma.userCard.count(),
    prisma.accessRequest.count(),
    prisma.accessRequest.count({ where: { status: 'PENDING' } }),
    prisma.appointment.count(),
    prisma.appointment.count({ where: { status: 'PENDING' } }),
    prisma.feedback.aggregate({ _count: { _all: true }, _avg: { rating: true } }),
    prisma.team.groupBy({ by: ['plan'], _count: { _all: true } }),
    prisma.teamMember.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.user.count({ where: { referred_by_id: { not: null } } }),
    prisma.user.count({ where: { referral_code: { not: null } } }),
    prisma.credit.groupBy({ by: ['reason'], _sum: { amount: true }, _count: { _all: true } }),
    // Unique visitors per 7-day bucket counted from `from`: only for a long window.
    weekly
      ? prisma.$queryRaw`
        SELECT ((${LOCAL_TIME})::date - ${from}::date) / ${WEEK}::int AS bucket,
               COUNT(DISTINCT ${VISITOR}) FILTER (WHERE event_type = 'SCAN')::int AS uniq
        FROM "ScanEvent"
        WHERE created_at >= ${sqlTime(startCurrent)} ${before}
        GROUP BY 1`
      : [],
  ])

  const current = periods.find((p) => p.current) || EMPTY_PERIOD
  const previous = periods.find((p) => !p.current) || EMPTY_PERIOD
  const revCurr = revenueCurrent?._sum?.total_amount || 0
  const revPrev = revenuePrevious?._sum?.total_amount || 0

  const scansByDay = new Map(dailyScans.map((row) => [row.day, row]))
  const signupsByDay = new Map(dailySignups.map((row) => [row.day, row.signups || 0]))
  const ordersByDay = new Map(dailyOrders.map((row) => [row.day, row]))
  const revenueByDay = new Map(dailyRevenue.map((row) => [row.day, Number(row.revenue) || 0]))

  const series = days.map((date) => {
    const scanRow = scansByDay.get(date)
    const orderRow = ordersByDay.get(date)
    return {
      date,
      scans: scanRow?.scans || 0,
      unique: scanRow?.uniq || 0,
      clicks: scanRow?.clicks || 0,
      saves: scanRow?.saves || 0,
      signups: signupsByDay.get(date) || 0,
      orders: orderRow?.orders || 0,
      revenue: revenueByDay.get(date) || 0,
    }
  })

  let seriesWeekly = null
  if (weekly) {
    const visitorsByBucket = new Map(weeklyVisitors.map((row) => [Number(row.bucket), row.uniq || 0]))
    seriesWeekly = []
    for (let i = 0; i < series.length; i += WEEK) {
      const rows = series.slice(i, i + WEEK)
      seriesWeekly.push({
        date: rows[0].date,
        end_date: rows[rows.length - 1].date,
        days: rows.length,
        scans: sum(rows, 'scans'),
        unique: visitorsByBucket.get(i / WEEK) || 0,
        clicks: sum(rows, 'clicks'),
        saves: sum(rows, 'saves'),
        signups: sum(rows, 'signups'),
        orders: sum(rows, 'orders'),
        revenue: sum(rows, 'revenue'),
      })
    }
  }

  const sourceCounts = new Map(SOURCES.map((key) => [key, 0]))
  for (const row of bySource) {
    const key = sourceKey(row.source)
    sourceCounts.set(key, (sourceCounts.get(key) || 0) + row._count._all)
  }
  const sources = SOURCES.map((key) => ({ key, label: SOURCE_LABELS[key], visits: sourceCounts.get(key) || 0 }))

  const deviceCounts = new Map(DEVICES.map((name) => [name, 0]))
  for (const row of byDevice) {
    const name = DEVICES.includes(row.device) ? row.device : 'Desktop'
    deviceCounts.set(name, (deviceCounts.get(name) || 0) + row._count._all)
  }
  const devices = DEVICES.map((name) => ({ name, value: deviceCounts.get(name) || 0 }))

  const cities = byCity
    .map((row) => ({ city: row.city || 'Unknown', scans: row._count._all }))
    .sort((a, b) => b.scans - a.scans)
    .slice(0, 8)

  const byHour = new Map(hourly.map((row) => [row.hour, row.scans]))
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, scans: byHour.get(hour) || 0 }))

  // Enrich top profiles with user & profile details
  const topIds = topUsersRaw.map((r) => r.user_id)
  const topAccounts = topIds.length
    ? await prisma.user.findMany({
      where: { id: { in: topIds } },
      select: {
        id: true,
        username: true,
        email: true,
        is_active: true,
        profile: {
          select: {
            full_name: true,
            job_title: true,
            company: true,
            profile_type: true,
            student: true,
            verification: true,
          },
        },
      },
    })
    : []
  const accountById = new Map(topAccounts.map((u) => [u.id, u]))

  const top_profiles = topUsersRaw.map((row) => {
    const u = accountById.get(row.user_id)
    const p = u?.profile
    const verifiedWork = p ? verificationRules.badgeIsActive(p, 'WORK') : false
    const verifiedStudent = p ? verificationRules.badgeIsActive(p, 'STUDENT') : false
    return {
      user_id: row.user_id,
      username: u?.username || 'unknown',
      email: u?.email || '',
      full_name: p?.full_name || u?.username || 'User',
      job_title: p?.job_title || '',
      company: p?.company || '',
      profile_type: p?.profile_type || 'PERSONAL',
      verified: verifiedWork || verifiedStudent,
      scans: row.scans || 0,
      unique: row.uniq || 0,
      clicks: row.clicks || 0,
      saves: row.saves || 0,
    }
  })

  // Compute profile & verification adoption
  let personalCount = 0
  let businessCount = 0
  let studentCount = 0
  let publicCount = 0
  let privateCount = 0
  let openToWorkCount = 0
  let eventModeCount = 0
  let completionSum = 0
  let workActive = 0
  let studentActive = 0
  let emailVerifiedBadges = 0
  let adminVerifiedBadges = 0
  let paymentQrCount = 0
  let brochureCount = 0
  let cvCount = 0

  for (const p of profilesAll) {
    if (p.profile_type === 'BUSINESS') businessCount += 1
    else if (p.profile_type === 'STUDENT') studentCount += 1
    else personalCount += 1

    if (p.is_public === false) privateCount += 1
    else publicCount += 1

    if (p.career && typeof p.career === 'object' && p.career.open_to_work === true) openToWorkCount += 1
    if (p.event_mode && typeof p.event_mode === 'object' && p.event_mode.enabled === true) eventModeCount += 1
    completionSum += p.completeness_score || 0

    if (p.payment_qr_url) paymentQrCount += 1
    if (p.brochure_url) brochureCount += 1
    if (p.cv_url) cvCount += 1

    for (const kind of ['WORK', 'STUDENT']) {
      const badge = verificationRules.readBadge(p.verification, kind)
      const active = verificationRules.badgeIsActive(p, kind)
      if (active) {
        if (kind === 'WORK') workActive += 1
        else studentActive += 1
      }
      if (badge) {
        if (badge.method === 'ADMIN') adminVerifiedBadges += 1
        else emailVerifiedBadges += 1
      }
    }
  }

  const creditByReason = new Map(creditGroups.map((row) => [row.reason, { sum: row._sum.amount || 0, count: row._count._all || 0 }]))
  const earnedRef = creditByReason.get('REFERRAL_EARNED') || { sum: 0, count: 0 }
  const spentOrd = creditByReason.get('ORDER_SPENT') || { sum: 0, count: 0 }
  const refundedOrd = creditByReason.get('ORDER_REFUNDED') || { sum: 0, count: 0 }
  const adminAdj = creditByReason.get('ADMIN') || { sum: 0, count: 0 }

  const planMap = new Map(teamsByPlan.map((r) => [r.plan, r._count._all]))
  const memberMap = new Map(teamMembersByStatus.map((r) => [r.status, r._count._all]))

  return {
    range,
    timezone: TIMEZONE,
    // The days the windowed figures cover, and the days the "…Change" figures compare with.
    window: {
      custom,
      from,
      to,
      days: days.length,
      previous_from: shiftDay(from, -days.length),
      previous_to: shiftDay(from, -1),
      // A quick range is counted up to this moment; a custom one covers whole days.
      up_to_now: !custom,
      chart: weekly ? 'week' : 'day',
    },
    limits: limits(now),
    // Blocks that do not follow the window: what exists on the platform now.
    all_time: ['adoption'],
    totals: {
      scans: current.scans,
      unique: current.uniq,
      clicks: current.clicks,
      saves: current.saves,
      returning: returning[0]?.visitors || 0,
      scansChange: pctChange(current.scans, previous.scans),
      uniqueChange: pctChange(current.uniq, previous.uniq),
      clicksChange: pctChange(current.clicks, previous.clicks),
      savesChange: pctChange(current.saves, previous.saves),
      signups: signupsCurrent,
      signupsChange: pctChange(signupsCurrent, signupsPrevious),
      orders: ordersCurrent,
      ordersChange: pctChange(ordersCurrent, ordersPrevious),
      revenue: revCurr,
      revenueChange: pctChange(revCurr, revPrev),
    },
    series,
    series_weekly: seriesWeekly,
    sources,
    devices,
    cities,
    hours,
    top_profiles,
    adoption: {
      users: {
        total: totalUsers,
        active: activeUsers,
        deactivated: Math.max(0, totalUsers - activeUsers),
        verified_email: verifiedEmailUsers,
        google_auth: googleUsers,
      },
      profiles: {
        personal: personalCount,
        business: businessCount,
        student: studentCount,
        public_count: publicCount,
        private_count: privateCount,
        open_to_work: openToWorkCount,
        event_mode_active: eventModeCount,
        average_completion: profilesAll.length ? Math.round(completionSum / profilesAll.length) : 0,
      },
      verifications: {
        work_active: workActive,
        student_active: studentActive,
        email_verified: emailVerifiedBadges,
        admin_verified: adminVerifiedBadges,
      },
      features: {
        payment_qr: paymentQrCount,
        brochure_pdf: brochureCount,
        cv_uploaded: cvCount,
        appointments_total: appointmentsTotal,
        appointments_pending: appointmentsPending,
        feedback_total: feedbackAgg?._count?._all || 0,
        feedback_avg_rating: feedbackAgg?._avg?.rating ? Math.round(feedbackAgg._avg.rating * 10) / 10 : null,
      },
      networking: {
        contacts_total: contactsTotal,
        links_total: linksTotal,
        cards_total: cardsTotal,
        access_requests_total: accessTotal,
        access_requests_pending: accessPending,
      },
      referrals: {
        codes_issued: referralCodesIssued,
        referred_users: referredUsers,
        rewards_count: earnedRef.count,
        credit_earned_paisa: earnedRef.sum,
        credit_spent_paisa: Math.max(0, -spentOrd.sum - refundedOrd.sum),
        credit_admin_net_paisa: adminAdj.sum,
      },
      teams: {
        total: (planMap.get('STARTER') || 0) + (planMap.get('GROWTH') || 0) + (planMap.get('ENTERPRISE') || 0),
        starter: planMap.get('STARTER') || 0,
        growth: planMap.get('GROWTH') || 0,
        enterprise: planMap.get('ENTERPRISE') || 0,
        active_members: memberMap.get('ACTIVE') || 0,
        invited_members: memberMap.get('INVITED') || 0,
      },
    },
  }
}

router.get('/', handle(async (req, res) => {
  const now = new Date()
  const read = readSelection(req.query, now)
  if (!read.ok) return res.status(400).json({ success: false, message: read.message, errors: read.errors })
  res.status(200).json({ success: true, data: await getPlatformAnalytics(read.selection, now) })
}))

module.exports = router
module.exports.getPlatformAnalytics = getPlatformAnalytics
