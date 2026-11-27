const qrService = require('./qr.service')
const prisma = require('../../config/db')
const { uploadFile } = require('../../utils/storageService')
const { sniffType, IMAGE_TYPES } = require('../../middleware/upload')

async function createOnline(req, res, next) {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } })
    const data = await qrService.generateOnlineQR(req.user.id, user.username)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function createOffline(req, res, next) {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user.id } })
    const data = await qrService.generateOfflineQR(req.user.id, user.username)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function getAll(req, res, next) {
  try {
    const data = await qrService.getUserQRCodes(req.user.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function getDesign(req, res, next) {
  try {
    const data = await qrService.getDesign(req.user.id)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function saveDesign(req, res, next) {
  try {
    const data = await qrService.saveDesign(req.user.id, req.body)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

// Stores a centre-logo image and answers with its address. The editor then saves that
// address into the design (PUT /qr/design), which is when the old logo, if any, is removed.
async function uploadLogo(req, res, next) {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' })
    const realType = sniffType(req.file.buffer)
    if (!realType || !IMAGE_TYPES.includes(realType)) {
      return res.status(400).json({ success: false, message: 'That file is not a valid JPEG, PNG or WebP image' })
    }
    const { url } = await uploadFile('qr-logos', req.user.id, { buffer: req.file.buffer, mimetype: realType })
    res.status(201).json({ success: true, message: 'Logo uploaded successfully', data: { url } })
  } catch (err) {
    next(err)
  }
}

async function remove(req, res, next) {
  try {
    const type = req.params.type.toUpperCase()
    if (!['ONLINE', 'OFFLINE'].includes(type)) {
      return res.status(400).json({
        success: false,
        message: 'Type must be ONLINE or OFFLINE',
      })
    }
    await qrService.deleteQR(req.user.id, type)
    res.status(200).json({ success: true, message: 'QR code deleted successfully' })
  } catch (err) {
    next(err)
  }
}

module.exports = { createOnline, createOffline, getAll, getDesign, saveDesign, uploadLogo, remove }
