const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./card.rules')

const LINKS = [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Shop', url: 'https://shop.example' },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Blog', url: 'https://blog.example' },
]
// A main profile payload as buildPublicProfile returns it, with a phone the owner keeps on request.
const main = () => ({
  username: 'asha', full_name: 'Asha Rai', job_title: 'Engineer', company: 'Himal Tech', bio: 'Main bio',
  phone: null, phone_access: 'request', whatsapp: '9800000001', viber: '9800000002', public_email: 'asha@himal.example',
  website: 'https://himal.example', address: 'Kathmandu', avatar_url: 'https://cdn.example/a.jpg', social_links: { x: 'asha' },
  appearance: { themeId: 'graphite', accent: '#111111', showBio: true }, lead_capture_enabled: true, links: LINKS,
  full_name_ne: 'आशा राई', job_title_ne: 'इन्जिनियर', company_ne: 'हिमाल टेक', profile_type: 'BUSINESS',
  business: { hours: [] }, testimonials: [], payment_qr_url: 'https://cdn.example/q.png', brochure_url: 'https://cdn.example/b.pdf',
  student: null, cv_url: 'https://cdn.example/cv.pdf', cv_access: 'public', career: { open: true }, event: { name: 'Expo' }, verification: {},
})
const card = (extra = {}) => ({ id: 'c1', is_primary: false, is_active: true, username: 'asha_photo', name: 'Asha Rai Photography', title: 'Photographer', company: '', theme: 'sunrise', accent: '#f59e0b', content: {}, ...extra })

test('a card keeps the payload\'s exact key list: it can change values, never add a field', () => {
  const shown = rules.applyCard(main(), card({ content: { bio: 'x', phone: '9811111111', show: { details: false, links: false } } }))
  assert.deepEqual(Object.keys(shown).sort(), Object.keys(main()).sort())
})

test('the card\'s own name, title, company, theme and accent; the rest falls back to the profile', () => {
  const shown = rules.applyCard(main(), card())
  assert.equal(shown.username, 'asha_photo')
  assert.deepEqual([shown.full_name, shown.job_title, shown.company], ['Asha Rai Photography', 'Photographer', null])
  assert.deepEqual(shown.appearance, { themeId: 'sunrise', accent: '#f59e0b', showBio: true })
  // The Nepali spellings belong to the profile's own name and company.
  assert.deepEqual([shown.full_name_ne, shown.job_title_ne, shown.company_ne], [null, null, null])
  assert.deepEqual([shown.bio, shown.public_email, shown.website, shown.address], ['Main bio', 'asha@himal.example', 'https://himal.example', 'Kathmandu'])
  assert.equal(shown.links.length, 2)
  assert.deepEqual(shown.business, { hours: [] })
})

test('the same name keeps the Nepali spelling', () => {
  const shown = rules.applyCard(main(), card({ name: 'Asha Rai', title: 'Engineer', company: 'Himal Tech' }))
  assert.deepEqual([shown.full_name_ne, shown.job_title_ne, shown.company_ne], ['आशा राई', 'इन्जिनियर', 'हिमाल टेक'])
})

test('a card can only hide or replace: the profile\'s privacy is never widened', () => {
  // The phone is on request on the profile; a card with no number of its own does not open it.
  const inherited = rules.applyCard(main(), card())
  assert.deepEqual([inherited.phone, inherited.phone_access], [null, 'request'])
  // Hidden values in the payload stay hidden when the card says "show".
  const hiddenMain = { ...main(), public_email: null, website: null, address: null }
  const shown = rules.applyCard(hiddenMain, card({ content: { show: { email: true, website: true, address: true } } }))
  assert.deepEqual([shown.public_email, shown.website, shown.address], [null, null, null])
  // The card's own number is the card's to show.
  const own = rules.applyCard(main(), card({ content: { phone: '9811111111' } }))
  assert.deepEqual([own.phone, own.phone_access], ['9811111111', 'public'])
})

test('show switches hide each part, and details hides everything below the contact block', () => {
  const off = Object.fromEntries(rules.SHOW_KEYS.map((key) => [key, false]))
  const shown = rules.applyCard(main(), card({ content: { phone: '9811111111', email: 'p@x.example', show: off } }))
  assert.deepEqual([shown.phone, shown.phone_access, shown.public_email, shown.website, shown.address], [null, 'hidden', null, null, null])
  assert.deepEqual([shown.whatsapp, shown.viber, shown.social_links, shown.avatar_url], [null, null, null, null])
  assert.deepEqual(shown.links, [])
  for (const key of ['business', 'testimonials', 'payment_qr_url', 'brochure_url', 'student', 'cv_url', 'cv_access', 'career', 'event']) assert.equal(shown[key], null, key)
})

