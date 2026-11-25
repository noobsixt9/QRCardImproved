/*
 * Link preview tags (Open Graph) for public profile addresses.
 *
 * Chat apps (WhatsApp, Viber, Messenger, Facebook) read these tags from the HTML without
 * running JavaScript, so the single-page site alone can only ever show its generic title.
 *
 * Everything in this file is pure: no database, no request, no environment. The only profile
 * values read are the ones in TAG_FIELDS, taken from the PUBLIC profile payload
 * (profile.service.js buildPublicProfile), which has already applied the privacy rules.
 */

const SITE_NAME = 'QRCard'
const GENERIC_TITLE = 'QRCard — The last business card you’ll ever reprint'
const GENERIC_DESCRIPTION =
  'A live profile, two QR codes, and printed cards that stay current long after they leave your hand.'
const DEFAULT_IMAGE_PATH = '/og.png'
const DEFAULT_IMAGE_SIZE = { width: 1200, height: 630 }

const TITLE_MAX = 110
const DESCRIPTION_MAX = 200

// The only profile values a preview may show. Phone, email, address, website and links are not here.
const TAG_FIELDS = ['username', 'full_name', 'job_title', 'company', 'bio', 'avatar_url']

// The short entry addresses and the page itself: /u (page), /s (printed QR), /n (NFC), /v (vCard link).
const ENTRY_KINDS = ['u', 's', 'n', 'v']
const USERNAME_PATTERN = /^[A-Za-z0-9_]{1,40}$/

// Link-preview fetchers that do not run JavaScript. Also the list to adapt for a host rewrite rule.
const CRAWLER_PATTERN =
  /whatsapp|facebookexternalhit|facebot|viber|twitterbot|telegrambot|linkedinbot|slackbot|discordbot|skypeuripreview|pinterest|redditbot|embedly|iframely|vkshare/i

function isCrawler(userAgent) {
  return CRAWLER_PATTERN.test(String(userAgent || ''))
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// One line of plain text: control characters removed, runs of whitespace collapsed.
function cleanText(value) {
  if (typeof value !== 'string') return ''
  // Control characters (and the two Unicode line separators) become spaces, then runs of whitespace collapse.
  const CONTROL = new RegExp('[\\x00-\\x1f\\x7f\\u2028\\u2029]+', 'g')
  return value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim()
}

// Cuts at a word where possible and never through a letter with its marks (Devanagari, emoji).
function truncate(text, max) {
  const graphemes = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment)
  if (graphemes.length <= max) return text
  const cut = graphemes.slice(0, max - 1).join('')
  const lastSpace = cut.lastIndexOf(' ')
  const kept = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut
  return `${kept.replace(/[\s.,;:!?…-]+$/, '')}…`
}

// "https://site.example" from a configured or derived address; '' for anything that is not http(s).
function normalizeOrigin(value) {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : ''
  } catch {
    return ''
  }
}

// An absolute http(s) address for the photo, or '' when there is none that a crawler could fetch.
function absoluteImageUrl(value, assetOrigin) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return ''
  try {
    const url = /^https?:\/\//i.test(raw) ? new URL(raw) : raw.startsWith('/') && !raw.startsWith('//') && assetOrigin ? new URL(raw, assetOrigin) : null
    return url && (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : ''
  } catch {
    return ''
  }
}

function genericTags({ siteOrigin = '' } = {}) {
  const origin = normalizeOrigin(siteOrigin)
  return {
    found: false,
    type: 'website',
    title: GENERIC_TITLE,
    description: GENERIC_DESCRIPTION,
    url: origin ? `${origin}/` : '',
    image: origin ? `${origin}${DEFAULT_IMAGE_PATH}` : '',
    imageWidth: DEFAULT_IMAGE_SIZE.width,
    imageHeight: DEFAULT_IMAGE_SIZE.height,
    imageAlt: SITE_NAME,
    twitterCard: 'summary_large_image',
    username: '',
  }
}

/**
 * The tag values for one profile.
 *
 * `profile` is the public profile payload, or null/undefined when the profile is missing,
 * not public or deactivated: then the generic site tags come back with `found: false`.
 * `siteOrigin` is the public site address; `assetOrigin` is where a relative photo path lives
 * (the API). Values are raw text here: escaping happens when they are rendered.
 */
