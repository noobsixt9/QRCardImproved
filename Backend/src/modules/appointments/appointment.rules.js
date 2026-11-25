/*
 * The rules of appointment requests and private feedback. Everything here is pure (no
 * database, no clock unless passed in) and is covered by appointment.rules.test.js.
 *
 * An appointment is a REQUEST until the owner confirms it:
 *
 *   PENDING    sent by a visitor, waiting for the owner
 *   PROPOSED   the owner offered another time (proposed_at), waiting for the visitor
 *   CONFIRMED  agreed. `preferred_at` is the agreed time: when a proposed time is agreed,
 *              it is copied into preferred_at and proposed_at stays as a record of the offer.
 *   DECLINED   the owner said no (final)
 *   CANCELLED  the visitor withdrew, or said no to the proposed time (final)
 */

const STATUSES = ['PENDING', 'CONFIRMED', 'DECLINED', 'PROPOSED', 'CANCELLED']
const OPEN_STATUSES = ['PENDING', 'PROPOSED']
const OWNER_ACTIONS = ['confirm', 'decline', 'propose']
const VISITOR_ACTIONS = ['accept', 'decline', 'cancel']

const MAX_SERVICES = 8
const MAX_SERVICE_LENGTH = 60
const MAX_NOTE_LENGTH = 160
const MAX_DAYS_AHEAD = 60
// A time picked "now" is still fine a few minutes later, when the form is finally sent.
const PAST_GRACE_MS = 5 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000

// One contact may have this many requests waiting at one profile; a profile this many in all.
const MAX_OPEN_PER_CONTACT = 3
const MAX_OPEN_PER_PROFILE = 200
const MAX_FEEDBACK_PER_PROFILE = 2000

const FEEDBACK_SUMMARY_DAYS = 90
const FEEDBACK_SUMMARY_MIN = 3

