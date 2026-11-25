/*
 * The 6-digit codes sent by SMS, and the limits that keep them from being abused.
 *
 * Every code asked for is one row of the OTP table with `phone` set (the email codes use the
 * same table with `email` set; the two never read each other's rows). The rows are kept for
 * a day, used or not, because they are also the count of how many messages a number has
 * been sent: that count lives in the database, so restarting the server does not reset it.
 *
 *   code column   "<wrong attempts>:<keyed hash>"  a code that can still be entered
 *                 "used"                           entered correctly (single use)
 *                 "void"                           replaced by a newer code, or never sent
 *
 * Rules:
 *   - only a keyed hash is stored (config/secrets.js, its own purpose label), bound to the
 *     number, the purpose and, for a signed-in change, the account: a code for one thing is
 *     useless for another, and a table reader cannot recover a working code;
 *   - 5 minutes, one use, at most 5 wrong attempts, then the code is dead;
 *   - one message per number every 60 seconds, 5 an hour, 10 a day, whoever asks and for
 *     whatever purpose (SMS costs money, and a stranger's phone must not be flooded);
 *   - a request for a number with no account gets a DECOY row: it counts, cools down and
 *     fails exactly like a real one, so answers never tell the two apart;
 *   - the code itself is returned to the caller of issueCode only, to be handed to the SMS
 *     transport. It is never logged here and never sent back over HTTP.
 */
const crypto = require('crypto')
const prisma = require('../../config/db')
const { deriveKey } = require('../../config/secrets')

const PURPOSES = ['PHONE_SIGNUP', 'PHONE_LOGIN', 'PHONE_RESET', 'PHONE_LINK']

const LIMITS = Object.freeze({
  CODE_TTL_MS: 5 * 60 * 1000,
  MAX_WRONG_ATTEMPTS: 5,
  RESEND_COOLDOWN_MS: 60 * 1000,
  PER_HOUR: 5,
  PER_DAY: 10,
})
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

const USED = 'used'
const VOID = 'void'

function fail(status, code, message, extra = {}) {
  const err = new Error(message)
  err.status = status
  err.code = code
  Object.assign(err, extra)
  return err
}

const generateCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0')

/** The keyed hash stored for a code. `bind` ties it to one account for a signed-in change. */
function hashCode({ phone, purpose, code, bind = '' }) {
  return crypto
    .createHmac('sha256', deriveKey('phone-code'))
    .update(`${purpose}|${phone}|${bind || ''}|${String(code).trim()}`)
    .digest('hex')
}

function sameHash(a, b) {
  const left = Buffer.from(String(a || ''), 'hex')
  const right = Buffer.from(String(b || ''), 'hex')
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right)
}

/** { attempts, hash } of a live row, or null for a used or void one. */
function readStored(value) {
  const match = /^(\d{1,2}):([0-9a-f]{64})$/.exec(String(value || ''))
  return match ? { attempts: Number(match[1]), hash: match[2] } : null
}

/**
 * Pure: may another message go to this number? `sentAt` are the times of the rows of the
 * last day. → { ok: true } or { ok: false, reason: 'cooldown' | 'hour' | 'day', retryAfter } (seconds).
 */
function sendDecision(sentAt, now = Date.now()) {
  const times = (sentAt || []).map((t) => new Date(t).getTime()).filter((t) => Number.isFinite(t) && t <= now && now - t < DAY_MS).sort((a, b) => a - b)
  const seconds = (ms) => Math.max(1, Math.ceil(ms / 1000))
  const latest = times[times.length - 1]
  if (latest !== undefined && now - latest < LIMITS.RESEND_COOLDOWN_MS) {
    return { ok: false, reason: 'cooldown', retryAfter: seconds(LIMITS.RESEND_COOLDOWN_MS - (now - latest)) }
  }
  if (times.length >= LIMITS.PER_DAY) {
    return { ok: false, reason: 'day', retryAfter: seconds(times[times.length - LIMITS.PER_DAY] + DAY_MS - now) }
  }
  const lastHour = times.filter((t) => now - t < HOUR_MS)
  if (lastHour.length >= LIMITS.PER_HOUR) {
    return { ok: false, reason: 'hour', retryAfter: seconds(lastHour[lastHour.length - LIMITS.PER_HOUR] + HOUR_MS - now) }
  }
  return { ok: true }
}

const LIMIT_MESSAGES = {
  cooldown: 'A code was sent a moment ago. Please wait before asking for another.',
  hour: 'Too many codes were sent to this number. Please try again in an hour.',
  day: 'Too many codes were sent to this number today. Please try again tomorrow.',
}

