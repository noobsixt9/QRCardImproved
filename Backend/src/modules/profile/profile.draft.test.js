/*
 * Run with: node --test src/modules/profile/profile.draft.test.js
 * No database is touched: these cover the pure draft logic and the shape of
 * the public response.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { mergeDraft, pruneDraft, applyDraft, sameValue, nonDraftableKeys } = require('./profile.draft')
const { draftProfileSchema } = require('./profile.schema')
const { buildPublicProfile } = require('./profile.service')

const live = () => ({
  id: 'p1',
  user_id: 'u1',
  full_name: 'Aarav Shrestha',
  job_title: 'Designer',
  company: null,
  bio: 'Live bio',
  phone: '9800000000',
  public_email: 'aarav@example.com',
  website: 'https://aarav.example.com',
  address: 'Kathmandu',
  avatar_url: null,
  social_links: { linkedin: 'https://linkedin.com/in/aarav', github: null },
  appearance: null,
  privacy: null,
  profile_type: 'PERSONAL',
  business: null,
  student: null,
  event_mode: null,
  lead_capture_enabled: true,
  is_public: true,
  draft: null,
  draft_updated_at: null,
})

test('a draft keeps only the fields that differ from live', () => {
  const draft = mergeDraft(live(), { job_title: 'Lead Designer', full_name: 'Aarav Shrestha', company: '' })
  assert.deepEqual(draft, { job_title: 'Lead Designer' })
})

test('reverting a drafted value clears it, and an empty draft is null', () => {
  const profile = { ...live(), draft: { job_title: 'Lead Designer', phone: '9811111111' } }
  assert.deepEqual(mergeDraft(profile, { job_title: 'Designer' }), { phone: '9811111111' })
  assert.equal(mergeDraft({ ...profile, draft: { job_title: 'Lead Designer' } }, { job_title: 'Designer' }), null)
})

test('null and "" are the same when comparing with live', () => {
  assert.equal(mergeDraft(live(), { company: '', phone: '9800000000' }), null)
  assert.equal(sameValue({ a: '', b: [] }, { a: null }), true)
  assert.equal(sameValue({ a: 'x' }, null), false)
})

test('a drafted website is normalised like a live one, so the same address is not a change', () => {
  assert.equal(mergeDraft(live(), { website: 'aarav.example.com' }), null)
  assert.deepEqual(mergeDraft(live(), { website: 'new.example.com' }), { website: 'https://new.example.com' })
})

test('drafted privacy is a full object merged over live and earlier drafts', () => {
  const first = mergeDraft(live(), { privacy: { phone: 'hidden' } })
  assert.deepEqual(first.privacy, { phone: 'hidden', public_email: 'public', website: 'public', address: 'public', cv: 'public' })
  const second = mergeDraft({ ...live(), draft: first }, { privacy: { address: 'hidden' } })
  assert.deepEqual(second.privacy, { phone: 'hidden', public_email: 'public', website: 'public', address: 'hidden', cv: 'public' })
  // Back to everything public, which is what a missing privacy object means.
  assert.equal(mergeDraft({ ...live(), draft: second }, { privacy: { phone: 'public', address: 'public' } }), null)
})

test('a stored draft that live has caught up with is pruned on read', () => {
  assert.equal(pruneDraft(live(), { job_title: 'Designer', is_public: false }), null)
})

test('fields that are saved live are refused, and bad values fail validation', () => {
  assert.deepEqual(nonDraftableKeys({ job_title: 'x', is_public: false, event_mode: null, avatar_url: 'x' }), ['is_public', 'event_mode', 'avatar_url'])
  assert.equal(draftProfileSchema.safeParse({ public_email: 'not-an-email' }).success, false)
  assert.equal(draftProfileSchema.safeParse({ full_name: '' }).success, false)
  assert.equal(draftProfileSchema.safeParse({ profile_type: 'ROBOT' }).success, false)
  assert.equal(draftProfileSchema.safeParse({ job_title: 'Lead Designer' }).success, true)
})

const user = { id: 'u1', username: 'aarav' }

test('the public response is built from live columns only while a draft exists', async () => {
  const profile = {
    ...live(),
    draft: { full_name: 'DRAFT NAME', phone: '9899999999', bio: 'DRAFT BIO', privacy: { phone: 'public', public_email: 'public', website: 'hidden', address: 'public' } },
    draft_updated_at: new Date(),
  }
  const data = await buildPublicProfile(user, profile, [])
  assert.equal(data.full_name, 'Aarav Shrestha')
  assert.equal(data.phone, '9800000000')
  assert.equal(data.bio, 'Live bio')
  assert.equal(data.website, 'https://aarav.example.com')
  assert.equal('draft' in data, false)
  assert.equal('draft_updated_at' in data, false)
  assert.equal(JSON.stringify(data).includes('DRAFT'), false)
  assert.equal(JSON.stringify(data).includes('9899999999'), false)
})

test('a preview applies the draft and still hides what privacy hides', async () => {
  const profile = {
    ...live(),
    draft: { full_name: 'New Name', phone: '9899999999', privacy: { phone: 'hidden', public_email: 'hidden', website: 'public', address: 'public' } },
  }
  const data = await buildPublicProfile(user, applyDraft(profile), [])
  assert.equal(data.full_name, 'New Name')
  assert.equal(data.phone, null)
  assert.equal(data.phone_access, 'hidden')
  assert.equal(data.public_email, null)
  assert.equal(JSON.stringify(data).includes('9899999999'), false)
  assert.equal(JSON.stringify(data).includes('aarav@example.com'), false)

  // A number kept on request is not handed to a preview either.
  const onRequest = await buildPublicProfile(user, applyDraft({ ...live(), draft: { privacy: { phone: 'request' } } }), [])
  assert.equal(onRequest.phone, null)
  assert.equal(onRequest.phone_access, 'request')
})

test('WhatsApp and Viber numbers are normalised, validated and drafted', () => {
  const parsed = draftProfileSchema.parse({ whatsapp: '980-000 0000', viber: '+977 9800000000' })
  assert.deepEqual(parsed, { whatsapp: '+9779800000000', viber: '+9779800000000' })
  assert.equal(draftProfileSchema.safeParse({ whatsapp: '12345' }).success, false)
  assert.equal(draftProfileSchema.safeParse({ viber: 'call me' }).success, false)
  assert.deepEqual(draftProfileSchema.parse({ whatsapp: '' }), { whatsapp: null })

  assert.deepEqual(mergeDraft(live(), parsed), parsed)
  // Typing the live number again, in another spelling, leaves nothing to publish.
  assert.equal(mergeDraft({ ...live(), whatsapp: '+9779800000000' }, { whatsapp: '9800000000' }), null)
})

test('the public profile carries WhatsApp and Viber whatever the phone privacy is', async () => {
  const user = { id: 'u1', username: 'aarav' }
  const profile = { ...live(), whatsapp: '+9779800000000', viber: '+9779800000000', privacy: { phone: 'hidden' } }
  const data = await buildPublicProfile(user, profile, [])
  assert.equal(data.phone, null)
  assert.equal(data.whatsapp, '+9779800000000')
  assert.equal(data.viber, '+9779800000000')
  const none = await buildPublicProfile(user, live(), [])
  assert.equal(none.whatsapp, null)
  assert.equal(none.viber, null)
})

test('Open to Work and the CV privacy choice go through the draft and are public only once published', async () => {
  const career = { open_to_work: true, roles: ['Product Designer', 'UX Researcher'], note: 'Available from January' }
  const parsed = draftProfileSchema.parse({ career, privacy: { cv: 'request' } })
  assert.deepEqual(parsed.career, career)
  assert.deepEqual(nonDraftableKeys({ career }), [])

  const profile = { ...live(), profile_type: 'STUDENT', cv_url: 'https://cdn.example/cv/aarav.pdf' }
  const draft = mergeDraft(profile, parsed)
  assert.deepEqual(draft.career, career)
  assert.equal(draft.privacy.cv, 'request')
  // Saving the same thing again once it is live leaves nothing to publish.
  assert.equal(mergeDraft({ ...profile, career, privacy: { cv: 'request' } }, parsed), null)
  // Switching it off again on a profile that never had it is no change either.
  assert.equal(mergeDraft(profile, { career: null }), null)

  // Visitors still get the live profile: no tag, and the CV as public as it was.
  const before = await buildPublicProfile(user, profile, [])
  assert.equal(before.career, null)
  assert.equal(before.cv_url, 'https://cdn.example/cv/aarav.pdf')
  // The owner's preview, and the page after publishing, show the tag and keep the file back.
  const after = await buildPublicProfile(user, applyDraft({ ...profile, draft }), [])
  assert.deepEqual(after.career, career)
  assert.equal(after.cv_url, null)
  assert.equal(after.cv_access, 'request')
  assert.equal(JSON.stringify(after).includes('aarav.pdf'), false)
})
