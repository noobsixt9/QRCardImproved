/*
 * GET /api/preview/u/:username   (also /s, /n, /v: the short entry addresses)
 *
 * A small HTML page with the profile's link-preview tags. Meant to sit behind a host rule
 * that sends link-preview crawlers here instead of to the single-page site (see the README,
 * "Link Previews"). A crawler gets the tags only. A person's browser is sent straight on to
 * the real page on the site, at the same kind of address it asked for, so a scan still
 * counts as a scan there. Nothing is recorded here and no cookie is set.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const { loadPreview, loadBlogPreview, siteOrigin, cacheControl } = require('./preview.service')
const { renderPreviewDocument, isCrawler, ENTRY_KINDS, USERNAME_PATTERN, isBlogSlug } = require('./preview.tags')

const router = express.Router()

// Each request is one database read. Generous, because a chat app's fetchers share addresses.
const previewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later' },
})

async function sendPreview(req, res, next) {
  try {
    const { kind, username } = req.params
    const { status, tags } = await loadPreview(username, req)

    let redirectTo = ''
    if (!isCrawler(req.get('user-agent'))) {
      const site = siteOrigin(req)
      // An unknown name still goes to the site, which shows its own "not found" page.
      // A profile that was found is sent to its canonical (stored) address, whatever letter case was asked for.
      if (site) redirectTo = USERNAME_PATTERN.test(username) ? `${site}/${kind}/${encodeURIComponent(tags.username || username)}` : `${site}/`
    }

    res.status(status)
    res.set('Content-Type', 'text/html; charset=utf-8')
    res.set('Cache-Control', cacheControl(status))
    // The page differs for crawlers and browsers, so a shared cache must keep them apart.
    res.vary('User-Agent')
    res.send(renderPreviewDocument(tags, { redirectTo }))
  } catch (err) {
    next(err)
  }
}

// GET /api/preview/blog and /api/preview/blog/:slug: the same for the site's blog. A crawler
// gets the article's tags (published posts only); a person is sent on to the page on the site.
async function sendBlogPreview(req, res, next) {
  try {
    const slug = req.params.slug
    const { status, tags } = await loadBlogPreview(slug, req)

    let redirectTo = ''
    if (!isCrawler(req.get('user-agent'))) {
      const site = siteOrigin(req)
      if (site) redirectTo = slug && isBlogSlug(slug) ? `${site}/blog/${slug}` : `${site}/blog`
    }

    res.status(status)
    res.set('Content-Type', 'text/html; charset=utf-8')
    res.set('Cache-Control', cacheControl(status))
    res.vary('User-Agent')
    res.send(renderPreviewDocument(tags, { redirectTo }))
  } catch (err) {
    next(err)
  }
}

router.get('/blog', previewLimiter, sendBlogPreview)
router.get('/blog/:slug', previewLimiter, sendBlogPreview)
router.get(`/:kind(${ENTRY_KINDS.join('|')})/:username`, previewLimiter, sendPreview)

module.exports = router
module.exports.previewLimiter = previewLimiter
