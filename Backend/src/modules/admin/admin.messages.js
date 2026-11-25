/*
 * Admin: the inbox of messages sent from the site's Contact page (modules/site). Mounted at
 * /site-messages on the admin router by admin.routes.js, which already requires a signed-in admin.
 *
 *   GET    /site-messages          ?status=NEW|REPLIED|CLOSED &topic= &q= &page=   newest first, 20 a page,
 *                                  with the counts by status and whether the team is emailed
 *   GET    /site-messages/counts   { all, new, replied, closed } for the sidebar badge
 *   GET    /site-messages/:id      one message in full
 *   PATCH  /site-messages/:id      { status?, admin_note? }; records who changed it and when
 *   DELETE /site-messages/:id
 *
 * Reading a message changes nothing: a status only changes when an admin asks for it.
 */
const express = require('express')
const { parseUuid } = require('../../utils/uuid')
const { validated } = require('./admin.http')
const site = require('../site/site.service')
const { adminListSchema, adminUpdateSchema } = require('../site/site.rules')

const router = express.Router()
// A refusal made on purpose (400 for a bad id, 404 for an unknown message) is answered with its own sentence.
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) return res.status(err.status).json({ success: false, message: err.message })
    next(err)
  }
}
const ok = (res, data) => res.json({ success: true, data })

router.get('/', validated(adminListSchema, 'query'), handle(async (req, res) => ok(res, await site.adminList(req.query))))
router.get('/counts', handle(async (_req, res) => ok(res, { ...(await site.counts()), notify: site.notifyState() })))
router.get('/:id', handle(async (req, res) => ok(res, await site.adminGet(parseUuid(req.params.id)))))
router.patch('/:id', validated(adminUpdateSchema), handle(async (req, res) => ok(res, await site.adminUpdate(parseUuid(req.params.id), req.user.id, req.body))))
router.delete('/:id', handle(async (req, res) => ok(res, await site.adminDelete(parseUuid(req.params.id)))))

module.exports = router
