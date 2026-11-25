/*
 * Run with: node --test src/modules/preview/preview.tags.test.js
 * No database is touched: the tag builder only works on the public profile payload.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildProfileTags,
  genericTags,
  renderHeadTags,
  renderPreviewDocument,
  injectTagsIntoIndex,
  isCrawler,
  truncate,
  TAG_FIELDS,
  DESCRIPTION_MAX,
  GENERIC_TITLE,
} = require('./preview.tags')

const ORIGINS = { siteOrigin: 'https://qrcard.example', assetOrigin: 'https://api.qrcard.example' }

// The shape buildPublicProfile returns, with private values present the way an approved
// visitor could see them, to prove none of them reach a preview.
const publicProfile = (over = {}) => ({
  username: 'aarav',
  full_name: 'Aarav Shrestha',
  job_title: 'Product Designer',
  company: 'QRCard Nepal',
  bio: 'Designs interfaces people enjoy using.',
  phone: '9811122233',
  phone_access: 'granted',
  whatsapp: '9844455566',
  viber: '9877788899',
  public_email: 'secret-mail@studio.example',
  website: 'https://hidden-site.example',
  address: 'Secret Tole 7, Kathmandu',
  avatar_url: 'https://cdn.example/avatars/aarav.jpg',
  social_links: { linkedin: 'https://linkedin.com/in/private-handle' },
  links: [{ id: '1', title: 'Private Link Title', url: 'https://links.example/private' }],
  payment_qr_url: 'https://cdn.example/payment-qr/pay.png',
  cv_url: 'https://cdn.example/cv/cv.pdf',
  student: { college: 'Private College' },
  business: { hours: 'Private Hours' },
  ...over,
})

const content = (html, key) => {
  const match = html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`))
  return match ? match[1] : null
}

test('a full profile: name, role, bio, photo and the canonical /u address', () => {
  const tags = buildProfileTags(publicProfile(), ORIGINS)
  assert.equal(tags.found, true)
  assert.equal(tags.type, 'profile')
  assert.equal(tags.title, 'Aarav Shrestha — Product Designer at QRCard Nepal')
  assert.equal(tags.description, 'Designs interfaces people enjoy using.')
  assert.equal(tags.image, 'https://cdn.example/avatars/aarav.jpg')
  assert.equal(tags.url, 'https://qrcard.example/u/aarav')
  assert.equal(tags.twitterCard, 'summary')

  const head = renderHeadTags(tags)
  assert.match(head, /<title>Aarav Shrestha — Product Designer at QRCard Nepal<\/title>/)
  assert.equal(content(head, 'og:type'), 'profile')
  assert.equal(content(head, 'og:title'), tags.title)
  assert.equal(content(head, 'og:description'), tags.description)
  assert.equal(content(head, 'og:image'), tags.image)
  assert.equal(content(head, 'og:url'), 'https://qrcard.example/u/aarav')
  assert.equal(content(head, 'twitter:card'), 'summary')
  assert.equal(content(head, 'og:site_name'), 'QRCard')
  assert.match(head, /<link rel="canonical" href="https:\/\/qrcard.example\/u\/aarav" \/>/)
  assert.doesNotMatch(head, /noindex/)
})

test('quotes, angle brackets and ampersands in a name or bio are escaped everywhere', () => {
  const tags = buildProfileTags(
    publicProfile({
      full_name: 'Aarav "Ace" <script>alert(1)</script>',
      job_title: "Head of R&D's",
      company: '',
      bio: '"><img src=x onerror=alert(1)> & more \'quoted\' text',
    }),
    ORIGINS,
  )
  // The values themselves stay raw; rendering escapes them.
  assert.equal(tags.title, 'Aarav "Ace" <script>alert(1)</script> — Head of R&D\'s')

  for (const html of [renderHeadTags(tags), renderPreviewDocument(tags, { redirectTo: 'https://qrcard.example/u/aarav' })]) {
    assert.doesNotMatch(html, /<script/i)
    assert.doesNotMatch(html, /<img/i)
    assert.doesNotMatch(html, /onerror=alert\(1\)>/)
    assert.match(html, /Aarav &quot;Ace&quot; &lt;script&gt;alert\(1\)&lt;\/script&gt; — Head of R&amp;D&#39;s/)
    assert.match(html, /content="&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt; &amp; more &#39;quoted&#39; text"/)
    // No attribute is closed early: every content="…" value is free of raw quotes and brackets.
    for (const [, value] of html.matchAll(/content="([^"]*)"/g)) assert.doesNotMatch(value, /[<>]/)
  }
})

test('a photo address cannot break out of its attribute or use another scheme', () => {
  const broken = buildProfileTags(publicProfile({ avatar_url: 'https://cdn.example/a.jpg"><script>x</script>' }), ORIGINS)
  assert.doesNotMatch(renderHeadTags(broken), /<script/)
  for (const bad of ['javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/a.png', 'not a url']) {
    const tags = buildProfileTags(publicProfile({ avatar_url: bad }), ORIGINS)
    assert.equal(tags.image, 'https://qrcard.example/og.png', bad)
  }
})

test('missing fields: the title is shaped from whatever exists', () => {
  const title = (over) => buildProfileTags(publicProfile(over), ORIGINS).title
  assert.equal(title({ company: null }), 'Aarav Shrestha — Product Designer')
  assert.equal(title({ job_title: '' }), 'Aarav Shrestha — QRCard Nepal')
  assert.equal(title({ job_title: null, company: null }), 'Aarav Shrestha')
  assert.equal(title({ full_name: null }), '@aarav — Product Designer at QRCard Nepal')
  assert.equal(title({ full_name: '  ', job_title: null, company: undefined }), '@aarav')
})

test('no bio: a neutral line; no photo: the site image with its size', () => {
  const tags = buildProfileTags(publicProfile({ bio: null, avatar_url: null }), ORIGINS)
  assert.equal(tags.description, 'View Aarav Shrestha’s digital visiting card on QRCard.')
  assert.equal(tags.image, 'https://qrcard.example/og.png')
  assert.equal(tags.twitterCard, 'summary_large_image')
  const head = renderHeadTags(tags)
  assert.equal(content(head, 'og:image:width'), '1200')
  assert.equal(content(head, 'og:image:height'), '630')

  // With a photo the size is unknown, so none is claimed.
  assert.equal(content(renderHeadTags(buildProfileTags(publicProfile(), ORIGINS)), 'og:image:width'), null)
})

test('a relative photo path becomes absolute on the API address', () => {
  const tags = buildProfileTags(publicProfile({ avatar_url: '/uploads/avatars/a.png' }), ORIGINS)
  assert.equal(tags.image, 'https://api.qrcard.example/uploads/avatars/a.png')
})

test('a long bio is trimmed at a word, with line breaks collapsed', () => {
  const bio = `First line.\n\nSecond   line.\t${'word '.repeat(100)}`
  const { description } = buildProfileTags(publicProfile({ bio }), ORIGINS)
  assert.ok(description.length <= DESCRIPTION_MAX, `${description.length} characters`)
  assert.ok(description.length > DESCRIPTION_MAX * 0.6)
  assert.ok(description.startsWith('First line. Second line. word word'))
  assert.ok(description.endsWith('word…'))
  assert.doesNotMatch(description, /[\n\t]/)
})

test('trimming never cuts through a Devanagari letter or an emoji', () => {
  const nepali = 'नमस्ते'.repeat(60)
  const cut = truncate(nepali, 50)
  assert.ok(cut.endsWith('…'))
  // What is kept is a whole number of letters with their marks.
  const graphemes = (s) => Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment)
  assert.deepEqual(graphemes(cut.slice(0, -1)), graphemes(nepali).slice(0, 49))

  const family = '👨‍👩‍👧‍👦'.repeat(30)
  assert.equal(truncate(family, 5), `${'👨‍👩‍👧‍👦'.repeat(4)}…`)
})

test('private values never appear, and only the listed fields are ever read', () => {
  const profile = publicProfile()
  const read = new Set()
  const watched = new Proxy(profile, {
    get(target, key) {
      if (typeof key === 'string') read.add(key)
      return target[key]
    },
  })
  const tags = buildProfileTags(watched, ORIGINS)
  for (const key of read) assert.ok(TAG_FIELDS.includes(key), `read an unlisted field: ${key}`)

  const html = renderPreviewDocument(tags, { redirectTo: 'https://qrcard.example/u/aarav' }) + JSON.stringify(tags)
  for (const secret of [
    '9811122233', '9844455566', '9877788899', 'secret-mail', 'hidden-site', 'Secret Tole',
    'private-handle', 'Private Link Title', 'links.example', 'payment-qr', 'cv.pdf', 'Private College', 'Private Hours',
  ]) {
    assert.ok(!html.includes(secret), `leaked: ${secret}`)
  }
})

test('not found: generic site tags, marked noindex', () => {
  for (const missing of [null, undefined, {}, { username: '' }, { username: '../etc' }, 'aarav']) {
    const tags = buildProfileTags(missing, ORIGINS)
    assert.deepEqual(tags, genericTags(ORIGINS))
    assert.equal(tags.found, false)
    assert.equal(tags.type, 'website')
    assert.equal(tags.title, GENERIC_TITLE)
    assert.equal(tags.url, 'https://qrcard.example/')
    assert.equal(tags.image, 'https://qrcard.example/og.png')
  }
  const head = renderHeadTags(genericTags(ORIGINS))
  assert.equal(content(head, 'og:type'), 'website')
  assert.equal(content(head, 'robots'), 'noindex')
  assert.doesNotMatch(head, /profile:username/)
})

test('origins: a trailing slash or path is dropped, a bad one gives no address at all', () => {
  assert.equal(buildProfileTags(publicProfile(), { siteOrigin: 'https://qrcard.example/app/' }).url, 'https://qrcard.example/u/aarav')
  const none = buildProfileTags(publicProfile({ avatar_url: null }), { siteOrigin: 'javascript:alert(1)' })
  assert.equal(none.url, '')
  assert.equal(none.image, '')
  assert.doesNotMatch(renderHeadTags(none), /og:url|og:image|canonical/)
})

test('the preview page: a browser is sent on, a crawler is not', () => {
  const tags = buildProfileTags(publicProfile(), ORIGINS)
  const forBrowser = renderPreviewDocument(tags, { redirectTo: 'https://qrcard.example/s/aarav' })
  assert.match(forBrowser, /<meta http-equiv="refresh" content="0; url=https:\/\/qrcard.example\/s\/aarav" \/>/)
  assert.match(forBrowser, /<a href="https:\/\/qrcard.example\/s\/aarav">/)
  assert.match(forBrowser, /^<!doctype html>/)

  const forCrawler = renderPreviewDocument(tags)
  assert.doesNotMatch(forCrawler, /http-equiv="refresh"/)
  assert.equal(content(forCrawler, 'og:title'), tags.title)

  // Only an http(s) address is ever used as the target.
  assert.doesNotMatch(renderPreviewDocument(tags, { redirectTo: 'javascript:alert(1)' }), /refresh|javascript:/)
})

test('crawler detection covers the chat apps and leaves browsers alone', () => {
  for (const ua of [
    'WhatsApp/2.23.20.0 A',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'Viber/13.3.0.5 CFNetwork/1209 Darwin/20.2.0',
    'Twitterbot/1.0',
    'TelegramBot (like TwitterBot)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; +http://www.linkedin.com)',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  ]) {
    assert.equal(isCrawler(ua), true, ua)
  }
  for (const ua of [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
    '',
    undefined,
  ]) {
    assert.equal(isCrawler(ua), false, String(ua))
  }
})

const INDEX = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>QRCard — Generic</title>
    <meta name="description" content="Generic description." />
    <meta name="theme-color" content="#eaf0ec" />
    <link rel="canonical" href="https://qrcard.dev/" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="https://qrcard.dev/" />
    <meta property="og:title" content="QRCard — Generic" />
    <meta property="og:image" content="https://qrcard.dev/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`

test('index.html: the generic tags are replaced once each, the rest is untouched', () => {
  const tags = buildProfileTags(publicProfile({ full_name: 'Aarav $& $1 Shrestha' }), ORIGINS)
  const html = injectTagsIntoIndex(INDEX, tags)

  assert.doesNotMatch(html, /Generic/)
  assert.doesNotMatch(html, /qrcard\.dev/)
  for (const once of [/<title>/g, /property="og:title"/g, /property="og:type"/g, /property="og:url"/g, /property="og:image"/g, /name="twitter:card"/g, /rel="canonical"/g, /name="description"/g]) {
    assert.equal(html.match(once)?.length, 1, String(once))
  }
  // "$" sequences in a name are kept as typed.
  assert.match(html, /<title>Aarav \$&amp; \$1 Shrestha — Product Designer at QRCard Nepal<\/title>/)
  assert.equal(content(html, 'og:type'), 'profile')
  assert.equal(content(html, 'og:url'), 'https://qrcard.example/u/aarav')

  for (const kept of ['<meta charset="UTF-8" />', 'rel="icon"', 'name="viewport"', 'name="theme-color"', '/assets/index-abc.js', '/assets/index-abc.css', '<div id="root"></div>']) {
    assert.ok(html.includes(kept), kept)
  }
  // The tags sit in the head, before the scripts.
  assert.ok(html.indexOf('og:title') < html.indexOf('/assets/index-abc.js'))
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'))
})

test('index.html without a title or without a head is still handled', () => {
  const noTitle = INDEX.replace(/\s*<title>.*<\/title>/, '')
  const html = injectTagsIntoIndex(noTitle, buildProfileTags(publicProfile(), ORIGINS))
  assert.equal(html.match(/<title>/g)?.length, 1)
  assert.ok(html.indexOf('<title>') < html.indexOf('</head>'))

  assert.equal(injectTagsIntoIndex('<p>no head</p>', genericTags(ORIGINS)), '<p>no head</p>')
})

/* ── The blog ─────────────────────────────────────────────────────────────────────────────── */

