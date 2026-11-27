const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const upload = require('../../middleware/upload')
const { pdfUpload, singleFile } = require('../../middleware/upload')
const { galleryUpload, GALLERY_MAX_MB } = require('../../middleware/upload')
const profileMedia = require('./profile.media.controller')
const { updateProfileSchema, draftProfileSchema, accessRequestCreateSchema, accessRequestDecisionSchema } = require('./profile.schema')
const profileController = require('./profile.controller')
const { publicLimiter, exchangeLimiter } = require('../../middleware/rateLimiter')
const { nonDraftableKeys } = require('./profile.draft')
const { profileSaveGuard, requireFeature } = require('../plans/plan.guard')
const { privateDetailsSchema } = require('./profile.private')
const profileService = require('./profile.service')

const router = express.Router()
const user = [auth, requireRole('USER', 'ADMIN')]

// Uploads, event mode and the on/off settings are saved live, so a draft refuses them by name.
function draftableOnly(req, res, next) {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return res.status(400).json({ success: false, message: 'Send the fields to draft as a JSON object' })
  }
  const refused = nonDraftableKeys(req.body)
  if (refused.length) {
    return res.status(400).json({
      success: false,
      message: `These fields cannot be saved to a draft: ${refused.join(', ')}. They are saved live with PUT /api/profile.`,
      errors: refused.map((field) => ({ field, message: 'This field cannot be drafted' })),
    })
  }
  next()
}

// Public pages
router.get('/public/:username', publicLimiter, profileController.getPublicProfile)
router.post('/public/:username/view', publicLimiter, profileController.recordView)
router.post('/public/:username/event', publicLimiter, profileController.trackPublicEvent)
// Split mode: the owner's browser trades the app's one-use marker for a "do not count my own
// visits" token on the public page (profile.owner.js). It opens nothing else.
router.post('/public/:username/owner-token', publicLimiter, profileController.ownerToken)
router.post('/public/:username/access-request', exchangeLimiter, validate(accessRequestCreateSchema), profileController.createAccessRequest)
router.get('/public/:username/access-request/:token', publicLimiter, profileController.getAccessRequestStatus)

// Fixed paths first, so a parameterised route added later can never swallow them.
router.get('/printed-card', user, profileController.getPrintedCard)
router.post('/owner-marker', user, profileController.ownerMarker)
router.get('/access-requests', user, profileController.listAccessRequests)
router.patch('/access-requests/:id', user, validate(accessRequestDecisionSchema), profileController.decideAccessRequest)
router.delete('/access-requests/:id', user, profileController.deleteAccessRequest)

// Draft and publish: owner only. The public routes above never read the draft.
router.put('/draft', user, draftableOnly, validate(draftProfileSchema), profileSaveGuard, profileController.saveDraft)
router.delete('/draft', user, profileController.discardDraft)
router.post('/publish', user, profileController.publishDraft)
router.get('/preview', user, profileController.getPreviewProfile)

// Date of birth and gender: private, saved at once, never part of the draft or of anything public.
// The schema is built per request because "not in the future" depends on today's date in Nepal.
router.put('/private-details', user, (req, res, next) => validate(privateDetailsSchema())(req, res, next), async (req, res, next) => {
  try {
    const profile = await profileService.savePrivateDetails(req.user.id, req.body)
    res.status(200).json({ success: true, message: 'Private details saved', data: profile })
  } catch (err) {
    next(err)
  }
})

// The first-run "Get started" guide: mark it dismissed, or record the "shared" step.
router.put('/onboarding', user, async (req, res, next) => {
  try {
    const onboarding = await profileService.saveOnboarding(req.user.id, req.body)
    res.status(200).json({ success: true, data: onboarding })
  } catch (err) {
    next(err)
  }
})

router.post('/payment-qr', user, singleFile(upload, 'file', 2), profileController.uploadProfileFile('payment-qr'))
router.delete('/payment-qr', user, profileController.removeProfileFile('payment-qr'))
router.post('/cv', user, singleFile(pdfUpload, 'file', 5), profileController.uploadProfileFile('cv'))
router.delete('/cv', user, profileController.removeProfileFile('cv'))
// Business media. The brochure works like the CV; the two photo routes only store a file
// and answer { url }, which the editor then saves inside `business` (draft, then publish).
router.post('/brochure', user, requireFeature('brochure_pdf'), singleFile(pdfUpload, 'file', 5), profileController.uploadProfileFile('brochure'))
router.delete('/brochure', user, profileController.removeProfileFile('brochure'))
router.post('/item-photo', user, singleFile(upload, 'file', 2), profileMedia.uploadMedia('item-photo'))
router.delete('/item-photo', user, profileMedia.removeMedia('item-photo'))
router.post('/gallery-photo', user, singleFile(galleryUpload, 'file', GALLERY_MAX_MB), profileMedia.uploadMedia('gallery-photo'))
router.delete('/gallery-photo', user, profileMedia.removeMedia('gallery-photo'))

router.get('/', user, profileController.getProfile)
router.put('/', user, validate(updateProfileSchema), profileSaveGuard, profileController.updateProfile)
router.post('/avatar', user, singleFile(upload, 'avatar', 2), profileController.uploadAvatar)
router.delete('/avatar', user, profileController.removeAvatar)

module.exports = router
