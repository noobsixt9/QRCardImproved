/*
 * Run with: node --test src/modules/appointments/appointment.rules.test.js
 * No database and no mail: these cover the pure rules of appointment requests and private
 * feedback, the request validation, and what the notifications and visitor emails say.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./appointment.rules')
const { appointmentCreateSchema, appointmentDecisionSchema, feedbackCreateSchema } = require('./appointment.schema')
const { updateProfileSchema } = require('../profile/profile.schema')
const content = require('../notifications/notification.content')
const templates = require('../../utils/emailTemplates')

const NOW = new Date('2026-11-21T06:00:00Z') // 11:45 AM in Nepal
const at = (iso) => new Date(iso)
const hours = (n) => new Date(NOW.getTime() + n * 3600 * 1000)
const days = (n) => hours(n * 24)
const row = (overrides = {}) => ({ status: 'PENDING', preferred_at: days(2), proposed_at: null, owner_note: null, ...overrides })

const refuses = (fn, status, code) =>
  assert.throws(fn, (err) => {
    assert.equal(err.status, status, `status of "${err.message}"`)
    if (code) assert.equal(err.code, code)
    return true
  })

// ── The state machine ─────────────────────────────────────────────

test('the owner confirms, declines or suggests another time for a pending request', () => {
  const confirmed = rules.transition(row(), 'owner', 'confirm', {}, NOW)
  assert.equal(confirmed.status, 'CONFIRMED')
  assert.deepEqual(confirmed.decided_at, NOW)
  assert.equal('preferred_at' in confirmed, false, 'the time asked for is the time confirmed')

  const declined = rules.transition(row(), 'owner', 'decline', { note: '  Fully booked that day  ' }, NOW)
  assert.equal(declined.status, 'DECLINED')
  assert.equal(declined.owner_note, 'Fully booked that day')

  const proposed = rules.transition(row(), 'owner', 'propose', { proposed_at: days(3).toISOString(), note: 'Morning suits us better' }, NOW)
  assert.equal(proposed.status, 'PROPOSED')
  assert.deepEqual(proposed.proposed_at, days(3))
  assert.equal(proposed.owner_note, 'Morning suits us better')
})

test('a suggested time must be a real, future time within 60 days and differ from the one asked for', () => {
  refuses(() => rules.transition(row(), 'owner', 'propose', {}, NOW), 400, 'time_invalid')
  refuses(() => rules.transition(row(), 'owner', 'propose', { proposed_at: 'soon' }, NOW), 400, 'time_invalid')
  refuses(() => rules.transition(row(), 'owner', 'propose', { proposed_at: hours(-2) }, NOW), 400, 'time_past')
  refuses(() => rules.transition(row(), 'owner', 'propose', { proposed_at: days(61) }, NOW), 400, 'time_too_far')
  refuses(() => rules.transition(row(), 'owner', 'propose', { proposed_at: days(2) }, NOW), 400, 'same_time')
})

test('the visitor accepts a suggested time, and that time becomes the appointment', () => {
  const offered = row({ status: 'PROPOSED', proposed_at: days(3) })
  const accepted = rules.transition(offered, 'visitor', 'accept', {}, NOW)
  assert.equal(accepted.status, 'CONFIRMED')
  assert.deepEqual(accepted.preferred_at, days(3))

  assert.equal(rules.transition(offered, 'visitor', 'decline', {}, NOW).status, 'CANCELLED')
  assert.equal(rules.transition(offered, 'visitor', 'cancel', {}, NOW).status, 'CANCELLED')
})

test('a suggested time that has passed can no longer be accepted', () => {
  refuses(() => rules.transition(row({ status: 'PROPOSED', proposed_at: hours(-1) }), 'visitor', 'accept', {}, NOW), 409, 'proposal_passed')
  refuses(() => rules.transition(row({ status: 'PROPOSED', proposed_at: null }), 'visitor', 'accept', {}, NOW), 409, 'nothing_proposed')
})

test('the owner can confirm their own offer, change it or withdraw it', () => {
  const offered = row({ status: 'PROPOSED', proposed_at: days(3) })
  const confirmed = rules.transition(offered, 'owner', 'confirm', {}, NOW)
  assert.equal(confirmed.status, 'CONFIRMED')
  assert.deepEqual(confirmed.preferred_at, days(3))
  assert.equal(rules.transition(offered, 'owner', 'propose', { proposed_at: days(4) }, NOW).status, 'PROPOSED')
  // Back to the time first asked for is a real change of offer, so it is allowed here.
  assert.equal(rules.transition(offered, 'owner', 'propose', { proposed_at: days(2) }, NOW).status, 'PROPOSED')
  assert.equal(rules.transition(offered, 'owner', 'decline', {}, NOW).status, 'DECLINED')
})

test('a confirmed appointment can be moved or called off, but not confirmed twice', () => {
  const confirmed = row({ status: 'CONFIRMED' })
  assert.equal(rules.transition(confirmed, 'visitor', 'cancel', {}, NOW).status, 'CANCELLED')
  assert.equal(rules.transition(confirmed, 'owner', 'decline', {}, NOW).status, 'DECLINED')
  assert.equal(rules.transition(confirmed, 'owner', 'propose', { proposed_at: days(5) }, NOW).status, 'PROPOSED')
  refuses(() => rules.transition(confirmed, 'owner', 'confirm', {}, NOW), 409, 'not_allowed')
  refuses(() => rules.transition(confirmed, 'visitor', 'accept', {}, NOW), 409, 'not_allowed')
})

test('a visitor cannot confirm, and can only accept or decline when a time was suggested', () => {
  refuses(() => rules.transition(row(), 'visitor', 'accept', {}, NOW), 409, 'not_allowed')
  refuses(() => rules.transition(row(), 'visitor', 'decline', {}, NOW), 409, 'not_allowed')
  refuses(() => rules.transition(row(), 'visitor', 'confirm', {}, NOW), 400, 'unknown_action')
  refuses(() => rules.transition(row(), 'owner', 'accept', {}, NOW), 400, 'unknown_action')
  refuses(() => rules.transition(row(), 'stranger', 'cancel', {}, NOW), 400, 'unknown_actor')
  assert.equal(rules.transition(row(), 'visitor', 'cancel', {}, NOW).status, 'CANCELLED')
})

test('declined and cancelled are final for both sides', () => {
  for (const status of ['DECLINED', 'CANCELLED']) {
    for (const action of rules.OWNER_ACTIONS) {
      refuses(() => rules.transition(row({ status }), 'owner', action, { proposed_at: days(3) }, NOW), 409, 'not_allowed')
    }
    for (const action of rules.VISITOR_ACTIONS) {
      refuses(() => rules.transition(row({ status, proposed_at: days(3) }), 'visitor', action, {}, NOW), 409, 'not_allowed')
    }
    assert.deepEqual(rules.allowedActions(status, 'owner'), [])
    assert.deepEqual(rules.allowedActions(status, 'visitor'), [])
  }
  refuses(() => rules.transition(row({ status: 'SOMETHING' }), 'owner', 'confirm', {}, NOW), 409, 'unknown_status')
})

test('every status and action pair either leads to a known status or is refused', () => {
  for (const status of rules.STATUSES) {
    for (const [by, actions] of [['owner', rules.OWNER_ACTIONS], ['visitor', rules.VISITOR_ACTIONS]]) {
      for (const action of actions) {
        const allowed = rules.allowedActions(status, by).includes(action)
        const attempt = () => rules.transition(row({ status, proposed_at: days(3) }), by, action, { proposed_at: days(4) }, NOW)
        if (allowed) assert.ok(rules.STATUSES.includes(attempt().status))
        else refuses(attempt, 409)
      }
    }
  }
})

test('an owner note is trimmed and capped at 160 characters', () => {
  const change = rules.transition(row(), 'owner', 'decline', { note: 'x'.repeat(400) }, NOW)
  assert.equal(change.owner_note.length, 160)
  assert.equal(rules.transition(row(), 'owner', 'decline', { note: '   ' }, NOW).owner_note, null)
})

// ── The time window ───────────────────────────────────────────────

test('a preferred time is refused in the past and beyond 60 days', () => {
  assert.deepEqual(rules.checkTime(hours(1).toISOString(), NOW), hours(1))
  assert.deepEqual(rules.checkTime('2026-11-22T14:30:00+05:45', NOW), at('2026-11-22T08:45:00Z'))
  assert.ok(rules.checkTime(days(60), NOW))
  // A time picked a moment ago still goes through.
  assert.ok(rules.checkTime(new Date(NOW.getTime() - 4 * 60 * 1000), NOW))
  refuses(() => rules.checkTime(new Date(NOW.getTime() - 6 * 60 * 1000), NOW), 400, 'time_past')
  refuses(() => rules.checkTime(days(-1), NOW), 400, 'time_past')
  refuses(() => rules.checkTime(new Date(days(60).getTime() + 60 * 1000), NOW), 400, 'time_too_far')
  refuses(() => rules.checkTime('not a date', NOW), 400, 'time_invalid')
  refuses(() => rules.checkTime(undefined, NOW), 400, 'time_invalid')
})

test('times are written in Nepal time whatever the server clock is', () => {
  assert.equal(rules.formatNepalTime('2026-11-22T08:45:00Z'), 'Sun, 22 Nov 2026, 2:30 PM (Nepal time)')
  // 18:30 UTC is a quarter past midnight the next day in Kathmandu.
  assert.equal(rules.formatNepalTime('2026-12-31T18:30:00Z'), 'Fri, 1 Jan 2027, 12:15 AM (Nepal time)')
  assert.equal(rules.formatNepalTime('nonsense'), '')
})

test('requests are grouped into pending, upcoming and past', () => {
  assert.equal(rules.groupOf(row(), NOW), 'pending')
  assert.equal(rules.groupOf(row({ preferred_at: hours(-1) }), NOW), 'past', 'an unanswered request whose time went by')
  assert.equal(rules.groupOf(row({ status: 'CONFIRMED' }), NOW), 'upcoming')
  assert.equal(rules.groupOf(row({ status: 'CONFIRMED', preferred_at: hours(-1) }), NOW), 'past')
  assert.equal(rules.groupOf(row({ status: 'PROPOSED', preferred_at: hours(-1), proposed_at: days(1) }), NOW), 'upcoming')
  assert.equal(rules.groupOf(row({ status: 'PROPOSED', proposed_at: hours(-1) }), NOW), 'past')
  assert.equal(rules.groupOf(row({ status: 'DECLINED' }), NOW), 'past')
  assert.equal(rules.groupOf(row({ status: 'CANCELLED' }), NOW), 'past')
})

// ── Settings and who takes requests ───────────────────────────────

test('settings are read safely from any shape of business JSON', () => {
  assert.deepEqual(rules.readAppointmentSettings(null), { enabled: false, services: [], note: '' })
  assert.deepEqual(rules.readAppointmentSettings({ appointments: 'yes' }), { enabled: false, services: [], note: '' })
  assert.deepEqual(
    rules.readAppointmentSettings({ appointments: { enabled: true, services: [' Haircut ', 'haircut', '', 7, 'Facial'], note: ' Walk-ins welcome before 5 PM ' } }),
    { enabled: true, services: ['Haircut', 'Facial'], note: 'Walk-ins welcome before 5 PM' },
  )
  const many = rules.readAppointmentSettings({ appointments: { enabled: 'true', services: Array.from({ length: 12 }, (_, i) => `Service ${i}`) } })
  assert.equal(many.enabled, false, 'only a real true switches it on')
  assert.equal(many.services.length, 8)
})

test('only a business profile with the switch on takes appointments or feedback', () => {
  const business = { appointments: { enabled: true }, feedback_enabled: true }
  assert.equal(rules.acceptsAppointments({ profile_type: 'BUSINESS', business }), true)
  assert.equal(rules.acceptsFeedback({ profile_type: 'BUSINESS', business }), true)
  for (const profile_type of ['PERSONAL', 'STUDENT', undefined]) {
    assert.equal(rules.acceptsAppointments({ profile_type, business }), false)
    assert.equal(rules.acceptsFeedback({ profile_type, business }), false)
  }
  assert.equal(rules.acceptsAppointments({ profile_type: 'BUSINESS', business: { appointments: { enabled: false } } }), false)
  assert.equal(rules.acceptsFeedback({ profile_type: 'BUSINESS', business: { feedback_enabled: 'true' } }), false)
  assert.equal(rules.acceptsAppointments({ profile_type: 'BUSINESS', business: null }), false)
  assert.equal(rules.acceptsAppointments(null), false)
})

test('the profile schema keeps the settings only when they are used, and caps them', () => {
  const parse = (business) => updateProfileSchema.parse({ business }).business
  const on = parse({ appointments: { enabled: true, services: [' Haircut ', 'Facial'], note: ' Walk-ins welcome ' }, feedback_enabled: true })
  assert.deepEqual(on.appointments, { enabled: true, services: ['Haircut', 'Facial'], note: 'Walk-ins welcome' })
  assert.equal(on.feedback_enabled, true)

  const off = parse({ appointments: { enabled: false, services: [], note: '' }, feedback_enabled: false })
  assert.equal('appointments' in off, false)
  assert.equal('feedback_enabled' in off, false)
  assert.equal('appointments' in parse({}), false)
  // Switched off but filled in: kept, so the owner's list survives a pause.
  assert.deepEqual(parse({ appointments: { enabled: false, services: ['Haircut'] } }).appointments, { enabled: false, services: ['Haircut'], note: '' })

  const bad = (business) => assert.equal(updateProfileSchema.safeParse({ business }).success, false)
  bad({ appointments: { enabled: true, services: Array.from({ length: 9 }, (_, i) => `S${i}`) } })
  bad({ appointments: { enabled: true, services: ['x'.repeat(61)] } })
  bad({ appointments: { enabled: true, note: 'x'.repeat(161) } })
  bad({ appointments: { enabled: 'yes' } })
  bad({ feedback_enabled: 'yes' })
})

// ── Validation of what visitors send ──────────────────────────────

const validRequest = { name: 'Sita Gurung', phone: '9841234567', preferred_at: '2026-11-22T14:30:00+05:45' }

test('Nepali mobiles, landlines and numbers with a country code pass', () => {
  for (const [typed, stored] of [
    ['9841234567', '9841234567'],
    ['984-1234567', '9841234567'],
    ['+977 9841234567', '+9779841234567'],
    ['+977-1-4412345', '+97714412345'],
    ['01-4412345', '014412345'],
    ['(061) 520123', '061520123'],
    ['4412345', '4412345'],
    ['9761234567', '9761234567'],
  ]) {
    assert.equal(rules.normalizePhone(typed), stored, typed)
    assert.equal(appointmentCreateSchema.parse({ ...validRequest, phone: typed }).phone, stored)
  }
})

test('things that are not phone numbers are refused', () => {
  for (const bad of ['', '   ', '12345', '98412', 'call me', '98412345ab', 'sita@example.com', '1234567890123456', '++9779841234567x', null, 42]) {
    assert.equal(rules.normalizePhone(bad), null, String(bad))
  }
  assert.equal(appointmentCreateSchema.safeParse({ ...validRequest, phone: 'call me' }).success, false)
  assert.equal(appointmentCreateSchema.safeParse({ ...validRequest, phone: undefined }).success, false)
})

test('the same number typed two ways counts as one contact', () => {
  assert.equal(rules.phoneKey('+9779841234567'), rules.phoneKey('9841234567'))
  assert.equal(rules.phoneKey('984-123 4567'), rules.phoneKey('9841234567'))
  assert.notEqual(rules.phoneKey('9841234567'), rules.phoneKey('9841234568'))
  assert.equal(rules.phoneKey('014412345'), '014412345')
})

test('an appointment request needs a name, a phone and a readable time; the rest is optional and capped', () => {
  const parsed = appointmentCreateSchema.parse({ ...validRequest, name: '  Sita Gurung ', extra: 'dropped' })
  assert.deepEqual(parsed, { name: 'Sita Gurung', phone: '9841234567', email: '', service: '', preferred_at: validRequest.preferred_at, note: '' })

  const bad = (patch) => assert.equal(appointmentCreateSchema.safeParse({ ...validRequest, ...patch }).success, false, JSON.stringify(patch))
  bad({ name: '' })
  bad({ name: 'x'.repeat(81) })
  bad({ email: 'not-an-email' })
  bad({ email: `${'x'.repeat(120)}@example.com` })
  bad({ preferred_at: '' })
  bad({ preferred_at: 'tomorrow' })
  bad({ preferred_at: '2026-13-45T10:00' })
  bad({ preferred_at: 1795000000000 })
  bad({ note: 'x'.repeat(301) })
  bad({ service: 'x'.repeat(61) })
  assert.equal(appointmentCreateSchema.parse({ ...validRequest, email: ' sita@example.com ' }).email, 'sita@example.com')
})

test('the owner must give a time when suggesting one, and nothing else is accepted as an action', () => {
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'confirm' }).success, true)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'decline', note: 'Closed for Dashain' }).success, true)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'propose' }).success, false)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'propose', proposed_at: 'later' }).success, false)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'propose', proposed_at: '2026-11-23T10:00:00+05:45' }).success, true)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'accept' }).success, false)
  assert.equal(appointmentDecisionSchema.safeParse({ action: 'decline', note: 'x'.repeat(161) }).success, false)
  assert.equal(appointmentDecisionSchema.safeParse({}).success, false)
})

test('feedback needs a whole rating from 1 to 5; comment, name and contact are optional and capped', () => {
  assert.deepEqual(feedbackCreateSchema.parse({ rating: 4 }), { rating: 4, comment: '', name: '', contact: '' })
  assert.equal(feedbackCreateSchema.parse({ rating: 5, comment: '  Friendly staff  ' }).comment, 'Friendly staff')
  for (const rating of [0, 6, 4.5, -1, '4', null, undefined, NaN]) {
    assert.equal(feedbackCreateSchema.safeParse({ rating }).success, false, `rating ${rating}`)
  }
  assert.equal(feedbackCreateSchema.safeParse({ rating: 3, comment: 'x'.repeat(501) }).success, false)
  assert.equal(feedbackCreateSchema.safeParse({ rating: 3, name: 'x'.repeat(81) }).success, false)
  assert.equal(feedbackCreateSchema.safeParse({ rating: 3, contact: 'x'.repeat(121) }).success, false)
})

// ── The feedback summary ──────────────────────────────────────────

const rating = (value, daysAgo = 1) => ({ rating: value, created_at: days(-daysAgo) })

test('no summary is shown for fewer than 3 ratings', () => {
  assert.equal(rules.feedbackSummary([], NOW), null)
  assert.equal(rules.feedbackSummary([rating(5)], NOW), null)
  assert.equal(rules.feedbackSummary([rating(5), rating(1)], NOW), null)
  assert.equal(rules.feedbackSummary(null, NOW), null)
})

test('from 3 ratings on, the summary is the count and the average to one decimal', () => {
  assert.deepEqual(rules.feedbackSummary([rating(5), rating(4), rating(4)], NOW), { count: 3, average: 4.3, days: 90 })
  assert.deepEqual(rules.feedbackSummary([rating(1), rating(2), rating(2), rating(5)], NOW), { count: 4, average: 2.5, days: 90 })
  assert.deepEqual(rules.feedbackSummary([rating(5), rating(5), rating(5)], NOW), { count: 3, average: 5, days: 90 })
})

test('only real ratings from the last 90 days count towards the summary', () => {
  // Two recent and one old: still fewer than 3, so nothing is shown.
  assert.equal(rules.feedbackSummary([rating(5), rating(5), rating(1, 91)], NOW), null)
  assert.deepEqual(rules.feedbackSummary([rating(5), rating(4), rating(3, 89), rating(1, 120)], NOW), { count: 3, average: 4, days: 90 })
  // Rows that are not ratings are ignored, never guessed at.
  assert.equal(rules.feedbackSummary([rating(5), rating(4), rating(9), rating(0), rating('x')], NOW), null)
})

// ── What the owner and the visitor are told ───────────────────────

const stored = {
  id: 'a1', name: 'Sita Gurung', phone: '9841234567', email: 'sita@example.com', service: 'Haircut',
  preferred_at: at('2026-11-22T08:45:00Z'), proposed_at: null, note: 'First visit', status: 'PENDING',
}

test('a new request tells the owner who, what and when, and follows the New Contacts email switch', () => {
  const payload = content.appointmentRequested(stored)
  assert.equal(payload.type, 'APPOINTMENT')
  assert.equal(payload.title, 'Sita Gurung Requested an Appointment')
  assert.match(payload.body, /Haircut, Sun, 22 Nov 2026, 2:30 PM \(Nepal time\)/)
  assert.equal(payload.link, '/requests?tab=appointments')
  assert.equal(payload.email.quote, 'First visit')
  assert.ok(content.TYPES.includes('APPOINTMENT') && content.TYPES.includes('FEEDBACK'))
  assert.equal(content.PREF_KEY.APPOINTMENT, 'contact')
  assert.equal(content.PREF_KEY.FEEDBACK, 'contact')
})

test('the visitor\'s answers are told to the owner, once per answer', () => {
  const accepted = content.appointmentAnswered({ ...stored, status: 'CONFIRMED' }, 'accepted', NOW)
  assert.equal(accepted.title, 'Sita Gurung Accepted the Time You Suggested')
  assert.match(accepted.body, /confirmed for Sun, 22 Nov 2026/)
  assert.equal(content.appointmentAnswered(stored, 'declined', NOW).title, 'Sita Gurung Declined the Time You Suggested')
  const cancelled = content.appointmentAnswered({ ...stored, proposed_at: at('2026-11-23T04:15:00Z') }, 'cancelled', NOW)
  assert.equal(cancelled.title, 'Sita Gurung Cancelled Their Appointment Request')
  assert.match(cancelled.body, /Mon, 23 Nov 2026, 10:00 AM/)
  assert.equal(accepted.dedupeKey, content.appointmentAnswered({ ...stored }, 'accepted', NOW).dedupeKey)
  assert.notEqual(accepted.dedupeKey, cancelled.dedupeKey)
  assert.equal(content.appointmentAnswered(stored, 'something', NOW), null)
})

test('feedback tells the owner the rating; the comment never reaches an email subject', () => {
  const payload = content.feedbackReceived({ id: 'f1', rating: 2, comment: 'Waited <b>40</b> minutes', name: '', contact: '' })
  assert.equal(payload.type, 'FEEDBACK')
  assert.equal(payload.title, 'New Private Feedback: 2 out of 5')
  assert.equal(payload.link, '/requests?tab=feedback')
  const email = templates.feedbackReceivedEmail({ title: payload.title, rows: payload.email.rows, quote: payload.email.quote, url: null })
  assert.equal(email.subject, 'New Private Feedback')
  assert.ok(email.html.includes('Waited &lt;b&gt;40&lt;/b&gt; minutes'))
  assert.ok(!email.html.includes('<b>40</b>'))
  assert.match(email.html, /not a public review/)
})

test('the visitor emails say what was decided and escape what people typed', () => {
  const base = {
    businessName: 'Himal <Salon>', visitorName: 'Sita', service: 'Haircut',
    when: 'Sun, 22 Nov 2026, 2:30 PM (Nepal time)', proposedWhen: 'Mon, 23 Nov 2026, 10:00 AM (Nepal time)',
    note: 'Bring <your> card', url: 'https://example.com/u/himal?appointment=abc',
  }
  const confirmed = templates.appointmentVisitorEmail({ ...base, kind: 'confirmed' })
  assert.equal(confirmed.subject, 'Your Appointment Is Confirmed')
  assert.ok(confirmed.html.includes('Himal &lt;Salon&gt;'))
  assert.ok(!confirmed.html.includes('<Salon>'))
  assert.ok(confirmed.html.includes('Bring &lt;your&gt; card'))

  const proposed = templates.appointmentVisitorEmail({ ...base, kind: 'proposed' })
  assert.match(proposed.html, /not confirmed until you accept/)
  assert.ok(proposed.html.includes('Mon, 23 Nov 2026, 10:00 AM'))

  assert.equal(templates.appointmentVisitorEmail({ ...base, kind: 'declined' }).subject, 'Your Appointment Request Was Declined')
  assert.equal(templates.appointmentVisitorEmail({ ...base, kind: 'other' }), null)
})
