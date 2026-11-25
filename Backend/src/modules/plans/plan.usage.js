/*
 * Counting uses of the metered features (plan.config.js: kind 'counter'), one row per
 * account, feature and Nepal calendar month.
 *
 * Every change is a single SQL statement, so two requests at the same moment can neither
 * lose a count nor both take the last use of an allowance.
 */
const crypto = require('node:crypto')
const prisma = require('../../config/db')
const { COUNTER_KEYS } = require('./plan.config')
const { periodFor } = require('./plan.rules')

function assertFeature(feature) {
  if (!COUNTER_KEYS.includes(feature)) throw new Error(`Unknown counted feature: ${feature}`)
}

/**
 * Counts one use. With `limit` (a whole number), the use is only taken while the count is
 * below it. Returns the new count, or null when the allowance is used up (nothing changed).
 */
async function consume(userId, feature, { limit = null, now = new Date() } = {}) {
  assertFeature(feature)
  const period = periodFor(now)
  if (limit !== null && limit <= 0) return null
  // A limit that never binds keeps this one statement for both cases.
  const ceiling = limit === null ? 2147483647 : limit
  const rows = await prisma.$queryRaw`
    INSERT INTO "UsageCounter" ("id", "user_id", "feature", "period", "count", "updated_at")
    VALUES (${crypto.randomUUID()}::uuid, ${userId}::uuid, ${feature}, ${period}, 1, NOW())
    ON CONFLICT ("user_id", "feature", "period")
    DO UPDATE SET "count" = "UsageCounter"."count" + 1, "updated_at" = NOW()
    WHERE "UsageCounter"."count" < ${ceiling}
    RETURNING "count"`
  return rows.length ? Number(rows[0].count) : null
}

/** Gives back one use taken by consume() when the work it was taken for produced nothing. */
async function release(userId, feature, { now = new Date() } = {}) {
  assertFeature(feature)
  await prisma.$executeRaw`
    UPDATE "UsageCounter" SET "count" = "count" - 1, "updated_at" = NOW()
    WHERE "user_id" = ${userId}::uuid AND "feature" = ${feature} AND "period" = ${periodFor(now)} AND "count" > 0`
}

/** { ai_bio: n, ai_followup: n, card_scan: n } for one account in one period (default: this month). */
async function usageFor(userId, period = periodFor()) {
  const rows = await prisma.usageCounter.findMany({ where: { user_id: userId, period }, select: { feature: true, count: true } })
  const used = Object.fromEntries(COUNTER_KEYS.map((key) => [key, 0]))
  for (const row of rows) if (row.feature in used) used[row.feature] = row.count
  return used
}

module.exports = { consume, release, usageFor }