const { buildBlogPostTags, blogIndexTags, isBlogSlug } = require('./preview.tags')

const blogPost = (over = {}) => ({
  slug: 'digital-visiting-card-nepal',
  title: 'How to Make a Digital Visiting Card in Nepal',
  excerpt: 'A step by step guide.',
  body: '## Start\n\nOpen **QRCard** and [sign up](https://qrcard.example/register).',
  cover_url: 'https://cdn.example/blog/cover.webp',
  published_at: new Date('2026-11-20T06:00:00Z'),
  updated_at: new Date('2026-11-21T06:00:00Z'),
  ...over,
})

test('a published post: article tags with its title, excerpt, cover and the canonical address on the site', () => {
  const tags = buildBlogPostTags(blogPost(), ORIGINS)
  assert.equal(tags.found, true)
  assert.equal(tags.type, 'article')
  assert.equal(tags.title, 'How to Make a Digital Visiting Card in Nepal — QRCard Blog')
  assert.equal(tags.description, 'A step by step guide.')
  assert.equal(tags.image, 'https://cdn.example/blog/cover.webp')
  assert.equal(tags.url, 'https://qrcard.example/blog/digital-visiting-card-nepal')
  assert.equal(tags.twitterCard, 'summary_large_image')

  const head = renderHeadTags(tags)
  assert.equal(content(head, 'og:type'), 'article')
  assert.equal(content(head, 'og:title'), tags.title)
  assert.equal(content(head, 'og:description'), 'A step by step guide.')
  assert.equal(content(head, 'og:image'), 'https://cdn.example/blog/cover.webp')
  assert.equal(content(head, 'og:url'), 'https://qrcard.example/blog/digital-visiting-card-nepal')
  assert.equal(content(head, 'article:published_time'), '2026-11-20T06:00:00.000Z')
  assert.equal(content(head, 'article:modified_time'), '2026-11-21T06:00:00.000Z')
  assert.match(head, /<link rel="canonical" href="https:\/\/qrcard.example\/blog\/digital-visiting-card-nepal" \/>/)
  assert.doesNotMatch(head, /noindex/)
  assert.doesNotMatch(head, /profile:username/)
})