function buildProfileTags(profile, { siteOrigin = '', assetOrigin = '' } = {}) {
  const username = cleanText(profile?.username)
  if (!profile || typeof profile !== 'object' || !USERNAME_PATTERN.test(username)) {
    return genericTags({ siteOrigin })
  }

  const origin = normalizeOrigin(siteOrigin)
  const name = cleanText(profile.full_name) || `@${username}`
  const job = cleanText(profile.job_title)
  const company = cleanText(profile.company)
  const role = job && company ? `${job} at ${company}` : job || company
  const title = truncate(role ? `${name} — ${role}` : name, TITLE_MAX)

  const bio = cleanText(profile.bio)
  const description = bio
    ? truncate(bio, DESCRIPTION_MAX)
    : `View ${truncate(name, 80)}’s digital visiting card on ${SITE_NAME}.`

  const avatar = absoluteImageUrl(profile.avatar_url, normalizeOrigin(assetOrigin) || origin)
  const generic = genericTags({ siteOrigin })

  return {
    found: true,
    type: 'profile',
    title,
    description,
    url: origin ? `${origin}/u/${encodeURIComponent(username)}` : '',
    image: avatar || generic.image,
    // The size is only known for the site's own default image.
    imageWidth: avatar ? null : generic.imageWidth,
    imageHeight: avatar ? null : generic.imageHeight,
    imageAlt: avatar ? truncate(name, 80) : SITE_NAME,
    // A profile photo is square, so the small card suits it; the default image is a wide banner.
    twitterCard: avatar ? 'summary' : 'summary_large_image',
    username,
  }
}

/* ── The blog (/blog and /blog/:slug on the site) ────────────────────────────────────────── */

const BLOG_TITLE = `${SITE_NAME} Blog — Digital visiting cards and QR codes in Nepal`
const BLOG_DESCRIPTION = 'Guides on digital visiting cards, QR codes for shops and networking at events, written for Nepal.'
const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const isBlogSlug = (value) => typeof value === 'string' && value.length <= 80 && BLOG_SLUG_PATTERN.test(value)

/** The tags for the blog's index page. */
function blogIndexTags({ siteOrigin = '' } = {}) {
  const origin = normalizeOrigin(siteOrigin)
  return { ...genericTags({ siteOrigin }), found: true, title: BLOG_TITLE, description: BLOG_DESCRIPTION, url: origin ? `${origin}/blog` : '' }
}

