/*
 * Run with: node --test src/modules/profile/profile.business.test.js
 * No database is touched: these cover the review link and guest Wi-Fi rules
 * and how they reach the public response.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { updateProfileSchema, draftProfileSchema, isGooglePlaceUrl } = require('./profile.schema')
const { mergeDraft, applyDraft } = require('./profile.draft')
const { buildPublicProfile } = require('./profile.service')

const business = (extra) => updateProfileSchema.safeParse({ business: { ...extra } })
const parsed = (extra) => {
  const result = business(extra)
  assert.equal(result.success, true, JSON.stringify(result.error?.issues))
  return result.data.business
}

const GOOD = [
  'https://g.page/r/CabcDEF123/review',
  'https://g.page/momo-ghar',
  'https://g.co/kgs/AbCd12',
  'https://maps.app.goo.gl/AbCdEfGh123',
  'https://goo.gl/maps/AbCdEfGh123',
  'https://www.google.com/maps/place/Momo+Ghar/@27.7,85.3,17z',
  'https://google.com.np/maps/place/Momo+Ghar',
  'https://maps.google.com/?cid=1234567890',
  'https://search.google.com/local/writereview?placeid=ChIJabc123',
  'https://www.google.com/search?q=Momo+Ghar+Kathmandu',
  'http://maps.app.goo.gl/AbCdEfGh123',
]

const BAD = [
  'https://example.com/review',
  'https://facebook.com/momoghar/reviews',
  'https://google.com.evil.example/maps/place/x',
  'https://g.page.evil.example/r/abc',
  'https://evil.example/?next=https://g.page/r/abc',
  'https://google.evil.io/maps',
  'https://www.google.com/',
  'https://www.google.com/search',
  'https://docs.google.com/forms/d/abc',
  'https://goo.gl/abc',
  'https://g.co/other',
  'https://user@g.page/r/abc',
  'ftp://g.page/r/abc',
  'javascript:alert(1)',
  'not a link',
]

test('Google review and Maps links are accepted', () => {
  for (const url of GOOD) {
    assert.equal(isGooglePlaceUrl(url), true, url)
    assert.equal(parsed({ review_url: url }).review_url, url)
  }
})

test('links on any other host are refused with a message that says why', () => {
  for (const url of BAD) {
    const result = business({ review_url: url })
    assert.equal(result.success, false, url)
    assert.match(result.error.issues[0].message, /Google/)
    assert.deepEqual(result.error.issues[0].path, ['business', 'review_url'])
  }
})

test('a review link is trimmed, gains https:// and has a length limit', () => {
  assert.equal(parsed({ review_url: '  g.page/r/abc/review  ' }).review_url, 'https://g.page/r/abc/review')
  assert.equal(business({ review_url: `https://g.page/r/${'a'.repeat(500)}` }).success, false)
})

test('an empty review link is removed, not stored', () => {
  for (const value of ['', '   ', null, undefined]) {
    assert.equal('review_url' in parsed({ review_url: value }), false)
  }
})

test('Wi-Fi name and password are trimmed', () => {
  assert.deepEqual(parsed({ wifi: { ssid: '  Momo Ghar Guest ', password: ' momo1234  ' } }).wifi, {
    ssid: 'Momo Ghar Guest',
    password: 'momo1234',
  })
})

test('an open network keeps the name and no password key', () => {
  assert.deepEqual(parsed({ wifi: { ssid: 'Open Cafe', password: '  ' } }).wifi, { ssid: 'Open Cafe' })
  assert.deepEqual(parsed({ wifi: { ssid: 'Open Cafe' } }).wifi, { ssid: 'Open Cafe' })
})

test('a password without a network name is dropped, and empty Wi-Fi is removed', () => {
  assert.equal('wifi' in parsed({ wifi: { ssid: '   ', password: 'secret123' } }), false)
  assert.equal('wifi' in parsed({ wifi: { password: 'secret123' } }), false)
  assert.equal('wifi' in parsed({ wifi: { ssid: '', password: '' } }), false)
  assert.equal('wifi' in parsed({ wifi: null }), false)
  assert.equal('wifi' in parsed({}), false)
})

test('Wi-Fi limits: 32 characters for the name, 63 for the password', () => {
  assert.equal(business({ wifi: { ssid: 'a'.repeat(32), password: 'b'.repeat(63) } }).success, true)
  assert.equal(business({ wifi: { ssid: 'a'.repeat(33) } }).success, false)
  assert.equal(business({ wifi: { ssid: 'Guest', password: 'b'.repeat(64) } }).success, false)
})

test('the other business fields are unchanged and unknown keys are still dropped', () => {
  const out = parsed({ map_url: 'maps.app.goo.gl/x', payment_label: ' eSewa ', wifi: { ssid: 'G', extra: 1 }, other: 1 })
  assert.deepEqual(out, {
    hours: [], map_url: 'https://maps.app.goo.gl/x', items_title: 'Menu', items: [], payment_label: 'eSewa', wifi: { ssid: 'G' },
  })
})

const row = (extra) => ({
  id: 'p1', user_id: 'u1', full_name: 'Momo Ghar', profile_type: 'BUSINESS', privacy: null, draft: null,
  business: { hours: [], map_url: '', items_title: 'Menu', items: [], payment_label: '' },
  ...extra,
})
const user = { id: 'u1', username: 'momoghar' }

test('drafted review link and Wi-Fi stay private until published', async () => {
  const live = row()
  const patch = draftProfileSchema.parse({
    business: { ...live.business, review_url: 'g.page/r/abc/review', wifi: { ssid: 'Guest', password: 'momo1234' } },
  })
  const draft = mergeDraft(live, patch)
  assert.equal(draft.business.review_url, 'https://g.page/r/abc/review')

  const visitor = await buildPublicProfile(user, { ...live, draft }, [])
  assert.equal(visitor.business.review_url, undefined)
  assert.equal(visitor.business.wifi, undefined)

  const published = await buildPublicProfile(user, applyDraft(live, draft), [])
  assert.equal(published.business.review_url, 'https://g.page/r/abc/review')
  assert.deepEqual(published.business.wifi, { ssid: 'Guest', password: 'momo1234' })
})

test('saving the same business again leaves no draft', () => {
  const live = row({ business: { hours: [], map_url: '', items_title: 'Menu', items: [], payment_label: '', wifi: { ssid: 'Guest' } } })
  const patch = draftProfileSchema.parse({ business: { ...live.business, review_url: '', wifi: { ssid: 'Guest', password: '' } } })
  assert.equal(mergeDraft(live, patch), null)
})

test('review link and Wi-Fi are not sent for a profile that is not a business', async () => {
  const stored = { review_url: 'https://g.page/r/abc/review', wifi: { ssid: 'Guest', password: 'momo1234' } }
  for (const profile_type of ['PERSONAL', 'STUDENT']) {
    const data = await buildPublicProfile(user, row({ profile_type, business: stored }), [])
    assert.equal(data.business, null)
    assert.equal(JSON.stringify(data).includes('momo1234'), false)
  }
})