test('a post without a cover uses the default image; without an excerpt, the start of the article as plain text', () => {
  const tags = buildBlogPostTags(blogPost({ cover_url: null, excerpt: null }), ORIGINS)
  assert.equal(tags.image, 'https://qrcard.example/og.png')
  assert.equal(tags.imageWidth, 1200)
  assert.equal(tags.description, 'Start Open QRCard and sign up.')
  // A relative cover path lives on the API address.
  assert.equal(buildBlogPostTags(blogPost({ cover_url: '/uploads/blog/c.png' }), ORIGINS).image, 'https://api.qrcard.example/uploads/blog/c.png')
  // Anything that is not http(s) is never an image.
  assert.equal(buildBlogPostTags(blogPost({ cover_url: 'javascript:alert(1)' }), ORIGINS).image, 'https://qrcard.example/og.png')
})

test('hostile text in a post title or excerpt is escaped; Nepali text is cut at whole letters', () => {
  const tags = buildBlogPostTags(blogPost({ title: 'QR "Tips" <script>alert(1)</script>', excerpt: `"><img src=x onerror=alert(1)> ${'नेपालमा डिजिटल कार्ड '.repeat(30)}` }), ORIGINS)
  const page = renderPreviewDocument(tags)
  assert.doesNotMatch(page, /<script>alert/)
  assert.doesNotMatch(page, /<img/)
  assert.match(page, /QR &quot;Tips&quot; &lt;script&gt;/)
  assert.ok(Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(tags.description)).length <= DESCRIPTION_MAX)
  assert.ok(tags.description.endsWith('…'))
})

