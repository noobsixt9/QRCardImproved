/*
 * Run with: node --test src/modules/profile/profile.private.test.js
 * No database is touched.
 *
 * Two things are proved here:
 *   1. the rules for the private details (a real date, not in the future, age 13 to 120,
 *      one of four genders or nothing);
 *   2. PRIVACY: a profile row that carries a date of birth and a gender produces a public
 *      payload, an owner preview payload, link preview tags, a vCard, a printed-card
 *      snapshot and a draft that contain neither the keys nor the values.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const priv = require('./profile.private')
const { buildPublicProfile, buildProfileSnapshot, withDraftInfo } = require('./profile.service')
const { updateProfileSchema, draftProfileSchema } = require('./profile.schema')
const { DRAFT_FIELDS, nonDraftableKeys, mergeDraft, applyDraft } = require('./profile.draft')
const { buildVCard } = require('../../utils/vcard')
const { buildProfileTags, renderHeadTags, renderPreviewDocument } = require('../preview/preview.tags')
const { applyTeamBrand } = require('../teams/team.public')
const { matchDisplayed } = require('../verification/verification.rules')

const TODAY = '2026-11-23'

/* ── Dates and ages ──────────────────────────────────────────────────────── */

test('nepalToday is the calendar day in Kathmandu, which changes at 18:15 UTC', () => {
  assert.equal(priv.nepalToday(new Date('2026-11-23T18:14:59.999Z')), '2026-11-23')
  assert.equal(priv.nepalToday(new Date('2026-11-23T18:15:00.000Z')), '2026-11-24')
  assert.equal(priv.nepalToday(new Date('2026-12-31T18:15:00.000Z')), '2027-01-01')
})

test('ageOn counts completed years: the birthday itself counts, the day before does not', () => {
  assert.equal(priv.ageOn('2000-11-24', TODAY), 25)
  assert.equal(priv.ageOn('2000-11-23', TODAY), 26)
  assert.equal(priv.ageOn('2000-11-22', TODAY), 26)
  assert.equal(priv.ageOn('2026-11-23', TODAY), 0)
  assert.equal(priv.ageOn(new Date('2000-11-23T00:00:00.000Z'), TODAY), 26, 'a stored date works too')
})

test('ageOn: born on 29 February, a year older on 1 March in a year without one', () => {
  assert.equal(priv.ageOn('2008-02-29', '2026-02-28'), 17)
  assert.equal(priv.ageOn('2008-02-29', '2026-03-01'), 18)
  assert.equal(priv.ageOn('2008-02-29', '2028-02-28'), 19)
  assert.equal(priv.ageOn('2008-02-29', '2028-02-29'), 20)
})

test('ageOn has no answer without a usable date, or for a date after today', () => {
  for (const value of [null, undefined, '', 'yesterday', '2026-13-40x']) assert.equal(priv.ageOn(value, TODAY), null)
  assert.equal(priv.ageOn('2026-11-24', TODAY), null)
  assert.equal(priv.ageOn('2000-01-01', ''), null)
})

test('the age changes at midnight in Nepal, not at midnight UTC', () => {
  const beforeMidnight = priv.nepalToday(new Date('2026-11-23T18:14:00.000Z')) // 23:59 on the 23rd in Kathmandu
  const afterMidnight = priv.nepalToday(new Date('2026-11-23T18:15:00.000Z')) // 00:00 on the 24th in Kathmandu
  assert.equal(priv.ageOn('2008-11-24', beforeMidnight), 17)
  assert.equal(priv.ageOn('2008-11-24', afterMidnight), 18)
})

test('dayKey gives a plain day for a stored date and null for nothing', () => {
  assert.equal(priv.dayKey(new Date('1998-04-23T00:00:00.000Z')), '1998-04-23')
  assert.equal(priv.dayKey('1998-04-23'), '1998-04-23')
  assert.equal(priv.dayKey('1998-04-23T00:00:00.000Z'), '1998-04-23')
  assert.equal(priv.dayKey(null), null)
  assert.equal(priv.dayKey('nonsense'), null)
})

/* ── The rules of PUT /api/profile/private-details ───────────────────────── */

const check = (body) => priv.privateDetailsSchema(TODAY).safeParse(body)
const firstMessage = (result) => result.error.errors[0].message

test('a date of birth and a gender are accepted, together or alone', () => {
  assert.deepEqual(check({ date_of_birth: '1998-04-23', gender: 'FEMALE' }).data, { date_of_birth: '1998-04-23', gender: 'FEMALE' })
  assert.deepEqual(check({ gender: 'male' }).data, { gender: 'MALE' })
  assert.deepEqual(check({ date_of_birth: '1998-04-23' }).data, { date_of_birth: '1998-04-23' })
  for (const gender of priv.GENDERS) assert.equal(check({ gender }).success, true, gender)
})