test('link_ids picks from the account\'s own active links only', () => {
  const shown = rules.applyCard(main(), card({ content: { link_ids: [LINKS[1].id.toUpperCase(), '33333333-3333-4333-8333-333333333333'] } }))
  assert.deepEqual(shown.links.map((l) => l.title), ['Blog'])
  assert.deepEqual(rules.applyCard(main(), card({ content: { link_ids: [] } })).links, [])
})

test('the primary card and a missing card leave the payload alone', () => {
  const payload = main()
  assert.equal(rules.applyCard(payload, null), payload)
  assert.equal(rules.applyCard(payload, card({ is_primary: true })), payload)
})

test('content is stored through normalizeContent: known keys only, no defaults, no junk', () => {
  assert.deepEqual(rules.normalizeContent(null), {})
  assert.deepEqual(rules.normalizeContent({ bio: '  ', show: { phone: true, links: 'no' }, admin: true, __proto__: { x: 1 } }), {})
  assert.deepEqual(
    rules.normalizeContent({ bio: ' Hi ', show: { phone: false, nonsense: false }, link_ids: ['nope', LINKS[0].id, LINKS[0].id], user_id: 'x' }),
    { bio: 'Hi', show: { phone: false }, link_ids: [LINKS[0].id] },
  )
  assert.equal(rules.readContent({}).show.details, true)
  assert.equal(rules.readContent({}).link_ids, null)
})

test('the schemas are strict and refuse what could be injected into a vCard, a link or an NFC record', () => {
  const ok = { label: 'Work', username: 'asha_work', name: 'Asha Rai' }
  assert.equal(rules.createSchema.safeParse(ok).success, true)
  for (const extra of [{ user_id: 'x' }, { is_primary: true }, { is_active: true }, { scans: 5 }, { content: { admin: true } }, { content: { show: { everything: false } } }]) {
    assert.equal(rules.createSchema.safeParse({ ...ok, ...extra }).success, false, JSON.stringify(extra))
  }
  for (const bad of [
    { name: 'Asha\nEMAIL:evil@x.example' }, { label: 'a\u0000b' }, { title: 'x'.repeat(101) }, { accent: 'red' }, { theme: '../x' },
    { content: { website: 'javascript:alert(1)' } }, { content: { website: 'https://a.example/\nx' } }, { content: { email: 'not-an-email' } },
    { content: { phone: '98; DROP' } }, { content: { address: 'a\r\nb' } }, { content: { bio: 'x'.repeat(501) } }, { content: { link_ids: ['1'] } },
  ]) assert.equal(rules.createSchema.safeParse({ ...ok, ...bad }).success, false, JSON.stringify(bad))
  const parsed = rules.createSchema.parse({ ...ok, content: { email: 'Asha@Example.COM', website: 'https://a.example' } })
  assert.equal(parsed.content.email, 'asha@example.com')
  assert.equal(rules.activateSchema.safeParse({ active: false, is_primary: true }).success, false)
})

test('only a switched-on additional card with a name that passes the username rules is live', () => {
  assert.equal(rules.isLiveCard(card()), true)
  assert.equal(rules.isLiveCard(card({ is_active: false })), false)
  assert.equal(rules.isLiveCard(card({ is_primary: true })), false)
  // Names kept from before cards had pages: hyphens, reserved words, look-alikes.
  for (const username of ['asha-photo', 'admin', 'adm1n', 'qrcard_help', '12345', 'ab', '']) assert.equal(rules.isLiveCard(card({ username })), false, username)
  assert.equal(rules.isLiveCard(null), false)
})

test('a card\'s vCard is built from what its page shows, nothing more', () => {
  const shown = rules.applyCard(main(), card({ content: { show: { email: false } } }))
  assert.deepEqual(rules.vcardSource(shown), { full_name: 'Asha Rai Photography', company: null, job_title: 'Photographer', phone: null, public_email: null, website: 'https://himal.example', bio: 'Main bio' })
})

test('a deleted card is only a holder of its address: nothing of it is shown or kept', () => {
  const gone = card({ ...rules.tombstone(new Date('2026-11-23T00:00:00Z')) })
  assert.equal(rules.isTombstone(gone), true)
  assert.equal(rules.isLiveCard({ ...gone, is_active: true }), false)
  assert.deepEqual(rules.tombstone(new Date('2026-11-23T00:00:00Z')), { label: 'Deleted', name: '', title: null, company: null, accent: null, is_active: false, content: { deleted_at: '2026-11-23T00:00:00.000Z' } })
  const payload = main()
  assert.equal(rules.applyCard(payload, gone), payload)
  // The marker cannot be set through the API: normalizeContent drops it.
  assert.deepEqual(rules.normalizeContent({ deleted_at: '2026-01-01T00:00:00.000Z' }), {})
  assert.equal(rules.contentSchema.safeParse({ deleted_at: 'x' }).success, false)
  assert.equal(rules.isTombstone(card()), false)
  assert.equal(rules.isTombstone(null), false)
})
