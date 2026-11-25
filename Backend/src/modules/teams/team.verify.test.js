const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./team.verify.rules')

const NOW = new Date('2026-11-23T06:00:00Z')
const team = (extra = {}) => ({ id: 't1', name: 'Himal Finance', kind: 'BUSINESS', public_verify: true, logo_url: 'https://cdn.example/l.png', template_config: {}, ...extra })
const member = (extra = {}) => ({
  id: 'm1', user_id: 'u1', name: 'Sita Rai', email: 'sita@himal.example', job_title: 'Collector', status: 'ACTIVE', member_no: 'HF-0042',
  valid_until: null, verify_code: 'ABCDE12345', card_slug: 'sita_rai', team: team(),
  user: { is_active: true, profile: { is_public: true, avatar_url: 'https://cdn.example/s.jpg', appearance: {} } },
  ...extra,
})

test('a code is 10 symbols of an unambiguous 32-symbol alphabet: 50 bits', () => {
  assert.equal(rules.ALPHABET.length, 32)
  assert.equal(new Set(rules.ALPHABET).size, 32)
  for (const confusing of 'ILOU') assert.equal(rules.ALPHABET.includes(confusing), false)
  assert.equal(Math.log2(rules.ALPHABET.length ** rules.CODE_LENGTH), 50)
  const seen = new Set()
  for (let i = 0; i < 2000; i += 1) {
    const code = rules.generateCode()
    assert.match(code, rules.CODE_PATTERN)
    seen.add(code)
  }
  assert.equal(seen.size, 2000)
})

test('every symbol is equally likely: each byte value maps to one of 32 symbols, 8 values each', () => {
  const counts = new Map()
  for (let byte = 0; byte < 256; byte += 1) {
    const code = rules.generateCode(() => Buffer.alloc(rules.CODE_LENGTH, byte))
    counts.set(code[0], (counts.get(code[0]) || 0) + 1)
  }
  assert.equal(counts.size, 32)
  assert.deepEqual([...new Set(counts.values())], [8])
})

test('a typed code is read forgivingly and anything else is not a code', () => {
  assert.equal(rules.normalizeCode('abcde-12345'), 'ABCDE12345')
  assert.equal(rules.normalizeCode(' ABCDE 12345 '), 'ABCDE12345')
  assert.equal(rules.normalizeCode('OIL0112345'), '0110112345')
  for (const bad of ['', 'ABCDE1234', 'ABCDE123456', 'ABCDE1234U', 'ABCDE1234!', '<script>', '../../etc', "' OR 1=1 --", 'A'.repeat(41), null, undefined, 5, {}, ['ABCDE12345']]) {
    assert.equal(rules.normalizeCode(bad), null, String(bad))
  }
  assert.equal(rules.formatCode('ABCDE12345'), 'ABCDE-12345')
  assert.equal(rules.formatCode('x'), '')
})

test('the public answer holds exactly these keys and never an email, a phone, a username or an id', () => {
  const record = rules.publicRecord(member(), { teamVerified: true, now: NOW })
  assert.deepEqual(Object.keys(record).sort(), [...rules.PUBLIC_KEYS].sort())
  assert.deepEqual(Object.keys(record.company).sort(), [...rules.COMPANY_KEYS].sort())
  assert.deepEqual(record, {
    kind: 'BUSINESS', status: 'ACTIVE', name: 'Sita Rai', job_title: 'Collector', photo_url: 'https://cdn.example/s.jpg',
    member_no: null, valid_until: null, company: { name: 'Himal Finance', logo_url: 'https://cdn.example/l.png', verified: true },
  })
  const text = JSON.stringify(record)
  for (const secret of ['sita@himal.example', 'HF-0042', 'sita_rai', 'u1', 'm1', 't1']) assert.equal(text.includes(secret), false, secret)
})

test('the staff number is shown only when the owner chose to', () => {
  const shown = rules.publicRecord(member({ team: team({ template_config: { verifyShowNumber: true } }) }), { now: NOW })
  assert.equal(shown.member_no, 'HF-0042')
  assert.equal(rules.publicRecord(member({ team: team({ template_config: { verifyShowNumber: 'yes' } }) }), { now: NOW }).member_no, null)
})

test('the photo is lent only by a public, active profile that shows one', () => {
  const photo = (user) => rules.publicRecord(member({ user }), { now: NOW }).photo_url
  assert.equal(photo(null), null)
  assert.equal(photo({ is_active: false, profile: { is_public: true, avatar_url: 'https://x/a.jpg' } }), null)
  assert.equal(photo({ is_active: true, profile: { is_public: false, avatar_url: 'https://x/a.jpg' } }), null)
  assert.equal(photo({ is_active: true, profile: { is_public: true, avatar_url: 'https://x/a.jpg', appearance: { showAvatar: false } } }), null)
  assert.equal(photo({ is_active: true, profile: { is_public: true, avatar_url: '' } }), null)
})

