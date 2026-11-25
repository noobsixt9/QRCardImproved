const { PUBLIC_URL } = require('../../config/storage')
const { deleteFile } = require('../../utils/storageService')

/*
 * Uploaded pictures that live inside the `business` JSON: a photo per item
 * (`items[].image_url`) and the photo gallery (`gallery[].url`). The file is
 * stored the moment it is chosen; its address then travels with the rest of
 * `business` through draft and publish. Nothing here touches the database.
 */

const ITEM_PHOTO_FOLDER = 'item-photos'
const GALLERY_FOLDER = 'gallery'
const MAX_ITEM_PHOTOS = 8
const MAX_GALLERY = 8
const MAX_CAPTION = 80

// "<user id>-<time>-<random>.<ext>", exactly as storageService names a file.
const FILE_NAME = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d{10,16}-[0-9a-f]{12}\.(jpg|png|webp)$/

// The two addresses a stored file can have: the bucket, or this server's own /uploads.
function uploadBases() {
  const bases = []
  if (PUBLIC_URL) bases.push(`${String(PUBLIC_URL).replace(/\/+$/, '')}/`)
  if (process.env.APP_BASE_URL) bases.push(`${process.env.APP_BASE_URL.replace(/\/+$/, '')}/uploads/`)
  return bases
}

/**
 * { folder, owner } when `url` is, character for character, an address this server
 * hands out for an image in one of the two folders. Null for anything else, so an
 * outside link, another folder or a path with extra segments never passes.
 */
function parseUpload(url) {
  if (typeof url !== 'string' || url.length > 500) return null
  for (const base of uploadBases()) {
    if (!url.startsWith(base)) continue
    const [folder, name, ...rest] = url.slice(base.length).split('/')
    if (rest.length || (folder !== ITEM_PHOTO_FOLDER && folder !== GALLERY_FOLDER)) continue
    const match = FILE_NAME.exec(name || '')
    if (match) return { folder, owner: match[1] }
  }
  return null
}

// The same naming for the files a profile keeps outside `business` (photo, payment QR, CV, brochure).
const OWNED_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-\d{10,16}-[0-9a-f]{12}\.(jpg|png|webp|pdf)$/

/**
 * True when `url` is, character for character, an address this server hands out for a file
 * that `userId` uploaded into `folder`. A file's name starts with its uploader's id, so this
 * is how a stored address is tied to one account: nobody can point their profile at, and
 * then have the server delete, a file that belongs to someone else.
 */
function isOwnUpload(url, folder, userId) {
  if (typeof url !== 'string' || url.length > 500 || !userId) return false
  for (const base of uploadBases()) {
    if (!url.startsWith(base)) continue
    const [inFolder, name, ...rest] = url.slice(base.length).split('/')
    if (rest.length || inFolder !== folder) continue
    const match = OWNED_FILE.exec(name || '')
    if (match && match[1] === String(userId).toLowerCase()) return true
  }
  return false
}

/** True when `url` names a file kept by this server (in any folder), whoever uploaded it. */
function isStoredUpload(url) {
  return typeof url === 'string' && uploadBases().some((base) => url.startsWith(base))
}

const isUploadIn = (url, folder) => parseUpload(url)?.folder === folder
const isItemPhotoUrl = (url) => isUploadIn(url, ITEM_PHOTO_FOLDER)
const isGalleryUrl = (url) => isUploadIn(url, GALLERY_FOLDER)

/** Every uploaded picture a business object points at. */
function mediaUrls(business) {
  if (!business || typeof business !== 'object' || Array.isArray(business)) return []
  const urls = []
  for (const item of Array.isArray(business.items) ? business.items : []) {
    if (item && typeof item.image_url === 'string' && item.image_url) urls.push(item.image_url)
  }
  for (const photo of Array.isArray(business.gallery) ? business.gallery : []) {
    if (photo && typeof photo.url === 'string' && photo.url) urls.push(photo.url)
  }
  return urls
}

/** Pictures in use by a profile row: what is live and what waits in its draft. */
function referencedMedia(profile) {
  return new Set([...mediaUrls(profile?.business), ...mediaUrls(profile?.draft?.business)])
}

/** The pictures in `business` that were not uploaded by this user. */
function foreignMedia(userId, business) {
  return mediaUrls(business).filter((url) => parseUpload(url)?.owner !== userId)
}

/** Files `before` used and `after` no longer does, limited to this user's own uploads. */
function droppedMedia(userId, before, after) {
  const kept = referencedMedia(after)
  return [...referencedMedia(before)].filter((url) => !kept.has(url) && parseUpload(url)?.owner === userId)
}

/**
 * Deletes the pictures a write stopped using. Called after the row is stored; a
 * failure here leaves a stray file behind but never fails the save.
 */
async function cleanupMedia(userId, before, after) {
  for (const url of droppedMedia(userId, before, after)) {
    try {
      await deleteFile(url)
    } catch (err) {
      console.warn('Unused business picture could not be deleted:', err.message)
    }
  }
}

module.exports = {
  ITEM_PHOTO_FOLDER,
  GALLERY_FOLDER,
  MAX_ITEM_PHOTOS,
  MAX_GALLERY,
  MAX_CAPTION,
  parseUpload,
  isItemPhotoUrl,
  isOwnUpload,
  isStoredUpload,
  isGalleryUrl,
  mediaUrls,
  referencedMedia,
  foreignMedia,
  droppedMedia,
  cleanupMedia,
}
