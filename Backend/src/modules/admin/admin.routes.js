const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const {
  createVendorSchema,
  updateVendorSchema,
} = require('../vendor/vendor.schema')
const { trackingSchema, orderStatusSchema } = require('../orders/order.schema')
const adminController = require('./admin.controller')
const { auditAdminRequests } = require('./admin.audit')

const router = express.Router()

router.use(auth, requireRole('ADMIN'))
// The audit log (admin.audit.js): one line for every change an admin makes and every export
// or download, written after the answer. It must stay right here, before every route.
router.use(auditAdminRequests)

router.get('/dashboard', adminController.dashboard)
router.use('/analytics', require('./admin.analytics'))
router.use('/payments', require('./admin.payments'))

// The order desk (list, summary, CSV export, sending to a vendor, team artwork) lives in
// admin.orders.js. Mounted first, so its routes are matched before the older ones below.
router.use('/orders', require('./admin.orders'))
// An order's history and the admin's notes on it (admin.order-events.js).
router.use('/orders', require('./admin.order-events'))
router.get('/orders/:id', adminController.getOrder)
router.get('/orders/:id/print-file', adminController.downloadOrderPrintFile)
router.get('/orders/:id/receipt', adminController.downloadOrderReceipt)
router.get('/orders/:id/payment-proof', adminController.viewPaymentProof)
router.patch('/orders/:id/status', validate(orderStatusSchema), adminController.updateOrderStatus)
router.patch('/orders/:id/tracking', validate(trackingSchema), adminController.updateOrderTracking)
router.post('/orders/:id/mark-paid', adminController.markOrderPaid)

router.use('/coupons', require('../coupons/coupon.admin'))

// The filtered users list, its Audience counts and CSV export, creating a user, one user's
// detail, status and role changes, store credit and verifications: admin.users.js (with
// admin.users.filters.js, admin.credit.js and admin.verification.js).
router.use('/users', require('./admin.users'))
router.use('/teams', require('./admin.teams'))
// Taking a testimonial off a public card (appointments/feedback.admin.js).
router.use('/feedback', require('../appointments/feedback.admin'))
// Plans for individual accounts: /plans/* and /users/:id/plan (admin.plans.js).
router.use(require('./admin.plans'))
// Accounts buying a plan themselves: the list, transfer slips, Mark Paid, Reject Proof (admin.purchases.js).
router.use(require('./admin.purchases'))
// The site's blog: posts, publishing and image uploads (admin.blog.js).
router.use('/blog', require('./admin.blog'))
// Messages sent to QRCard from the site's Contact page: the inbox (admin.messages.js).
router.use('/site-messages', require('./admin.messages'))

// The admin's own bell and which kinds of work it tells them about (admin.alerts.routes.js).
router.use(require('./admin.alerts.routes'))

// The Audit Log page: read-only, with its own CSV export (admin.audit.routes.js).
router.use('/audit-log', require('./admin.audit.routes'))

// GET /vendors/assignable (active vendors only, for sending an order): admin.vendors.js.
router.use('/vendors', require('./admin.vendors'))
router.post('/vendors', validate(createVendorSchema), adminController.createVendor)
router.get('/vendors', adminController.listVendors)
router.get('/vendors/:id', adminController.getVendor)
router.put('/vendors/:id', validate(updateVendorSchema), adminController.updateVendor)
router.delete('/vendors/:id', adminController.deleteVendor)

module.exports = router
