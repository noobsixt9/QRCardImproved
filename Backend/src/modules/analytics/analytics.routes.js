const express = require('express')
const prisma = require('../../config/db')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const { SOURCES, SOURCE_LABELS } = require('../../utils/visitTracking')
// The window, the visitor key and the four counts are shared with the team dashboard (analytics.queries.js).
const { TIMEZONE, buildWindow, sqlTime, LOCAL_TIME, VISITOR, COUNT_COLUMNS } = require('./analytics.queries')

const router = express.Router()
router.use(auth, requireRole('USER', 'ADMIN'))

/*
 * What each number means (the Analytics page says the same in plain words):
 *
 *   scans    Visits. One row with event_type SCAN is one visit: a visitor opening the
 *            profile, counted once per 30 minutes (see utils/visitTracking.js).
 *   unique   Unique visitors: distinct visitor keys among those visits. Rows from before
 *            visitor keys existed fall back to their old hashed address.
 *   returning  Visitors seen on more than one day in the range.
 *   saves    Contacts saved: CONTACT_SAVE (the Save Contact button, once per visitor per
 *            day) plus CONTACT_EXCHANGE (each submitted form).
 *   clicks   Link clicks: LINK_CLICK, once per visitor per link per 30 minutes.
 *   sources  Visits split by where they came from.
 *
 * Days and hours are cut in ANALYTICS_TIMEZONE (Nepal time unless set otherwise), and
 * everything is counted in the database, so a large range never loads its rows into memory.
 */
function pctChange(curr, prev) {
  if (!prev) return curr > 0 ? 100 : null
  return Math.round(((curr - prev) / prev) * 100)
}

function relativeTime(date) {
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000))
  if (diffSec < 60) return 'Just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDays = Math.floor(diffHr / 24)
  return `${diffDays}d ago`
}

const ACTION_LABEL = {
  SCAN: 'Viewed profile',
  LINK_CLICK: 'Clicked link',
  CONTACT_SAVE: 'Saved contact',
  CONTACT_EXCHANGE: 'Exchanged contact',
}

const DEVICES = ['iPhone', 'Android', 'Desktop']
const EMPTY_PERIOD = { scans: 0, uniq: 0, clicks: 0, saves: 0 }

// A source the page has a name for; anything else (or nothing) is unclassified.
const sourceKey = (source) => (SOURCES.includes(source) ? source : 'unknown')

