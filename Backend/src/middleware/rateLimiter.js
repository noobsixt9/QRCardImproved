const rateLimit = require('express-rate-limit')
const { emailIdentityKey } = require('../utils/identity')

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests, please try again later',
  },
})

const aiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Rate limit exceeded',
  },
})

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again later',
  },
})

// Signing in, and the code and password-reset steps around it. Only FAILED attempts count,
// so someone who signs in normally is never slowed down, while guessing a password or a
// 6-digit code from one address stops after a handful of tries.
const signInLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: {
    success: false,
    message: 'Too many attempts. Please wait 15 minutes and try again.',
  },
})

// Guessing an emailed 6-digit code. signInLimiter above counts per network address, which a
// guesser spread over many addresses gets around; this one counts WRONG codes per email
// address, wherever they come from. It runs after validation, so req.body.email is an address.
const codeGuessLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  // A reset code sent by SMS is counted per mobile number in the same way.
  // Per MAILBOX, not per spelling: every Gmail spelling of one inbox (dots, "+tag") reaches the
  // same code, so they must share one count (utils/identity.js emailIdentityKey).
  keyGenerator: (req) => {
    const typed = String(req.body?.email || req.body?.phone || '').trim().toLowerCase()
    return `code:${(req.body?.email && emailIdentityKey(req.body.email)) || typed || req.ip}`
  },
  message: {
    success: false,
    message: 'Too many wrong codes for this email address. Please wait 15 minutes and request a new code.',
  },
})

// Asking for a code to be emailed (sign-up, password reset, resend): every request counts,
// since each one sends an email.
const codeRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many codes requested. Please wait 15 minutes and try again.',
  },
})

// Confirmation links for an email sign-up, counted per MAILBOX wherever the requests come
// from (codeRequestLimiter above counts per network address): nobody's inbox can be filled
// through the sign-up form. Only requests that were answered "sent" count, so a refused form
// (a taken username, a failed reCAPTCHA) uses nothing up. Runs after validation, so
// req.body.email is an address. Two counters, so that asking again and again for a new link
// (which needs no reCAPTCHA) can never stop the address from being registered afresh.
const signupLinkLimit = (name) => rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  skipFailedRequests: true,
  keyGenerator: (req) => `${name}:${(req.body?.email && emailIdentityKey(req.body.email)) || req.ip}`,
  message: {
    success: false,
    code: 'TOO_MANY_LINKS',
    message: 'Too many confirmation links requested for this email address. Please wait an hour and try again.',
  },
})
const signupLinkLimiter = signupLinkLimit('signup-link')
const signupResendLimiter = signupLinkLimit('signup-resend')

// Public profile views and event tracking: generous, but stops a script inflating scan counts.
const publicLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later' },
})

// The exchange-contact form: a person sends one or two, a script sends hundreds.
const exchangeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many submissions, please try again in a few minutes' },
})

module.exports = {
  signupLinkLimiter,
  signupResendLimiter,
  signInLimiter,
  codeGuessLimiter,
  codeRequestLimiter, generalLimiter, aiLimiter, authLimiter, publicLimiter, exchangeLimiter }
