/*
 * The blog's rules, with no database and no request in them (tested in blog.rules.test.js):
 * slugs, tags, what an admin may send, what the public may read, reading time and the sitemap.
 *
 * A post's text is Markdown, a limited safe subset. The server stores it as text and never
 * turns it into HTML: the site renders it to React elements (Frontend/src/lib/markdown.js).
 */
const crypto = require('crypto')
const { z } = require('zod')

const TITLE_MAX = 120
const EXCERPT_MAX = 300
const BODY_MAX = 60000
const SLUG_MAX = 80
const MAX_TAGS = 8
const TAG_MAX = 24
const PAGE_SIZE = 10
const STATUSES = ['DRAFT', 'PUBLISHED']
// Words a minute used for the reading time, in both languages.
const WORDS_PER_MINUTE = 200

// Addresses the site itself uses under /blog or that would read as something else.
const RESERVED_SLUGS = [
  'new', 'tags', 'tag', 'admin', 'edit', 'page', 'feed', 'rss', 'sitemap', 'api', 'images', 'image', 'draft', 'drafts',
  'preview', 'search', 'index', 'null', 'undefined', 'blog', 'post', 'posts',
]

// Lowercase a-z, 0-9 and single hyphens between them. No nested repetition: linear to test.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function isValidSlug(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= SLUG_MAX && SLUG_PATTERN.test(value)
}
const isReservedSlug = (value) => RESERVED_SLUGS.includes(value)

/**
 * "How to Make a Card (Step by Step)" → "how-to-make-a-card-step-by-step". Accents are
 * dropped (é → e); anything that is not a-z or 0-9 becomes a hyphen. '' when nothing ASCII
 * is left (a title written only in Nepali).
 */
function slugify(title) {
  const ascii = String(title ?? '')
    .slice(0, 400)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
  let out = ''
  let gap = false
  for (const ch of ascii) {
    const ok = (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')
    if (ok) {
      if (gap && out) out += '-'
      out += ch
      gap = false
      if (out.length >= SLUG_MAX) break
    } else {
      gap = true
    }
  }
  return out.slice(0, SLUG_MAX).replace(/-+$/, '')
}

const shortId = () => crypto.randomBytes(4).toString('hex')

/** The slug for a new post from its title: the ASCII slug, or "post-<short id>" when there is none or it is reserved. */
function slugFromTitle(title, makeId = shortId) {
  const slug = slugify(title)
  if (!slug || slug.length < 3 || isReservedSlug(slug)) return `post-${makeId()}`
  return slug
}

/** "base", "base-2", "base-3" …, each cut so it still fits in SLUG_MAX. */
function slugCandidate(base, attempt) {
  if (attempt <= 1) return base
  const suffix = `-${attempt}`
  return `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`
}

/* ── Tags ─────────────────────────────────────────────────────────────────────────────────── */

// Letters (any script, with their marks), digits, spaces and hyphens.
const TAG_PATTERN = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} -]*$/u

