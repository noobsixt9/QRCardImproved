const multer = require('multer')
const guard = require('./uploadGuard')

const MB = 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function fileTypeError(message) {
  const err = new Error(message)
  err.status = 400
  return err
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only JPEG, PNG, and WebP are allowed'))
    }
  },
})

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only PDF files are allowed'))
    }
  },
})

// The print-ready artwork of a team order, uploaded by an admin. Print PDFs with bleed and
// embedded images are far larger than a CV, so this one route has its own cap.
const ARTWORK_MAX_MB = 20
const artworkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ARTWORK_MAX_MB * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only PDF files are allowed'))
    }
  },
})

// A photo of a paper visiting card. Held in memory only, to be read and then dropped.
const cardPhotoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only JPEG, PNG, and WebP are allowed'))
    }
  },
})

// A photo or screenshot of a bank transfer slip.
const PROOF_MAX_MB = 5
const proofUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROOF_MAX_MB * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only JPEG, PNG, and WebP images are allowed'))
    }
  },
})

// A photo for a business profile's gallery.
const GALLERY_MAX_MB = 3
const galleryUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: GALLERY_MAX_MB * MB, files: 1, fields: 10, parts: 12, fieldNameSize: 100, fieldSize: 64 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (IMAGE_TYPES.includes(file.mimetype)) {
      cb(null, true)
    } else {
      cb(fileTypeError('Invalid file type. Only JPEG, PNG, and WebP images are allowed'))
    }
  },
})

/**
 * Runs a multer instance for one file and turns its errors into clean 400 replies
 * (too large, wrong type, wrong field name) instead of letting them reach the 500 path.
 */
function singleFile(instance, field, maxMb) {
  const handler = instance.single(field)
  // Every instance that takes PDFs is named here; anything else is checked as an image.
  const kind = instance === pdfUpload || instance === artworkUpload ? 'pdf' : 'image'
  return (req, res, next) => {
    handler(req, res, (err) => {
      if (!err) {
        if (!req.file) return next()
        // The name, the real content and the declared type are checked, and images are
        // re-encoded, before any route sees the file (middleware/uploadGuard.js).
        return guard.guardFile(req.file, kind)
          .then((clean) => { req.file = clean; next() })
          .catch((problem) => {
            if (problem.status === 400) return res.status(400).json({ success: false, message: problem.message, code: problem.code })
            console.error('Upload check failed:', problem)
            return res.status(400).json({ success: false, message: 'The file could not be checked. Please try a different file' })
          })
      }

      let message = err.message || 'Upload failed'
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') message = `File is too large. The limit is ${maxMb} MB`
        else if (err.code === 'LIMIT_UNEXPECTED_FILE') message = `Unexpected file field. Send one file in the "${field}" field`
        else if (err.code === 'LIMIT_FILE_COUNT') message = 'Send one file at a time'
        else message = 'Upload failed. Please try again with a different file'
      } else if (err.status !== 400) {
        // Malformed multipart bodies and similar: still the client's mistake.
        message = 'Upload failed. The request was not a valid file upload'
      }
      return res.status(400).json({ success: false, message })
    })
  }
}

// What the file really is, judged by its first bytes (one implementation, in uploadGuard.js).
const sniffType = guard.sniffType

module.exports = upload
module.exports.pdfUpload = pdfUpload
module.exports.artworkUpload = artworkUpload
module.exports.ARTWORK_MAX_MB = ARTWORK_MAX_MB
module.exports.proofUpload = proofUpload
module.exports.PROOF_MAX_MB = PROOF_MAX_MB
module.exports.cardPhotoUpload = cardPhotoUpload
module.exports.singleFile = singleFile
module.exports.sniffType = sniffType
module.exports.IMAGE_TYPES = IMAGE_TYPES
module.exports.galleryUpload = galleryUpload
module.exports.GALLERY_MAX_MB = GALLERY_MAX_MB
