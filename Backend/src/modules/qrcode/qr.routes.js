const express = require('express')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const upload = require('../../middleware/upload')
const { singleFile } = require('../../middleware/upload')
const qrController = require('./qr.controller')

const router = express.Router()
const user = [auth, requireRole('USER', 'ADMIN')]

router.post('/online', ...user, qrController.createOnline)
router.post('/offline', ...user, qrController.createOffline)
router.get('/', ...user, qrController.getAll)

// The shared QR style, and the centre-logo upload it can reference.
router.get('/design', ...user, qrController.getDesign)
router.put('/design', ...user, qrController.saveDesign)
router.post('/design/logo', ...user, singleFile(upload, 'file', 2), qrController.uploadLogo)

router.delete('/:type', ...user, qrController.remove)

module.exports = router
