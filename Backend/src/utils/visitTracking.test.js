/*
 * Run with: node --test src/utils/visitTracking.test.js
 * No database is touched: these are the rules that decide what the Analytics numbers count.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const {
  isBot, normaliseSource, isValidVid, normaliseUserAgent, monthlySalt, deriveVisitorKey, decideEvent, dedupeSince,
} = require('./visitTracking')

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const SECRET = 'test-secret'
const VID_A = '3f6c1e0a-9b1d-4a52-8c77-0d2f4e5a6b7c'
const VID_B = 'b81d2f40-1c3e-4d5f-9a6b-7c8d9e0f1a2b'
const at = (iso) => new Date(iso)

test('bots: link-preview fetchers and crawlers are recognised', () => {
  const bots = [
    'WhatsApp/2.23.20.0 A',
    'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
    'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
    'Twitterbot/1.0',
    'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
    'TelegramBot (like TwitterBot)',
    'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
    'SomeCrawler/3.1',
    'Baiduspider/2.0',
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36',
    'Google-PageRenderer Google (+https://developers.google.com/+/web/snippet/) preview',
    'AhrefsBot/7.0',
  ]
  for (const ua of bots) assert.equal(isBot(ua), true, ua)
})

test('bots: a request that names no browser is ignored too', () => {
  assert.equal(isBot(''), true)
  assert.equal(isBot('   '), true)
  assert.equal(isBot(undefined), true)
  assert.equal(isBot(null), true)
})

test('bots: real browsers are not mistaken for bots', () => {
  const people = [
    IPHONE,
    CHROME,
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0',
    // Opened from inside the Facebook and Instagram apps: a person, not the preview fetcher.
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.0;FBDV/iPhone14,5]',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 340.0.0 (iPhone14,5; iOS 17_5)',
  ]
  for (const ua of people) assert.equal(isBot(ua), false, ua)
})

test('source: only the known sources are accepted, anything else is a shared link', () => {
  for (const src of ['qr', 'nfc', 'link', 'email-sig', 'vcard']) assert.equal(normaliseSource(src), src)
  assert.equal(normaliseSource(' QR '), 'qr')
  assert.equal(normaliseSource(undefined), 'link')
  assert.equal(normaliseSource(''), 'link')
  assert.equal(normaliseSource('newsletter'), 'link')
  assert.equal(normaliseSource(['qr']), 'link')
  // "unknown" marks old rows only; a visitor cannot claim it.
  assert.equal(normaliseSource('unknown'), 'link')
})

test('visitor ID: random letters and digits of a sensible length only', () => {
  assert.equal(isValidVid(VID_A), true)
  assert.equal(isValidVid('a'.repeat(16)), true)
  assert.equal(isValidVid('a'.repeat(64)), true)
  assert.equal(isValidVid('a'.repeat(15)), false)
  assert.equal(isValidVid('a'.repeat(65)), false)
  assert.equal(isValidVid('name@example.com-aaaaaaa'), false)
  assert.equal(isValidVid('<script>alert(1)</script>'), false)
  assert.equal(isValidVid(12345678901234567890), false)
  assert.equal(isValidVid(undefined), false)
})

test('visitor key: the same visitor ID always gives the same key, whatever the network or browser', () => {
  const home = deriveVisitorKey({ vid: VID_A, ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now: at('2026-11-20T10:00:00Z') })
  const cafe = deriveVisitorKey({ vid: VID_A, ip: '198.51.100.9', userAgent: CHROME, secret: SECRET, now: at('2027-02-01T10:00:00Z') })
  assert.equal(home, cafe)
  assert.match(home, /^[a-f0-9]{32}$/)
})

test('visitor key: two visitor IDs on one IP address are two visitors', () => {
  const a = deriveVisitorKey({ vid: VID_A, ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET })
  const b = deriveVisitorKey({ vid: VID_B, ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET })
  assert.notEqual(a, b)
})

test('visitor key: nothing that identifies the visitor is in it', () => {
  const key = deriveVisitorKey({ vid: VID_A, ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET })
  assert.equal(key.includes(VID_A), false)
  assert.equal(key.includes('203.0.113.5'), false)
  assert.equal(key.length, 32)
  // A different secret gives a different key, so keys cannot be recomputed without it.
  assert.notEqual(key, deriveVisitorKey({ vid: VID_A, ip: '203.0.113.5', userAgent: IPHONE, secret: 'another-secret' }))
})

test('visitor key without a visitor ID: IP + browser family + month', () => {
  const now = at('2026-11-20T10:00:00Z')
  const base = deriveVisitorKey({ ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now })
  // Same network, same browser, same month: one visitor.
  assert.equal(base, deriveVisitorKey({ ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now: at('2026-11-28T23:00:00Z') }))
  // A browser update (new version numbers) does not make a new visitor.
  assert.equal(base, deriveVisitorKey({ ip: '203.0.113.5', userAgent: IPHONE.replace(/17_5/g, '17_6').replace('17.5', '17.6'), secret: SECRET, now }))
  // Another network, another browser, or another month does.
  assert.notEqual(base, deriveVisitorKey({ ip: '203.0.113.6', userAgent: IPHONE, secret: SECRET, now }))
  assert.notEqual(base, deriveVisitorKey({ ip: '203.0.113.5', userAgent: CHROME, secret: SECRET, now }))
  assert.notEqual(base, deriveVisitorKey({ ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now: at('2026-12-01T00:00:00Z') }))
  // An unusable visitor ID is treated as none at all.
  assert.equal(base, deriveVisitorKey({ vid: 'short', ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now }))
  // And a key from a visitor ID never collides with the fallback for the same request.
  assert.notEqual(base, deriveVisitorKey({ vid: VID_A, ip: '203.0.113.5', userAgent: IPHONE, secret: SECRET, now }))
})

test('helpers: browser versions are dropped, the salt is the month', () => {
  assert.equal(normaliseUserAgent('Chrome/131.0.0.0  Safari/537.36'), 'chrome/ safari/')
  assert.equal(monthlySalt(at('2026-11-20T10:00:00Z')), '2026-11')
  assert.equal(monthlySalt(at('2026-12-01T00:00:00Z')), '2026-12')
})

const NOW = at('2026-11-20T12:00:00Z')
const minutesAgo = (n) => new Date(NOW.getTime() - n * 60000)
const visit = (extra) => decideEvent({ method: 'POST', userAgent: IPHONE, eventType: 'SCAN', now: NOW, ...extra })

test('visit: the first one counts', () => {
  assert.deepEqual(visit({ lastAt: null }), { record: true, reason: 'ok' })
})

test('visit: a repeat inside 30 minutes is the same visit, after 30 minutes it is a new one', () => {
  assert.deepEqual(visit({ lastAt: minutesAgo(0) }), { record: false, reason: 'duplicate' })
  assert.deepEqual(visit({ lastAt: minutesAgo(29) }), { record: false, reason: 'duplicate' })
  assert.deepEqual(visit({ lastAt: minutesAgo(30) }), { record: true, reason: 'ok' })
  assert.deepEqual(visit({ lastAt: minutesAgo(31) }), { record: true, reason: 'ok' })
  assert.deepEqual(visit({ lastAt: minutesAgo(60 * 24) }), { record: true, reason: 'ok' })
})

test('visit: HEAD requests, bots, missing browsers and the owner never count', () => {
  assert.deepEqual(visit({ method: 'HEAD' }), { record: false, reason: 'head' })
  assert.deepEqual(visit({ method: 'head' }), { record: false, reason: 'head' })
  assert.deepEqual(visit({ userAgent: 'WhatsApp/2.23.20.0 A' }), { record: false, reason: 'bot' })
  assert.deepEqual(visit({ userAgent: '' }), { record: false, reason: 'bot' })
  assert.deepEqual(visit({ userAgent: undefined }), { record: false, reason: 'bot' })
  assert.deepEqual(visit({ isOwner: true }), { record: false, reason: 'owner' })
  // Even when it would otherwise be a brand-new visit.
  assert.deepEqual(visit({ isOwner: true, lastAt: minutesAgo(600) }), { record: false, reason: 'owner' })
})

test('saved contact: once per visitor per profile per 24 hours', () => {
  const save = (lastAt) => decideEvent({ userAgent: IPHONE, eventType: 'CONTACT_SAVE', lastAt, now: NOW })
  assert.equal(save(null).record, true)
  assert.equal(save(minutesAgo(31)).record, false)
  assert.equal(save(minutesAgo(23 * 60 + 59)).record, false)
  assert.equal(save(minutesAgo(24 * 60)).record, true)
})

test('link click: once per visitor per link per 30 minutes', () => {
  const click = (lastAt) => decideEvent({ userAgent: IPHONE, eventType: 'LINK_CLICK', lastAt, now: NOW })
  assert.equal(click(null).record, true)
  assert.equal(click(minutesAgo(5)).record, false)
  assert.equal(click(minutesAgo(30)).record, true)
})

test('contact exchange: every real submission counts', () => {
  const exchange = (lastAt) => decideEvent({ userAgent: IPHONE, eventType: 'CONTACT_EXCHANGE', lastAt, now: NOW })
  assert.equal(exchange(null).record, true)
  assert.equal(exchange(minutesAgo(1)).record, true)
  assert.equal(dedupeSince('CONTACT_EXCHANGE', NOW), null)
})

test('dedupe window: where the look-back starts for each kind of event', () => {
  assert.equal(dedupeSince('SCAN', NOW).toISOString(), '2026-11-20T11:30:00.000Z')
  assert.equal(dedupeSince('LINK_CLICK', NOW).toISOString(), '2026-11-20T11:30:00.000Z')
  assert.equal(dedupeSince('CONTACT_SAVE', NOW).toISOString(), '2026-11-19T12:00:00.000Z')
})