const tidyTag = (value) => String(value ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()

/** Stored tags as a clean list, whatever the JSON column holds. */
function readTags(value) {
  if (!Array.isArray(value)) return []
  return value.filter((tag) => typeof tag === 'string' && tag && tag.length <= TAG_MAX).slice(0, MAX_TAGS)
}

/* ── What an admin may send ───────────────────────────────────────────────────────────────── */

// Text as typed: line endings made "\n", NUL and the other control characters removed (tab and newline stay).
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const cleanMultiline = (value) => value.replace(/\r\n?/g, '\n').replace(CONTROL, '')
const cleanLine = (value) => cleanMultiline(value).replace(/\s+/g, ' ').trim()

const line = (label, max) =>
  z.string({ required_error: `${label} is required`, invalid_type_error: `${label} must be text` })
    .max(max * 4, `${label} must be ${max} characters or fewer`)
    .transform(cleanLine)
    .refine((v) => v.length <= max, { message: `${label} must be ${max} characters or fewer` })

const optionalLine = (label, max) =>
  line(label, max).nullable().optional().transform((v) => (v === undefined ? undefined : v || null))

const bodyText = (label) =>
  z.string({ invalid_type_error: `${label} must be text` })
    .max(BODY_MAX, `${label} must be ${BODY_MAX.toLocaleString('en-US')} characters or fewer`)
    .transform((v) => cleanMultiline(v).replace(/[ \t]+$/gm, '').replace(/^\n+|\s+$/g, ''))

const slugField = z
  .string({ invalid_type_error: 'Slug must be text' })
  .trim()
  .max(SLUG_MAX, `Slug must be ${SLUG_MAX} characters or fewer`)
  .refine(isValidSlug, { message: 'Slug may only hold lowercase letters, digits and single hyphens' })
  .refine((v) => !isReservedSlug(v), { message: 'That slug is reserved. Choose another' })

const tagsField = z
  .array(
    z.string({ invalid_type_error: 'Each tag must be text' })
      .max(TAG_MAX * 4, `A tag must be ${TAG_MAX} characters or fewer`)
      .transform(tidyTag)
      .refine((v) => v.length > 0, { message: 'A tag cannot be empty' })
      .refine((v) => v.length <= TAG_MAX, { message: `A tag must be ${TAG_MAX} characters or fewer` })
      .refine((v) => TAG_PATTERN.test(v), { message: 'A tag may only hold letters, digits, spaces and hyphens' }),
    { invalid_type_error: 'Tags must be a list' },
  )
  .max(MAX_TAGS * 2, `A post can have up to ${MAX_TAGS} tags`)
  .transform((tags) => [...new Set(tags)])
  .refine((tags) => tags.length <= MAX_TAGS, { message: `A post can have up to ${MAX_TAGS} tags` })

const coverField = z.string({ invalid_type_error: 'Cover must be an address' }).trim().max(500, 'Cover address is too long').nullable().optional().transform((v) => (v === undefined ? undefined : v || null))

const fields = {
  title: line('Title', TITLE_MAX).refine((v) => v.length > 0, { message: 'Title is required' }),
  title_ne: optionalLine('Nepali title', TITLE_MAX),
  excerpt: optionalLine('Excerpt', EXCERPT_MAX),
  excerpt_ne: optionalLine('Nepali excerpt', EXCERPT_MAX),
  body: bodyText('Body'),
  body_ne: bodyText('Nepali body').nullable().optional().transform((v) => (v === undefined ? undefined : v || null)),
  cover_url: coverField,
  tags: tagsField,
  slug: slugField,
}

/** POST /api/admin/blog. Only the title is required: a draft may be saved before it is written. */
const createPostSchema = z
  .object({ ...fields, body: fields.body.optional().transform((v) => v ?? ''), tags: fields.tags.optional().transform((v) => v ?? []), slug: fields.slug.optional() })
  .strict()

/** PUT /api/admin/blog/:id. Any of the fields; at least one. Status changes have their own routes. */
const updatePostSchema = z
  .object({ ...fields, title: fields.title.optional(), body: fields.body.optional(), tags: fields.tags.optional(), slug: fields.slug.optional() })
  .strict()
  .refine((data) => Object.values(data).some((v) => v !== undefined), { message: 'Send at least one field to change' })

const pageNumber = z.preprocess((v) => (v === undefined || v === '' ? undefined : Number(v)), z.number().int().min(1).max(100000).optional())
const text = (max) => z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined), z.string().max(max).optional())

const adminListSchema = z.object({
  status: z.preprocess((v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : undefined), z.enum(STATUSES, { message: 'Status must be DRAFT or PUBLISHED' }).optional()),
  q: text(80),
  page: pageNumber,
})

const publicListSchema = z.object({
  tag: z.preprocess((v) => (typeof v === 'string' && v.trim() ? tidyTag(v) : undefined), z.string().max(TAG_MAX).optional()),
  page: pageNumber,
})

/** Why a post cannot be published yet, or '' when it can. */
function publishProblem(post) {
  if (!String(post?.title || '').trim()) return 'Add a title before publishing'
  if (!String(post?.body || '').trim()) return 'Write the article before publishing'
  if (!isValidSlug(post?.slug) || isReservedSlug(post?.slug)) return 'Give the post a valid slug before publishing'
  return ''
}

/* ── Reading time ─────────────────────────────────────────────────────────────────────────── */

/**
 * Words in a Markdown text. A word is a run of characters between whitespace that holds at
 * least one letter or digit of any script, so Nepali (written with spaces between words) is
 * counted the same way as English, and "##", "---", "।" or "*" alone count as nothing.
 * An image or link address is not counted; link text is.
 */
function countWords(markdown) {
  const source = String(markdown ?? '')
  let count = 0
  let inWord = false
  let hasLetter = false
  let skipping = false // inside "](…)" : an address, not prose
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i]
    if (skipping) {
      if (ch === ')' || ch === '\n') skipping = false
      continue
    }
    if (ch === ']' && source[i + 1] === '(') {
      skipping = true
      if (inWord && hasLetter) count += 1
      inWord = false
      hasLetter = false
      i += 1
      continue
    }
    const space = ch === ' ' || ch === '\n' || ch === '\t' || ch === ' ' || ch === '　'
    if (space) {
      if (inWord && hasLetter) count += 1
      inWord = false
      hasLetter = false
    } else {
      inWord = true
      if (!hasLetter && isWordChar(ch)) hasLetter = true
    }
  }
  if (inWord && hasLetter) count += 1
  return count
}