/** One request at a time for each number, so two cannot both slip under a limit. */
async function lockPhone(tx, phone) {
  // The lock is held until the transaction ends. ::text because the function itself returns nothing.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:phone:${phone}`}))::text AS locked`
}

/**
 * Records a new code for `phone` and returns it for sending.
 * `decoy: true` records a row that can never be entered and returns no code (nothing is sent).
 * Throws 429 (code SMS_LIMIT, retry_after in seconds) when the number has been sent enough.
 * → { id, code | null, expires_at, resend_after }
 */
async function issueCode({ phone, purpose, bind = '', decoy = false }, { now = new Date() } = {}) {
  if (!PURPOSES.includes(purpose)) throw new Error(`unknown phone code purpose "${purpose}"`)
  const code = decoy ? null : generateCode()
  // A decoy holds the hash of a value nobody was told: it looks like any other row.
  const hash = hashCode({ phone, purpose, bind, code: decoy ? crypto.randomBytes(16).toString('hex') : code })
  const expires_at = new Date(now.getTime() + LIMITS.CODE_TTL_MS)

  const row = await prisma.$transaction(async (tx) => {
    await lockPhone(tx, phone)
    // Housekeeping: this number's rows from before the last day, and any number's from before the last two.
    await tx.oTP.deleteMany({
      where: {
        OR: [
          { phone, created_at: { lt: new Date(now.getTime() - DAY_MS) } },
          { phone: { not: null }, created_at: { lt: new Date(now.getTime() - 2 * DAY_MS) } },
        ],
      },
    })
    const recent = await tx.oTP.findMany({ where: { phone }, select: { created_at: true } })
    const decision = sendDecision(recent.map((r) => r.created_at), now.getTime())
    if (!decision.ok) {
      throw fail(429, 'SMS_LIMIT', LIMIT_MESSAGES[decision.reason], { retry_after: decision.retryAfter, limit: decision.reason })
    }
    // A newer code replaces the older one for the same purpose; the old row stays as a count.
    await tx.oTP.updateMany({ where: { phone, purpose, code: { notIn: [USED, VOID] } }, data: { code: VOID } })
    return tx.oTP.create({ data: { phone, purpose, code: `0:${hash}`, expires_at, created_at: now } })
  })

  return { id: row.id, code, expires_at, resend_after: Math.ceil(LIMITS.RESEND_COOLDOWN_MS / 1000) }
}

/** Takes back a code whose message never left: the row is removed, so it does not count. */
async function discardCode(id) {
  if (!id) return
  await prisma.oTP.deleteMany({ where: { id } }).catch(() => {})
}

const INVALID = 'Invalid or expired code'

/**
 * Checks a typed code and uses it up. Throws 400 on anything else, with the same words for
 * a wrong code, an expired one, one already used and a number that was never sent one.
 * After the last allowed wrong attempt the message says a new code is needed.
 */
async function consumeCode({ phone, purpose, code, bind = '' }, { now = new Date() } = {}) {
  const outcome = await prisma.$transaction(async (tx) => {
    await lockPhone(tx, phone)
    const row = await tx.oTP.findFirst({
      where: { phone, purpose, code: { notIn: [USED, VOID] } },
      orderBy: { created_at: 'desc' },
    })
    const stored = readStored(row?.code)
    if (!row || !stored || row.expires_at <= now) return { ok: false }
    if (stored.attempts >= LIMITS.MAX_WRONG_ATTEMPTS) return { ok: false, locked: true }
    if (!sameHash(stored.hash, hashCode({ phone, purpose, bind, code }))) {
      const attempts = stored.attempts + 1
      await tx.oTP.update({ where: { id: row.id }, data: { code: `${attempts}:${stored.hash}` } })
      return { ok: false, locked: attempts >= LIMITS.MAX_WRONG_ATTEMPTS }
    }
    await tx.oTP.update({ where: { id: row.id }, data: { code: USED } })
    return { ok: true }
  })
  // Thrown outside the transaction, so a counted wrong attempt is never rolled back.
  if (outcome.ok) return { verified: true }
  if (outcome.locked) throw fail(400, 'CODE_LOCKED', 'Too many wrong codes. Please request a new code.')
  throw fail(400, 'CODE_INVALID', INVALID)
}

module.exports = { PURPOSES, LIMITS, LIMIT_MESSAGES, generateCode, hashCode, readStored, sendDecision, issueCode, discardCode, consumeCode, lockPhone }