router.get('/', async (req, res, next) => {
  try {
    const rawRange = Number(req.query.range)
    const range = [7, 30, 90].includes(rawRange) ? rawRange : 30
    const userId = req.user.id

    const { startCurrent, startPrevious, days } = buildWindow(range)
    const visitsInRange = { user_id: userId, event_type: 'SCAN', created_at: { gte: startCurrent } }

    const [periods, daily, returning, hourly, bySource, byDevice, byCity, recentRaw, qrSummary, anyEvent, byLink, ownLinks] = await Promise.all([
      // Totals for this period and the one before it.
      prisma.$queryRaw`
        SELECT (created_at >= ${sqlTime(startCurrent)}) AS current,
               ${COUNT_COLUMNS}
        FROM "ScanEvent"
        WHERE user_id = ${userId}::uuid AND created_at >= ${sqlTime(startPrevious)}
        GROUP BY 1`,
      // One row per day that had anything.
      prisma.$queryRaw`
        SELECT to_char(${LOCAL_TIME}, 'YYYY-MM-DD') AS day,
               ${COUNT_COLUMNS}
        FROM "ScanEvent"
        WHERE user_id = ${userId}::uuid AND created_at >= ${sqlTime(startCurrent)}
        GROUP BY 1`,
      // Visitors seen on more than one day.
      prisma.$queryRaw`
        SELECT COUNT(*)::int AS visitors FROM (
          SELECT ${VISITOR} AS visitor
          FROM "ScanEvent"
          WHERE user_id = ${userId}::uuid AND event_type = 'SCAN'
            AND created_at >= ${sqlTime(startCurrent)} AND ${VISITOR} IS NOT NULL
          GROUP BY 1
          HAVING COUNT(DISTINCT to_char(${LOCAL_TIME}, 'YYYY-MM-DD')) > 1
        ) seen`,
      prisma.$queryRaw`
        SELECT EXTRACT(HOUR FROM ${LOCAL_TIME})::int AS hour, COUNT(*)::int AS scans
        FROM "ScanEvent"
        WHERE user_id = ${userId}::uuid AND event_type = 'SCAN' AND created_at >= ${sqlTime(startCurrent)}
        GROUP BY 1`,
      prisma.scanEvent.groupBy({ by: ['source'], where: visitsInRange, _count: { _all: true } }),
      prisma.scanEvent.groupBy({ by: ['device'], where: visitsInRange, _count: { _all: true } }),
      prisma.scanEvent.groupBy({ by: ['city'], where: visitsInRange, _count: { _all: true } }),
      prisma.scanEvent.findMany({
        where: { user_id: userId },
        orderBy: { created_at: 'desc' },
        take: 25,
        select: { id: true, event_type: true, device: true, city: true, source: true, created_at: true },
      }),
      prisma.qRCode.findMany({
        where: { user_id: userId },
        select: { type: true, scan_count: true },
      }),
      prisma.scanEvent.findFirst({ where: { user_id: userId }, select: { id: true } }),
      // Clicks per link in this period, so the link list adds up to the Link Clicks total.
      prisma.scanEvent.groupBy({
        by: ['link_id'],
        where: { user_id: userId, event_type: 'LINK_CLICK', created_at: { gte: startCurrent } },
        _count: { _all: true },
      }),
      prisma.profileLink.findMany({ where: { user_id: userId }, select: { id: true } }),
    ])

    const current = periods.find((p) => p.current) || EMPTY_PERIOD
    const previous = periods.find((p) => !p.current) || EMPTY_PERIOD

    const byDay = new Map(daily.map((row) => [row.day, row]))
    const series = days.map((date) => {
      const row = byDay.get(date)
      return { date, scans: row?.scans || 0, unique: row?.uniq || 0, clicks: row?.clicks || 0, saves: row?.saves || 0 }
    })

    const sourceCounts = new Map(SOURCES.map((key) => [key, 0]))
    for (const row of bySource) {
      const key = sourceKey(row.source)
      sourceCounts.set(key, sourceCounts.get(key) + row._count._all)
    }
    const sources = SOURCES.map((key) => ({ key, label: SOURCE_LABELS[key], visits: sourceCounts.get(key) }))

    const deviceCounts = new Map(DEVICES.map((name) => [name, 0]))
    for (const row of byDevice) {
      const name = DEVICES.includes(row.device) ? row.device : 'Desktop'
      deviceCounts.set(name, deviceCounts.get(name) + row._count._all)
    }
    const devices = DEVICES.map((name) => ({ name, value: deviceCounts.get(name) }))

    const cities = byCity
      .map((row) => ({ city: row.city || 'Unknown', scans: row._count._all }))
      .sort((a, b) => b.scans - a.scans)
      .slice(0, 6)

    const byHour = new Map(hourly.map((row) => [row.hour, row.scans]))
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, scans: byHour.get(hour) || 0 }))

    const totals = {
      scans: current.scans,
      unique: current.uniq,
      clicks: current.clicks,
      saves: current.saves,
      returning: returning[0]?.visitors || 0,
      scansChange: pctChange(current.scans, previous.scans),
      uniqueChange: pctChange(current.uniq, previous.uniq),
      clicksChange: pctChange(current.clicks, previous.clicks),
      savesChange: pctChange(current.saves, previous.saves),
    }

    const recentScans = recentRaw.map((ev) => {
      const minutesAgo = Math.max(0, Math.round((Date.now() - new Date(ev.created_at).getTime()) / 60000))
      const source = sourceKey(ev.source)
      return {
        id: ev.id,
        when: relativeTime(new Date(ev.created_at)),
        minutesAgo,
        city: ev.city || 'Unknown',
        device: ev.device || 'Desktop',
        action: ACTION_LABEL[ev.event_type] || 'Viewed profile',
        via: SOURCE_LABELS[source],
        source,
      }
    })

    // Clicks on a link that has since been deleted (or that named no link) are kept as one "other" figure.
    const ownLinkIds = new Set(ownLinks.map((l) => l.id))
    const linkClicks = { byLink: {}, other: 0 }
    for (const row of byLink) {
      if (row.link_id && ownLinkIds.has(row.link_id)) linkClicks.byLink[row.link_id] = row._count._all
      else linkClicks.other += row._count._all
    }

    res.json({
      success: true,
      data: {
        range,
        timezone: TIMEZONE,
        hasEvents: Boolean(anyEvent),
        // All-time scans of the printed online code (QRCode.scan_count).
        qrTotalScans: qrSummary.reduce((n, q) => n + (q.scan_count || 0), 0),
        series,
        totals,
        sources,
        devices,
        cities,
        hours,
        recentScans,
        linkClicks,
      },
    })
  } catch (err) {
    next(err)
  }
})

module.exports = router
