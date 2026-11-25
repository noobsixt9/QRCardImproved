/*
 * Run with: RUN_DB_TESTS=1 node --test src/modules/blog/blog.integration.test.js
 *
 * The blog through the real app and the database in DATABASE_URL (a local one only): what the
 * public can and cannot read (a draft is never visible anywhere), paging, the admin routes'
 * validation and slug rules, the publication date, link-preview tags and the sitemap.
 * Every post, account and image it creates is deleted at the end; other posts are untouched.
 */
const enabled = process.env.RUN_DB_TESTS === '1'
if (enabled) {
  // Each request names its own client address, so the public rate limiter never gets in the way.
  process.env.TRUST_PROXY = '1'
  process.env.RESEND_API_KEY = ''
  process.env.DISABLE_NOTIFICATION_JOB = '1'
}
require('dotenv').config()
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')

const tag = crypto.randomBytes(4).toString('hex')
const QUIET = { contact: false, number_request: false, order: false, payment: false, follow_up: false, summary: false }
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

test('the blog: public reads, admin writes', { skip: !enabled && 'set RUN_DB_TESTS=1 to run' }, async (t) => {
  const prisma = require('../../config/db')
  const app = require('../../app')
  const { signToken } = require('../../utils/jwt')
  const { deleteFile } = require('../../utils/storageService')

  const madeUsers = []
  const madeImages = []
  const slugPrefix = `zz-test-${tag}`
  const topic = `zztest${tag}`
  let server

  t.after(async () => {
    await prisma.blogPost.deleteMany({ where: { OR: [{ slug: { startsWith: slugPrefix } }, { author_id: { in: madeUsers } }] } })
    for (const url of madeImages) await deleteFile(url)
    await prisma.user.deleteMany({ where: { id: { in: madeUsers } } })
    const left = await prisma.blogPost.count({ where: { slug: { startsWith: slugPrefix } } })
    await new Promise((resolve) => server.close(resolve))
    await prisma.$disconnect()
    assert.equal(left, 0, 'throwaway posts were left behind')
  })

  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve) })
  const base = `http://127.0.0.1:${server.address().port}`

  async function makeUser(label, role) {
    const username = `bl${label}_${tag}`.slice(0, 20)
    const user = await prisma.user.create({
      data: { email: `${username}@qrcard.test`, username, role, is_verified: true, profile: { create: { full_name: `Blog ${label}`, notification_prefs: QUIET } } },
    })
    madeUsers.push(user.id)
    return { id: user.id, username, token: signToken({ id: user.id, username, role }) }
  }
  const admin = await makeUser('adm', 'ADMIN')
  const otherAdmin = await makeUser('adm2', 'ADMIN')
  const user = await makeUser('usr', 'USER')

  let clients = 0
  async function call(actor, method, path, { body, form, headers } = {}) {
    clients += 1
    const sent = { 'x-forwarded-for': `10.77.${(clients >> 8) & 255}.${clients & 255}`, ...headers }
    if (actor?.token) sent.authorization = `Bearer ${actor.token}`
    let payload
    if (form) payload = form
    else if (method !== 'GET') { sent['content-type'] = 'application/json'; payload = JSON.stringify(body ?? {}) }
    const res = await fetch(base + path, { method, headers: sent, body: payload, redirect: 'manual' })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* XML or HTML */ }
    return { status: res.status, json, text, headers: res.headers }
  }
  const create = async (fields) => {
    const res = await call(admin, 'POST', '/api/admin/blog', { body: fields })
    assert.equal(res.status, 201, res.text)
    return res.json.data
  }
  const publish = async (id) => {
    const res = await call(admin, 'POST', `/api/admin/blog/${id}/publish`)
    assert.equal(res.status, 200, res.text)
    return res.json.data
  }

  await t.test('the admin routes are for admins only', async () => {
    for (const [method, path] of [['GET', '/api/admin/blog'], ['POST', '/api/admin/blog'], ['POST', '/api/admin/blog/images'], ['DELETE', `/api/admin/blog/${crypto.randomUUID()}`]]) {
      assert.equal((await call(null, method, path)).status, 401, `${method} ${path}`)
      assert.equal((await call(user, method, path)).status, 403, `${method} ${path}`)
    }
  })

  await t.test('admin validation: strict fields, size caps, tags and slugs', async () => {
    const refused = async (body, pattern) => {
      const res = await call(admin, 'POST', '/api/admin/blog', { body })
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80))
      assert.match(res.json.message, pattern)
    }
    await refused({}, /Title is required/)
    await refused({ title: 'a'.repeat(121) }, /120/)
    await refused({ title: 'T', excerpt: 'a'.repeat(301) }, /300/)
    await refused({ title: 'T', body: 'a'.repeat(60001) }, /60,000/)
    await refused({ title: 'T', tags: Array.from({ length: 9 }, (_, i) => `t${i}`) }, /up to 8/)
    await refused({ title: 'T', tags: ['x'.repeat(25)] }, /24/)
    await refused({ title: 'T', slug: 'Has Spaces' }, /lowercase/)
    await refused({ title: 'T', slug: 'new' }, /reserved/)
    await refused({ title: 'T', slug: 'a'.repeat(81) }, /80/)
    await refused({ title: 'T', status: 'PUBLISHED' }, /./)
    await refused({ title: 'T', cover_url: 'https://evil.example/blog/x.png' }, /cover/i)
    assert.equal((await call(admin, 'GET', '/api/admin/blog/not-a-uuid')).status, 400)
    assert.equal((await call(admin, 'GET', `/api/admin/blog/${crypto.randomUUID()}`)).status, 404)
    assert.equal((await call(admin, 'PUT', `/api/admin/blog/${crypto.randomUUID()}`, { body: { title: 'X' } })).status, 404)
    assert.equal((await call(admin, 'GET', '/api/admin/blog?status=NOPE')).status, 400)
    assert.equal(await prisma.blogPost.count({ where: { author_id: admin.id } }), 0, 'a refused request stored nothing')
  })

  let draft
  await t.test('create: a draft by the acting admin, slug from the title, unique slugs', async () => {
    draft = await create({ title: `${slugPrefix} Draft Only`, body: 'Secret draft text.', tags: [topic, 'Secret Draft Tag'], slug: `${slugPrefix}-draft` })
    assert.equal(draft.status, 'DRAFT')
    assert.equal(draft.published_at, null)
    assert.equal(draft.author.id, admin.id)
    assert.deepEqual(draft.tags, [topic, 'secret draft tag'])

    // The same typed slug again: 409, and nothing stored.
    const again = await call(admin, 'POST', '/api/admin/blog', { body: { title: 'Another', slug: `${slugPrefix}-draft` } })
    assert.equal(again.status, 409)
    // A generated slug gets a number instead.
    const first = await create({ title: `${slugPrefix} Same Title` })
    const second = await create({ title: `${slugPrefix} Same Title` })
    assert.equal(first.slug, `${slugPrefix}-same-title`)
    assert.equal(second.slug, `${slugPrefix}-same-title-2`)
    // Renaming onto a slug another post holds: 409.
    const clash = await call(admin, 'PUT', `/api/admin/blog/${second.id}`, { body: { slug: first.slug } })
    assert.equal(clash.status, 409)
    // A Nepali-only title falls back to post-<short id>.
    const nepali = await create({ title: 'नेपाली शीर्षक मात्र', tags: [topic] })
    assert.match(nepali.slug, /^post-[0-9a-f]{8}$/)
    for (const post of [first, second, nepali]) assert.equal((await call(admin, 'DELETE', `/api/admin/blog/${post.id}`)).status, 200)
    assert.equal((await call(admin, 'GET', `/api/admin/blog/${nepali.id}`)).status, 404)
  })

  await t.test('a draft is invisible to the public everywhere', async () => {
    assert.equal((await call(null, 'GET', `/api/blog/${draft.slug}`)).status, 404)
    // Signed in changes nothing on the public routes, not even for an admin.
    assert.equal((await call(admin, 'GET', `/api/blog/${draft.slug}`)).status, 404)
    const unknown = await call(null, 'GET', `/api/blog/${slugPrefix}-no-such-post`)
    const hidden = await call(null, 'GET', `/api/blog/${draft.slug}`)
    assert.equal(hidden.text, unknown.text, 'a draft answers exactly as an unknown slug does')
    assert.equal(hidden.headers.get('cache-control')?.includes('public') || false, false)

    const list = await call(null, 'GET', `/api/blog?tag=${topic}`)
    assert.equal(list.status, 200)
    assert.deepEqual(list.json.data.posts, [])
    assert.equal(list.json.data.total, 0)
    const all = await call(null, 'GET', '/api/blog')
    assert.equal(all.json.data.posts.some((post) => post.slug === draft.slug), false)
    const tags = await call(null, 'GET', '/api/blog/tags')
    assert.equal(tags.json.data.tags.some((entry) => entry.tag === topic || entry.tag === 'secret draft tag'), false)
    const sitemap = await call(null, 'GET', '/api/site/sitemap.xml')
    assert.equal(sitemap.text.includes(draft.slug), false)
    const preview = await call(null, 'GET', `/api/preview/blog/${draft.slug}`, { headers: { 'user-agent': 'WhatsApp/2.23' } })
    assert.equal(preview.status, 404)
    assert.equal(preview.text.includes('Draft Only'), false)
    assert.equal(preview.text.includes('Secret draft'), false)
    for (const text of [all.text, tags.text, sitemap.text]) assert.equal(text.includes('Secret draft'), false)
  })

  let published
  await t.test('publish: public from then on; the first publication date is kept; unpublish hides it again', async () => {
    const empty = await create({ title: `${slugPrefix} Empty`, slug: `${slugPrefix}-empty` })
    const tooSoon = await call(admin, 'POST', `/api/admin/blog/${empty.id}/publish`)
    assert.equal(tooSoon.status, 400)
    assert.match(tooSoon.json.message, /Write the article/)
    assert.equal((await call(admin, 'DELETE', `/api/admin/blog/${empty.id}`)).status, 200)

    published = await publish(draft.id)
    assert.equal(published.status, 'PUBLISHED')
    assert.ok(published.published_at)
    const first = published.published_at

    const open = await call(null, 'GET', `/api/blog/${draft.slug}`)
    assert.equal(open.status, 200)
    assert.equal(open.headers.get('cache-control'), 'public, max-age=120')
    assert.equal(open.json.data.post.body, 'Secret draft text.')
    assert.equal(open.json.data.post.reading_minutes, 1)
    for (const hidden of ['id', 'author', 'author_id', 'status']) assert.equal(hidden in open.json.data.post, false, hidden)
    assert.ok(Array.isArray(open.json.data.image_prefixes))

    // An edit by another admin keeps the date and the author.
    const edited = await call(otherAdmin, 'PUT', `/api/admin/blog/${draft.id}`, { body: { excerpt: 'Now with an excerpt', title_ne: 'नेपाली शीर्षक', body_ne: 'नेपाली पाठ यहाँ छ ।' } })
    assert.equal(edited.status, 200)
    assert.equal(edited.json.data.published_at, first)
    assert.equal(edited.json.data.author.id, admin.id)
    assert.equal(edited.json.data.has_nepali, true)
    // A published post cannot be emptied.
    assert.equal((await call(admin, 'PUT', `/api/admin/blog/${draft.id}`, { body: { body: '' } })).status, 400)

    const down = await call(admin, 'POST', `/api/admin/blog/${draft.id}/unpublish`)
    assert.equal(down.json.data.status, 'DRAFT')
    assert.equal((await call(null, 'GET', `/api/blog/${draft.slug}`)).status, 404)
    assert.equal((await call(null, 'GET', `/api/blog?tag=${topic}`)).json.data.total, 0)

    await new Promise((resolve) => setTimeout(resolve, 15))
    const back = await publish(draft.id)
    assert.equal(back.published_at, first, 'publishing again keeps the first date')
  })

  await t.test('link preview and sitemap for a published post', async () => {
    const preview = await call(null, 'GET', `/api/preview/blog/${draft.slug}`, { headers: { 'user-agent': 'facebookexternalhit/1.1' } })
    assert.equal(preview.status, 200)
    assert.match(preview.text, /<meta property="og:type" content="article" \/>/)
    assert.match(preview.text, /<meta property="og:description" content="Now with an excerpt" \/>/)
    assert.ok(preview.text.includes(`/blog/${draft.slug}" />`))
    assert.doesNotMatch(preview.text, /http-equiv="refresh"/)
    // A person is sent on to the article on the site.
    const person = await call(null, 'GET', `/api/preview/blog/${draft.slug}`, { headers: { 'user-agent': 'Mozilla/5.0' } })
    assert.match(person.text, new RegExp(`http-equiv="refresh" content="0; url=[^"]*/blog/${draft.slug}"`))
    const index = await call(null, 'GET', '/api/preview/blog', { headers: { 'user-agent': 'WhatsApp/2.23' } })
    assert.equal(index.status, 200)
    assert.match(index.text, /og:title" content="QRCard Blog/)

    const sitemap = await call(null, 'GET', '/api/site/sitemap.xml')
    assert.equal(sitemap.status, 200)
    assert.match(sitemap.headers.get('content-type'), /application\/xml/)
    assert.ok(sitemap.text.includes(`/blog/${draft.slug}</loc>`))
    assert.ok(sitemap.text.includes('/privacy</loc>'))
    assert.doesNotMatch(sitemap.text, /\/u\//)
  })

  await t.test('list paging: 10 a page, newest first, filtered by tag, no bodies', async () => {
    // Eleven more published posts carrying the test tag, with known dates (twelve with the first).
    for (let i = 1; i <= 11; i += 1) {
      await prisma.blogPost.create({
        data: {
          slug: `${slugPrefix}-page-${String(i).padStart(2, '0')}`, title: `Paging ${i}`, body: `Body ${i} `.repeat(250), tags: [topic, 'paging'], status: 'PUBLISHED',
          published_at: new Date(Date.UTC(2020, 0, i)), author_id: admin.id,
        },
      })
    }
    const one = (await call(null, 'GET', `/api/blog?tag=${topic}`)).json.data
    assert.equal(one.total, 12)
    assert.equal(one.posts.length, 10)
    assert.equal(one.has_more, true)
    assert.equal(one.page, 1)
    assert.equal(one.posts[0].slug, draft.slug, 'the newest comes first')
    assert.equal(one.posts[1].slug, `${slugPrefix}-page-11`)
    for (const post of one.posts) {
      assert.equal('body' in post, false)
      assert.equal('body_ne' in post, false)
      assert.equal('id' in post, false)
    }
    assert.ok(one.posts[1].reading_minutes >= 2)
    const two = (await call(null, 'GET', `/api/blog?tag=${topic}&page=2`)).json.data
    assert.deepEqual(two.posts.map((post) => post.slug), [`${slugPrefix}-page-02`, `${slugPrefix}-page-01`])
    assert.equal(two.has_more, false)
    assert.deepEqual((await call(null, 'GET', `/api/blog?tag=${topic}&page=3`)).json.data.posts, [])
    assert.equal((await call(null, 'GET', '/api/blog?page=0')).status, 400)
    assert.ok((await call(null, 'GET', '/api/blog')).json.data.posts.length <= 10)

    const tags = (await call(null, 'GET', '/api/blog/tags')).json.data.tags
    assert.equal(tags.find((entry) => entry.tag === topic)?.count, 12)
    assert.equal(tags.find((entry) => entry.tag === 'paging')?.count >= 11, true)

    // Neighbours of an article: the next newer and the next older published post.
    const middle = (await call(null, 'GET', `/api/blog/${slugPrefix}-page-05`)).json.data
    assert.equal(middle.newer.slug, `${slugPrefix}-page-06`)
    assert.equal(middle.older.slug, `${slugPrefix}-page-04`)

    // The admin list finds them by search and status.
    const found = (await call(admin, 'GET', `/api/admin/blog?q=${slugPrefix}-page&status=PUBLISHED`)).json.data
    assert.equal(found.total, 11)
    assert.equal('body' in found.posts[0], false)
    assert.equal((await call(admin, 'GET', `/api/admin/blog?q=${slugPrefix}&status=DRAFT`)).json.data.total, 0)
  })

  await t.test('image upload: images only, into the blog folder; usable as a cover', async () => {
    const form = (bytes, name, type) => { const f = new FormData(); f.append('file', new Blob([bytes], { type }), name); return f }
    assert.equal((await call(admin, 'POST', '/api/admin/blog/images', { form: form(Buffer.from('<svg onload=alert(1)>'), 'x.png', 'image/png') })).status, 400)
    assert.equal((await call(admin, 'POST', '/api/admin/blog/images', { form: form(Buffer.from('%PDF-1.4'), 'x.pdf', 'application/pdf') })).status, 400)
    assert.equal((await call(admin, 'POST', '/api/admin/blog/images')).status, 400)

    const up = await call(admin, 'POST', '/api/admin/blog/images', { form: form(PNG, 'cover.png', 'image/png') })
    assert.equal(up.status, 201, up.text)
    const url = up.json.data.url
    madeImages.push(url)
    assert.match(url, new RegExp(`/blog/${admin.id}-\\d+-[0-9a-f]{12}\\.(png|jpg|webp)$`))
    const set = await call(admin, 'PUT', `/api/admin/blog/${draft.id}`, { body: { cover_url: url } })
    assert.equal(set.status, 200, set.text)
    assert.equal((await call(null, 'GET', `/api/blog/${draft.slug}`)).json.data.post.cover_url, url)
    // Somebody else's file, or one from another folder, is not a cover.
    assert.equal((await call(admin, 'PUT', `/api/admin/blog/${draft.id}`, { body: { cover_url: url.replace('/blog/', '/avatars/') } })).status, 400)
  })
})