test('null or an empty string clears a field', () => {
  assert.deepEqual(check({ date_of_birth: null, gender: null }).data, { date_of_birth: null, gender: null })
  assert.deepEqual(check({ date_of_birth: '', gender: '' }).data, { date_of_birth: null, gender: null })
  assert.deepEqual(priv.privateDetailsData({ date_of_birth: null, gender: null }), { date_of_birth: null, gender: null })
})

test('a date that does not exist is refused', () => {
  for (const value of ['2001-02-29', '1998-13-01', '1998-00-10', '1998-04-31', '23/04/1998', '1998-4-23', 'abc', 19980423, true]) {
    const result = check({ date_of_birth: value })
    assert.equal(result.success, false, String(value))
  }
  assert.match(firstMessage(check({ date_of_birth: '2001-02-29' })), /real date/)
})

test('a date in the future is refused, today minus 13 years is the youngest accepted', () => {
  assert.match(firstMessage(check({ date_of_birth: '2026-11-24' })), /future/)
  assert.match(firstMessage(check({ date_of_birth: '2013-11-24' })), /at least 13/)
  assert.equal(check({ date_of_birth: '2013-11-23' }).success, true, 'thirteenth birthday today')
  assert.match(firstMessage(check({ date_of_birth: TODAY })), /at least 13/)
})

test('an age above 120 is refused', () => {
  assert.equal(check({ date_of_birth: '1905-11-24' }).success, true, '120 years old, 121 tomorrow')
  assert.match(firstMessage(check({ date_of_birth: '1905-11-23' })), /120/)
  assert.equal(check({ date_of_birth: '1800-01-01' }).success, false)
})

test('an unknown gender, an unknown field and an empty body are refused', () => {
  assert.equal(check({ gender: 'ROBOT' }).success, false)
  assert.equal(check({ gender: 7 }).success, false)
  assert.equal(check({ gender: 'FEMALE', full_name: 'Someone Else' }).success, false, 'only the two private fields')
  assert.equal(check({}).success, false)
})

test('what is stored: a date at UTC midnight, and only the fields that were sent', () => {
  assert.deepEqual(priv.privateDetailsData({ date_of_birth: '1998-04-23' }), { date_of_birth: new Date('1998-04-23T00:00:00.000Z') })
  assert.deepEqual(priv.privateDetailsData({ gender: 'OTHER' }), { gender: 'OTHER' })
})

/* ── PRIVACY regression ──────────────────────────────────────────────────── */

// Values that occur nowhere else in a payload, so finding them anywhere is a leak.
const SECRET_DAY = '1987-06-05'
const SECRET_GENDER = 'UNDISCLOSED'

const row = (overrides = {}) => ({
  id: 'p1',
  user_id: 'u1',
  full_name: 'Sita Gurung',
  job_title: 'Civil Engineer',
  company: 'Himal Builders',
  bio: 'Bridges and roads.',
  phone: '+9779800000001',
  whatsapp: null,
  viber: null,
  public_email: 'sita@example.com',
  website: 'https://sita.example.com',
  address: 'Pokhara',
  avatar_url: null,
  social_links: { linkedin: 'https://linkedin.com/in/sita' },
  appearance: null,
  lead_capture_enabled: true,
  full_name_ne: 'सीता गुरुङ',
  job_title_ne: null,
  company_ne: null,
  profile_type: 'PERSONAL',
  privacy: null,
  business: null,
  payment_qr_url: null,
  student: null,
  cv_url: null,
  brochure_url: null,
  career: { open_to_work: true, roles: ['Site Engineer'], note: '' },
  event_mode: null,
  verification: null,
  draft: null,
  draft_updated_at: null,
  is_public: true,
  completeness_score: 80,
  date_of_birth: new Date(`${SECRET_DAY}T00:00:00.000Z`),
  gender: SECRET_GENDER,
  ...overrides,
})

const USER = { id: 'u1', username: 'sita' }

/** Fails when the private keys or their values are anywhere in `value`, at any depth. */
function assertNoPrivateDetails(value, where) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  for (const key of priv.PRIVATE_FIELDS) assert.equal(text.includes(key), false, `${where}: the key "${key}" is present`)
  assert.equal(/dob|birth|gender/i.test(text), false, `${where}: mentions a birth date or gender`)
  assert.equal(text.includes(SECRET_DAY), false, `${where}: the date of birth is present`)
  assert.equal(text.includes('1987'), false, `${where}: the year of birth is present`)
  assert.equal(text.includes(SECRET_GENDER), false, `${where}: the gender is present`)
}

test('the helper itself catches a leak', () => {
  assert.throws(() => assertNoPrivateDetails({ nested: [{ date_of_birth: null }] }, 'probe'))
  assert.throws(() => assertNoPrivateDetails({ note: `born ${SECRET_DAY}` }, 'probe'))
  assert.throws(() => assertNoPrivateDetails({ g: SECRET_GENDER }, 'probe'))
  assert.throws(() => assertNoPrivateDetails({ profile: row() }, 'probe'), 'a spread profile row is caught')
})

