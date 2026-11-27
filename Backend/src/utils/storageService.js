const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3')
const { s3, BUCKET, PUBLIC_URL } = require('../config/storage')

const LOCAL_UPLOAD_ROOT = path.join(__dirname, '../../uploads')

// Every folder a file may be stored in. Keys outside these are never written or deleted.
// 'print-files' and 'payment-proofs' are private: stored under unguessable names and only
// handed out by signed-in routes (app.js refuses them under /uploads).
const FOLDERS = ['avatars', 'payment-qr', 'cv', 'print-files', 'payment-proofs', 'item-photos', 'gallery', 'brochure', 'blog', 'qr-logos']
const PRIVATE_FOLDERS = ['print-files', 'payment-proofs']

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
}

function getExtension(mimetype) {
  return EXTENSIONS[mimetype] || 'jpg'
}

// Turns a stored URL back into "<folder>/<filename>". Returns null for anything
// that is not one of our own files, so a crafted URL can never reach another path.
function extractKeyFromUrl(url) {
  if (!url || typeof url !== 'string') return null
  for (const folder of FOLDERS) {
    const marker = `/${folder}/`
    const idx = url.lastIndexOf(marker)
    if (idx === -1) continue
    const filename = url.slice(idx + marker.length)
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename) || filename.includes('..')) return null
    return `${folder}/${filename}`
  }
  return null
}

function localPathFor(key) {
  return path.join(LOCAL_UPLOAD_ROOT, key)
}

async function uploadToS3(key, buffer, contentType) {
  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  )
  return `${PUBLIC_URL}/${key}`
}

async function uploadToLocal(key, buffer) {
  const filePath = localPathFor(key)
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, buffer)
  return `${process.env.APP_BASE_URL}/uploads/${key}`
}

async function deleteFromS3(key) {
  try {
    await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }))
  } catch (err) {
    console.warn('S3 delete failed, falling back to local:', err.message)
  }
}

async function deleteFromLocal(key) {
  const filePath = localPathFor(key)
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath)
  }
}

/**
 * Stores a file in one of the known folders: S3 first, the local uploads/ folder
 * when S3 is not reachable. `file` is a multer memory file ({ buffer, mimetype }).
 *
 * `options.unguessable` names the file with 24 random bytes and nothing else, for
 * files that are only ever handed out by a signed-in route (print files).
 */
async function uploadFile(folder, userId, file, options = {}) {
  if (!FOLDERS.includes(folder)) throw new Error(`Unknown upload folder: ${folder}`)

  const ext = getExtension(file.mimetype)
  const key = options.unguessable
    ? `${folder}/${crypto.randomBytes(24).toString('hex')}.${ext}`
    : `${folder}/${userId}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`

  try {
    const url = await uploadToS3(key, file.buffer, file.mimetype)
    return { url, key }
  } catch (err) {
    console.warn('S3 upload failed, using local storage:', err.message)
    const url = await uploadToLocal(key, file.buffer)
    return { url, key }
  }
}

async function deleteFile(url) {
  const key = extractKeyFromUrl(url)
  if (!key) return

  await deleteFromS3(key)
  await deleteFromLocal(key)
}

/**
 * Reads back a file this service stored. Returns its bytes, or null when the URL is
 * not one of ours or the file is gone.
 */
async function readFile(url) {
  const key = extractKeyFromUrl(url)
  if (!key) return null

  const filePath = localPathFor(key)
  if (fs.existsSync(filePath)) return fs.readFileSync(filePath)

  try {
    const result = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }))
    return Buffer.from(await result.Body.transformToByteArray())
  } catch (err) {
    console.warn('Stored file could not be read:', err.message)
    return null
  }
}

const uploadAvatar = (userId, file) => uploadFile('avatars', userId, file)
const deleteAvatar = (url) => deleteFile(url)

module.exports = {
  uploadFile,
  deleteFile,
  readFile,
  uploadAvatar,
  deleteAvatar,
  extractKeyFromUrl,
  PRIVATE_FOLDERS,
}