const text = (value) => (typeof value === 'string' ? value.trim() : '')
const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** A rule that was broken: `status` is the HTTP status to answer with, `code` a short name for it. */
function ruleError(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

/* ── Settings kept in Profile.business ───────────────────────────────────── */

/** { enabled, services, note } from a profile's business JSON, whatever shape it is in. */
function readAppointmentSettings(business) {
  const raw = plainObject(plainObject(business).appointments)
  const seen = new Set()
  const services = (Array.isArray(raw.services) ? raw.services : [])
    .map((name) => text(name).slice(0, MAX_SERVICE_LENGTH))
    .filter((name) => {
      const key = name.toLowerCase()
      if (!name || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_SERVICES)
  return { enabled: raw.enabled === true, services, note: text(raw.note).slice(0, MAX_NOTE_LENGTH) }
}

const feedbackEnabled = (business) => plainObject(business).feedback_enabled === true

/** Whether this profile takes appointment requests / private feedback right now. */
function acceptsAppointments(profile) {
  return profile?.profile_type === 'BUSINESS' && readAppointmentSettings(profile.business).enabled
}
function acceptsFeedback(profile) {
  return profile?.profile_type === 'BUSINESS' && feedbackEnabled(profile.business)
}

/* ── Phone numbers ───────────────────────────────────────────────────────── */

/**
 * A visitor's phone number tidied for storing, or null when it does not read as one.
 * The same lenient rule as the exchange form: digits with an optional +, spaces, dashes,
 * dots and brackets, 7 to 15 digits. That covers Nepali mobiles (98XXXXXXXX), landlines
 * with or without the area code (01-4XXXXXX, 4XXXXXX) and numbers with a country code.
 */
function normalizePhone(value) {
  const raw = text(value)
  if (!raw || !/^\+?[\d\s().-]+$/.test(raw)) return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return null
  return `${raw.startsWith('+') ? '+' : ''}${digits}`
}

/** What two spellings of one number have in common: used to spot the same contact again. */
function phoneKey(value) {
  const digits = String(value ?? '').replace(/\D/g, '')
  // +977 98XXXXXXXX and 98XXXXXXXX are one person.
  return digits.length > 10 && digits.startsWith('977') ? digits.slice(3) : digits
}

/* ── The time asked for ──────────────────────────────────────────────────── */

/**
 * Checks a requested or proposed time: a real date, not in the past, and within the next
 * 60 days. Returns the Date, or throws a 400 with the reason.
 */
function checkTime(value, now = new Date(), label = 'The preferred time') {
  const date = value instanceof Date ? value : new Date(value)
  const at = date.getTime()
  const current = new Date(now).getTime()
  if (Number.isNaN(at)) throw ruleError(400, 'time_invalid', `${label} is not a valid date and time`)
  if (at < current - PAST_GRACE_MS) throw ruleError(400, 'time_past', `${label} is in the past`)
  if (at > current + MAX_DAYS_AHEAD * DAY_MS) {
    throw ruleError(400, 'time_too_far', `${label} must be within the next ${MAX_DAYS_AHEAD} days`)
  }
  return date
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Sun, 22 Nov 2026, 2:30 PM (Nepal time)": how a time is written in notifications and emails. */
function formatNepalTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() + NEPAL_OFFSET_MS)
  const hour = local.getUTCHours()
  const clock = `${hour % 12 || 12}:${String(local.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
  return `${WEEKDAYS[local.getUTCDay()]}, ${local.getUTCDate()} ${MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()}, ${clock} (Nepal time)`
}

/* ── The state machine ───────────────────────────────────────────────────── */

// status → who → action → the status it leads to. Anything not listed is refused.
const TRANSITIONS = {
  PENDING: {
    owner: { confirm: 'CONFIRMED', decline: 'DECLINED', propose: 'PROPOSED' },
    visitor: { cancel: 'CANCELLED' },
  },
  PROPOSED: {
    // The owner may confirm their own offer (the customer agreed by phone), change it or withdraw.
    owner: { confirm: 'CONFIRMED', decline: 'DECLINED', propose: 'PROPOSED' },
    visitor: { accept: 'CONFIRMED', decline: 'CANCELLED', cancel: 'CANCELLED' },
  },
  CONFIRMED: {
    // A confirmed appointment can still be moved or called off by either side.
    owner: { decline: 'DECLINED', propose: 'PROPOSED' },
    visitor: { cancel: 'CANCELLED' },
  },
  DECLINED: { owner: {}, visitor: {} },
  CANCELLED: { owner: {}, visitor: {} },
}

/** The actions `by` ('owner' | 'visitor') may take on an appointment in this status. */
function allowedActions(status, by) {
  return Object.keys(TRANSITIONS[status]?.[by] || {})
}

/**
 * Works out what an action changes. `appointment` needs { status, preferred_at, proposed_at };
 * `input` carries { proposed_at, note } for the owner's actions. Returns only the columns to
 * write, or throws: 409 when the action does not fit the current status, 400 for bad input.
 */
function transition(appointment, by, action, input = {}, now = new Date()) {
  const current = appointment?.status
  if (!TRANSITIONS[current]) throw ruleError(409, 'unknown_status', 'This request cannot be changed')
  if (by !== 'owner' && by !== 'visitor') throw ruleError(400, 'unknown_actor', 'Unknown actor')
  const next = TRANSITIONS[current][by][action]
  if (!next) {
    const known = (by === 'owner' ? OWNER_ACTIONS : VISITOR_ACTIONS).includes(action)
    if (!known) throw ruleError(400, 'unknown_action', 'Unknown action')
    throw ruleError(409, 'not_allowed', `This request is ${current.toLowerCase()}, so that is no longer possible`)
  }

  const change = { status: next, decided_at: new Date(now) }
  const note = text(input.note).slice(0, MAX_NOTE_LENGTH)

  if (by === 'owner') {
    if (action === 'propose') {
      const proposed = checkTime(input.proposed_at, now, 'The suggested time')
      const same = (other) => other && new Date(other).getTime() === proposed.getTime()
      if (current !== 'PROPOSED' && same(appointment.preferred_at)) {
        throw ruleError(400, 'same_time', 'Suggest a time that differs from the one requested, or confirm the request')
      }
      change.proposed_at = proposed
      change.owner_note = note || null
    } else if (action === 'confirm') {
      // Confirming an offer agrees the offered time; confirming a request agrees the time asked for.
      if (current === 'PROPOSED' && appointment.proposed_at) change.preferred_at = new Date(appointment.proposed_at)
      if (note) change.owner_note = note
    } else {
      change.owner_note = note || null
    }
    return change
  }

  if (action === 'accept') {
    const proposed = appointment.proposed_at ? new Date(appointment.proposed_at) : null
    if (!proposed || Number.isNaN(proposed.getTime())) throw ruleError(409, 'nothing_proposed', 'There is no suggested time to accept')
    if (proposed.getTime() < new Date(now).getTime()) {
      throw ruleError(409, 'proposal_passed', 'The suggested time has already passed. Please send a new request')
    }
    change.preferred_at = proposed
  }
  return change
}

/**
 * Where a request sits in the owner's list:
 *   'pending'   waiting for the owner's answer, the time has not passed
 *   'upcoming'  confirmed and still ahead, or an offer the visitor has not answered yet
 *   'past'      everything else: declined, cancelled, or the time has gone by
 */
function groupOf(appointment, now = new Date()) {
  const current = new Date(now).getTime()
  const ahead = (value) => Boolean(value) && new Date(value).getTime() >= current
  if (appointment.status === 'PENDING' && ahead(appointment.preferred_at)) return 'pending'
  if (appointment.status === 'PROPOSED' && ahead(appointment.proposed_at)) return 'upcoming'
  if (appointment.status === 'CONFIRMED' && ahead(appointment.preferred_at)) return 'upcoming'
  return 'past'
}

/* ── Feedback ────────────────────────────────────────────────────────────── */

/**
 * { count, average, days } over the ratings of the last 90 days, from real rows only.
 * Null when there are fewer than 3: an average of one or two ratings would mislead.
 * `rows` need { rating, created_at }.
 */
function feedbackSummary(rows, now = new Date()) {
  const since = new Date(now).getTime() - FEEDBACK_SUMMARY_DAYS * DAY_MS
  const ratings = (Array.isArray(rows) ? rows : [])
    .filter((row) => new Date(row.created_at).getTime() >= since)
    .map((row) => Number(row.rating))
    .filter((rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5)
  if (ratings.length < FEEDBACK_SUMMARY_MIN) return null
  const average = ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length
  return { count: ratings.length, average: Math.round(average * 10) / 10, days: FEEDBACK_SUMMARY_DAYS }
}

module.exports = {
  STATUSES,
  OPEN_STATUSES,
  OWNER_ACTIONS,
  VISITOR_ACTIONS,
  MAX_SERVICES,
  MAX_SERVICE_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_DAYS_AHEAD,
  MAX_OPEN_PER_CONTACT,
  MAX_OPEN_PER_PROFILE,
  MAX_FEEDBACK_PER_PROFILE,
  FEEDBACK_SUMMARY_DAYS,
  FEEDBACK_SUMMARY_MIN,
  DAY_MS,
  ruleError,
  readAppointmentSettings,
  feedbackEnabled,
  acceptsAppointments,
  acceptsFeedback,
  normalizePhone,
  phoneKey,
  checkTime,
  formatNepalTime,
  allowedActions,
  transition,
  groupOf,
  feedbackSummary,
}
