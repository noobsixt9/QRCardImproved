/*
 * The hourly job that makes follow-up reminders and daily visit summaries for everyone.
 * It runs inside this process (the project has no scheduler): once shortly after the
 * server starts and then every hour. A run that is still going is never joined by a
 * second one, and several servers can run it at once because every notification it makes
 * has a dedupe key. It is not started under tests.
 */
const { generateDue } = require('./notification.generate')

const HOUR_MS = 60 * 60 * 1000
const FIRST_RUN_DELAY_MS = 15 * 1000

let running = false
let timers = null

/** One pass. Resolves what was made, or { skipped: true } while another pass is going. Never throws. */
async function runOnce(now = new Date()) {
  if (running) return { skipped: true }
  running = true
  try {
    const result = await generateDue({ now })
    if (result.followUps || result.summaries) {
      console.log(`[notifications] job made ${result.followUps} follow-up reminder(s) and ${result.summaries} daily summary(ies)`)
    }
    return result
  } catch (err) {
    console.error('[notifications] job failed:', err.message)
    return { failed: true }
  } finally {
    running = false
  }
}

const underTest = () => process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT)

/** Starts the schedule once. Does nothing under tests or with DISABLE_NOTIFICATION_JOB=1. */
function startNotificationJob() {
  if (timers || underTest() || process.env.DISABLE_NOTIFICATION_JOB === '1') return false
  const first = setTimeout(runOnce, FIRST_RUN_DELAY_MS)
  const hourly = setInterval(runOnce, HOUR_MS)
  // The schedule alone never keeps the process alive.
  first.unref()
  hourly.unref()
  timers = { first, hourly }
  return true
}

function stopNotificationJob() {
  if (!timers) return
  clearTimeout(timers.first)
  clearInterval(timers.hourly)
  timers = null
}

module.exports = { startNotificationJob, stopNotificationJob, runOnce }
