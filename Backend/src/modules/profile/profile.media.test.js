/*
 * Run with: node --test src/modules/profile/profile.media.test.js
 * No database is touched: these cover the rules for item photos, the gallery, the
 * order switch and the brochure label inside `business`, and which uploaded files a
 * save stops using.
 */
process.env.APP_BASE_URL = 'http://localhost:5001'

const test = require('node:test')
const assert = require('node:assert/strict')
const { PUBLIC_URL } = require('../../config/storage')
const { updateProfileSchema, draftProfileSchema } = require('./profile.schema')
const { mergeDraft, applyDraft } = require('./profile.draft')
const { buildPublicProfile } = require('./profile.service')
const { parseUpload, isItemPhotoUrl, isGalleryUrl, mediaUrls, foreignMedia, droppedMedia } = require('./profile.media')

const ME = '11111111-2222-4333-8444-555555555555'
const OTHER = '99999999-2222-4333-8444-555555555555'
const local = (folder, n = 1, owner = ME, ext = 'jpg') =>
  `http://localhost:5001/uploads/${folder}/${owner}-17${String(n).padStart(11, '0')}-0123456789ab.${ext}`
const bucket = (folder, n = 1) => `${PUBLIC_URL}/${folder}/${ME}-17${String(n).padStart(11, '0')}-0123456789ab.webp`

const business = (extra) => updateProfileSchema.safeParse({ business: { ...extra } })
const parsed = (extra) => {
  const result = business(extra)
  assert.equal(result.success, true, JSON.stringify(result.error?.issues))
  return result.data.business
}
const refused = (extra) => {
  const result = business(extra)
  assert.equal(result.success, false, JSON.stringify(extra))
  return result.error.issues.map((issue) => issue.message).join(' | ')
}

const OUTSIDE = [
  'https://example.com/momo.jpg',
  'https://evil.example/uploads/item-photos/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.jpg',
  'http://localhost:5001.evil.example/uploads/item-photos/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.jpg',
  'http://localhost:5001/uploads/item-photos/../payment-proofs/secret.jpg',
  'http://localhost:5001/uploads/item-photos/x/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.jpg',
  'http://localhost:5001/uploads/item-photos/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.jpg?x=1',
  'http://localhost:5001/uploads/item-photos/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.pdf',
  'http://localhost:5001/uploads/item-photos/photo.jpg',
  '/uploads/item-photos/11111111-2222-4333-8444-555555555555-1700000000001-0123456789ab.jpg',
  'javascript:alert(1)',
  'data:image/png;base64,AAAA',
]

test('only addresses this server hands out for an upload are recognised', () => {
  assert.deepEqual(parseUpload(local('item-photos')), { folder: 'item-photos', owner: ME })
  assert.deepEqual(parseUpload(bucket('gallery')), { folder: 'gallery', owner: ME })
  assert.equal(isItemPhotoUrl(local('item-photos', 1, ME, 'png')), true)
  assert.equal(isGalleryUrl(local('gallery', 1, ME, 'webp')), true)
  for (const url of OUTSIDE) assert.equal(parseUpload(url), null, url)
  for (const value of [null, undefined, 42, {}, '']) assert.equal(parseUpload(value), null)
})

test('a file from another folder is not an item photo or a gallery photo', () => {
  assert.equal(isItemPhotoUrl(local('gallery')), false)
  assert.equal(isGalleryUrl(local('item-photos')), false)
  for (const folder of ['avatars', 'payment-qr', 'cv', 'brochure', 'print-files', 'payment-proofs']) {
    assert.equal(parseUpload(local(folder)), null, folder)
  }
})

test('an item keeps its uploaded photo, and has no image_url key without one', () => {
  const photo = local('item-photos')
  const out = parsed({ items: [{ name: 'Chicken Momo', price: '250', image_url: photo }, { name: 'Tea', image_url: '' }, { name: 'Coffee', image_url: null }] })
  assert.deepEqual(out.items, [
    { name: 'Chicken Momo', price: '250', note: '', image_url: photo },
    { name: 'Tea', price: '', note: '' },
    { name: 'Coffee', price: '', note: '' },
  ])
})

