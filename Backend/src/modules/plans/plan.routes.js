/*
 * /api/plans
 *   GET /me       the signed-in account's plan, its allowances, this month's use, and whether limits are applied
 *   GET /public   no sign-in: the entries shown on the landing page's pricing section, public fields only,
 *                 with each account plan's limits and switches (plan.config.js keys only) for the comparison table
 *
 * Buying a plan (plan.purchase.service.js). Signed in; a purchase belongs to its buyer:
 *   GET   /purchasable                  the plans on sale with server-computed amounts, the caller's
 *                                       plan now, the payment methods, the pending purchase if any
 *   GET   /purchases                    the caller's own purchases
 *   POST  /quote                        { plan_id, months, billing_period?, coupon_code?, use_credit? } → what it
 *                                       would cost now (change credit, coupon, store credit). Stores nothing.
 *   POST  /purchases                    { plan_id, months, billing_period?, payment_method?, coupon_code?,
 *                                       use_credit?, expected_amount? } → a PENDING purchase, or a PAID one
 *                                       when nothing is left to pay
 *   POST  /end-now                      { confirm: true } ends the caller's own plan now; nothing is refunded
 *   PATCH /purchases/:id/cancel         cancel a pending one
 *   GET   /purchases/:id/receipt        the payment receipt (PDF) of a paid one
 *   GET   /purchases/:id/payment-proof  the caller's own transfer slip, back to them
 *   POST  /purchases/:id/payment-proof  upload (or replace) the transfer slip
 * The online payment itself is started with POST /api/payments/initiate { plan_purchase_id, provider }.
 */
const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const { publicLimiter } = require('../../middleware/rateLimiter')
const rateLimit = require('express-rate-limit')
const validate = require('../../middleware/validate')
const { proofUpload, singleFile, PROOF_MAX_MB } = require('../../middleware/upload')
const { parseUuid } = require('../../utils/uuid')
const { myPlan, publicPlans, publicPlanConfig } = require('./plan.service')
const purchases = require('./plan.purchase.service')
const { createPurchaseSchema, quoteSchema, endNowSchema } = require('./plan.purchase.rules')
const { purchaseReceiptPdf } = require('./plan.purchase.receipt')

const router = express.Router()

// The same for every visitor, so browsers and a CDN may keep it for a minute.
router.get('/public', publicLimiter, async (_req, res, next) => {
  try {
    const plans = await publicPlans()
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ success: true, data: { plans, config: publicPlanConfig() } })
  } catch (err) {
    next(err)
  }
})

router.get('/me', auth, requireRole('USER', 'ADMIN'), async (req, res, next) => {
  try {
    res.json({ success: true, data: await myPlan(req.user.id) })
  } catch (err) {
    next(err)
  }
})

/* ── Buying a plan ────────────────────────────────────────────────────────── */

const limiter = (max, message) => rateLimit({
  windowMs: 10 * 60 * 1000,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message },
})
const purchaseLimiter = limiter(20, 'Too many purchases started. Please try again in a few minutes')
const quoteLimiter = limiter(120, 'Too many price checks. Please try again in a few minutes')
// A proof is a few megabytes each time, so one account may not send them endlessly.
const proofLimiter = limiter(20, 'Too many uploads. Please try again in a few minutes')

const signedIn = [auth, requireRole('USER', 'ADMIN')]
const answer = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) })
  } catch (err) {
    next(err)
  }
}

router.get('/purchasable', ...signedIn, answer((req) => purchases.quote(req.user.id)))
router.get('/purchases', ...signedIn, answer((req) => purchases.listPurchases(req.user.id)))
// A quote reads the coupon table for a typed code: limited so codes cannot be guessed in bulk.
router.post('/quote', ...signedIn, quoteLimiter, validate(quoteSchema), answer((req) => purchases.quotePurchase(req.user.id, req.body)))
router.post('/end-now', ...signedIn, purchaseLimiter, validate(endNowSchema), answer((req) => purchases.endPlanNow(req.user.id)))
router.post('/purchases', ...signedIn, purchaseLimiter, validate(createPurchaseSchema), answer((req) => purchases.createPurchase(req.user.id, req.body), 201))
router.patch('/purchases/:id/cancel', ...signedIn, answer((req) => purchases.cancelPurchase(req.user.id, parseUuid(req.params.id, 'purchase id'))))

router.get('/purchases/:id/receipt', ...signedIn, async (req, res, next) => {
  try {
    const purchase = await purchases.getOwnPaidPurchase(req.user.id, parseUuid(req.params.id, 'purchase id'))
    const { buffer, filename } = await purchaseReceiptPdf(purchase)
    res.status(200).set({
      'Content-Type': 'application/pdf',
      'Content-Length': buffer.length,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(buffer)
  } catch (err) {
    next(err)
  }
})

// The caller's own slip, back to them. Never a public address.
router.get('/purchases/:id/payment-proof', ...signedIn, async (req, res, next) => {
  try {
    const { buffer, type } = await purchases.getOwnPaymentProof(req.user.id, parseUuid(req.params.id, 'purchase id'))
    res.status(200).set({
      'Content-Type': type,
      'Content-Length': buffer.length,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(buffer)
  } catch (err) {
    next(err)
  }
})

router.post(
  '/purchases/:id/payment-proof',
  ...signedIn,
  proofLimiter,
  singleFile(proofUpload, 'file', PROOF_MAX_MB),
  answer((req) => purchases.savePaymentProof(req.user.id, parseUuid(req.params.id, 'purchase id'), req.file)),
)

module.exports = router
