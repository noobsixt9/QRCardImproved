/*
 * Rate limits for the public inquiry form: one per visitor address and one per profile, the
 * same way the other public forms are limited (appointments/requests.limiters.js).
 */
const rateLimit = require('express-rate-limit')

const TEN_MINUTES = 10 * 60 * 1000
const ONE_HOUR = 60 * 60 * 1000

const limiter = (options, message) =>
  rateLimit({ standardHeaders: true, legacyHeaders: false, message: { success: false, message, code: 'rate_limited' }, ...options })

// A person sends one or two inquiries; a script sends hundreds.
const inquiryIpLimiter = limiter({ windowMs: TEN_MINUTES, max: 5 }, 'Too many submissions, please try again in a few minutes')

const inquiryProfileLimiter = limiter(
  {
    windowMs: ONE_HOUR,
    max: 40,
    keyGenerator: (req) => `inquiry:${String(req.params.username || '').toLowerCase()}`,
  },
  'This profile is getting a lot of inquiries right now. Please try again later',
)

module.exports = { inquiryIpLimiter, inquiryProfileLimiter }