test('status: active, expired after the last valid day in Nepal, former when switched off or left', () => {
  const until = rules.dayEnd('2026-11-23')
  assert.equal(rules.dayOf(until), '2026-11-23')
  // 23:59 in Nepal on the day is still valid; a minute past midnight is not.
  assert.equal(rules.recordStatus(member({ valid_until: until }), new Date('2026-11-23T18:14:00Z')), 'ACTIVE')
  assert.equal(rules.recordStatus(member({ valid_until: until }), new Date('2026-11-23T18:16:00Z')), 'EXPIRED')
  assert.equal(rules.recordStatus(member({ status: 'DEACTIVATED' }), NOW), 'FORMER')
  assert.equal(rules.recordStatus(member({ status: 'LEFT', user_id: null }), NOW), 'FORMER')
  for (const status of ['INVITED', 'DECLINED', 'SOMETHING']) assert.equal(rules.recordStatus(member({ status }), NOW), null)

  const expired = rules.publicRecord(member({ valid_until: rules.dayEnd('2026-01-01') }), { now: NOW })
  assert.deepEqual([expired.status, expired.valid_until], ['EXPIRED', '2026-01-01'])
  // A former member: that the record ended, the name and the company. Nothing else.
  const former = rules.publicRecord(member({ status: 'DEACTIVATED', team: team({ template_config: { verifyShowNumber: true } }) }), { now: NOW })
  assert.deepEqual(former, { kind: 'BUSINESS', status: 'FORMER', name: 'Sita Rai', job_title: null, photo_url: null, member_no: null, valid_until: null, company: { name: 'Himal Finance', logo_url: 'https://cdn.example/l.png', verified: false } })
})

test('everything that must not be told apart gives the same nothing', () => {
  const none = [
    rules.publicRecord(null, { now: NOW }),
    rules.publicRecord(member({ team: team({ public_verify: false }) }), { now: NOW }),
    rules.publicRecord(member({ team: null }), { now: NOW }),
    rules.publicRecord(member({ status: 'INVITED', user_id: null }), { now: NOW }),
    rules.publicRecord(member({ status: 'DECLINED' }), { now: NOW }),
    rules.publicRecord(member({ verify_code: null }), { now: NOW }),
    rules.publicRecord(member({ verify_code: 'short' }), { now: NOW }),
    rules.publicRecord(member({ status: 'DEACTIVATED', team: team({ template_config: { verifyHideFormer: true } }) }), { now: NOW }),
    rules.publicRecord(member({ status: 'LEFT', team: team({ template_config: { verifyHideFormer: true } }) }), { now: NOW }),
  ]
  assert.deepEqual(none, none.map(() => null))
  assert.deepEqual(rules.NOT_FOUND, { status: 404, body: { success: false, code: 'NO_RECORD', message: 'No record was found for this code' } })
  assert.ok(Object.isFrozen(rules.NOT_FOUND.body))
})

test('a school uses the same record with its own kind', () => {
  assert.equal(rules.publicRecord(member({ team: team({ kind: 'SCHOOL' }) }), { now: NOW }).kind, 'SCHOOL')
  assert.equal(rules.teamKind({ kind: 'CASINO' }), 'BUSINESS')
})

test('the line on a member\'s own card: only an active, unexpired, joined member of a team with the check on', () => {
  assert.deepEqual(rules.staffLine(member(), team(), NOW), { company: 'Himal Finance', code: 'ABCDE12345', kind: 'BUSINESS' })
  assert.equal(rules.staffLine(member(), team({ public_verify: false }), NOW), null)
  assert.equal(rules.staffLine(member({ status: 'DEACTIVATED' }), team(), NOW), null)
  assert.equal(rules.staffLine(member({ valid_until: rules.dayEnd('2026-01-01') }), team(), NOW), null)
  assert.equal(rules.staffLine(member({ verify_code: null }), team(), NOW), null)
  assert.equal(rules.staffLine(member({ user_id: null }), team(), NOW), null)
  assert.equal(rules.staffLine(null, team(), NOW), null)
})

test('dates: a real day in Nepal or nothing', () => {
  assert.equal(rules.dayEnd(null), null)
  assert.equal(rules.dayEnd(''), null)
  for (const bad of ['2026-02-30', '2026-13-01', '23/11/2026', '1999-01-01', '2101-01-01', 'tomorrow', '2026-1-1']) assert.equal(rules.dayEnd(bad), undefined, bad)
  assert.equal(rules.dayEnd('2026-04-13').toISOString(), '2026-04-13T18:14:59.999Z')
  assert.equal(rules.dayOf(null), null)
  assert.equal(rules.dayOf('nonsense'), null)
})

test('a staff number can never open a spreadsheet formula', () => {
  for (const ok of ['HF-0042', '2081/BCA/17', 'A 12.b_3']) assert.match(ok, rules.MEMBER_NO)
  for (const bad of ['=1+1', '+977', '-5', '@cmd', '\tx', ' x', 'a;b', 'a"b', 'x'.repeat(41), '']) assert.doesNotMatch(bad, rules.MEMBER_NO)
})

test('the owner\'s two choices are read strictly and written back as stored', () => {
  assert.deepEqual(rules.verifyOptions({ template_config: { verifyShowNumber: true, verifyHideFormer: 1 } }), { showNumber: true, hideFormer: false })
  assert.deepEqual(rules.storedOptions({ template_config: null }), { verifyShowNumber: false, verifyHideFormer: false })
})
