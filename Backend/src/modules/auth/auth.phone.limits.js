/*
 * Rate limits of the mobile-number routes, on top of the per-number counts kept in the
 * database (auth.phone.codes.js). These count per network address, in memory.
 *
 * Why two layers: the database count protects one NUMBER from being flooded whoever asks;
 * these protect the SMS bill from one CALLER walking through many numbers ("SMS pumping").
 */
const rateLimit = require('express-rate-limit')

const options = (extra) => ({ standardHeaders: true, legacyHeaders: false, ...extra })

// Every request for an SMS counts: 5 in ten minutes from one address ...
const smsRequestLimiter = rateLimit(options({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: { success: false, code: 'SMS_RATE_LIMIT', message: 'Too many codes requested. Please wait 10 minutes and try again.' },
}))

// ... and 20 in a day, however slowly they are asked for.
const smsDailyLimiter = rateLimit(options({
  windowMs: 24 * 60 * 60 * 1000,
  max: 20,
  message: { success: false, code: 'SMS_RATE_LIMIT', message: 'Too many codes requested today. Please try again tomorrow.' },
}))

// WRONG codes per number, wherever they come from (a guesser spread over many addresses).
// Runs after validation, so req.body.phone is a normalised number.
const phoneGuessLimiter = rateLimit(options({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `phone-code:${typeof req.body?.phone === 'string' ? req.body.phone : req.ip}`,
  message: { success: false, code: 'CODE_RATE_LIMIT', message: 'Too many wrong codes for this number. Please wait 15 minutes and request a new code.' },
}))

module.exports = { smsRequestLimiter, smsDailyLimiter, phoneGuessLimiter }
