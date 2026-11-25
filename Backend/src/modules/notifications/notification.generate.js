/*
 * The two notifications that come from the calendar rather than from an action:
 * follow-up reminders and the daily visit summary.
 *
 * They are made in two places that are safe together: the hourly job (notification.job.js,
 * for everyone) and the owner's own list request (for that owner, so it works even when
 * the job has not run). Dedupe keys mean a second attempt, here or on another server,
 * adds nothing. Days are Nepal days (notification.time.js).
 */
const prisma = require('../../config/db')
const { notify } = require('./notification.service')
const { followUpDue, dailySummary, dedupeKeys } = require('./notification.content')
const { nepalDateKey, nepalDayStart, addDays, nepalYesterday } = require('./notification.time')
const { deliverFollowUpDigest } = require('./notification.email')

// A follow-up that came due longer ago than this is not announced any more.
const FOLLOW_UP_LOOKBACK_DAYS = 14
// At most this many due contacts are looked at in one run.
const MAX_DUE_CONTACTS = 5000
// An owner's list request generates for them at most this often.
const LAZY_INTERVAL_MS = 60 * 1000

/** The keys among `keys` that these users already have a notification (or a deleted one) for. */
async function existingKeys(userIds, keys) {
  if (!userIds.length || !keys.length) return new Set()
  const rows = await prisma.notification.findMany({
    where: { user_id: { in: userIds }, dedupe_key: { in: keys } },
    select: { user_id: true, dedupe_key: true },
  })
  return new Set(rows.map((row) => `${row.user_id}|${row.dedupe_key}`))
}

/**
 * One notification per contact per due day, for follow-ups whose day has come (today in
 * Nepal or within the lookback) and that are not done. Newly made ones are emailed as a
 * single digest per owner. Resolves how many were made.
 */
async function generateFollowUps({ userId, now = new Date() } = {}) {
  const today = nepalDateKey(now)
  const contacts = await prisma.contact.findMany({
    where: {
      ...(userId ? { user_id: userId } : {}),
      follow_up_done: false,
      follow_up_at: { gte: nepalDayStart(addDays(today, -FOLLOW_UP_LOOKBACK_DAYS)), lt: nepalDayStart(addDays(today, 1)) },
    },
    select: { id: true, user_id: true, name: true, met_at: true, follow_up_at: true },
    orderBy: { follow_up_at: 'asc' },
    take: MAX_DUE_CONTACTS,
  })
  if (!contacts.length) return 0

  const due = contacts.map((contact) => {
    const dueDay = nepalDateKey(contact.follow_up_at)
    return { contact, dueDay, key: dedupeKeys.followUp(contact.id, dueDay) }
  })
  const known = await existingKeys([...new Set(due.map((item) => item.contact.user_id))], due.map((item) => item.key))

  const madeByUser = new Map()
  let made = 0
  for (const { contact, dueDay, key } of due) {
    if (known.has(`${contact.user_id}|${key}`)) continue
    const notification = await notify(contact.user_id, followUpDue(contact, dueDay))
    if (!notification) continue
    made += 1
    if (!madeByUser.has(contact.user_id)) madeByUser.set(contact.user_id, [])
    madeByUser.get(contact.user_id).push({ notification, contact, dueDay })
  }
  // Not waited for: the email must never hold up the job or a list request.
  for (const [owner, entries] of madeByUser) deliverFollowUpDigest(owner, entries).catch(() => {})
  return made
}

/**
 * "Your Card Had 14 Visits Yesterday": one per owner per day, only when yesterday (in
 * Nepal) had visits. A visit is one ScanEvent row of type SCAN. Resolves how many were made.
 */
async function generateSummaries({ userId, now = new Date() } = {}) {
  const { key: day, start, end } = nepalYesterday(now)
  const counts = await prisma.scanEvent.groupBy({
    by: ['user_id'],
    where: { ...(userId ? { user_id: userId } : {}), event_type: 'SCAN', created_at: { gte: start, lt: end } },
    _count: { _all: true },
  })
  if (!counts.length) return 0

  const key = dedupeKeys.summary(day)
  const known = await existingKeys(counts.map((row) => row.user_id), [key])
  let made = 0
  for (const row of counts) {
    if (known.has(`${row.user_id}|${key}`) || row._count._all < 1) continue
    if (await notify(row.user_id, dailySummary(row._count._all, day))) made += 1
  }
  return made
}

/** Both kinds, for everyone or for one owner. Throws if the database cannot be read. */
async function generateDue(options = {}) {
  const followUps = await generateFollowUps(options)
  const summaries = await generateSummaries(options)
  // "Your plan ends soon / has ended" (plans/plan.reminders.js): once per plan and expiry date.
  const planReminders = await require('../plans/plan.reminders').generatePlanReminders(options)
  // The same two reminders for a TEAM's plan, to the team's owner (plans/plan.team.service.js).
  const teamPlanReminders = await require('../plans/plan.team.service').generateTeamPlanReminders(options)
  return { followUps, summaries, planReminders, teamPlanReminders }
}

const lastRun = new Map()

/**
 * Generates for one owner as part of their list request. Never throws, and does nothing
 * when it ran for them within the last minute.
 */
async function generateForUser(userId, now = new Date()) {
  try {
    const last = lastRun.get(userId) || 0
    if (now.getTime() - last < LAZY_INTERVAL_MS) return null
    if (lastRun.size > 10000) lastRun.clear()
    lastRun.set(userId, now.getTime())
    return await generateDue({ userId, now })
  } catch (err) {
    console.error('[notifications] could not generate reminders for a user:', err.message)
    return null
  }
}

module.exports = { generateFollowUps, generateSummaries, generateDue, generateForUser, FOLLOW_UP_LOOKBACK_DAYS }
