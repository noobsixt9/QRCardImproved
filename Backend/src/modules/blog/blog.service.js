/*
 * The blog against the database. Two halves:
 *   - what anyone may read: PUBLISHED posts only. Every public read here filters on the
 *     status in the query itself, so a draft can never be reached by its slug or a tag.
 *   - what an admin does: write, publish, unpublish, delete (routes in admin/admin.blog.js).
 */
const prisma = require('../../config/db')
const { PUBLIC_URL } = require('../../config/storage')
const rules = require('./blog.rules')

function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

// The two addresses a stored file can have: the bucket, or this server's own /uploads.
function imageBases() {
  const bases = []
  if (PUBLIC_URL) bases.push(`${String(PUBLIC_URL).replace(/\/+$/, '')}/`)
  if (process.env.APP_BASE_URL) bases.push(`${process.env.APP_BASE_URL.replace(/\/+$/, '')}/uploads/`)
  return bases
}
/** Where a blog image may live, for the site's renderer: it shows no picture from anywhere else. */
const imagePrefixes = () => imageBases().map((base) => `${base}${rules.BLOG_FOLDER}/`)

const PUBLISHED = { status: 'PUBLISHED', published_at: { not: null } }
const NEWEST_FIRST = [{ published_at: 'desc' }, { id: 'desc' }]
const CARD_FIELDS = {
  slug: true, title: true, title_ne: true, excerpt: true, excerpt_ne: true, cover_url: true, tags: true,
  published_at: true, body: true, body_ne: true,
}

/* ── Public ───────────────────────────────────────────────────────────────────────────────── */

/** Published posts, newest first, PAGE_SIZE a page, optionally only those carrying `tag`. No bodies. */
async function listPublished({ page = 1, tag } = {}) {
  const where = tag ? { ...PUBLISHED, tags: { array_contains: [tag] } } : PUBLISHED
  const [total, rows] = await Promise.all([
    prisma.blogPost.count({ where }),
    prisma.blogPost.findMany({ where, orderBy: NEWEST_FIRST, skip: (page - 1) * rules.PAGE_SIZE, take: rules.PAGE_SIZE, select: CARD_FIELDS }),
  ])
  return {
    posts: rows.map(rules.toPublicCard),
    page,
    page_size: rules.PAGE_SIZE,
    total,
    has_more: page * rules.PAGE_SIZE < total,
  }
}

/** One published post with its neighbours, or a 404: a draft answers exactly as an unknown slug does. */
async function getPublished(slug) {
  if (!rules.isValidSlug(slug)) throw httpError(404, 'Post not found')
  const post = await prisma.blogPost.findFirst({ where: { ...PUBLISHED, slug } })
  if (!post) throw httpError(404, 'Post not found')
  const neighbour = { slug: true, title: true, title_ne: true, body_ne: true }
  const [newer, older] = await Promise.all([
    prisma.blogPost.findFirst({ where: { ...PUBLISHED, published_at: { gt: post.published_at } }, orderBy: [{ published_at: 'asc' }, { id: 'asc' }], select: neighbour }),
    prisma.blogPost.findFirst({ where: { ...PUBLISHED, published_at: { lt: post.published_at } }, orderBy: NEWEST_FIRST, select: neighbour }),
  ])
  return { post: rules.toPublicPost(post), newer: rules.toNeighbour(newer), older: rules.toNeighbour(older), image_prefixes: imagePrefixes() }
}

/** What a link preview needs for one published post, or null. */
async function getPublishedSummary(slug) {
  if (!rules.isValidSlug(slug)) return null
  return prisma.blogPost.findFirst({
    where: { ...PUBLISHED, slug },
    select: { slug: true, title: true, excerpt: true, body: true, cover_url: true, published_at: true, updated_at: true },
  })
}

async function listTags() {
  const rows = await prisma.blogPost.findMany({ where: PUBLISHED, select: { tags: true }, take: 5000 })
  return rules.countTags(rows)
}

/** Every published post's address and dates, for the sitemap. */
function listForSitemap() {
  return prisma.blogPost.findMany({ where: PUBLISHED, orderBy: NEWEST_FIRST, take: 5000, select: { slug: true, updated_at: true, published_at: true } })
}

/* ── Admin ────────────────────────────────────────────────────────────────────────────────── */

const ADMIN_PAGE_SIZE = 20
const AUTHOR = { select: { id: true, username: true, email: true } }

const iso = (value) => (value instanceof Date ? value.toISOString() : value || null)

function toAdminRow(post) {
  return {
    id: post.id,
    slug: post.slug,
    title: post.title,
    title_ne: post.title_ne || null,
    excerpt: post.excerpt || null,
    cover_url: post.cover_url || null,
    tags: rules.readTags(post.tags),
    status: post.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
    published_at: iso(post.published_at),
    created_at: iso(post.created_at),
    updated_at: iso(post.updated_at),
    has_nepali: Boolean(post.title_ne && post.body_ne),
    words: rules.countWords(post.body),
    author: post.author ? { id: post.author.id, username: post.author.username } : null,
  }
}

