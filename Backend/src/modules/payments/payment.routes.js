const express = require('express')
const rateLimit = require('express-rate-limit')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const { initiateSchema, esewaVerifySchema, khaltiVerifySchema, recheckSchema } = require('./payment.schema')
const paymentController = require('./payment.controller')

const router = express.Router()

const limiter = (max, message) =>
  rateLimit({
    windowMs: 10 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => req.user?.id || req.ip,
    message: { success: false, message },
  })

// Each of these can make a call to a payment provider, so one account may not do it endlessly.
const initiateLimiter = limiter(20, 'Too many payment attempts. Please try again in a few minutes')
const checkLimiter = limiter(120, 'Too many payment checks. Please try again in a few minutes')

router.use(auth, requireRole('USER', 'ADMIN'))

router.get('/providers', paymentController.providers)
router.post('/initiate', initiateLimiter, validate(initiateSchema), paymentController.initiate)
router.post('/esewa/verify', checkLimiter, validate(esewaVerifySchema), paymentController.verifyEsewa)
router.post('/khalti/verify', checkLimiter, validate(khaltiVerifySchema), paymentController.verifyKhalti)
router.post('/recheck', checkLimiter, validate(recheckSchema), paymentController.recheck)

module.exports = router
