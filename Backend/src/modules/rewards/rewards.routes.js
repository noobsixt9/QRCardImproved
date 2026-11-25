const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const rewards = require('./rewards.service')

const router = express.Router()

router.use(auth, requireRole('USER', 'ADMIN'))

// The signed-in user's referral code, credit balance and history.
router.get('/', async (req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await rewards.getSummary(req.user.id) })
  } catch (err) {
    next(err)
  }
})

module.exports = router
