/*
 * Rate limits for the public routes of appointment requests and private feedback.
 * Each write route has two: one per visitor address, and one per profile, so a single
 * business cannot be flooded from many addresses either.
 */
const rateLimit = require('express-rate-limit')

const TEN_MINUTES = 10 * 60 * 1000
const ONE_HOUR = 60 * 60 * 1000

const limiter = (options, message) =>
  rateLimit({ standardHeaders: true, legacyHeaders: false, message: { success: false, message }, ...options })

const perProfile = (kind, max) =>
  limiter(
    {
      windowMs: ONE_HOUR,
      max,
      keyGenerator: (req) => `${kind}:${String(req.params.username || '').toLowerCase()}`,
    },
    'This profile is getting a lot of requests right now. Please try again later',
  )

// A person sends one or two requests; a script sends hundreds.
const appointmentIpLimiter = limiter({ windowMs: TEN_MINUTES, max: 6 }, 'Too many requests, please try again in a few minutes')
const appointmentProfileLimiter = perProfile('appointment', 30)
// Accepting, declining or cancelling with the visitor's token.
const appointmentAnswerLimiter = limiter({ windowMs: TEN_MINUTES, max: 20 }, 'Too many requests, please try again in a few minutes')

const feedbackIpLimiter = limiter({ windowMs: TEN_MINUTES, max: 5 }, 'Too many submissions, please try again in a few minutes')
const feedbackProfileLimiter = perProfile('feedback', 40)

module.exports = {
  appointmentIpLimiter,
  appointmentProfileLimiter,
  appointmentAnswerLimiter,
  feedbackIpLimiter,
  feedbackProfileLimiter,
}
