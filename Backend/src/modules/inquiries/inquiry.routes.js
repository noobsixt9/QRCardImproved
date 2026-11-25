/*
 * /api/inquiries
 *
 * Public:  POST /public/:username   { name, contact, answers: { [question id]: value } }
 *                                   → 201 { received: true }; a 400 carries `errors` per question
 * Owner:   GET /                    one page: { items, unread_count, counts, meta }; ?status=&q=&page=
 *          GET /summary             { unread_inquiries } for the sidebar badge
 *          GET /export              { count, csv }: every inquiry as one CSV file
 *          POST /read-all           mark all as read
 *          GET /:id                 one inquiry with every answer
 *          PATCH /:id               { status?, owner_note?, is_read? }
 *          DELETE /:id
 */
const express = require('express')
const { z } = require('zod')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const limiters = require('./inquiry.limiters')
const form = require('./inquiry.form')
const service = require('./inquiry.service')

const router = express.Router()
const user = [auth, requireRole('USER', 'ADMIN')]

// The outer shape only: each answer is judged against the published form (inquiry.form.js).
const submitSchema = z
  .object({
    name: z.string({ required_error: 'Your name is required', invalid_type_error: 'Your name is required' }).max(400, 'Name is too long'),
    contact: z.string({ required_error: 'Enter your phone number or email', invalid_type_error: 'Enter your phone number or email' }).max(400, 'Contact is too long'),
    answers: z
      .record(z.union([
        z.string().max(4000),
        z.number().finite(),
        z.boolean(),
        z.array(z.string().max(200)).max(form.MAX_OPTIONS),
        z.null(),
      ]))
      .optional()
      .default({})
      .refine((answers) => Object.keys(answers).length <= form.MAX_ANSWER_KEYS, { message: 'Too many answers' }),
  })
  .strict()

const updateSchema = z
  .object({
    status: z.enum(form.STATUSES).optional(),
    owner_note: z.string().max(form.MAX_OWNER_NOTE, `Note must be ${form.MAX_OWNER_NOTE} characters or fewer`).transform(form.manyLines).optional(),
    is_read: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change' })

const handle = (work, status = 200) => async (req, res, next) => {
  try {
    const data = await work(req)
    res.status(status).json({ success: true, data })
  } catch (err) {
    // A broken rule is an ordinary answer, with its short `code` for the site to word in Nepali.
    if (err.code && err.status >= 400 && err.status < 500 && typeof err.code === 'string') {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code, ...(err.errors ? { errors: err.errors } : {}) })
    }
    next(err)
  }
}

router.post(
  '/public/:username',
  limiters.inquiryIpLimiter,
  limiters.inquiryProfileLimiter,
  validate(submitSchema),
  handle((req) => service.createInquiry(req.params.username, req.body), 201),
)

// Fixed paths first, so /:id never swallows them.
router.get('/', user, handle((req) => service.listInquiries(req.user.id, req.query)))
router.get('/summary', user, handle((req) => service.inquirySummary(req.user.id)))
router.get('/export', user, handle((req) => service.exportInquiries(req.user.id)))
router.post('/read-all', user, handle((req) => service.markAllRead(req.user.id)))
router.get('/:id', user, handle((req) => service.getInquiry(req.user.id, req.params.id)))
router.patch('/:id', user, validate(updateSchema), handle((req) => service.updateInquiry(req.user.id, req.params.id, req.body)))
router.delete('/:id', user, handle(async (req) => { await service.deleteInquiry(req.user.id, req.params.id); return { deleted: true } }))

module.exports = router
