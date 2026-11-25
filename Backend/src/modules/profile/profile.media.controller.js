const prisma = require('../../config/db')
const { uploadFile, deleteFile } = require('../../utils/storageService')
const { sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { ITEM_PHOTO_FOLDER, GALLERY_FOLDER, parseUpload, referencedMedia } = require('./profile.media')

/*
 * Upload and removal of item photos and gallery photos. An upload only stores the
 * file and answers with its address; the owner's editor then saves that address
 * inside `business` (draft, then publish), which is when it can become public.
 */

const KINDS = {
  'item-photo': { folder: ITEM_PHOTO_FOLDER, label: 'Item photo' },
  'gallery-photo': { folder: GALLERY_FOLDER, label: 'Gallery photo' },
}

function uploadMedia(kind) {
  const spec = KINDS[kind]
  return async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' })
      // The declared type was checked by multer; this checks what the bytes really are.
      const realType = sniffType(req.file.buffer)
      if (!realType || !IMAGE_TYPES.includes(realType)) {
        return res.status(400).json({ success: false, message: 'That file is not a valid JPEG, PNG or WebP image' })
      }
      const { url } = await uploadFile(spec.folder, req.user.id, { buffer: req.file.buffer, mimetype: realType })
      res.status(201).json({ success: true, message: `${spec.label} uploaded successfully`, data: { url } })
    } catch (err) {
      next(err)
    }
  }
}

// Removes a file that nothing points at (an upload that was never saved, or one taken
// out again before saving). A picture still used by the live page or the draft is left
// alone: it goes when the change that drops it is saved or published.
function removeMedia(kind) {
  const spec = KINDS[kind]
  return async (req, res, next) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : ''
      const parsed = parseUpload(url)
      if (!parsed || parsed.folder !== spec.folder || parsed.owner !== req.user.id) {
        return res.status(400).json({ success: false, message: `That is not one of your ${spec.label.toLowerCase()}s` })
      }
      const profile = await prisma.profile.findUnique({ where: { user_id: req.user.id }, select: { business: true, draft: true } })
      const inUse = referencedMedia(profile).has(url)
      if (!inUse) await deleteFile(url)
      res.status(200).json({
        success: true,
        message: inUse ? `${spec.label} is still in use and was kept` : `${spec.label} removed successfully`,
        data: { deleted: !inUse },
      })
    } catch (err) {
      next(err)
    }
  }
}

module.exports = { uploadMedia, removeMedia }
