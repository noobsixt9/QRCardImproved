/*
 * Wrong answers per ACCOUNT, kept in the database, with a wait that grows.
 *
 * The network-address limiters (middleware/rateLimiter.js) stop one caller; these stop a guesser
 * spread over many addresses, and they survive a restart. Two separate counts per account:
 *
 *   LOGIN    the code step of a two-step sign-in (only reachable after the password, Google
 *            or SMS step was passed)
 *   STEPUP   a signed-in action that asks for the password (and the code): turning two-step
 *            sign-in on or off, changing the email address or the username, downloading the
 *            account's data
 *
 * They are separate so that someone holding a stolen session cannot, by typing wrong
 * passwords, stop the owner from signing in.
 *
 * begin() counts the attempt BEFORE the answer is checked and succeed() clears the count, so
 * a burst of parallel guesses cannot all be checked before the first one is counted. After
 * five in a row: 30 s, then 1, 2, 4, 8 and 15 minutes (twostep.codes.js lockoutSeconds). The
 * count is forgotten 30 minutes after the last wrong answer.
 *
 * One row per account and scope in IdentityChange (kind LOCK_LOGIN / LOCK_STEPUP):
 * new_value = {"n": failures, "until": ms}, expires_at = when the row stops meaning anything.
 */
const prisma = require('../../config/db')
const { lockoutSeconds } = require('./twostep.codes')

const KIND = { LOGIN: 'LOCK_LOGIN', STEPUP: 'LOCK_STEPUP' }
const FORGET_AFTER_MS = 30 * 60 * 1000

function tooMany(retryAfter) {
  const err = new Error('Too many wrong attempts. Please wait and try again.')
  err.status = 429
  err.code = 'TOO_MANY_ATTEMPTS'
  err.retry_after = retryAfter
  return err
}

const read = (row, now) => {
  if (!row || new Date(row.expires_at).getTime() <= now) return { n: 0, until: 0 }
  try {
    const parsed = JSON.parse(row.new_value)
    return { n: Number.isInteger(parsed.n) ? parsed.n : 0, until: Number(parsed.until) || 0 }
  } catch {
    return { n: 0, until: 0 }
  }
}

/** Counts one attempt, or throws 429 (with `retry_after` seconds) while the account must wait. */
async function begin(userId, scope, { now = Date.now() } = {}) {
  const kind = KIND[scope]
  if (!kind) throw new Error('attempts: unknown scope')
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:attempts:${kind}:${userId}`}))::text AS locked`
    const rows = await tx.identityChange.findMany({ where: { user_id: userId, kind }, orderBy: { created_at: 'desc' } })
    const state = read(rows[0], now)
    if (state.until > now) throw tooMany(Math.max(1, Math.ceil((state.until - now) / 1000)))
    const n = state.n + 1
    const until = now + lockoutSeconds(n) * 1000
    const data = { new_value: JSON.stringify({ n, until }), expires_at: new Date(Math.max(until, now + FORGET_AFTER_MS)) }
    // updateMany: a request of the same account that just succeeded may have removed the row
    // a moment ago (succeed() below); then this attempt simply starts a new count.
    const kept = rows[0] ? (await tx.identityChange.updateMany({ where: { id: rows[0].id }, data })).count : 0
    if (rows.length > 1) await tx.identityChange.deleteMany({ where: { id: { in: rows.slice(1).map((row) => row.id) } } })
    if (!kept) await tx.identityChange.create({ data: { user_id: userId, kind, token_hash: 'none', ...data } })
    return { attempts: n }
  })
}

/** The answer was right: the count starts again from nothing. */
const succeed = (userId, scope) => prisma.identityChange.deleteMany({ where: { user_id: userId, kind: KIND[scope] } })

/** Seconds this account must still wait (0: none). For tests and for the admin sheet. */
async function waitSeconds(userId, scope, { now = Date.now() } = {}) {
  const row = await prisma.identityChange.findFirst({ where: { user_id: userId, kind: KIND[scope] }, orderBy: { created_at: 'desc' } })
  const state = read(row, now)
  return state.until > now ? Math.ceil((state.until - now) / 1000) : 0
}

module.exports = { KIND, begin, succeed, waitSeconds }
