/*
 * Run with: node --test src/modules/verification/verification.rules.test.js
 * No database and no mail: these cover the pure rules of the verified email badge.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./verification.rules')

const SECRET = 'test-secret'
const CONTEXT = { userId: 'u1', kind: 'WORK', email: 'sita@acme.com.np' }
const at = (iso) => new Date(iso)

const pendingRow = (overrides = {}) => ({
  email: CONTEXT.email,
  kind: 'WORK',
  code_hash: rules.hashCode('123456', CONTEXT, SECRET),
  created_at: at('2026-01-01T10:00:00Z'),
  expires_at: at('2026-01-01T10:15:00Z'),
  attempts: 0,
  ...overrides,
})

// ── Domains ───────────────────────────────────────────────────────

test('the domain is read from a tidy address and nothing else', () => {
  assert.equal(rules.emailDomain('  Sita@Acme.COM.np '), 'acme.com.np')
  assert.equal(rules.emailDomain('a.b+c@student.ku.edu.np'), 'student.ku.edu.np')
  for (const bad of ['', 'sita', 'sita@', '@acme.com', 'sita@acme', 'a@b@acme.com', 'sita@-acme.com', 'sita@acme..com',
    'sita@192.168.1.1', 'si ta@acme.com', 'sita@acme.c', null, undefined, 42]) {
    assert.equal(rules.emailDomain(bad), null, `should refuse ${bad}`)
  }
})

test('domains with letters from another script are refused, so a badge cannot imitate a real domain', () => {
  assert.equal(rules.emailDomain('sita@аcme.com'), null) // Cyrillic "а"
  assert.equal(rules.emailDomain('sita@काठमाडौं.com'), null)
})

test('public mailboxes are refused for both kinds', () => {
  const free = ['a@gmail.com', 'a@googlemail.com', 'a@yahoo.com', 'a@yahoo.co.uk', 'a@yahoo.com.au', 'a@outlook.com',
    'a@outlook.in', 'a@hotmail.com', 'a@hotmail.fr', 'a@live.com', 'a@icloud.com', 'a@me.com', 'a@proton.me',
    'a@protonmail.com', 'a@aol.com', 'a@gmx.de', 'a@yandex.ru', 'a@zoho.com', 'a@mail.com', 'A@GMAIL.COM',
    'a@mail.yahoo.com']
  for (const email of free) {
    assert.deepEqual(rules.checkEmail(email, 'WORK'), { ok: false, code: 'FREE_MAILBOX' }, email)
    assert.deepEqual(rules.checkEmail(email, 'STUDENT'), { ok: false, code: 'FREE_MAILBOX' }, email)
  }
})

test('a name that only resembles a public mailbox is not refused', () => {
  for (const email of ['a@notgmail.com', 'a@gmail.acme.com.np', 'a@mail.ku.edu.np', 'a@liveworks.com.np', 'a@me.com.np']) {
    assert.equal(rules.checkEmail(email, 'WORK').ok, true, email)
  }
})

test('throwaway and reserved addresses are refused', () => {
  for (const email of ['a@mailinator.com', 'a@yopmail.com', 'a@x.mailinator.com', 'a@example.com', 'a@acme.test', 'a@host.local']) {
    assert.deepEqual(rules.checkEmail(email, 'WORK'), { ok: false, code: 'DISPOSABLE' }, email)
  }
})

test('an invalid address is reported as such', () => {
  assert.deepEqual(rules.checkEmail('not-an-email', 'WORK'), { ok: false, code: 'INVALID_EMAIL' })
})

test('a work badge takes any organisation domain', () => {
  assert.deepEqual(rules.checkEmail('Sita@Acme.com.np', 'WORK'), { ok: true, email: 'sita@acme.com.np', domain: 'acme.com.np' })
  assert.equal(rules.checkEmail('lecturer@ku.edu.np', 'WORK').ok, true)
})

test('a student badge needs an academic domain', () => {
  const academic = ['a@ku.edu.np', 'a@student.ku.edu.np', 'a@ncit.edu.np', 'a@mit.edu', 'a@alum.mit.edu', 'a@ox.ac.uk',
    'a@cs.ox.ac.uk', 'a@iitb.ac.in', 'a@unimelb.edu.au']
  for (const email of academic) assert.equal(rules.checkEmail(email, 'STUDENT').ok, true, email)

  const notAcademic = ['a@acme.com.np', 'a@college.com.np', 'a@school.org.np', 'a@edu.np', 'a@ac.uk',
    'a@education.com', 'a@ku.edu.np.evil.com', 'a@myedu.com', 'a@ku.edu.info']
  for (const email of notAcademic) {
    assert.deepEqual(rules.checkEmail(email, 'STUDENT'), { ok: false, code: 'NOT_ACADEMIC' }, email)
  }
})

test('the verified domain is the full one, subdomain included', () => {
  assert.equal(rules.checkEmail('a@student.ku.edu.np', 'STUDENT').domain, 'student.ku.edu.np')
})

test('the masked address shows the first letter and the domain only', () => {
  assert.equal(rules.maskEmail('Sita.Sharma@ku.edu.np'), 's•••@ku.edu.np')
  assert.equal(rules.maskEmail('nope'), '')
})

// ── The code ──────────────────────────────────────────────────────

test('a code is six digits, leading zeros kept', () => {
  for (let i = 0; i < 200; i += 1) assert.match(rules.generateCode(), /^\d{6}$/)
})

test('the stored hash is not the code and is tied to user, kind and address', () => {
  const hash = rules.hashCode('123456', CONTEXT, SECRET)
  assert.match(hash, /^[0-9a-f]{64}$/)
  assert.ok(!hash.includes('123456'))
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123456', CONTEXT, SECRET)), true)
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123457', CONTEXT, SECRET)), false)
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123456', { ...CONTEXT, userId: 'u2' }, SECRET)), false)
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123456', { ...CONTEXT, kind: 'STUDENT' }, SECRET)), false)
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123456', { ...CONTEXT, email: 'other@acme.com.np' }, SECRET)), false)
  assert.equal(rules.hashesMatch(hash, rules.hashCode('123456', CONTEXT, 'another-secret')), false)
  assert.equal(rules.hashesMatch(hash, ''), false)
  assert.equal(rules.hashesMatch('', ''), false)
  assert.equal(rules.hashesMatch(hash, 'abcd'), false)
})

test('a code lasts 15 minutes', () => {
  assert.equal(rules.CODE_TTL_MINUTES, 15)
  assert.equal(rules.expiryFrom(at('2026-01-01T10:00:00Z')).toISOString(), '2026-01-01T10:15:00.000Z')
  const row = pendingRow()
  assert.equal(rules.isExpired(row, at('2026-01-01T10:14:59Z')), false)
  assert.equal(rules.isExpired(row, at('2026-01-01T10:15:00Z')), true)
  assert.equal(rules.isExpired(null), true)
})

test('the right code is accepted while the request is live', () => {
  assert.deepEqual(rules.judgeAttempt(pendingRow(), '123456', CONTEXT, at('2026-01-01T10:05:00Z'), SECRET), { ok: true })
  assert.deepEqual(rules.judgeAttempt(pendingRow({ attempts: 4 }), '123456', CONTEXT, at('2026-01-01T10:05:00Z'), SECRET), { ok: true })
})

test('the right code is refused once expired', () => {
  assert.deepEqual(
    rules.judgeAttempt(pendingRow(), '123456', CONTEXT, at('2026-01-01T10:15:01Z'), SECRET),
    { ok: false, code: 'EXPIRED' },
  )
})

test('five wrong codes void the request, and the right code no longer works after that', () => {
  const now = at('2026-01-01T10:05:00Z')
  assert.equal(rules.MAX_ATTEMPTS, 5)
  for (let attempts = 0; attempts < 4; attempts += 1) {
    assert.deepEqual(
      rules.judgeAttempt(pendingRow({ attempts }), '000000', CONTEXT, now, SECRET),
      { ok: false, code: 'WRONG_CODE', attempts_left: 4 - attempts },
    )
  }
  assert.deepEqual(
    rules.judgeAttempt(pendingRow({ attempts: 4 }), '000000', CONTEXT, now, SECRET),
    { ok: false, code: 'TOO_MANY_ATTEMPTS', attempts_left: 0 },
  )
  assert.deepEqual(
    rules.judgeAttempt(pendingRow({ attempts: 5 }), '123456', CONTEXT, now, SECRET),
    { ok: false, code: 'TOO_MANY_ATTEMPTS', attempts_left: 0 },
  )
  assert.equal(rules.isUsable(pendingRow({ attempts: 5 }), now), false)
  assert.equal(rules.isUsable(pendingRow({ attempts: 4 }), now), true)
})

test('no pending request means nothing to confirm', () => {
  assert.deepEqual(rules.judgeAttempt(null, '123456', CONTEXT, new Date(), SECRET), { ok: false, code: 'NO_PENDING' })
})

test('a new code can be sent 60 seconds after the last one', () => {
  const row = pendingRow()
  assert.equal(rules.cooldownRemaining(row, at('2026-01-01T10:00:00Z')), 60)
  assert.equal(rules.cooldownRemaining(row, at('2026-01-01T10:00:59.500Z')), 1)
  assert.equal(rules.cooldownRemaining(row, at('2026-01-01T10:01:00Z')), 0)
  assert.equal(rules.cooldownRemaining(null), 0)
  assert.equal(rules.resendAt(row).toISOString(), '2026-01-01T10:01:00.000Z')
})

// ── Still matching ────────────────────────────────────────────────

const profile = (overrides = {}) => ({
  company: 'Acme Nepal Pvt. Ltd.',
  profile_type: 'STUDENT',
  student: { institution: 'Kathmandu University' },
  verification: {
    work: { domain: 'acme.com.np', for: 'Acme Nepal Pvt. Ltd.', at: '2026-01-01T10:00:00.000Z' },
    student: { domain: 'student.ku.edu.np', for: 'Kathmandu University', at: '2026-01-01T10:00:00.000Z' },
  },
  ...overrides,
})

test('the comparison ignores case and surrounding space, and never matches empty text', () => {
  assert.equal(rules.sameSubject('Kathmandu University', '  kathmandu UNIVERSITY '), true)
  assert.equal(rules.sameSubject('Kathmandu University', 'Kathmandu Univ.'), false)
  assert.equal(rules.sameSubject('', ''), false)
  assert.equal(rules.sameSubject(null, undefined), false)
})

test('both badges are public while the company and institution are unchanged', () => {
  assert.deepEqual(rules.publicBadges(profile()), {
    work: { method: 'EMAIL', domain: 'acme.com.np', at: '2026-01-01T10:00:00.000Z', organisation: 'Acme Nepal Pvt. Ltd.' },
    student: { method: 'EMAIL', domain: 'student.ku.edu.np', at: '2026-01-01T10:00:00.000Z', organisation: 'Kathmandu University' },
  })
})

test('the public verification carries the domain, the date and the organisation shown, never an address', () => {
  const badges = rules.publicBadges(profile())
  assert.deepEqual(Object.keys(badges.work), ['method', 'domain', 'at', 'organisation'])
  assert.deepEqual(Object.keys(badges.student), ['method', 'domain', 'at', 'organisation'])
  assert.ok(!JSON.stringify(badges).includes('@'))
})

test('the organisation is the text the profile shows now, not the spelling stored at verification', () => {
  assert.equal(rules.publicBadges(profile({ company: 'ACME Nepal Pvt. Ltd.' })).work.organisation, 'ACME Nepal Pvt. Ltd.')
})

// ── A team that locks the company ─────────────────────────────────

const WORK = { domain: 'acme.com.np', at: '2026-01-01T10:00:00.000Z' }

test('with no team the payload keeps its verifications', () => {
  const row = profile()
  const payload = { company: row.company, verification: rules.publicBadges(row) }
  assert.deepEqual(rules.matchDisplayed(payload, row).verification, payload.verification)
})

test('a team that puts another company on the card drops the workplace verification, not the education one', () => {
  const row = profile()
  const payload = { company: 'Himal Traders', team: { name: 'Himal Traders' }, verification: rules.publicBadges(row) }
  const out = rules.matchDisplayed(payload, row)
  assert.equal(out.verification.work, undefined)
  assert.equal(out.verification.student.domain, 'student.ku.edu.np')
  assert.equal(out.company, 'Himal Traders')
  // the payload passed in is left as it was
  assert.ok(payload.verification.work)
})

test('a workplace verified for the team name shows under the lock, even when the member typed another company', () => {
  const row = profile({ company: 'My Side Project', verification: { work: { ...WORK, for: 'Himal Traders' } } })
  assert.deepEqual(rules.publicBadges(row), {})
  const out = rules.matchDisplayed({ company: 'himal traders ', verification: {} }, row)
  assert.deepEqual(out.verification.work, { method: 'EMAIL', ...WORK, organisation: 'himal traders' })
})

test('leaving the team hides a workplace verified for the team name', () => {
  const row = profile({ company: 'My Side Project', verification: { work: { ...WORK, for: 'Himal Traders' } } })
  assert.equal(rules.matchDisplayed({ company: row.company }, row).verification.work, undefined)
})

test('matching is skipped for payloads that are not a profile', () => {
  assert.equal(rules.matchDisplayed(null, profile()), null)
  const card = { inactive: true }
  assert.equal(rules.matchDisplayed(card, null), card)
})

test('changing the company hides the work badge and leaves the student one', () => {
  assert.deepEqual(Object.keys(rules.publicBadges(profile({ company: 'Another Company' }))), ['student'])
  assert.equal(rules.badgeIsActive(profile({ company: 'Another Company' }), 'WORK'), false)
  assert.equal(rules.publicBadges(profile({ company: '  ACME nepal pvt. ltd. ' })).work.domain, 'acme.com.np')
  assert.equal(rules.publicBadges(profile({ company: null })).work, undefined)
})

test('changing the institution, or leaving the student profile type, hides the student badge', () => {
  assert.equal(rules.publicBadges(profile({ student: { institution: 'Tribhuvan University' } })).student, undefined)
  assert.equal(rules.publicBadges(profile({ student: null })).student, undefined)
  assert.equal(rules.publicBadges(profile({ profile_type: 'PERSONAL' })).student, undefined)
  assert.equal(rules.publicBadges(profile({ profile_type: 'PERSONAL' })).work.domain, 'acme.com.np')
})

test('no stored verification, or a malformed one, gives no badge', () => {
  assert.deepEqual(rules.publicBadges(profile({ verification: null })), {})
  assert.deepEqual(rules.publicBadges(profile({ verification: 'yes' })), {})
  assert.deepEqual(rules.publicBadges(profile({ verification: { work: { domain: '', for: 'Acme Nepal Pvt. Ltd.' } } })), {})
  assert.deepEqual(rules.publicBadges(profile({ verification: { work: { domain: 'acme.com.np' } } })), {})
  assert.deepEqual(rules.publicBadges(null), {})
})

// ── Verifications granted by a QRCard admin from a document ──────

const ADMIN_ID = '11111111-2222-4333-8444-555555555555'
const manual = (overrides = {}) => rules.adminBadge({
  subject: 'Acme Nepal Pvt. Ltd.', checked: 'PAN', note: 'PAN 301234567, certificate seen on a video call', by: ADMIN_ID,
  at: '2026-03-05T08:00:00.000Z', ...overrides,
})

test('a manual verification is stored with its method, what was checked, the note and who granted it', () => {
  assert.deepEqual(manual(), {
    method: 'ADMIN', for: 'Acme Nepal Pvt. Ltd.', at: '2026-03-05T08:00:00.000Z', checked: 'PAN',
    note: 'PAN 301234567, certificate seen on a video call', by: ADMIN_ID,
  })
  assert.equal(manual({ checked: 'PASSPORT' }).checked, 'OTHER')
})

test('the public payload of a manual verification never carries the note, the admin or a document number', () => {
  const row = profile({ verification: { work: manual(), student: manual({ subject: 'Kathmandu University', checked: 'STUDENT_ID', note: 'ID card no. KU-2291' }) } })
  const badges = rules.publicBadges(row)
  assert.deepEqual(badges.work, { method: 'ADMIN', checked: 'PAN', at: '2026-03-05T08:00:00.000Z', organisation: 'Acme Nepal Pvt. Ltd.' })
  assert.deepEqual(Object.keys(badges.student), ['method', 'checked', 'at', 'organisation'])
  const sent = JSON.stringify(rules.matchDisplayed({ company: row.company }, row))
  for (const secret of ['301234567', 'video call', 'KU-2291', ADMIN_ID, 'note', '"by"']) assert.ok(!sent.includes(secret), secret)
  // readBadge itself never returns them, so nothing built from it can.
  assert.deepEqual(Object.keys(rules.readBadge(row.verification, 'WORK')), ['method', 'checked', 'for', 'at'])
})

test('an unknown document word is sent as OTHER, never as the stored text', () => {
  const row = profile({ verification: { work: { ...manual(), checked: 'PAN 301234567' } } })
  assert.equal(rules.publicBadges(row).work.checked, 'OTHER')
})

test('a manual verification follows the same matching rule: editing the company hides it', () => {
  const row = profile({ verification: { work: manual() } })
  assert.equal(rules.badgeIsActive(row, 'WORK'), true)
  assert.equal(rules.badgeIsActive({ ...row, company: 'acme nepal pvt. ltd. ' }, 'WORK'), true)
  assert.equal(rules.badgeIsActive({ ...row, company: 'Another Company' }, 'WORK'), false)
  assert.deepEqual(rules.publicBadges({ ...row, company: 'Another Company' }), {})
  // Under a team lock it counts only for the company the card really shows.
  assert.deepEqual(rules.matchDisplayed({ company: 'Himal Traders' }, row).verification, {})
})

test('each method needs its own fields: an email badge its domain, a manual one only its subject', () => {
  assert.equal(rules.readBadge({ work: { method: 'EMAIL', for: 'Acme' } }, 'WORK'), null)
  assert.equal(rules.readBadge({ work: { method: 'ADMIN', domain: 'acme.com.np' } }, 'WORK'), null)
  assert.equal(rules.readBadge({ work: { method: 'SOMETHING', domain: 'acme.com.np', for: 'Acme' } }, 'WORK'), null)
  assert.equal(rules.readBadge({ work: { domain: 'acme.com.np', for: 'Acme' } }, 'WORK').method, 'EMAIL')
  assert.equal(rules.readBadge({ work: { method: 'ADMIN', for: 'Acme', checked: 'REGISTRATION' } }, 'WORK').domain, undefined)
})

test('revoking removes the badge and remembers when; a new verification clears the mark', () => {
  const stored = profile().verification
  const revoked = rules.withRevoked(stored, 'WORK', '2026-04-01T00:00:00.000Z')
  assert.equal(revoked.work, undefined)
  assert.ok(revoked.student, 'the other kind is untouched')
  assert.equal(rules.revokedAt(revoked, 'WORK'), '2026-04-01T00:00:00.000Z')
  assert.equal(rules.revokedAt(revoked, 'STUDENT'), null)
  assert.deepEqual(Object.keys(rules.publicBadges(profile({ verification: revoked }))), ['student'])
  assert.ok(!JSON.stringify(rules.publicBadges(profile({ verification: revoked }))).includes('revoked'))

  const again = rules.withBadge(revoked, 'WORK', manual())
  assert.equal(again.revoked, undefined)
  assert.equal(rules.revokedAt(again, 'WORK'), null)
  assert.equal(rules.readBadge(again, 'WORK').method, 'ADMIN')
  // The stored value passed in is never changed.
  assert.ok(stored.work && !stored.revoked)
})
