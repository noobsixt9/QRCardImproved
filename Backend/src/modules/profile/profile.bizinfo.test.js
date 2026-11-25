/*
 * Run with: node --test src/modules/profile/profile.bizinfo.test.js
 * No database is touched: these cover the rules for offers and notices, holiday
 * closures, branches and the date style, and what of them reaches a visitor.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { updateProfileSchema, draftProfileSchema } = require('./profile.schema')
const { mergeDraft, applyDraft } = require('./profile.draft')
const { buildPublicProfile } = require('./profile.service')
const { nepalToday, isIsoDate, isNoticeActive, isClosureCurrent, publicBusiness } = require('./profile.bizinfo')

const business = (extra) => updateProfileSchema.safeParse({ business: { ...extra } })
const parsed = (extra) => {
  const result = business(extra)
  assert.equal(result.success, true, JSON.stringify(result.error?.issues))
  return result.data.business
}
const rejected = (extra, pattern) => {
  const result = business(extra)
  assert.equal(result.success, false, `accepted: ${JSON.stringify(extra)}`)
  if (pattern) assert.match(result.error.issues.map((i) => i.message).join(' | '), pattern)
}

const notice = (extra) => ({ id: 'n1', kind: 'OFFER', title: 'Dashain Offer', text: '15% off', ends_on: '2026-10-22', ...extra })
const branch = (extra) => ({ id: 'b1', name: 'Patan Branch', address: 'Pulchowk, Lalitpur', ...extra })

// ── Nepal's day ──────────────────────────────────────────────────

test('today is the calendar day in Nepal, whatever the server clock says', () => {
  // 18:14 UTC is 23:59 in Nepal; one minute later Nepal is on the next day.
  assert.equal(nepalToday(Date.parse('2026-11-01T18:14:00Z')), '2026-11-01')
  assert.equal(nepalToday(Date.parse('2026-11-01T18:15:00Z')), '2026-11-02')
  assert.equal(nepalToday(new Date('2026-12-31T18:15:00Z')), '2027-01-01')
  assert.equal(nepalToday(Date.parse('2026-11-01T00:00:00Z')), '2026-11-01')
})

test('only real calendar days are dates', () => {
  for (const good of ['2026-10-22', '2028-02-29', '2000-01-01']) assert.equal(isIsoDate(good), true, good)
  for (const bad of ['2026-02-30', '2027-02-29', '2026-13-01', '2026-1-5', '22-10-2026', '2026-10-22T00:00:00Z', '', null, 20261022, '1999-12-31', '2101-01-01']) {
    assert.equal(isIsoDate(bad), false, String(bad))
  }
})

// ── Notices ──────────────────────────────────────────────────────

test('a notice is stored trimmed, and an empty start date or text is not kept as a date', () => {
  const [n] = parsed({ notices: [notice({ title: '  Dashain Offer ', text: ' 15% off ', starts_on: '' })] }).notices
  assert.deepEqual(n, { id: 'n1', kind: 'OFFER', title: 'Dashain Offer', text: '15% off', ends_on: '2026-10-22' })
  const [m] = parsed({ notices: [notice({ kind: 'NOTICE', starts_on: '2026-10-10', text: null })] }).notices
  assert.deepEqual(m, { id: 'n1', kind: 'NOTICE', title: 'Dashain Offer', text: '', ends_on: '2026-10-22', starts_on: '2026-10-10' })
})

test('a notice without an id is given one', () => {
  const [n] = parsed({ notices: [notice({ id: undefined })] }).notices
  assert.match(n.id, /^[a-f0-9]{12}$/)
})

test('notice rules: kind, title, lengths, dates and the limit of 3', () => {
  rejected({ notices: [notice({ kind: 'SALE' })] }, /OFFER or NOTICE/)
  rejected({ notices: [notice({ kind: undefined })] })
  rejected({ notices: [notice({ title: '   ' })] }, /needs a title/)
  rejected({ notices: [notice({ title: 'a'.repeat(61) })] }, /60 characters/)
  rejected({ notices: [notice({ text: 'a'.repeat(201) })] }, /200 characters/)
  rejected({ notices: [notice({ ends_on: undefined })] }, /End date is required/)
  rejected({ notices: [notice({ ends_on: '' })] }, /End date/)
  rejected({ notices: [notice({ ends_on: '2026-02-30' })] }, /End date/)
  rejected({ notices: [notice({ ends_on: '22 Oct 2026' })] }, /End date/)
  rejected({ notices: [notice({ starts_on: 'soon' })] }, /Start date/)
  rejected({ notices: [notice({ starts_on: '2026-10-23' })] }, /before the start date/)
  rejected({ notices: [notice(), notice()] }, /own id/)
  rejected({ notices: [notice({ id: '<script>' })] }, /Invalid id/)
  assert.equal(parsed({ notices: [notice({ title: 'a'.repeat(60), text: 'b'.repeat(200), starts_on: '2026-10-22' })] }).notices.length, 1)
  assert.equal(parsed({ notices: [1, 2, 3].map((i) => notice({ id: `n${i}` })) }).notices.length, 3)
  rejected({ notices: [1, 2, 3, 4].map((i) => notice({ id: `n${i}` })) }, /At most 3/)
})

test('a notice runs from its start day to the end of its last day', () => {
  const n = { ends_on: '2026-10-22', starts_on: '2026-10-10' }
  assert.equal(isNoticeActive(n, '2026-10-09'), false)
  assert.equal(isNoticeActive(n, '2026-10-10'), true)
  assert.equal(isNoticeActive(n, '2026-10-22'), true)
  assert.equal(isNoticeActive(n, '2026-10-23'), false)
  assert.equal(isNoticeActive({ ends_on: '2026-10-22' }, '2020-01-01'), true)
  assert.equal(isNoticeActive({ ends_on: 'never' }, '2026-10-22'), false)
  assert.equal(isNoticeActive(null, '2026-10-22'), false)
})

// ── Closures ─────────────────────────────────────────────────────

test('closures are stored in date order, and an empty reason is dropped', () => {
  const out = parsed({
    closures: [
      { from: '2026-11-08', to: '2026-11-12', reason: '  Tihar ' },
      { from: '2026-10-19', to: '2026-10-19', reason: '' },
    ],
  }).closures
  assert.deepEqual(out, [
    { from: '2026-10-19', to: '2026-10-19' },
    { from: '2026-11-08', to: '2026-11-12', reason: 'Tihar' },
  ])
})

test('closure rules: both days, their order, the reason length and the limit of 20', () => {
  rejected({ closures: [{ from: '2026-11-08' }] }, /Last closed day is required/)
  rejected({ closures: [{ to: '2026-11-08' }] }, /First closed day is required/)
  rejected({ closures: [{ from: '2026-11-31', to: '2026-12-01' }] }, /First closed day/)
  rejected({ closures: [{ from: '2026-11-09', to: '2026-11-08' }] }, /cannot be before/)
  rejected({ closures: [{ from: '2026-11-08', to: '2026-11-08', reason: 'a'.repeat(61) }] }, /60 characters/)
  const many = (count) => Array.from({ length: count }, (_, i) => ({ from: `2027-01-${String(i + 1).padStart(2, '0')}`, to: `2027-01-${String(i + 1).padStart(2, '0')}` }))
  assert.equal(parsed({ closures: many(20) }).closures.length, 20)
  rejected({ closures: many(21) }, /At most 20/)
})

test('a closure counts until its last day has passed', () => {
  const c = { from: '2026-11-08', to: '2026-11-12' }
  assert.equal(isClosureCurrent(c, '2026-10-01'), true)
  assert.equal(isClosureCurrent(c, '2026-11-12'), true)
  assert.equal(isClosureCurrent(c, '2026-11-13'), false)
  assert.equal(isClosureCurrent({ from: '2026-11-12', to: '2026-11-08' }, '2026-11-01'), false)
  assert.equal(isClosureCurrent({ from: 'x', to: 'y' }, '2026-11-01'), false)
})

// ── Branches ─────────────────────────────────────────────────────

const HOURS = [{ day: 0, open: '10:00', close: '18:00' }, { day: 6, closed: true }]

test('a branch keeps only what was filled in', () => {
  assert.deepEqual(parsed({ branches: [branch({ phone: '', map_url: '', hours: null })] }).branches, [
    { id: 'b1', name: 'Patan Branch', address: 'Pulchowk, Lalitpur' },
  ])
  assert.deepEqual(parsed({ branches: [branch({ hours: [] })] }).branches, [{ id: 'b1', name: 'Patan Branch', address: 'Pulchowk, Lalitpur' }])
  const [full] = parsed({ branches: [branch({ phone: ' 01-5550000 ', map_url: 'maps.app.goo.gl/AbCd', hours: HOURS })] }).branches
  assert.deepEqual(full, {
    id: 'b1', name: 'Patan Branch', address: 'Pulchowk, Lalitpur', phone: '01-5550000', map_url: 'https://maps.app.goo.gl/AbCd',
    hours: [{ day: 0, closed: false, open: '10:00', close: '18:00' }, { day: 6, closed: true, open: '', close: '' }],
  })
})

test('a branch map link must be on one of Google\'s hosts, like the review link', () => {
  for (const url of ['https://example.com/map', 'https://google.com.evil.example/maps/place/x', 'javascript:alert(1)', 'https://www.google.com/']) {
    rejected({ branches: [branch({ map_url: url })] }, /Google Maps link/)
  }
  for (const url of ['https://maps.app.goo.gl/AbCd', 'https://www.google.com/maps/place/Momo+Ghar', 'g.page/momo-ghar']) {
    assert.equal(business({ branches: [branch({ map_url: url })] }).success, true, url)
  }
})

test('branch rules: name, address, phone, hours and the limit of 6', () => {
  rejected({ branches: [branch({ name: ' ' })] }, /needs a name/)
  rejected({ branches: [branch({ name: 'a'.repeat(61) })] }, /60 characters/)
  rejected({ branches: [branch({ address: '' })] }, /needs an address/)
  rejected({ branches: [branch({ address: 'a'.repeat(161) })] }, /160 characters/)
  rejected({ branches: [branch({ phone: 'call us' })] }, /phone number/)
  rejected({ branches: [branch({ phone: '12345' })] }, /phone number/)
  assert.equal(business({ branches: [branch({ phone: '+977 980-0000000' })] }).success, true)
  rejected({ branches: [branch({ hours: [{ day: 0, open: '25:00', close: '18:00' }] })] }, /HH:MM/)
  rejected({ branches: [branch({ hours: [{ day: 0, open: '', close: '' }] })] }, /required unless the day is closed/)
  rejected({ branches: [branch({ hours: [{ day: 1, closed: true }, { day: 1, closed: true }] })] }, /only be listed once/)
  rejected({ branches: [branch(), branch()] }, /own id/)
  const many = (count) => Array.from({ length: count }, (_, i) => branch({ id: `b${i}` }))
  assert.equal(parsed({ branches: many(6) }).branches.length, 6)
  rejected({ branches: many(7) }, /At most 6/)
})

// ── Date style ───────────────────────────────────────────────────

test('the date style is AD, BS or BOTH, and the default is not stored', () => {
  assert.equal(parsed({ date_style: 'AD' }).date_style, 'AD')
  assert.equal(parsed({ date_style: 'BS' }).date_style, 'BS')
  assert.equal('date_style' in parsed({ date_style: 'BOTH' }), false)
  assert.equal('date_style' in parsed({ date_style: null }), false)
  rejected({ date_style: 'NEPALI' }, /AD, BS or BOTH/)
})

test('a business that uses none of this keeps the JSON it had', () => {
  const out = parsed({ notices: [], closures: [], branches: [], date_style: 'BOTH' })
  for (const key of ['notices', 'closures', 'branches', 'date_style']) assert.equal(key in out, false, key)
  const none = parsed({})
  for (const key of ['notices', 'closures', 'branches', 'date_style']) assert.equal(key in none, false, key)
})

// ── What a visitor receives ──────────────────────────────────────

// 2026-11-10 12:00 in Nepal.
const NOW = Date.parse('2026-11-10T06:15:00Z')

test('the public business holds running notices and closures that have not passed', () => {
  const stored = {
    hours: [], map_url: '',
    notices: [
      { id: 'a', kind: 'OFFER', title: 'Running', text: '', ends_on: '2026-11-10' },
      { id: 'b', kind: 'NOTICE', title: 'Ended Yesterday', text: '', ends_on: '2026-11-09' },
      { id: 'c', kind: 'OFFER', title: 'Starts Tomorrow', text: '', starts_on: '2026-11-11', ends_on: '2026-11-20' },
      { id: 'd', kind: 'NOTICE', title: 'Started Today', text: '', starts_on: '2026-11-10', ends_on: '2026-11-20' },
    ],
    closures: [
      { from: '2026-10-19', to: '2026-10-21', reason: 'Dashain' },
      { from: '2026-11-08', to: '2026-11-10', reason: 'Tihar' },
      { from: '2026-12-25', to: '2026-12-25' },
    ],
    branches: [{ id: 'b1', name: 'Patan', address: 'Pulchowk' }],
    date_style: 'BS',
  }
  const copy = JSON.parse(JSON.stringify(stored))
  const out = publicBusiness(stored, NOW)
  assert.deepEqual(out.notices.map((n) => n.id), ['a', 'd'])
  assert.deepEqual(out.closures.map((c) => c.from), ['2026-11-08', '2026-12-25'])
  assert.deepEqual(out.branches, stored.branches)
  assert.equal(out.date_style, 'BS')
  assert.deepEqual(stored, copy, 'the stored JSON is not changed')
})

test('the day changes at midnight in Nepal, not in UTC', () => {
  const stored = { notices: [{ id: 'a', kind: 'OFFER', title: 'Last Day', text: '', ends_on: '2026-11-10' }], closures: [{ from: '2026-11-10', to: '2026-11-10' }] }
  // 23:59 on the 10th in Nepal (18:14 UTC): still shown.
  const before = publicBusiness(stored, Date.parse('2026-11-10T18:14:00Z'))
  assert.equal(before.notices.length, 1)
  assert.equal(before.closures.length, 1)
  // 00:00 on the 11th in Nepal, while UTC is still on the 10th: gone.
  const after = publicBusiness(stored, Date.parse('2026-11-10T18:15:00Z'))
  assert.equal('notices' in after, false)
  assert.equal('closures' in after, false)
})

test('nothing to show leaves no empty keys, and odd input is survived', () => {
  const out = publicBusiness({ hours: [], notices: [{ ends_on: '2020-01-01' }], closures: 'x' }, NOW)
  assert.deepEqual(out, { hours: [] })
  assert.equal(publicBusiness(null, NOW), null)
  assert.equal(publicBusiness('x', NOW), null)
  assert.equal(publicBusiness([], NOW), null)
  assert.deepEqual(publicBusiness({ notices: [null, 5, {}] }, NOW), {})
})

const row = (extra) => ({
  id: 'p1', user_id: 'u1', full_name: 'Momo Ghar', profile_type: 'BUSINESS', privacy: null, draft: null,
  business: { hours: [], map_url: '', items_title: 'Menu', items: [], payment_label: '' },
  ...extra,
})
const user = { id: 'u1', username: 'momoghar' }

test('the public profile leaves out ended notices and past closures', async () => {
  const ended = { id: 'old', kind: 'NOTICE', title: 'Long Gone', text: 'secret-old-text', ends_on: '2020-01-01' }
  const running = { id: 'new', kind: 'OFFER', title: 'Always On', text: '', ends_on: '2099-12-31' }
  const data = await buildPublicProfile(user, row({
    business: { ...row().business, notices: [ended, running], closures: [{ from: '2020-01-01', to: '2020-01-02' }, { from: '2099-01-01', to: '2099-01-01' }] },
  }), [])
  assert.deepEqual(data.business.notices, [running])
  assert.deepEqual(data.business.closures, [{ from: '2099-01-01', to: '2099-01-01' }])
  assert.equal(JSON.stringify(data).includes('secret-old-text'), false)
})

test('drafted notices and branches stay private until published', async () => {
  const live = row()
  const patch = draftProfileSchema.parse({
    business: { ...live.business, notices: [notice({ ends_on: '2099-12-31' })], branches: [branch()], date_style: 'BS' },
  })
  const draft = mergeDraft(live, patch)
  assert.equal(draft.business.notices.length, 1)

  const visitor = await buildPublicProfile(user, { ...live, draft }, [])
  assert.equal(visitor.business.notices, undefined)
  assert.equal(visitor.business.branches, undefined)

  const published = await buildPublicProfile(user, applyDraft(live, draft), [])
  assert.equal(published.business.notices[0].title, 'Dashain Offer')
  assert.equal(published.business.branches[0].name, 'Patan Branch')
  assert.equal(published.business.date_style, 'BS')
})

test('saving the same business again leaves no draft', () => {
  const stored = parsed({ notices: [notice()], closures: [{ from: '2026-11-08', to: '2026-11-12', reason: 'Tihar' }], branches: [branch({ hours: HOURS })], date_style: 'AD' })
  const live = row({ business: stored })
  // The editor sends empty optional values as "" and null.
  const again = draftProfileSchema.parse({
    business: {
      ...stored,
      notices: [{ ...stored.notices[0], starts_on: '' }],
      branches: [{ ...stored.branches[0], phone: '', map_url: '' }],
    },
  })
  assert.equal(mergeDraft(live, again), null)
  const defaults = draftProfileSchema.parse({ business: { ...row().business, notices: [], closures: [], branches: [], date_style: 'BOTH' } })
  assert.equal(mergeDraft(row(), defaults), null)
})

test('none of it is sent for a profile that is not a business', async () => {
  const stored = { notices: [notice({ ends_on: '2099-12-31' })], branches: [branch()] }
  for (const profile_type of ['PERSONAL', 'STUDENT']) {
    const data = await buildPublicProfile(user, row({ profile_type, business: stored }), [])
    assert.equal(data.business, null)
  }
})
