/*
 * /api/feedback
 *
 * Public:  POST /public/:username   { rating 1-5, comment?, name?, contact?, may_publish?, display_name? }
 * Owner:   GET /                    one page: { items, unread_count, summary, meta }
 *          PATCH /:id/read          mark one as read
 *          PATCH /:id/publish       { published } show on the public card or hide (only with the customer's consent)
 *          POST /read-all           mark all as read
 *          DELETE /:id
 */
const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const limiters = require('./requests.limiters')
const { feedbackCreateSchema, feedbackPublishSchema } = require('./appointment.schema')
const service = require('./feedback.service')

const router = express.Router()
const user = [auth, requireRole('USER', 'ADMIN')]

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    const data = await work(req)
    res.status(status).json({ success: true, data })
  } catch (err) {
    // A broken rule is an ordinary answer, with its short `code` for the site to word in Nepali.
    if (err.code && err.status >= 400 && err.status < 500 && typeof err.code === 'string') {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code })
    }
    next(err)
  }
}

router.post(
  '/public/:username',
  limiters.feedbackIpLimiter,
  limiters.feedbackProfileLimiter,
  validate(feedbackCreateSchema),
  handle((req) => service.createFeedback(req.params.username, req.body), 201),
)

router.get('/', user, handle((req) => service.listFeedback(req.user.id, req.query)))
router.post('/read-all', user, handle((req) => service.markAllRead(req.user.id)))
router.patch('/:id/read', user, handle((req) => service.markRead(req.user.id, req.params.id)))
router.patch('/:id/publish', user, validate(feedbackPublishSchema), handle((req) => service.setPublished(req.user.id, req.params.id, req.body.published)))
router.delete('/:id', user, handle(async (req) => { await service.deleteFeedback(req.user.id, req.params.id); return { deleted: true } }))

module.exports = router