test('an item photo that is not our own upload is refused', () => {
  for (const url of [...OUTSIDE, local('gallery'), local('avatars')]) {
    assert.match(refused({ items: [{ name: 'Momo', image_url: url }] }), /Item photos must be uploaded/, url)
  }
})

test('at most 8 items can have a photo', () => {
  const items = (count) => Array.from({ length: count }, (_, i) => ({ name: `Item ${i}`, image_url: local('item-photos', i) }))
  assert.equal(parsed({ items: items(8) }).items.length, 8)
  assert.match(refused({ items: items(9) }), /Up to 8 items can have a photo/)
  // More items are fine as long as only 8 carry a photo.
  assert.equal(parsed({ items: [...items(8), { name: 'Plain' }] }).items.length, 9)
})

test('the gallery takes up to 8 uploaded photos with optional captions', () => {
  const a = local('gallery', 1)
  const b = bucket('gallery', 2)
  const out = parsed({ gallery: [{ url: a, caption: '  Our dining hall ' }, { url: b, caption: '' }, { url: local('gallery', 3), caption: null }] })
  assert.deepEqual(out.gallery, [{ url: a, caption: 'Our dining hall' }, { url: b }, { url: local('gallery', 3) }])

  const many = (count) => Array.from({ length: count }, (_, i) => ({ url: local('gallery', i) }))
  assert.equal(parsed({ gallery: many(8) }).gallery.length, 8)
  assert.match(refused({ gallery: many(9) }), /up to 8 photos/)
})

test('the gallery refuses outside links, long captions and the same photo twice', () => {
  for (const url of [...OUTSIDE, local('item-photos'), '']) {
    assert.match(refused({ gallery: [{ url }] }), /Gallery photos must be uploaded/, url)
  }
  assert.equal(parsed({ gallery: [{ url: local('gallery'), caption: 'x'.repeat(80) }] }).gallery[0].caption.length, 80)
  assert.match(refused({ gallery: [{ url: local('gallery'), caption: 'x'.repeat(81) }] }), /80 characters/)
  assert.match(refused({ gallery: [{ url: local('gallery') }, { url: local('gallery') }] }), /only be listed once/)
  assert.equal(business({ gallery: [{ caption: 'no photo' }] }).success, false)
})

test('unused extras leave no keys behind, and unknown keys are dropped', () => {
  const out = parsed({ gallery: [], order_on_whatsapp: false, brochure_label: '  ', brochure_url: 'https://example.com/x.pdf' })
  for (const key of ['gallery', 'order_on_whatsapp', 'brochure_label', 'brochure_url']) assert.equal(key in out, false, key)
  assert.equal('gallery' in parsed({ gallery: null }), false)
})

test('the order switch is a boolean and the brochure label is capped', () => {
  assert.equal(parsed({ order_on_whatsapp: true }).order_on_whatsapp, true)
  assert.equal(business({ order_on_whatsapp: 'yes' }).success, false)
  assert.equal(parsed({ brochure_label: '  Menu ' }).brochure_label, 'Menu')
  assert.equal(business({ brochure_label: 'x'.repeat(41) }).success, false)
})

test('brochure_url and the photo fields cannot be set as profile fields', () => {
  const result = updateProfileSchema.safeParse({ brochure_url: 'https://example.com/x.pdf', image_url: 'https://example.com/x.jpg' })
  assert.equal(result.success, true)
  assert.equal('brochure_url' in result.data, false)
  assert.equal('image_url' in result.data, false)
  assert.equal(draftProfileSchema.safeParse({ business: { items: [{ name: 'Momo', image_url: 'https://example.com/x.jpg' }] } }).success, false)
})

test('mediaUrls lists item photos and gallery photos, and tolerates anything', () => {
  const b = { items: [{ name: 'A', image_url: 'one' }, { name: 'B' }, null], gallery: [{ url: 'two' }, {}, 'x'] }
  assert.deepEqual(mediaUrls(b), ['one', 'two'])
  for (const value of [null, undefined, 'text', [], { items: 'x', gallery: 3 }]) assert.deepEqual(mediaUrls(value), [])
})

