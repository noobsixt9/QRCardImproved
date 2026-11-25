/*
 * /api/queues
 *
 * Public (the visitor, no sign-in):
 *   GET  /public/:username                  the business's open queues: numbers and counts only
 *   POST /public/:username/:queueId/join    take a number → { token, number, ahead, estimate, ... }
 *   GET  /public/ticket/:token              the visitor's own ticket, by its token
 *   POST /public/ticket/:token/leave        give the place up
 *
 * Owner (signed in, Business profiles):
 *   GET    /                 the caller's queues with today's counts
 *   POST   /                 create one (up to 3)
 *   GET    /:id              the console: now serving, waiting and skipped tickets with names
 *   PATCH  /:id              rename, open or close, minutes per person, note, limit
 *   DELETE /:id              remove the queue and its tickets
 *   POST   /:id/tickets      add a person by hand (a walk-in)
 *   POST   /:id/action       { action: call_next | recall | skip | serve | call_ticket | requeue | remove | undo }
 */
const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const uuidParam = require('../../middleware/uuidParam')
const limiters = require('./queue.limiters')
const { queueCreateSchema, queueUpdateSchema, walkInSchema, actionSchema, joinSchema } = require('./queue.schema')
const service = require('./queue.service')

const router = express.Router()
const user = [auth, requireRole('USER', 'ADMIN')]

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    const data = await work(req)
    res.status(typeof status === 'function' ? status(data) : status).json({ success: true, data })
  } catch (err) {
    // A broken rule is an ordinary answer, with its short `code` for the site to word in Nepali.
    if (err.code && err.status >= 400 && err.status < 500 && typeof err.code === 'string') {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code })
    }
    next(err)
  }
}

// A status that is polled must never be served from a cache.
const fresh = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() }

/* The two ticket routes come first: "ticket" is not a username here. */
router.get('/public/ticket/:token', limiters.statusIpLimiter, limiters.ticketLimiter, fresh, handle((req) => service.getTicket(req.params.token)))
router.post('/public/ticket/:token/leave', limiters.leaveLimiter, handle((req) => service.leaveQueue(req.params.token)))
router.get('/public/:username', limiters.statusIpLimiter, fresh, handle((req) => service.publicQueues(req.params.username)))
router.post(
  '/public/:username/:queueId/join',
  limiters.joinIpLimiter,
  limiters.joinProfileLimiter,
  validate(joinSchema),
  handle((req) => service.joinQueue(req.params.username, req.params.queueId, req.body), (data) => (data.created ? 201 : 200)),
)

// An id that is not a UUID is nobody's queue: the same 404 as a queue of someone else's.
router.param('id', uuidParam('Queue not found'))

router.get('/', user, handle((req) => service.listQueues(req.user.id)))
router.post('/', user, validate(queueCreateSchema), handle((req) => service.createQueue(req.user.id, req.body), 201))
router.get('/:id', user, handle((req) => service.getQueueState(req.user.id, req.params.id)))
router.patch('/:id', user, validate(queueUpdateSchema), handle((req) => service.updateQueue(req.user.id, req.params.id, req.body)))
router.delete('/:id', user, handle((req) => service.deleteQueue(req.user.id, req.params.id)))
router.post('/:id/tickets', user, validate(walkInSchema), handle((req) => service.addWalkIn(req.user.id, req.params.id, req.body), 201))
router.post('/:id/action', user, validate(actionSchema), handle((req) => service.act(req.user.id, req.params.id, req.body)))

module.exports = router
