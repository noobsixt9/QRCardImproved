/*
 * Rate limits for the public queue routes.
 *
 * Joining is a write: a few per visitor address, and a ceiling per profile so one business
 * cannot be flooded from many addresses. Reading the status is polled every 10 to 15 seconds
 * by every phone in a waiting room, and a waiting room is often one Wi-Fi address, so the
 * read limits are generous: bounded per address and per thing being watched.
 */
const rateLimit = require('express-rate-limit')

const ONE_MINUTE = 60 * 1000
const TEN_MINUTES = 10 * ONE_MINUTE
const ONE_HOUR = 60 * ONE_MINUTE

const limiter = (options, message) =>
  rateLimit({ standardHeaders: true, legacyHeaders: false, message: { success: false, message }, ...options })

const SLOW_DOWN = 'Too many requests, please try again in a moment'

// A person takes one number, perhaps a second for a relative.
const joinIpLimiter = limiter({ windowMs: TEN_MINUTES, max: 8 }, 'Too many tickets from this device. Please try again in a few minutes')
// A busy counter may see a few hundred people an hour; a flood is far more.
const joinProfileLimiter = limiter(
  { windowMs: ONE_HOUR, max: 400, keyGenerator: (req) => `queue-join:${String(req.params.username || '').toLowerCase()}` },
  'This queue is getting a lot of requests right now. Please try again in a few minutes',
)
const leaveLimiter = limiter({ windowMs: TEN_MINUTES, max: 20 }, SLOW_DOWN)

// Per address overall: a full waiting room on one Wi-Fi, every phone polling.
const statusIpLimiter = limiter({ windowMs: ONE_MINUTE, max: 600 }, SLOW_DOWN)
// One ticket is one watcher polling 4 to 6 times a minute (perhaps on two devices).
const ticketLimiter = limiter(
  { windowMs: ONE_MINUTE, max: 30, keyGenerator: (req) => `queue-ticket:${req.ip}:${String(req.params.token || '').toLowerCase()}` },
  SLOW_DOWN,
)

module.exports = { joinIpLimiter, joinProfileLimiter, leaveLimiter, statusIpLimiter, ticketLimiter }
