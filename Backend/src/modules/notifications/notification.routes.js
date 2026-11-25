const express = require('express')
const { z } = require('zod')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const service = require('./notification.service')
const { generateForUser } = require('./notification.generate')
const { DEFAULT_PREFS } = require('./notification.content')
const { requestLanguage } = require('../../utils/language')

const router = express.Router()

// Every route is for the signed-in owner's own notifications. Their text is answered in the
// language of the page asking (Accept-Language: ne), English otherwise.
router.use(auth, requireRole('USER', 'ADMIN'))

// Any of the email switches; unknown keys are refused.
const preferencesSchema = z
  .object(Object.fromEntries(Object.keys(DEFAULT_PREFS).map((key) => [key, z.boolean().optional()])))
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), { message: 'Send at least one preference' })

router.get('/', async (req, res, next) => {
  try {
    // Follow-up reminders and yesterday's summary are made here too, in case the hourly job has not run.
    await generateForUser(req.user.id)
    const { items, unread_count, meta } = await service.listNotifications(req.user.id, req.query, requestLanguage(req))
    res.json({ success: true, data: { items, unread_count }, meta })
  } catch (err) {
    next(err)
  }
})

router.get('/preferences', async (req, res, next) => {
  try {
    res.json({ success: true, data: await service.getPreferences(req.user.id) })
  } catch (err) {
    next(err)
  }
})

router.put('/preferences', validate(preferencesSchema), async (req, res, next) => {
  try {
    res.json({ success: true, message: 'Preferences saved', data: await service.updatePreferences(req.user.id, req.body) })
  } catch (err) {
    next(err)
  }
})

router.post('/read-all', async (req, res, next) => {
  try {
    res.json({ success: true, message: 'All notifications marked read', data: await service.markAllRead(req.user.id) })
  } catch (err) {
    next(err)
  }
})

// Clears everything already read. Declared before "/:id" so "read" is not taken for an id.
router.delete('/read', async (req, res, next) => {
  try {
    res.json({ success: true, message: 'Read notifications cleared', data: await service.clearRead(req.user.id) })
  } catch (err) {
    next(err)
  }
})

router.patch('/:id/read', async (req, res, next) => {
  try {
    res.json({ success: true, data: await service.markRead(req.user.id, req.params.id, requestLanguage(req)) })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req, res, next) => {
  try {
    await service.removeNotification(req.user.id, req.params.id)
    res.json({ success: true, message: 'Notification deleted' })
  } catch (err) {
    next(err)
  }
})

module.exports = router