const toAdminPost = (post) => ({
  ...toAdminRow(post),
  excerpt_ne: post.excerpt_ne || null,
  body: post.body,
  body_ne: post.body_ne || null,
})

async function adminList({ status, q, page = 1 } = {}) {
  const where = {
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { title_ne: { contains: q } }, { slug: { contains: q.toLowerCase() } }] } : {}),
  }
  const [total, rows, drafts, published] = await Promise.all([
    prisma.blogPost.count({ where }),
    prisma.blogPost.findMany({ where, orderBy: [{ updated_at: 'desc' }, { id: 'desc' }], skip: (page - 1) * ADMIN_PAGE_SIZE, take: ADMIN_PAGE_SIZE, include: { author: AUTHOR } }),
    prisma.blogPost.count({ where: { status: 'DRAFT' } }),
    prisma.blogPost.count({ where: { status: 'PUBLISHED' } }),
  ])
  return {
    posts: rows.map(toAdminRow),
    page,
    page_size: ADMIN_PAGE_SIZE,
    total,
    has_more: page * ADMIN_PAGE_SIZE < total,
    counts: { all: drafts + published, draft: drafts, published },
    image_prefixes: imagePrefixes(),
  }
}

async function findPost(id) {
  const post = await prisma.blogPost.findUnique({ where: { id }, include: { author: AUTHOR } })
  if (!post) throw httpError(404, 'Post not found')
  return post
}

const adminGet = async (id) => ({ post: toAdminPost(await findPost(id)), image_prefixes: imagePrefixes() })

function checkCover(url) {
  if (url && !rules.isBlogImageUrl(url, imageBases())) throw httpError(400, 'The cover must be an image uploaded from this page')
}

const slugTaken = (err) => err?.code === 'P2002'
const SLUG_IN_USE = 'Another post already uses that slug'

/**
 * Creates a draft written by `authorId`. With no slug it is made from the title, and a
 * number is added when that one is taken; a slug the admin typed that is taken is a 409.
 */
async function createPost(authorId, input) {
  checkCover(input.cover_url)
  const { slug: wanted, ...rest } = input
  const data = { ...rest, status: 'DRAFT', author_id: authorId }
  if (wanted) {
    try {
      return toAdminPost(await prisma.blogPost.create({ data: { ...data, slug: wanted }, include: { author: AUTHOR } }))
    } catch (err) {
      if (slugTaken(err)) throw httpError(409, SLUG_IN_USE)
      throw err
    }
  }
  const base = rules.slugFromTitle(input.title)
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      return toAdminPost(await prisma.blogPost.create({ data: { ...data, slug: rules.slugCandidate(base, attempt) }, include: { author: AUTHOR } }))
    } catch (err) {
      if (!slugTaken(err)) throw err
    }
  }
  throw httpError(409, 'A free slug could not be found for that title. Type one yourself')
}

/** Changes the given fields. The status, the first publication date and the author are not touched here. */
async function updatePost(id, input) {
  const current = await findPost(id)
  checkCover(input.cover_url)
  const data = Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined))
  if (current.status === 'PUBLISHED') {
    const problem = rules.publishProblem({ ...current, ...data })
    if (problem) throw httpError(400, `${problem}, or unpublish the post first`)
  }
  try {
    return toAdminPost(await prisma.blogPost.update({ where: { id }, data, include: { author: AUTHOR } }))
  } catch (err) {
    if (slugTaken(err)) throw httpError(409, SLUG_IN_USE)
    throw err
  }
}

/** Makes a post public. The date of the FIRST publication is kept through later edits and re-publishing. */
async function publishPost(id, now = new Date()) {
  const current = await findPost(id)
  const problem = rules.publishProblem(current)
  if (problem) throw httpError(400, problem)
  const post = await prisma.blogPost.update({
    where: { id },
    data: { status: 'PUBLISHED', published_at: current.published_at || now },
    include: { author: AUTHOR },
  })
  return toAdminPost(post)
}

async function unpublishPost(id) {
  await findPost(id)
  return toAdminPost(await prisma.blogPost.update({ where: { id }, data: { status: 'DRAFT' }, include: { author: AUTHOR } }))
}

/** Deletes the post. Its uploaded images stay in storage (see admin.blog.js). */
async function deletePost(id) {
  await findPost(id)
  await prisma.blogPost.delete({ where: { id } })
  return { deleted: true }
}

module.exports = {
  imageBases, imagePrefixes,
  listPublished, getPublished, getPublishedSummary, listTags, listForSitemap,
  adminList, adminGet, createPost, updatePost, publishPost, unpublishPost, deletePost,
}