test('PRIVACY: the public profile payload has neither the keys nor the values', async () => {
  const payload = await buildPublicProfile(USER, row(), [])
  assert.equal(payload.full_name, 'Sita Gurung', 'the payload is the real one')
  assert.equal('date_of_birth' in payload, false)
  assert.equal('gender' in payload, false)
  assertNoPrivateDetails(payload, 'public profile')
})

test('PRIVACY: every profile type, and every privacy setting, stays clean', async () => {
  const variants = [
    { profile_type: 'BUSINESS', business: { hours: [], items: [] } },
    { profile_type: 'STUDENT', student: { institution: 'Pokhara University', program: 'BE Civil', skills: [], projects: [] } },
    { privacy: { phone: 'hidden', public_email: 'hidden', website: 'hidden', address: 'hidden', cv: 'hidden' } },
    { privacy: { phone: 'request', cv: 'request' }, cv_url: 'https://files.example.com/cv.pdf' },
    { verification: { work: { method: 'EMAIL', domain: 'himal.example.com', for: 'Himal Builders', at: '2026-01-01T00:00:00.000Z' } } },
  ]
  for (const overrides of variants) {
    assertNoPrivateDetails(await buildPublicProfile(USER, row(overrides), []), JSON.stringify(Object.keys(overrides)))
  }
})

test('PRIVACY: the owner preview payload (live with the draft applied) stays clean', async () => {
  const live = row()
  const shown = applyDraft(live, { bio: 'A new bio waiting to be published.' })
  const built = await buildPublicProfile(USER, shown, [])
  const preview = { ...matchDisplayed(applyTeamBrand(built, null), shown), preview: true, has_draft: true }
  assert.equal(preview.bio, 'A new bio waiting to be published.')
  assertNoPrivateDetails(preview, 'owner preview')
})

test('PRIVACY: a team brand on top of the payload adds nothing private', async () => {
  const team = { id: 't1', name: 'Himal Group', slug: 'himal', plan: 'STARTER', brand_color: '#2e8b65', logo_url: null, config: { locked: { company: true, theme: true } } }
  const built = await buildPublicProfile(USER, row(), [])
  assertNoPrivateDetails(matchDisplayed(applyTeamBrand(built, team), row()), 'team-branded card')
})

test('PRIVACY: link preview tags are built from the public payload and stay clean', async () => {
  const payload = await buildPublicProfile(USER, row(), [])
  const tags = buildProfileTags(payload, { siteOrigin: 'https://qrcard.example', assetOrigin: 'https://qrcard.example' })
  assertNoPrivateDetails(tags, 'preview tags')
  assertNoPrivateDetails(renderHeadTags(tags), 'preview tag HTML')
  assertNoPrivateDetails(renderPreviewDocument(tags), 'preview page')
  // Even handed the raw row by mistake, the tag builder reads only its own short list of fields.
  assertNoPrivateDetails(buildProfileTags({ ...row(), username: 'sita' }, { siteOrigin: 'https://qrcard.example' }), 'preview tags from a raw row')
})

test('PRIVACY: the vCard (offline QR and Save Contact) has no birthday and no gender', () => {
  const vcard = buildVCard(row(), 'sita')
  assert.match(vcard, /FN:Sita Gurung/)
  assert.equal(/^BDAY/im.test(vcard), false, 'no BDAY line')
  assert.equal(/^GENDER/im.test(vcard), false, 'no GENDER line')
  assertNoPrivateDetails(vcard, 'vCard')
})

test('PRIVACY: the printed-card snapshot kept on an order stays clean', () => {
  assertNoPrivateDetails(buildProfileSnapshot(row()), 'order snapshot')
})

test('PRIVACY: the private fields cannot enter the draft or the ordinary profile save', () => {
  assert.equal(DRAFT_FIELDS.includes('date_of_birth'), false)
  assert.equal(DRAFT_FIELDS.includes('gender'), false)
  assert.deepEqual(nonDraftableKeys({ date_of_birth: SECRET_DAY, gender: SECRET_GENDER }), ['date_of_birth', 'gender'], 'PUT /profile/draft refuses them by name')
  // The schemas drop keys they do not know, so neither route can write (or echo) them.
  assert.deepEqual(updateProfileSchema.parse({ date_of_birth: SECRET_DAY, gender: SECRET_GENDER }), {})
  assert.deepEqual(draftProfileSchema.parse({ date_of_birth: SECRET_DAY, gender: SECRET_GENDER }), {})
  assert.equal(mergeDraft(row(), { date_of_birth: '2000-01-01', gender: 'MALE', bio: 'New' })?.date_of_birth, undefined)
  assert.equal(mergeDraft(row(), { date_of_birth: '2000-01-01', gender: 'MALE', bio: 'New' })?.gender, undefined)
})

test('the owner alone gets them back, the date as a plain day', () => {
  const own = withDraftInfo(row())
  assert.equal(own.date_of_birth, SECRET_DAY)
  assert.equal(own.gender, SECRET_GENDER)
  assert.equal(withDraftInfo(row({ date_of_birth: null, gender: null })).date_of_birth, null)
})
