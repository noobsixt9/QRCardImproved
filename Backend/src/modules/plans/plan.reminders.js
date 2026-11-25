/*
 * Three reminders that come from the calendar: "your plan ends soon" (from REMINDER_DAYS, a
 * week, before its last day), the same again from the day before it (LAST_REMINDER_DAYS), and
 * "your plan has ended" (on the day it lapses, and for a few days after in case nothing ran
 * that day). There is no automatic renewal, so these are the only warning.
 *
 * Each is a notification in the app AND an email (notifications/notification.email.js sends it
 * when the owner's "Payments" email switch is on). When the plan can be bought again, both
 * open its checkout: /plans?plan=KEY&renew=1 on the app address.
 *
 * Made the way the other calendar notifications are (notifications/notification.generate.js,
 * which calls this): by the hourly job for everyone and by an owner's own list request for
 * that owner. Each has a dedupe key of plan + expiry date, so it is said once however often
 * this runs, and a renewed plan (a new expiry date) gets its own reminders.
 * Expiry itself needs nothing from here: plan.rules.js effectivePlan() already puts an account
 * back on the default plan the moment plan_expires_at passes.
 */
const prisma = require('../../config/db')
const { notify } = require('../notifications/notification.service')
const { nepalDateKey, nepalDayStart, addDays, DAY_MS } = require('../notifications/notification.time')
const { REMINDER_DAYS, LAST_REMINDER_DAYS, LAPSED_LOOKBACK_DAYS, ENDED_BANNER_DAYS, isPurchasable } = require('./plan.purchase.rules')
const { planExpiringSoon, planEnded } = require('./plan.purchase.notices')

const MAX_ACCOUNTS = 5000

/** Whole Nepal calendar days from the day of `now` to the day of `expiresAt` (0 = it ends today). */
function daysUntil(expiresAt, now = new Date()) {
  return Math.round((nepalDayStart(nepalDateKey(expiresAt)).getTime() - nepalDayStart(nepalDateKey(now)).getTime()) / DAY_MS)
}

/**
 * What one account is due: the payload for notify(), or null.
 * `user` needs plan_expires_at and its `plan` row.
 */
function reminderFor(user, now = new Date()) {
  const plan = user?.plan
  if (!plan || !user.plan_expires_at || plan.is_active === false || plan.kind !== 'ACCOUNT') return null
  const expiresAt = new Date(user.plan_expires_at)
  const canRenew = isPurchasable(plan)
  if (expiresAt.getTime() <= new Date(now).getTime()) {
    return -daysUntil(expiresAt, now) <= LAPSED_LOOKBACK_DAYS ? planEnded({ plan, expiresAt, canRenew }) : null
  }
  const daysLeft = daysUntil(expiresAt, now)
  if (daysLeft > REMINDER_DAYS) return null
  // From the day before the last day it is the second reminder, with its own key.
  return planExpiringSoon({ plan, expiresAt, daysLeft, canRenew, last: daysLeft <= LAST_REMINDER_DAYS })
}

/**
 * What the Plans & Billing page says about the end of the account's plan, or null:
 *   { state: 'ending', ... }  it ends within the reminder window (REMINDER_DAYS)
 *   { state: 'ended', ... }   it ended within the last ENDED_BANNER_DAYS days
 * with { plan_id, plan_key, plan_name, date, days_left, can_renew }. Pure; `user` needs
 * plan_expires_at and its `plan` row.
 */
function renewalState(user, now = new Date()) {
  const plan = user?.plan
  if (!plan || !user.plan_expires_at || plan.is_active === false || plan.kind !== 'ACCOUNT' || plan.is_default === true) return null
  const expiresAt = new Date(user.plan_expires_at)
  const days = daysUntil(expiresAt, now)
  const ended = expiresAt.getTime() <= new Date(now).getTime()
  if (ended ? -days > ENDED_BANNER_DAYS : days > REMINDER_DAYS) return null
  return {
    state: ended ? 'ended' : 'ending',
    plan_id: plan.id,
    plan_key: plan.key,
    plan_name: plan.name,
    date: expiresAt.toISOString(),
    days_left: ended ? 0 : Math.max(0, days),
    can_renew: isPurchasable(plan),
  }
}

/** Makes the reminders that are due, for everyone or for one owner. Resolves how many were made. */
async function generatePlanReminders({ userId, now = new Date() } = {}) {
  const today = nepalDateKey(now)
  const users = await prisma.user.findMany({
    where: {
      ...(userId ? { id: userId } : {}),
      is_active: true,
      plan_id: { not: null },
      plan_expires_at: { gte: nepalDayStart(addDays(today, -LAPSED_LOOKBACK_DAYS)), lt: nepalDayStart(addDays(today, REMINDER_DAYS + 1)) },
    },
    select: { id: true, plan_expires_at: true, plan: true },
    take: MAX_ACCOUNTS,
  })
  const due = users.map((user) => ({ user, payload: reminderFor(user, now) })).filter((item) => item.payload)
  if (!due.length) return 0

  // Already said (or said and deleted): not asked for again.
  const known = await prisma.notification.findMany({
    where: { user_id: { in: due.map((item) => item.user.id) }, dedupe_key: { in: [...new Set(due.map((item) => item.payload.dedupeKey))] } },
    select: { user_id: true, dedupe_key: true },
  })
  const seen = new Set(known.map((row) => `${row.user_id}|${row.dedupe_key}`))
  let made = 0
  for (const { user, payload } of due) {
    if (seen.has(`${user.id}|${payload.dedupeKey}`)) continue
    if (await notify(user.id, payload)) made += 1
  }
  return made
}

module.exports = { daysUntil, reminderFor, renewalState, generatePlanReminders }