const WORD_CHAR = /[\p{L}\p{N}]/u
function isWordChar(ch) {
  const code = ch.charCodeAt(0)
  if (code < 128) return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
  return WORD_CHAR.test(ch)
}

/** Whole minutes to read `words` words, never less than 1 for a text that has any. 0 for none. */
function minutesForWords(words) {
  return words > 0 ? Math.max(1, Math.round(words / WORDS_PER_MINUTE)) : 0
}
const readingMinutes = (markdown) => minutesForWords(countWords(markdown))

/* ── What the public may read ─────────────────────────────────────────────────────────────── */

const iso = (value) => (value instanceof Date ? value.toISOString() : value || null)
const isPublished = (post) => Boolean(post) && post.status === 'PUBLISHED' && Boolean(post.published_at)

/** One post in the public list: no body. `post` needs body/body_ne only for the reading time. */
function toPublicCard(post) {
  return {
    slug: post.slug,
    title: post.title,
    title_ne: post.title_ne || null,
    excerpt: post.excerpt || null,
    excerpt_ne: post.excerpt_ne || null,
    cover_url: post.cover_url || null,
    tags: readTags(post.tags),
    published_at: iso(post.published_at),
    reading_minutes: readingMinutes(post.body),
    reading_minutes_ne: post.body_ne ? readingMinutes(post.body_ne) : null,
  }
}

/** One published post in full. */
function toPublicPost(post) {
  return { ...toPublicCard(post), body: post.body, body_ne: post.body_ne || null, updated_at: iso(post.updated_at) }
}

/** The two neighbours shown under an article. */
// The Nepali title is given only when the whole article can be read in Nepali.
const toNeighbour = (post) => (post ? { slug: post.slug, title: post.title, title_ne: (post.body_ne && post.title_ne) || null } : null)

/** Tags of published posts with how many posts carry each, most used first. */
function countTags(posts) {
  const counts = new Map()
  for (const post of posts) for (const tag of new Set(readTags(post.tags))) counts.set(tag, (counts.get(tag) || 0) + 1)
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
}

/* ── Sitemap ──────────────────────────────────────────────────────────────────────────────── */

function escapeXml(value) {
  return String(value ?? '')
    // Characters XML 1.0 does not allow at all.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// The site's own pages that anyone may open. Public profiles are deliberately not listed.
const STATIC_PAGES = ['/', '/blog', '/contact', '/privacy', '/terms']

/**
 * The sitemap: the landing page, the legal pages, the blog index and every published post,
 * all on the site address. `posts` are { slug, updated_at, published_at }; a post whose slug
 * is not a valid one is left out.
 */
function buildSitemap(siteOrigin, posts = []) {
  const origin = String(siteOrigin || '').replace(/\/+$/, '')
  const entries = STATIC_PAGES.map((path) => ({ loc: `${origin}${path}` }))
  for (const post of posts) {
    if (!isValidSlug(post?.slug)) continue
    const when = post.updated_at || post.published_at
    const date = when ? new Date(when) : null
    entries.push({ loc: `${origin}/blog/${post.slug}`, lastmod: date && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : '' })
  }
  const body = entries
    .map((entry) => `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>${entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : ''}\n  </url>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}

/* ── Images ───────────────────────────────────────────────────────────────────────────────── */

const BLOG_FOLDER = 'blog'
// "<admin id>-<time>-<random>.<ext>", exactly as storageService names a file.
const BLOG_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-\d{10,16}-[0-9a-f]{12}\.(?:jpg|png|webp)$/

/**
 * True when `url` is, character for character, an address this server hands out for a blog
 * image. `bases` are the addresses stored files live under, each ending in "/".
 */
function isBlogImageUrl(url, bases) {
  if (typeof url !== 'string' || url.length > 500) return false
  for (const base of bases || []) {
    if (!base || !url.startsWith(base)) continue
    const [folder, name, ...rest] = url.slice(base.length).split('/')
    if (!rest.length && folder === BLOG_FOLDER && BLOG_FILE.test(name || '')) return true
  }
  return false
}

module.exports = {
  TITLE_MAX, EXCERPT_MAX, BODY_MAX, SLUG_MAX, MAX_TAGS, TAG_MAX, PAGE_SIZE, STATUSES, WORDS_PER_MINUTE, RESERVED_SLUGS, BLOG_FOLDER,
  isValidSlug, isReservedSlug, slugify, slugFromTitle, slugCandidate,
  tidyTag, readTags,
  createPostSchema, updatePostSchema, adminListSchema, publicListSchema, publishProblem,
  countWords, minutesForWords, readingMinutes,
  isPublished, toPublicCard, toPublicPost, toNeighbour, countTags,
  escapeXml, buildSitemap, STATIC_PAGES,
  isBlogImageUrl,
}
