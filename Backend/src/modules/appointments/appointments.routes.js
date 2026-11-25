/*
 * /api/appointments
 *
 * Public (the visitor, no sign-in):
 *   POST /public/:username                  ask for an appointment → { token, status, ... }
 *   GET  /public/:username/:token           the state of that request
 *   POST /public/:username/:token/accept    agree to the time the owner suggested
 *   POST /public/:username/:token/decline   say no to the suggested time
 *   POST /public/:username/:token/cancel    withdraw the request
 *
 * Owner (signed in):
 *   GET    /           every request, each with its `group`; ?filter=pending|upcoming|past
 *   GET    /summary    the counts behind the sidebar badge
 *   PATCH  /:id        { action: confirm | decline | propose, proposed_at, note }
 *   DELETE /:id        remove a request that is over
 */
const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const { publicLimiter } = require('../../middleware/rateLimiter')
const limiters = require('./requests.limiters')
const { appointmentCreateSchema, appointmentDecisionSchema } = require('./appointment.schema')
const service = require('./appointment.service')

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
  limiters.appointmentIpLimiter,
  limiters.appointmentProfileLimiter,
  validate(appointmentCreateSchema),
  handle((req) => service.createAppointment(req.params.username, req.body), 201),
)
router.get('/public/:username/:token', publicLimiter, handle((req) => service.getAppointmentStatus(req.params.username, req.params.token)))
for (const action of ['accept', 'decline', 'cancel']) {
  router.post(
    `/public/:username/:token/${action}`,
    limiters.appointmentAnswerLimiter,
    handle((req) => service.answerAsVisitor(req.params.username, req.params.token, action)),
  )
}

// Fixed paths first, so /:id never swallows them.
router.get('/summary', user, handle((req) => service.requestsSummary(req.user.id)))
router.get('/', user, handle((req) => service.listAppointments(req.user.id, req.query)))
router.patch('/:id', user, validate(appointmentDecisionSchema), handle((req) => service.decideAppointment(req.user.id, req.params.id, req.body)))
router.delete('/:id', user, handle(async (req) => { await service.deleteAppointment(req.user.id, req.params.id); return { deleted: true } }))

module.exports = router
