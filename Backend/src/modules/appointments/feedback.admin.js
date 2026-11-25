/*
 * /api/admin/feedback (mounted by admin.routes.js, which is ADMIN only as a whole)
 *
 *   GET   /published?user_id=…   the testimonials on one account's public card
 *   PATCH /:id/unpublish         take one off the public card
 *
 * An admin can only take a testimonial DOWN. Showing one always needs the customer's consent
 * and the owner's own choice (feedback.service.js setPublished). The feedback itself is not
 * changed or deleted, and the owner is told in the app.
 */
const express = require('express')
const service = require('./feedback.service')
const { notify } = require('../notifications/notification.service')

const router = express.Router()

const handle = (work) => async (req, res, next) => {
  try {
    res.json({ success: true, data: await work(req) })
  } catch (err) {
    if (err.code && err.status >= 400 && err.status < 500 && typeof err.code === 'string') {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code })
    }
    next(err)
  }
}

router.get('/published', handle((req) => service.adminListPublished(String(req.query.user_id || ''))))

router.patch('/:id/unpublish', handle(async (req) => {
  const result = await service.adminUnpublish(req.params.id)
  if (result.changed) {
    console.log(JSON.stringify({ event: 'admin.feedback.unpublish', admin_id: req.user.id, feedback_id: result.id, user_id: result.user_id, at: new Date().toISOString() }))
    // In the app only: QRCard changed something on the account.
    notify(result.user_id, {
      type: 'ACCOUNT',
      title: 'A Testimonial Was Hidden by QRCard',
      body: 'One of the testimonials on your public card was taken down by the QRCard team. The feedback itself is still in Requests.',
      link: '/requests?tab=feedback',
      email: false,
    })
  }
  return { id: result.id, is_published: false }
}))

module.exports = router
