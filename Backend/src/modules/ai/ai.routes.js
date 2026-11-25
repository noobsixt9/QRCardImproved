const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const { aiLimiter } = require('../../middleware/rateLimiter')
const aiController = require('./ai.controller')
const { meter } = require('../plans/plan.guard')

const router = express.Router()

router.use(auth, requireRole('USER', 'ADMIN'), aiLimiter)

router.post('/bio', meter('ai_bio'), aiController.generateBio)
router.post('/followup', meter('ai_followup', { soft: true }), aiController.generateFollowUp)
router.get('/completeness', aiController.completeness)

module.exports = router
