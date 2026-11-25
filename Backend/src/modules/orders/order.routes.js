const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const rateLimit = require('express-rate-limit')
const { createOrderSchema, printFileSchema, quoteSchema, teamQuoteSchema, teamOrderSchema } = require('./order.schema')
const { proofUpload, singleFile, PROOF_MAX_MB } = require('../../middleware/upload')
const orderController = require('./order.controller')

const router = express.Router()

// Building a print file decodes two large images, so one account may not do it endlessly.
const printFileLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many print files requested. Please try again in a few minutes' },
})

// A proof is a few megabytes each time, so one account may not send them endlessly.
const proofLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many uploads. Please try again in a few minutes' },
})

// Stops coupon codes being guessed: one account may have 15 coupon checks FAIL in ten
// minutes (on a quote or on placing an order). Requests without a code, and checks that
// succeed, are not counted, so changing the quantity with a working code never trips it.
const couponLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  skip: (req) => !(typeof req.body?.coupon_code === 'string' && req.body.coupon_code.trim()),
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.locals.couponFailed !== true,
  message: { success: false, code: 'COUPON_RATE_LIMITED', message: 'Too many coupon codes tried. Please wait a few minutes and try again' },
})

router.use(auth, requireRole('USER', 'ADMIN'))

router.post('/', couponLimiter, validate(createOrderSchema), orderController.create)
router.post('/print-file', printFileLimiter, validate(printFileSchema), orderController.previewPrintFile)
router.get('/pricing', orderController.pricing)
router.post('/quote', couponLimiter, validate(quoteSchema), orderController.quote)
router.post('/team/quote', couponLimiter, validate(teamQuoteSchema), orderController.teamQuote)
router.post('/team', couponLimiter, validate(teamOrderSchema), orderController.createTeam)
router.get('/', orderController.list)
router.get('/:id', orderController.getOne)
router.get('/:id/reorder', orderController.reorderTemplate)
// The order's history as its owner may see it: public lines only (order.events.js).
router.get('/:id/events', orderController.listEvents)
router.get('/:id/print-file', orderController.downloadPrintFile)
router.get('/:id/receipt', orderController.downloadReceipt)
router.get('/:id/payment-proof', orderController.viewPaymentProof)
router.post('/:id/payment-proof', proofLimiter, singleFile(proofUpload, 'file', PROOF_MAX_MB), orderController.uploadPaymentProof)
router.patch('/:id/cancel', orderController.cancel)

module.exports = router