test("another account's upload is spotted", () => {
  const mine = local('item-photos', 1)
  const theirs = local('gallery', 2, OTHER)
  const b = { items: [{ name: 'A', image_url: mine }], gallery: [{ url: theirs }] }
  assert.deepEqual(foreignMedia(ME, b), [theirs])
  assert.deepEqual(foreignMedia(OTHER, b), [mine])
  assert.deepEqual(foreignMedia(ME, null), [])
})

test('a file is dropped only when neither the live page nor the draft uses it', () => {
  const a = local('item-photos', 1)
  const b = local('gallery', 2)
  const c = local('gallery', 3)
  const live = { items: [{ name: 'A', image_url: a }], gallery: [{ url: b }] }

  // Taken out in the draft only: the live page still shows both.
  const drafted = { business: live, draft: { business: { items: [{ name: 'A' }], gallery: [{ url: c }] } } }
  assert.deepEqual(droppedMedia(ME, { business: live, draft: null }, drafted), [])

  // Published: the old pictures are no longer used anywhere.
  const published = { business: drafted.draft.business, draft: null }
  assert.deepEqual(droppedMedia(ME, drafted, published).sort(), [a, b].sort())

  // Draft discarded: only what the draft added goes.
  assert.deepEqual(droppedMedia(ME, drafted, { business: live, draft: null }), [c])

  // Reordering or re-captioning drops nothing.
  const reordered = { business: { gallery: [{ url: c, caption: 'x' }, { url: b }] }, draft: null }
  assert.deepEqual(droppedMedia(ME, { business: { gallery: [{ url: b }, { url: c }] }, draft: null }, reordered), [])
})

test("another account's file and outside links are never deleted", () => {
  const theirs = local('gallery', 2, OTHER)
  const before = { business: { gallery: [{ url: theirs }, { url: 'https://example.com/x.jpg' }, { url: local('avatars', 4) }] }, draft: null }
  assert.deepEqual(droppedMedia(ME, before, { business: null, draft: null }), [])
})

test('an item photo saved to the draft is not public until it is published', async () => {
  const photo = local('item-photos', 7)
  const galleryPhoto = local('gallery', 8)
  const live = {
    profile_type: 'BUSINESS',
    brochure_url: local('brochure', 9, ME, 'pdf'),
    business: { hours: [], map_url: '', items_title: 'Menu', items: [{ name: 'Momo', price: '250', note: '' }], payment_label: '' },
  }
  const patch = draftProfileSchema.parse({
    business: { ...live.business, order_on_whatsapp: true, brochure_label: 'Menu', items: [{ name: 'Momo', price: '250', image_url: photo }], gallery: [{ url: galleryPhoto, caption: 'Hall' }] },
  })
  const draft = mergeDraft(live, patch)
  const user = { id: ME, username: 'momo' }

  const before = await buildPublicProfile(user, live, [], null)
  assert.equal('image_url' in before.business.items[0], false)
  assert.equal('gallery' in before.business, false)
  assert.equal(before.brochure_url, live.brochure_url)

  const after = await buildPublicProfile(user, applyDraft({ ...live, draft }), [], null)
  assert.equal(after.business.items[0].image_url, photo)
  assert.deepEqual(after.business.gallery, [{ url: galleryPhoto, caption: 'Hall' }])
  assert.equal(after.business.order_on_whatsapp, true)
  assert.equal(after.business.brochure_label, 'Menu')
})

test('the brochure is only sent for a Business profile', async () => {
  const user = { id: ME, username: 'momo' }
  const row = { brochure_url: local('brochure', 9, ME, 'pdf'), business: { items: [] } }
  assert.equal((await buildPublicProfile(user, { ...row, profile_type: 'BUSINESS' }, [], null)).brochure_url, row.brochure_url)
  for (const profile_type of ['PERSONAL', 'STUDENT']) {
    assert.equal((await buildPublicProfile(user, { ...row, profile_type }, [], null)).brochure_url, null)
  }
})
