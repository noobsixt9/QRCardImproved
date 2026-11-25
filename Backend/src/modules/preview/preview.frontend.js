/*
 * Optional single-server mode: this API also serves the built site.
 *
 * Active only when FRONTEND_DIST points at a folder holding the built index.html (for example
 * FRONTEND_DIST=../Frontend/dist). Unset, mountFrontend does nothing at all and the API
 * behaves exactly as before.
 *
 * When active:
 *   - files of the build (assets, favicon, og.png) are served as they are;
 *   - /u/:username, /s/:username, /n/:username and /v/:username answer with index.html whose
 *     generic title and og: tags are replaced by that profile's, so a shared link previews as
 *     the person. The page itself is the same single-page site for everyone;
 *   - /blog and /blog/:slug answer the same way with the blog's or the article's tags;
 *   - any other page address gets index.html unchanged (the site's own router takes over).
 * /api, /uploads and /health are never answered here. Nothing is recorded and no cookie is set.
 */
const fs = require('fs')
const path = require('path')
const express = require('express')
const { loadPreview, loadBlogPreview, cacheControl } = require('./preview.service')
const { injectTagsIntoIndex, ENTRY_KINDS } = require('./preview.tags')
const { previewLimiter } = require('./preview.routes')

const RESERVED = /^\/(?:api|uploads|health)(?:\/|$)/i

// The site's own pages need what a static host would give them: no API-style content policy
// (it would block the page's inline theme script and third-party sign-in), and popups allowed
// to talk back (Google sign-in). The API's own responses keep the strict headers.
function relaxPageHeaders(res) {
  res.removeHeader('Content-Security-Policy')
  res.removeHeader('Cross-Origin-Opener-Policy')
}

function resolveDist() {
  const configured = String(process.env.FRONTEND_DIST || '').trim()
  if (!configured) return null
  const dist = path.resolve(process.cwd(), configured)
  const indexFile = path.join(dist, 'index.html')
  if (!fs.existsSync(indexFile)) {
    console.warn(`FRONTEND_DIST is set but ${indexFile} does not exist: the site is not being served by this API.`)
    return null
  }
  return { dist, indexFile }
}

// index.html, re-read only when the build on disk changes.
function indexReader(indexFile) {
  let cached = { mtimeMs: -1, html: '' }
  return () => {
    const { mtimeMs } = fs.statSync(indexFile)
    if (mtimeMs !== cached.mtimeMs) cached = { mtimeMs, html: fs.readFileSync(indexFile, 'utf8') }
    return cached.html
  }
}

function sendPage(res, status, html, cache) {
  relaxPageHeaders(res)
  res.status(status)
  res.set('Content-Type', 'text/html; charset=utf-8')
  res.set('Cache-Control', cache)
  res.send(html)
}

/** Mounts the site on `app` when FRONTEND_DIST is set. Returns true when it did. */
function mountFrontend(app) {
  const found = resolveDist()
  if (!found) return false
  const readIndex = indexReader(found.indexFile)

  const skipReserved = (handler) => (req, res, next) => (RESERVED.test(req.path) ? next() : handler(req, res, next))

  app.use(
    skipReserved(
      express.static(found.dist, {
        index: false,
        dotfiles: 'ignore',
        setHeaders(res, filePath) {
          if (filePath.endsWith('.html')) {
            relaxPageHeaders(res)
            res.setHeader('Cache-Control', 'no-cache')
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            // Built files carry a content hash in their name, so they never change.
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600')
          }
        },
      }),
    ),
  )

  app.get(`/:kind(${ENTRY_KINDS.join('|')})/:username`, previewLimiter, async (req, res, next) => {
    try {
      const { status, tags } = await loadPreview(req.params.username, req)
      // A person still gets the working site on a failed lookup; only a missing profile is a 404.
      if (status === 503) return sendPage(res, 200, readIndex(), 'no-store')
      sendPage(res, status, injectTagsIntoIndex(readIndex(), tags), cacheControl(status))
    } catch (err) {
      next(err)
    }
  })

  // The blog's index and articles: index.html with that page's tags (published posts only).
  const blogPage = async (req, res, next) => {
    try {
      const { status, tags } = await loadBlogPreview(req.params.slug, req)
      if (status === 503) return sendPage(res, 200, readIndex(), 'no-store')
      sendPage(res, status, injectTagsIntoIndex(readIndex(), tags), cacheControl(status))
    } catch (err) {
      next(err)
    }
  }
  app.get('/blog', previewLimiter, blogPage)
  app.get('/blog/:slug', previewLimiter, blogPage)

  // Every other page address belongs to the site's own router. A missing file (anything with
  // an extension) is left to the API's 404 instead of being answered with a page.
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || RESERVED.test(req.path)) return next()
    // No page address has a dot in it, so /.env, /../x and /missing.js all fall through.
    if (req.path.includes('.') || !req.accepts('html')) return next()
    try {
      // The app, the admin panel, sign-in and one-time-link pages are not for search engines
      // (modules/site/robots.js); public pages carry no such header.
      if (require('../site/robots').pageIsPrivate(req)) res.set('X-Robots-Tag', 'noindex')
      sendPage(res, 200, readIndex(), 'no-cache')
    } catch (err) {
      next(err)
    }
  })

  console.log(`Serving the built site from ${found.dist}`)
  return true
}

module.exports = { mountFrontend }
