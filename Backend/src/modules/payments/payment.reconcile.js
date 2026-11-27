/* Recheck open online payments when a buyer never returns from the provider. */
const prisma = require('../../config/db')
const { adminRecheckAttempt } = require('./payment.service')

const HOUR_MS = 60 * 60 * 1000
const MIN_AGE_MS = 2 * 60 * 1000
const BATCH_SIZE = 25
let timers = null
let running = false
let cursor = null

async function runOnce({ db = prisma, recheck = adminRecheckAttempt, now = new Date() } = {}) {
  if (running) return { skipped: true }
  running = true
  try {
    const attempts = await db.payment.findMany({
      where: {
        status: 'INITIATED',
        created_at: { lte: new Date(now.getTime() - MIN_AGE_MS) },
        ...(cursor ? { OR: [
          { created_at: { gt: cursor.created_at } },
          { created_at: cursor.created_at, id: { gt: cursor.id } },
        ] } : {}),
      },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      take: BATCH_SIZE,
      select: { id: true, reference: true, created_at: true },
    })
    let checked = 0
    let failed = 0
    for (const attempt of attempts) {
      try {
        await recheck(attempt.reference)
        checked++
      } catch (err) {
        failed++
        console.error(`[payments] Recheck failed for ${attempt.reference}: ${err.message}`)
      }
    }
    cursor = attempts.length === BATCH_SIZE
      ? { id: attempts.at(-1).id, created_at: attempts.at(-1).created_at }
      : null
    return { checked, failed }
  } catch (err) {
    cursor = null
    console.error('[payments] Reconciliation scan failed:', err.message)
    return { failed: true }
  } finally {
    running = false
  }
}

function startPaymentReconciliation() {
  if (timers || process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT || process.env.DISABLE_PAYMENT_RECONCILIATION === '1') return false
  const first = setTimeout(() => { void runOnce() }, MIN_AGE_MS)
  const hourly = setInterval(() => { void runOnce() }, HOUR_MS)
  first.unref()
  hourly.unref()
  timers = { first, hourly }
  return true
}

function stopPaymentReconciliation() {
  if (timers) {
    clearTimeout(timers.first)
    clearInterval(timers.hourly)
  }
  timers = null
}

module.exports = { runOnce, startPaymentReconciliation, stopPaymentReconciliation }