test('no post, a draft that slipped through, or a bad slug: the generic site tags, not indexed', () => {
  for (const post of [null, undefined, blogPost({ published_at: null }), blogPost({ slug: '../admin' }), blogPost({ slug: 'UPPER' }), blogPost({ title: '  ' })]) {
    const tags = buildBlogPostTags(post, ORIGINS)
    assert.equal(tags.found, false)
    assert.equal(tags.title, GENERIC_TITLE)
    assert.match(renderHeadTags(tags), /noindex/)
  }
  assert.equal(isBlogSlug('a-b-9'), true)
  for (const bad of ['', 'a--b', '-a', 'a-', 'a b', 'a/b', 'ä', 'a'.repeat(81), null]) assert.equal(isBlogSlug(bad), false, String(bad))
})

test('the blog index: its own title and the /blog address, indexed', () => {
  const tags = blogIndexTags(ORIGINS)
  assert.equal(tags.url, 'https://qrcard.example/blog')
  assert.equal(tags.type, 'website')
  assert.match(tags.title, /Blog/)
  assert.doesNotMatch(renderHeadTags(tags), /noindex/)
  // In the site's own index.html the article's tags replace the generic ones, once each.
  const html = injectTagsIntoIndex(INDEX, buildBlogPostTags(blogPost(), ORIGINS))
  assert.equal(content(html, 'og:type'), 'article')
  assert.equal(html.match(/property="og:title"/g)?.length, 1)
  assert.equal(html.match(/property="article:published_time"/g)?.length, 1)
})
