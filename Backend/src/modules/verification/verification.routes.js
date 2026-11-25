const express = require('express')
const rateLimit = require('express-rate-limit')
const { z } = require('zod')
const auth = require('../../middleware/auth')
const requireUser = require('../../middleware/requireUser')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const service = require('./verification.service')
const { KINDS } = require('./verification.rules')

const router = express.Router()

// Every route is for the signed-in owner's own badges.
router.use(auth, requireUser, requireRole('USER', 'ADMIN'))

const limiter = (options, message) =>
  rateLimit({
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message, code: 'RATE_LIMITED' },
    ...options,
  })

const byUser = (req) => `user:${req.user.id}`

// Each request sends an email to an address the caller names, so these are tight: they
// stop the form being used to pester someone else's inbox. On top of them the service
// keeps a 60 second gap between two codes of the same kind. Only requests that sent a
// code count: a refused address or a typo does not use up the allowance.
const requestWindow = { windowMs: 60 * 60 * 1000, skipFailedRequests: true }
const requestByUser = limiter({ ...requestWindow, max: 6, keyGenerator: byUser }, 'Too many codes requested. Try again in an hour.')
const requestByIp = limiter({ ...requestWindow, max: 12 }, 'Too many codes requested. Try again in an hour.')
// Guessing is already capped at 5 tries per code; this caps tries across codes.
const confirmByUser = limiter({ windowMs: 15 * 60 * 1000, max: 20, keyGenerator: byUser }, 'Too many attempts. Try again later.')
const confirmByIp = limiter({ windowMs: 15 * 60 * 1000, max: 40 }, 'Too many attempts. Try again later.')

const kindSchema = z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : v), z.enum(KINDS))

const requestSchema = z.object({
  email: z.string().trim().min(3, 'Enter a valid email address').max(254, 'Enter a valid email address'),
  kind: kindSchema,
})

const confirmSchema = z.object({
  kind: kindSchema,
  code: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\s+/g, '') : v),
    z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  ),
})

// The service's own refusals carry a short code so the app can explain them in Nepali too.
function send(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res)
    } catch (err) {
      if (err.verificationCode) {
        return res.status(err.status || 400).json({ success: false, message: err.message, code: err.verificationCode, ...err.extra })
      }
      next(err)
    }
  }
}

router.get('/', send(async (req, res) => {
  res.json({ success: true, data: await service.getState(req.user.id) })
}))

router.post('/request', requestByIp, requestByUser, validate(requestSchema), send(async (req, res) => {
  const data = await service.requestCode(req.user, req.body)
  res.json({ success: true, message: 'Verification code sent', data })
}))

router.post('/confirm', confirmByIp, confirmByUser, validate(confirmSchema), send(async (req, res) => {
  const data = await service.confirmCode(req.user, req.body)
  res.json({ success: true, message: 'Email verified', data })
}))

router.delete('/:kind', send(async (req, res) => {
  const kind = kindSchema.safeParse(req.params.kind)
  if (!kind.success) return res.status(404).json({ success: false, message: 'Not found' })
  const data = await service.removeBadge(req.user.id, kind.data)
  res.json({ success: true, message: 'Verified email removed', data })
}))

module.exports = router
