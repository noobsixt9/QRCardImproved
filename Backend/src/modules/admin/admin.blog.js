/*
 * Admin: the site's blog. Mounted at /blog on the admin router by admin.routes.js, which
 * already requires a signed-in admin.
 *
 *   GET    /blog                 ?status=DRAFT|PUBLISHED &q= &page=   every post, newest edit first
 *   POST   /blog                 create a draft; the acting admin is its author
 *   POST   /blog/images          one image (field "file") for a cover or the article → { url }
 *   GET    /blog/:id             one post with both bodies
 *   PUT    /blog/:id             change fields (not the status)
 *   POST   /blog/:id/publish     make it public; the first publication date is kept afterwards
 *   POST   /blog/:id/unpublish   back to a draft
 *   DELETE /blog/:id
 *
 * Images: stored in the public `blog` folder under a name that starts with the uploader's id.
 * An image no post uses any more (a replaced cover, a deleted post) is NOT deleted
 * automatically in this version; it stays in storage.
 */
const express = require('express')
const { parseUuid } = require('../../utils/uuid')
const { validated } = require('./admin.http')
const { singleFile, galleryUpload, GALLERY_MAX_MB, sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { uploadFile } = require('../../utils/storageService')
const blog = require('../blog/blog.service')
const { createPostSchema, updatePostSchema, adminListSchema, BLOG_FOLDER } = require('../blog/blog.rules')

const router = express.Router()
// A refusal the service made on purpose (400, 404, 409) is answered with its own sentence.
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) return res.status(err.status).json({ success: false, message: err.message })
    next(err)
  }
}
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data })

router.get('/', validated(adminListSchema, 'query'), handle(async (req, res) => ok(res, await blog.adminList(req.query))))
router.post('/', validated(createPostSchema), handle(async (req, res) => ok(res, await blog.createPost(req.user.id, req.body), 201)))

// The same image rules as a gallery photo: JPEG, PNG or WebP up to 3 MB, checked and re-encoded by singleFile.
router.post('/images', singleFile(galleryUpload, 'file', GALLERY_MAX_MB), handle(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'No file uploaded' })
  const realType = sniffType(req.file.buffer)
  if (!realType || !IMAGE_TYPES.includes(realType)) {
    return res.status(400).json({ success: false, message: 'That file is not a valid JPEG, PNG or WebP image' })
  }
  const { url } = await uploadFile(BLOG_FOLDER, req.user.id, { buffer: req.file.buffer, mimetype: realType })
  ok(res, { url }, 201)
}))

router.get('/:id', handle(async (req, res) => ok(res, await blog.adminGet(parseUuid(req.params.id)))))
router.put('/:id', validated(updatePostSchema), handle(async (req, res) => ok(res, await blog.updatePost(parseUuid(req.params.id), req.body))))
router.post('/:id/publish', handle(async (req, res) => ok(res, await blog.publishPost(parseUuid(req.params.id)))))
router.post('/:id/unpublish', handle(async (req, res) => ok(res, await blog.unpublishPost(parseUuid(req.params.id)))))
router.delete('/:id', handle(async (req, res) => ok(res, await blog.deletePost(parseUuid(req.params.id)))))

module.exports = router
