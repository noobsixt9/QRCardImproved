const crypto = require('crypto')
const { z } = require('zod')

/*
 * Business info kept inside the Profile.business JSON: offers and notices, holiday
 * closures, branches and the date style (AD, Bikram Sambat or both).
 *
 * Dates are calendar days written "YYYY-MM-DD" (AD) and always mean the day in Nepal.
 * The date functions are pure and take "now", so they can be tested without a clock.
 */

const MAX_NOTICES = 3
const MAX_CLOSURES = 20
const MAX_BRANCHES = 6
const DATE_STYLES = ['AD', 'BS', 'BOTH']
const DEFAULT_DATE_STYLE = 'BOTH'

// Nepal is UTC+5:45 all year (no daylight saving), so a fixed offset gives its calendar day.
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000

/** Today's date in Nepal as "YYYY-MM-DD". `now` is a Date or a timestamp. */
function nepalToday(now = Date.now()) {
  const ms = now instanceof Date ? now.getTime() : Number(now)
  return new Date(ms + NEPAL_OFFSET_MS).toISOString().slice(0, 10)
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** True for a real calendar day written "YYYY-MM-DD" (2026-02-30 is refused). */
function isIsoDate(value) {
  const m = typeof value === 'string' ? ISO_DATE.exec(value) : null
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (y < 2000 || y > 2100) return false
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

// "YYYY-MM-DD" strings sort the same way as the days they name, so plain comparison is enough.

/** A notice runs from starts_on (or at once, when it has none) to the end of ends_on. */
function isNoticeActive(notice, today) {
  if (!notice || !isIsoDate(notice.ends_on) || notice.ends_on < today) return false
  return !isIsoDate(notice.starts_on) || notice.starts_on <= today
}

/** False once the last closed day has passed. */
function isClosureCurrent(closure, today) {
  return Boolean(closure) && isIsoDate(closure.from) && isIsoDate(closure.to) && closure.from <= closure.to && closure.to >= today
}

/**
 * The business JSON as a visitor may see it at `now`: notices that are running today,
 * closures that have not passed yet. Scheduled notices are held back until their first
 * day, so an offer is not readable before the owner meant it to be. Everything else is
 * passed through untouched. Null for anything that is not an object.
 */
function publicBusiness(business, now = Date.now()) {
  if (!business || typeof business !== 'object' || Array.isArray(business)) return null
  const today = nepalToday(now)
  const out = { ...business }

  const notices = (Array.isArray(business.notices) ? business.notices : []).filter((n) => isNoticeActive(n, today))
  if (notices.length) out.notices = notices
  else delete out.notices

  const closures = (Array.isArray(business.closures) ? business.closures : []).filter((c) => isClosureCurrent(c, today))
  if (closures.length) out.closures = closures
  else delete out.closures

  return out
}

// ── Validation ───────────────────────────────────────────────────

const isoDate = (label) =>
  z.string({ required_error: `${label} is required`, invalid_type_error: `${label} must be a date` })
    .trim()
    .refine(isIsoDate, { message: `${label} must be a date written YYYY-MM-DD` })

const optionalIsoDate = (label) =>
  z.string().trim().nullable().optional()
    .transform((v) => v || '')
    .refine((v) => v === '' || isIsoDate(v), { message: `${label} must be a date written YYYY-MM-DD` })

const shortId = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Invalid id').nullable().optional()
const newId = () => crypto.randomBytes(6).toString('hex')
const uniqueIds = (list) => {
  const ids = list.map((entry) => entry.id)
  return new Set(ids).size === ids.length
}

const noticeSchema = z
  .object({
    id: shortId,
    kind: z.enum(['OFFER', 'NOTICE'], { message: 'Kind must be OFFER or NOTICE' }),
    title: z.string().trim().min(1, 'A notice needs a title').max(60, 'Notice title must be 60 characters or fewer'),
    text: z.string().trim().max(200, 'Notice text must be 200 characters or fewer').nullable().optional().transform((v) => v || ''),
    starts_on: optionalIsoDate('Start date'),
    ends_on: isoDate('End date'),
  })
  .refine((n) => !n.starts_on || n.starts_on <= n.ends_on, { message: 'The end date cannot be before the start date', path: ['ends_on'] })
  .transform(({ id, starts_on, ...rest }) => ({ id: id || newId(), ...rest, ...(starts_on ? { starts_on } : {}) }))

const closureSchema = z
  .object({
    from: isoDate('First closed day'),
    to: isoDate('Last closed day'),
    reason: z.string().trim().max(60, 'Reason must be 60 characters or fewer').nullable().optional().transform((v) => v || ''),
  })
  .refine((c) => c.from <= c.to, { message: 'The last closed day cannot be before the first', path: ['to'] })
  .transform(({ reason, ...rest }) => ({ ...rest, ...(reason ? { reason } : {}) }))

const branchPhone = z
  .string().trim().max(30, 'Branch phone must be 30 characters or fewer').nullable().optional()
  .transform((v) => v || '')
  .refine((v) => {
    if (v === '') return true
    const digits = v.replace(/\D/g, '')
    return /^\+?[\d\s().-]+$/.test(v) && digits.length >= 7 && digits.length <= 15
  }, { message: 'Branch phone must be a phone number of 7 to 15 digits' })

const BRANCH_MAP_MESSAGE = 'Branch map link must be a Google Maps link, for example the Share link of the place in Google Maps'

/**
 * The zod shape for the four keys. The caller (profile.schema.js) hands in what it
 * already owns: the opening-hours list schema, the Google host check and the helper
 * that adds https://.
 */
function bizInfoShape({ hoursSchema, isGooglePlaceUrl, withScheme }) {
  const branchSchema = z
    .object({
      id: shortId,
      name: z.string().trim().min(1, 'A branch needs a name').max(60, 'Branch name must be 60 characters or fewer'),
      address: z.string().trim().min(1, 'A branch needs an address').max(160, 'Branch address must be 160 characters or fewer'),
      phone: branchPhone,
      map_url: z
        .string().trim().max(500, 'Branch map link must be 500 characters or fewer').nullable().optional()
        .transform((v) => withScheme(v))
        .refine((v) => v === '' || isGooglePlaceUrl(v), { message: BRANCH_MAP_MESSAGE }),
      // Absent means the main opening hours apply.
      hours: hoursSchema.nullable().optional(),
    })
    .transform(({ id, phone, map_url, hours, ...rest }) => ({
      id: id || newId(),
      ...rest,
      ...(phone ? { phone } : {}),
      ...(map_url ? { map_url } : {}),
      ...(Array.isArray(hours) && hours.length ? { hours } : {}),
    }))

  return {
    notices: z.array(noticeSchema).max(MAX_NOTICES, `At most ${MAX_NOTICES} offers and notices`)
      .refine(uniqueIds, { message: 'Each notice needs its own id' }).nullable().optional(),
    closures: z.array(closureSchema).max(MAX_CLOSURES, `At most ${MAX_CLOSURES} closures`).nullable().optional(),
    branches: z.array(branchSchema).max(MAX_BRANCHES, `At most ${MAX_BRANCHES} branches`)
      .refine(uniqueIds, { message: 'Each branch needs its own id' }).nullable().optional(),
    date_style: z.enum(DATE_STYLES, { message: 'Date style must be AD, BS or BOTH' }).nullable().optional(),
  }
}

/**
 * Runs after validation: the four keys are stored only when they hold something, and
 * the default date style is not stored at all, so a business that uses none of this
 * keeps the JSON it had before.
 */
function storeBizInfo({ notices, closures, branches, date_style, ...rest }) {
  const out = { ...rest }
  if (Array.isArray(notices) && notices.length) out.notices = notices
  if (Array.isArray(closures) && closures.length) {
    out.closures = [...closures].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  }
  if (Array.isArray(branches) && branches.length) out.branches = branches
  if (date_style && date_style !== DEFAULT_DATE_STYLE) out.date_style = date_style
  return out
}

module.exports = {
  MAX_NOTICES,
  MAX_CLOSURES,
  MAX_BRANCHES,
  DATE_STYLES,
  DEFAULT_DATE_STYLE,
  nepalToday,
  isIsoDate,
  isNoticeActive,
  isClosureCurrent,
  publicBusiness,
  bizInfoShape,
  storeBizInfo,
}
