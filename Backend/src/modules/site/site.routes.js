/*
 * The site's Contact page: a visitor writes to QRCard itself (sales, teams, support,
 * printing, partnerships). Mounted at /api/site next to the sitemap (blog/blog.routes.js).
 *
 *   POST /api/site/contact   { name, contact, topic, message, website (hidden, must be empty),
 *                              recaptchaToken }  →  { received: true }
 *
 * No sign-in. What keeps it safe, in the order it runs:
 *   - two rate limits per network address: 20 requests of any kind in 10 minutes, and 5
 *     ACCEPTED messages an hour (a refused attempt, e.g. a typo in the address, is not counted);
 *   - the hidden field: a request that fills it is answered exactly like an accepted one and
 *     nothing is stored or checked further;
 *   - reCAPTCHA (action "CONTACT") when the server has its keys;
 *   - a strict schema with length caps (site.rules.js);
 *   - the same contact sending the same message within 24 hours is stored once.
 * The answer is only a confirmation: nothing stored is ever sent back. A sign-in, when the
 * request carries one, is only used to note which account sent it.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const verifyRecaptcha = require('../../middleware/verifyRecaptcha')
const { optionalUserId } = require('../../utils/session')
const rules = require('./site.rules')
const site = require('./site.service')

const TOO_MANY = { success: false, message: 'Too many messages from this network. Please try again later.' }

function makeLimiters() {
  return [
    rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: TOO_MANY }),
    // Counts accepted messages only (a 2xx answer, which includes a filled hidden field and a
    // repeated message): five an hour from one address.
    rateLimit({ windowMs: 60 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false, skipFailedRequests: true, message: TOO_MANY }),
  ]
}

const RECEIVED = { success: true, message: 'Your message has been received.', data: { received: true } }

/** A filled hidden field: answered as accepted, nothing stored. */
function honeypot(req, res, next) {
  if (rules.honeypotFilled(req.body)) return res.json(RECEIVED)
  next()
}

function validateContact(req, res, next) {
  const result = rules.contactSchema.safeParse(req.body ?? {})
  if (!result.success) {
    const errors = result.error.errors.map((e) => ({ field: e.path.join('.') || 'body', message: e.code === 'unrecognized_keys' ? 'Unknown field' : e.message }))
    return res.status(400).json({ success: false, message: errors[0]?.message || 'Validation failed', errors })
  }
  req.body = result.data
  next()
}

/**
 * The router. `deps` lets a test put its own bot check or service in (the defaults are the
 * real ones); each router has its own rate-limit counters.
 */
function createRouter({ recaptcha = verifyRecaptcha(rules.RECAPTCHA_ACTION), service = site, userIdOf = optionalUserId } = {}) {
  const router = express.Router()
  router.post('/contact', ...makeLimiters(), honeypot, recaptcha, validateContact, async (req, res, next) => {
    try {
      const { name, contact, topic, message } = req.body
      const result = await service.submitMessage({ name, contact, topic, message }, await userIdOf(req))
      if (result.duplicate) {
        return res.json({ success: true, message: 'We already have this message from you.', data: { received: true, duplicate: true } })
      }
      res.status(201).json(RECEIVED)
    } catch (err) {
      next(err)
    }
  })
  return router
}

module.exports = createRouter()
// GET /api/site/robots.txt?surface=…  for a static host to forward /robots.txt to (robots.js).
module.exports.use(require('./robots').router)
module.exports.createRouter = createRouter
