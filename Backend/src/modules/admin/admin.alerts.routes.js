/*
 * The admin panel's bell and its switches. Mounted on the /api/admin router, so every route
 * here is behind auth + requireRole('ADMIN') and the audit middleware, and answers a session
 * signed in on the admin address.
 *
 *   GET    /notifications               the caller's own ADMIN notifications, newest first
 *   POST   /notifications/read-all
 *   DELETE /notifications/read          clears the ones already read
 *   PATCH  /notifications/:id/read
 *   DELETE /notifications/:id
 *   GET    /notification-preferences    { preferences: { order, payment, plan_purchase, message } }
 *   PUT    /notification-preferences    any of those switches; unknown keys are refused
 *
 * Every read and write is for req.user.id and for type ADMIN only: an id that belongs to
 * another admin, or to the same person's own card (the app's bell), is a 404. The bell's
 * clicks are not written to the audit log (AUDIT_EXCLUDED in admin.audit.js, with the
 * reason); a change of switches is.
 */
const express = require('express')
const { z } = require('zod')
const service = require('../notifications/notification.service')
const alerts = require('./admin.alerts')
const { validated, handle } = require('./admin.http')

const router = express.Router()
const SCOPE = 'admin'
const LANG = 'en'

const preferencesSchema = z
  .object(Object.fromEntries(alerts.KINDS.map((kind) => [kind, z.boolean({ invalid_type_error: 'A switch is true or false' }).optional()])))
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), { message: 'Send at least one preference' })

router.get('/notifications', handle(async (req, res) => {
  const { items, unread_count, meta } = await service.listNotifications(req.user.id, req.query, LANG, SCOPE)
  res.json({ success: true, data: { items, unread_count }, meta })
}))

router.post('/notifications/read-all', handle(async (req, res) => {
  res.json({ success: true, message: 'All notifications marked read', data: await service.markAllRead(req.user.id, SCOPE) })
}))

// Declared before "/:id" so "read" is not taken for an id.
router.delete('/notifications/read', handle(async (req, res) => {
  res.json({ success: true, message: 'Read notifications cleared', data: await service.clearRead(req.user.id, SCOPE) })
}))

router.patch('/notifications/:id/read', handle(async (req, res) => {
  res.json({ success: true, data: await service.markRead(req.user.id, req.params.id, LANG, SCOPE) })
}))

router.delete('/notifications/:id', handle(async (req, res) => {
  await service.removeNotification(req.user.id, req.params.id, SCOPE)
  res.json({ success: true, message: 'Notification deleted' })
}))

router.get('/notification-preferences', handle(async (req, res) => {
  res.json({ success: true, data: await alerts.getAdminPreferences(req.user.id) })
}))

router.put('/notification-preferences', validated(preferencesSchema), handle(async (req, res) => {
  const { preferences, before } = await alerts.updateAdminPreferences(req.user.id, req.body)
  const changed = alerts.KINDS.filter((kind) => before[kind] !== preferences[kind])
  req.audit?.set({
    targetId: req.user.id,
    summary: changed.length
      ? `Own admin notifications: ${changed.map((kind) => `${kind} ${preferences[kind] ? 'on' : 'off'}`).join(', ')}`
      : 'Own admin notifications: nothing changed',
    detail: { before, after: preferences },
  })
  res.json({ success: true, message: 'Preferences saved', data: { preferences } })
}))

module.exports = router