// The first lines of an article as plain text, for a post with no excerpt. Markdown marks are dropped.
function plainStart(markdown) {
  const start = typeof markdown === 'string' ? markdown.slice(0, 1200) : ''
  return cleanText(start.replace(/!?\[([^\]\n]{0,200})\]\([^)\n]{0,500}\)/g, '$1').replace(/[#>*_`~]+/g, ' '))
}

/**
 * The tag values for one PUBLISHED post: { slug, title, excerpt, body, cover_url, published_at,
 * updated_at }. Null, a draft that reached here by mistake (no published_at) or a bad slug
 * gets the generic site tags with `found: false`. The canonical address is on the site origin.
 */
function buildBlogPostTags(post, { siteOrigin = '', assetOrigin = '' } = {}) {
  const title = cleanText(post?.title)
  if (!post || typeof post !== 'object' || !isBlogSlug(post.slug) || !title || !post.published_at) {
    return genericTags({ siteOrigin })
  }
  const origin = normalizeOrigin(siteOrigin)
  const generic = genericTags({ siteOrigin })
  const cover = absoluteImageUrl(post.cover_url, normalizeOrigin(assetOrigin) || origin)
  const summary = cleanText(post.excerpt) || plainStart(post.body)
  const date = (value) => {
    const when = value ? new Date(value) : null
    return when && !Number.isNaN(when.getTime()) ? when.toISOString() : ''
  }
  return {
    found: true,
    type: 'article',
    title: truncate(`${title} — ${SITE_NAME} Blog`, TITLE_MAX),
    description: summary ? truncate(summary, DESCRIPTION_MAX) : BLOG_DESCRIPTION,
    url: origin ? `${origin}/blog/${post.slug}` : '',
    image: cover || generic.image,
    imageWidth: cover ? null : generic.imageWidth,
    imageHeight: cover ? null : generic.imageHeight,
    imageAlt: cover ? truncate(title, 80) : SITE_NAME,
    twitterCard: 'summary_large_image',
    username: '',
    publishedTime: date(post.published_at),
    modifiedTime: date(post.updated_at),
  }
}

const meta = (attribute, key, value) =>
  value === null || value === undefined || value === '' ? null : `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`

/** The <title>, description, canonical, og: and twitter: lines for a set of tag values, escaped. */
function renderHeadTags(tags, { indent = '    ' } = {}) {
  const lines = [
    `<title>${escapeHtml(tags.title)}</title>`,
    meta('name', 'description', tags.description),
    tags.url ? `<link rel="canonical" href="${escapeHtml(tags.url)}" />` : null,
    // A missing profile should not be indexed under its address.
    tags.found ? null : meta('name', 'robots', 'noindex'),
    meta('property', 'og:type', tags.type),
    meta('property', 'og:site_name', SITE_NAME),
    meta('property', 'og:url', tags.url),
    meta('property', 'og:title', tags.title),
    meta('property', 'og:description', tags.description),
    meta('property', 'og:image', tags.image),
    tags.image ? meta('property', 'og:image:width', tags.imageWidth) : null,
    tags.image ? meta('property', 'og:image:height', tags.imageHeight) : null,
    tags.image ? meta('property', 'og:image:alt', tags.imageAlt) : null,
    tags.found ? meta('property', 'profile:username', tags.username) : null,
    tags.found && tags.type === 'article' ? meta('property', 'article:published_time', tags.publishedTime) : null,
    tags.found && tags.type === 'article' ? meta('property', 'article:modified_time', tags.modifiedTime) : null,
    meta('name', 'twitter:card', tags.twitterCard),
    meta('name', 'twitter:title', tags.title),
    meta('name', 'twitter:description', tags.description),
    meta('name', 'twitter:image', tags.image),
  ]
  return lines.filter(Boolean).map((line) => `${indent}${line}`).join('\n')
}

/**
 * A small complete HTML page carrying the tags. With `redirectTo`, a browser is sent on to
 * that address at once (meta refresh, plus a link for anything that ignores it); a crawler
 * gets the page without it. There is no script and no cookie.
 */
function renderPreviewDocument(tags, { redirectTo = '' } = {}) {
  const target = /^https?:\/\//i.test(redirectTo) ? redirectTo : ''
  const refresh = target ? `    <meta http-equiv="refresh" content="0; url=${escapeHtml(target)}" />\n` : ''
  const link = target
    ? `<p><a href="${escapeHtml(target)}">Continue to ${escapeHtml(tags.found ? tags.title : SITE_NAME)}</a></p>`
    : tags.url
      ? `<p><a href="${escapeHtml(tags.url)}">${escapeHtml(tags.url)}</a></p>`
      : ''
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
${renderHeadTags(tags)}
${refresh}  </head>
  <body>
    <h1>${escapeHtml(tags.title)}</h1>
    <p>${escapeHtml(tags.description)}</p>
    ${link}
  </body>
</html>
`
}

// The lines of the built index.html that the profile's own tags replace.
function isReplaceableTag(tag) {
  const attr = (name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i')) || [])[1] || ''
  if (/^<link\b/i.test(tag)) return attr('rel').toLowerCase() === 'canonical'
  const key = (attr('property') || attr('name')).toLowerCase()
  return key === 'description' || key === 'robots' || /^(og|twitter|profile|article):/.test(key)
}

/**
 * The site's built index.html with its generic title, description, canonical, og: and
 * twitter: lines replaced by the given tags. Everything else (scripts, styles) is untouched.
 */
function injectTagsIntoIndex(indexHtml, tags) {
  const html = String(indexHtml || '')
  const headEnd = html.search(/<\/head\s*>/i)
  if (headEnd === -1) return html

  const marker = '<!--qrcard-preview-tags-->'
  let head = html.slice(0, headEnd)
  let placed = false
  head = head.replace(/[ \t]*<title\b[^>]*>[\s\S]*?<\/title\s*>(?:[ \t]*\r?\n)?/i, () => {
    placed = true
    return `${marker}\n`
  })
  head = head.replace(/[ \t]*<(?:meta|link)\b[^>]*>(?:[ \t]*\r?\n)?/gi, (line) => (isReplaceableTag(line.trim()) ? '' : line))

  const block = renderHeadTags(tags)
  // Function replacers: a "$" in someone's name must not be read as a replacement pattern.
  if (placed) head = head.replace(marker, () => block)
  else head = `${head.replace(/\s*$/, '')}\n${block}\n  `
  return head + html.slice(headEnd)
}

module.exports = {
  SITE_NAME,
  GENERIC_TITLE,
  GENERIC_DESCRIPTION,
  TAG_FIELDS,
  ENTRY_KINDS,
  USERNAME_PATTERN,
  CRAWLER_PATTERN,
  DESCRIPTION_MAX,
  TITLE_MAX,
  isCrawler,
  escapeHtml,
  cleanText,
  truncate,
  normalizeOrigin,
  absoluteImageUrl,
  genericTags,
  buildProfileTags,
  blogIndexTags,
  buildBlogPostTags,
  isBlogSlug,
  BLOG_TITLE,
  BLOG_DESCRIPTION,
  renderHeadTags,
  renderPreviewDocument,
  injectTagsIntoIndex,
}
