/*
 * The public blog. No sign-in; published posts only (blog.service.js filters on the status
 * in every query). Rate limited with the public limiter.
 *
 *   GET /api/blog              ?page=&tag=   published posts, newest first, 10 a page, no bodies
 *   GET /api/blog/tags                       tags of published posts with their counts
 *   GET /api/blog/:slug                      one published post with its bodies and neighbours;
 *                                            a draft or an unknown slug is the same 404
 *   GET /api/site/sitemap.xml                (siteRouter) the landing page, legal pages, blog
 *                                            index and published posts, on the site address
 */
const express = require('express')
const { publicLimiter } = require('../../middleware/rateLimiter')
const blog = require('./blog.service')
const { publicListSchema, buildSitemap } = require('./blog.rules')

const router = express.Router()

// A refusal the service made on purpose (a 404) is answered here; anything else is the error handler's.
const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) return res.status(err.status).json({ success: false, message: err.message })
    next(err)
  }
}
const ok = (res, data) => res.json({ success: true, data })

// Public content, the same for everyone: a browser or a proxy may keep it briefly. Not set on
// a request that carries a sign-in (app.js marks those no-store).
function cacheBriefly(req, res, seconds) {
  if (!req.headers.authorization) res.set('Cache-Control', `public, max-age=${seconds}`)
}

router.get('/', publicLimiter, handle(async (req, res) => {
  const query = publicListSchema.safeParse(req.query)
  if (!query.success) return res.status(400).json({ success: false, message: 'Invalid page or tag' })
  ok(res, await blog.listPublished({ page: query.data.page || 1, tag: query.data.tag }))
}))

router.get('/tags', publicLimiter, handle(async (_req, res) => ok(res, { tags: await blog.listTags() })))

router.get('/:slug', publicLimiter, handle(async (req, res) => {
  const data = await blog.getPublished(req.params.slug)
  cacheBriefly(req, res, 120)
  ok(res, data)
}))

const siteRouter = express.Router()

siteRouter.get('/sitemap.xml', publicLimiter, handle(async (req, res) => {
  // Required here so this file does not pull the preview module in before it is needed.
  const { siteOrigin } = require('../preview/preview.service')
  const xml = buildSitemap(siteOrigin(req), await blog.listForSitemap())
  cacheBriefly(req, res, 600)
  res.type('application/xml').send(xml)
}))

module.exports = router
module.exports.siteRouter = siteRouter
