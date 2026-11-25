/*
 * Loads what a link preview needs for one request. Read-only: it uses the same public read as
 * the profile page (getPublicProfile), which records no scan or visit, and passes no access
 * token, so a number shared "on request" is never part of it.
 */
const { buildProfileTags, genericTags, normalizeOrigin, USERNAME_PATTERN, blogIndexTags, buildBlogPostTags, isBlogSlug } = require('./preview.tags')
const { surfaceUrl } = require('../../config/surfaces')

// The address the request itself arrived on ("trust proxy" in app.js makes this the public one).
function requestOrigin(req) {
  const host = String(req?.get?.('host') || '')
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return ''
  return normalizeOrigin(`${req.protocol === 'https' ? 'https' : 'http'}://${host}`)
}

/**
 * The public site address, which every canonical address in a preview is built on: SITE_URL
 * (or the older CLIENT_BASE_URL) when set, otherwise where the request arrived. Public
 * profiles live on the site surface only, never on the app or admin address.
 */
function siteOrigin(req) {
  return normalizeOrigin(surfaceUrl('site')) || requestOrigin(req)
}

/** Where a relative upload path lives: the API's own address. Stored photo addresses are normally absolute already. */
function assetOrigin(req) {
  return normalizeOrigin(process.env.APP_BASE_URL) || requestOrigin(req)
}

/**
 * Resolves { status, tags } for a username.
 *   200  a public profile: its own tags (generic site tags for a card its team switched off)
 *   404  missing, not public or deactivated (one answer for all three): generic site tags
 *   503  the lookup itself failed: generic site tags, so a share still shows something sensible
 */
async function loadPreview(username, req) {
  const origins = { siteOrigin: siteOrigin(req), assetOrigin: assetOrigin(req) }
  const name = String(username || '')
  if (!USERNAME_PATTERN.test(name)) return { status: 404, tags: genericTags(origins) }

  try {
    // Required here, not at the top, so the tag builder and its tests never open the database.
    const { getPublicProfile } = require('../profile/profile.service')
    const profile = await getPublicProfile(name)
    // A card its team switched off: nothing about the person, and nothing to index.
    if (profile?.inactive) return { status: 200, tags: genericTags(origins) }
    return { status: 200, tags: buildProfileTags(profile, origins) }
  } catch (err) {
    if (err?.status === 404) return { status: 404, tags: genericTags(origins) }
    console.error('Link preview lookup failed:', err?.message || err)
    return { status: 503, tags: genericTags(origins) }
  }
}

/**
 * Resolves { status, tags } for a blog address: the index when `slug` is empty, otherwise one
 * post. Only a PUBLISHED post has tags of its own; a draft or an unknown slug is a 404 with
 * the generic site tags, and a failed lookup a 503 with them.
 */
async function loadBlogPreview(slug, req) {
  const origins = { siteOrigin: siteOrigin(req), assetOrigin: assetOrigin(req) }
  if (slug === undefined || slug === null || slug === '') return { status: 200, tags: blogIndexTags(origins) }
  if (!isBlogSlug(String(slug))) return { status: 404, tags: genericTags(origins) }
  try {
    // Required here, not at the top, so the tag builder and its tests never open the database.
    const post = await require('../blog/blog.service').getPublishedSummary(String(slug))
    if (!post) return { status: 404, tags: genericTags(origins) }
    return { status: 200, tags: buildBlogPostTags(post, origins) }
  } catch (err) {
    console.error('Blog link preview lookup failed:', err?.message || err)
    return { status: 503, tags: genericTags(origins) }
  }
}

// Short, so an edited or unpublished profile stops showing its old preview within minutes.
function cacheControl(status) {
  if (status === 200) return 'public, max-age=300'
  if (status === 404) return 'public, max-age=60'
  return 'no-store'
}

module.exports = { loadPreview, loadBlogPreview, siteOrigin, assetOrigin, requestOrigin, cacheControl }
