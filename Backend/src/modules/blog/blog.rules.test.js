/*
 * Run with: node --test src/modules/blog/blog.rules.test.js
 * No database: slugs, tags, what an admin may send, reading time, the public shape and the sitemap.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./blog.rules')

const firstMessage = (schema, value) => {
  const result = schema.safeParse(value)
  return result.success ? null : result.error.errors[0].message
}

test('slugify: ASCII words joined by single hyphens, lowercase, cut at 80', () => {
  assert.equal(rules.slugify('How to Make a Digital Visiting Card in Nepal (Step by Step)'), 'how-to-make-a-digital-visiting-card-in-nepal-step-by-step')
  assert.equal(rules.slugify('  QR   Codes --- for_Small/Shops!  '), 'qr-codes-for-small-shops')
  assert.equal(rules.slugify('Café Menü 2026'), 'cafe-menu-2026')
  assert.equal(rules.slugify('नेपालमा डिजिटल कार्ड'), '')
  assert.equal(rules.slugify('QR कोड Tips'), 'qr-tips')
  assert.equal(rules.slugify(null), '')
  const long = rules.slugify('word '.repeat(60))
  assert.ok(long.length <= rules.SLUG_MAX)
  assert.ok(rules.isValidSlug(long), long)
  assert.equal(rules.isValidSlug(rules.slugify('<script>alert(1)</script>')), true)
})

test('slugFromTitle: a Nepali-only, too short or reserved title falls back to post-<short id>', () => {
  const id = () => 'abc12345'
  assert.equal(rules.slugFromTitle('नेपालमा डिजिटल कार्ड', id), 'post-abc12345')
  assert.equal(rules.slugFromTitle('New', id), 'post-abc12345')
  assert.equal(rules.slugFromTitle('Tags', id), 'post-abc12345')
  assert.equal(rules.slugFromTitle('!!', id), 'post-abc12345')
  assert.equal(rules.slugFromTitle('QR Tips for Shops', id), 'qr-tips-for-shops')
  assert.match(rules.slugFromTitle('नेपाल'), /^post-[0-9a-f]{8}$/)
  assert.ok(rules.isValidSlug(rules.slugFromTitle('नेपाल')))
})

test('slugCandidate: a number is added for a taken slug and the result still fits', () => {
  assert.equal(rules.slugCandidate('qr-tips', 1), 'qr-tips')
  assert.equal(rules.slugCandidate('qr-tips', 2), 'qr-tips-2')
  const full = 'a'.repeat(80)
  assert.equal(rules.slugCandidate(full, 12).length, 80)
  assert.ok(rules.isValidSlug(rules.slugCandidate(`${'a'.repeat(77)}-bb`, 3)))
})

test('slug rules: lowercase a-z 0-9 and single hyphens, at most 80, reserved words refused', () => {
  for (const good of ['a', 'qr-tips', 'post-1a2b3c4d', '2026', 'a'.repeat(80)]) assert.equal(rules.isValidSlug(good), true, good)
  for (const bad of ['', 'QR-Tips', 'qr_tips', 'qr tips', '-qr', 'qr-', 'qr--tips', 'qr/tips', '../x', 'qr.tips', 'कार्ड', 'a'.repeat(81), null, 5]) {
    assert.equal(rules.isValidSlug(bad), false, String(bad))
  }
  for (const word of ['new', 'tags', 'admin', 'edit', 'sitemap', 'preview']) {
    assert.equal(rules.isReservedSlug(word), true, word)
    assert.match(firstMessage(rules.createPostSchema, { title: 'A Title', slug: word }), /reserved/)
  }
  assert.match(firstMessage(rules.createPostSchema, { title: 'A Title', slug: 'Not Valid' }), /lowercase/)
  assert.match(firstMessage(rules.updatePostSchema, { slug: 'a'.repeat(81) }), /80/)
  // A long run of hyphens or letters is judged at once (no backtracking pattern).
  const started = Date.now()
  assert.equal(rules.isValidSlug(`${'a-'.repeat(40000)}!`), false)
  assert.equal(firstMessage(rules.updatePostSchema, { slug: `${'a-'.repeat(39)}a` }), null)
  assert.ok(Date.now() - started < 200)
})

test('create: only the title is required; text is tidied; unknown fields are refused', () => {
  const made = rules.createPostSchema.parse({ title: '  QR   Tips\r\n ', body: 'Line one  \r\nLine two\u0000\n\n\n', excerpt: '', title_ne: null })
  assert.equal(made.title, 'QR Tips')
  assert.equal(made.body, 'Line one\nLine two')
  assert.equal(made.excerpt, null)
  assert.equal(made.title_ne, null)
  assert.deepEqual(made.tags, [])
  assert.equal(made.slug, undefined)
  assert.equal(rules.createPostSchema.parse({ title: 'T' }).body, '')

  assert.equal(firstMessage(rules.createPostSchema, {}), 'Title is required')
  assert.equal(firstMessage(rules.createPostSchema, { title: '   ' }), 'Title is required')
  assert.match(firstMessage(rules.createPostSchema, { title: 5 }), /must be text/)
  assert.ok(firstMessage(rules.createPostSchema, { title: 'T', status: 'PUBLISHED' }), 'the status cannot be set here')
  assert.ok(firstMessage(rules.createPostSchema, { title: 'T', author_id: 'x' }))
  assert.ok(firstMessage(rules.createPostSchema, { title: 'T', published_at: '2020-01-01' }))
  assert.ok(firstMessage(rules.createPostSchema, { title: 'T', id: 'x' }))
})

test('size caps: title 120, excerpt 300, body 60,000, in both languages', () => {
  assert.equal(firstMessage(rules.createPostSchema, { title: 'a'.repeat(120) }), null)
  assert.match(firstMessage(rules.createPostSchema, { title: 'a'.repeat(121) }), /120/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', title_ne: 'क'.repeat(121) }), /120/)
  assert.equal(firstMessage(rules.createPostSchema, { title: 'T', excerpt: 'a'.repeat(300) }), null)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', excerpt: 'a'.repeat(301) }), /300/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', excerpt_ne: 'क'.repeat(301) }), /300/)
  assert.equal(firstMessage(rules.createPostSchema, { title: 'T', body: 'a'.repeat(60000) }), null)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', body: 'a'.repeat(60001) }), /60,000/)
  assert.match(firstMessage(rules.updatePostSchema, { body_ne: 'क'.repeat(60001) }), /60,000/)
  assert.match(firstMessage(rules.updatePostSchema, { body: ['not', 'text'] }), /must be text/)
})

test('tags: at most 8, at most 24 characters, lowercase, trimmed, no repeats, letters digits spaces hyphens', () => {
  const made = rules.createPostSchema.parse({ title: 'T', tags: ['  QR  Codes ', 'qr codes', 'Small-Shops', 'नेपाल'] })
  assert.deepEqual(made.tags, ['qr codes', 'small-shops', 'नेपाल'])
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: Array.from({ length: 9 }, (_, i) => `tag${i}`) }), /up to 8/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: ['a'.repeat(25)] }), /24/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: ['<script>'] }), /letters, digits/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: ['a,b'] }), /letters, digits/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: ['  '] }), /empty/)
  assert.match(firstMessage(rules.createPostSchema, { title: 'T', tags: 'qr' }), /list/)
  assert.ok(firstMessage(rules.createPostSchema, { title: 'T', tags: [5] }))
  assert.deepEqual(rules.readTags(['a', 5, null, 'b', 'x'.repeat(30)]), ['a', 'b'])
  assert.deepEqual(rules.readTags('a'), [])
})

test('update: any field, at least one, never the status', () => {
  assert.deepEqual(rules.updatePostSchema.parse({ excerpt_ne: ' सार ' }), { excerpt_ne: 'सार' })
  assert.match(firstMessage(rules.updatePostSchema, {}), /at least one/)
  assert.ok(firstMessage(rules.updatePostSchema, { status: 'PUBLISHED' }))
  assert.equal(firstMessage(rules.updatePostSchema, { title: '' }), 'Title is required')
  assert.deepEqual(rules.updatePostSchema.parse({ cover_url: '' }), { cover_url: null })
})

test('publishing needs a title, a body and a usable slug', () => {
  assert.equal(rules.publishProblem({ title: 'T', body: 'Text', slug: 'qr-tips' }), '')
  assert.match(rules.publishProblem({ title: 'T', body: '  ', slug: 'qr-tips' }), /Write the article/)
  assert.match(rules.publishProblem({ title: '', body: 'x', slug: 'qr-tips' }), /title/)
  assert.match(rules.publishProblem({ title: 'T', body: 'x', slug: 'new' }), /slug/)
})

test('list queries: page and tag are tidied; a bad status or page is refused', () => {
  assert.deepEqual(rules.publicListSchema.parse({ page: '2', tag: ' QR Codes ' }), { page: 2, tag: 'qr codes' })
  assert.deepEqual(rules.publicListSchema.parse({}), {})
  assert.equal(rules.publicListSchema.safeParse({ page: '0' }).success, false)
  assert.equal(rules.publicListSchema.safeParse({ page: 'abc' }).success, false)
  assert.equal(rules.publicListSchema.safeParse({ tag: 'x'.repeat(40) }).success, false)
  assert.deepEqual(rules.adminListSchema.parse({ status: 'draft', q: '  qr ' }), { status: 'DRAFT', q: 'qr' })
  assert.equal(rules.adminListSchema.safeParse({ status: 'DELETED' }).success, false)
})

test('word count: whitespace-separated words with a letter or digit, in English and Nepali; addresses are not words', () => {
  assert.equal(rules.countWords(''), 0)
  assert.equal(rules.countWords('## A heading\n\nTwo **bold** words.'), 5)
  assert.equal(rules.countWords('--- * > ## ।'), 0)
  assert.equal(rules.countWords('नेपालमा डिजिटल भिजिटिङ कार्ड कसरी बनाउने ।'), 6)
  assert.equal(rules.countWords('See [our guide](https://example.com/a/very/long/address here) now'), 4)
  assert.equal(rules.countWords('![alt text](https://x.example/blog/a.png)'), 2)
  assert.equal(rules.minutesForWords(0), 0)
  assert.equal(rules.minutesForWords(1), 1)
  assert.equal(rules.minutesForWords(rules.WORDS_PER_MINUTE * 3), 3)
  assert.equal(rules.readingMinutes('word '.repeat(500)), 3)
  // Linear: a very long text is counted at once.
  const started = Date.now()
  assert.equal(rules.countWords('शब्द word ]( '.repeat(20000)) > 0, true)
  assert.ok(Date.now() - started < 500)
})

test('the public card has no body; the full post has both bodies', () => {
  const post = {
    id: 'secret-id', author_id: 'admin-id', status: 'PUBLISHED', slug: 'qr-tips', title: 'QR Tips', title_ne: 'QR सुझाव', excerpt: 'Short', excerpt_ne: null,
    body: 'word '.repeat(450), body_ne: null, cover_url: null, tags: ['qr', 7], published_at: new Date('2026-11-20T00:00:00Z'), updated_at: new Date('2026-11-21T00:00:00Z'),
  }
  const card = rules.toPublicCard(post)
  assert.deepEqual(Object.keys(card).sort(), ['cover_url', 'excerpt', 'excerpt_ne', 'published_at', 'reading_minutes', 'reading_minutes_ne', 'slug', 'tags', 'title', 'title_ne'])
  assert.equal(card.reading_minutes, 2)
  assert.equal(card.reading_minutes_ne, null)
  assert.deepEqual(card.tags, ['qr'])
  assert.equal(card.published_at, '2026-11-20T00:00:00.000Z')
  const full = rules.toPublicPost(post)
  assert.equal(full.body, post.body)
  assert.equal(full.body_ne, null)
  for (const hidden of ['id', 'author_id', 'status', 'author']) assert.equal(hidden in full, false, hidden)
  assert.equal(rules.isPublished(post), true)
  assert.equal(rules.isPublished({ ...post, status: 'DRAFT' }), false)
  assert.equal(rules.isPublished({ ...post, published_at: null }), false)
})

test('tag counts: each post counts a tag once, most used first', () => {
  assert.deepEqual(
    rules.countTags([{ tags: ['qr', 'shops', 'qr'] }, { tags: ['qr', 'events'] }, { tags: null }, { tags: ['events'] }]),
    [{ tag: 'events', count: 2 }, { tag: 'qr', count: 2 }, { tag: 'shops', count: 1 }],
  )
})

test('sitemap: the site pages and published posts on the site address, escaped XML, no profiles', () => {
  const xml = rules.buildSitemap('https://qrcard.example/', [
    { slug: 'qr-tips', updated_at: new Date('2026-11-21T10:00:00Z') },
    { slug: 'no-date' },
    { slug: '"><script>alert(1)</script>', updated_at: new Date() },
    { slug: 'bad-date', updated_at: 'not a date' },
  ])
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'))
  for (const page of ['/', '/blog', '/contact', '/privacy', '/terms', '/blog/qr-tips', '/blog/no-date', '/blog/bad-date']) {
    assert.ok(xml.includes(`<loc>https://qrcard.example${page}</loc>`), page)
  }
  assert.ok(xml.includes('<loc>https://qrcard.example/blog/qr-tips</loc>\n    <lastmod>2026-11-21</lastmod>'))
  assert.equal(xml.match(/<url>/g).length, 8)
  assert.doesNotMatch(xml, /script/)
  assert.doesNotMatch(xml, /\/u\//)

  // The origin itself is escaped too, whatever it holds.
  const hostile = rules.buildSitemap('https://x.example/?a=1&b=<2>"\'', [])
  assert.ok(hostile.includes('<loc>https://x.example/?a=1&amp;b=&lt;2&gt;&quot;&apos;/</loc>'))
  assert.doesNotMatch(hostile.replace(/<\/?(?:url|loc|urlset|lastmod)[^>]*>|<\?xml[^>]*\?>/g, ''), /[<>]/)
  assert.equal(rules.escapeXml('a\u0000b\u0008c & <d>'), 'abc &amp; &lt;d&gt;')
})

test('a blog image address: only this server\'s own blog folder and file naming', () => {
  const bases = ['https://cdn.example/', 'http://localhost:5001/uploads/']
  const name = '0b3f2c1a-1111-4222-8333-444455556666-1763888888888-0123456789ab.webp'
  assert.equal(rules.isBlogImageUrl(`https://cdn.example/blog/${name}`, bases), true)
  assert.equal(rules.isBlogImageUrl(`http://localhost:5001/uploads/blog/${name}`, bases), true)
  for (const bad of [
    `https://evil.example/blog/${name}`, `https://cdn.example/gallery/${name}`, `https://cdn.example/blog/x/${name}`, `https://cdn.example/blog/../blog/${name}`,
    `https://cdn.example/blog/${name}?x=1`, 'https://cdn.example/blog/photo.png', `https://cdn.example.evil.example/blog/${name}`, `javascript:alert(1)//blog/${name}`, '', null,
  ]) assert.equal(rules.isBlogImageUrl(bad, bases), false, String(bad))
  assert.equal(rules.isBlogImageUrl(`https://cdn.example/blog/${name}`, []), false)
})
