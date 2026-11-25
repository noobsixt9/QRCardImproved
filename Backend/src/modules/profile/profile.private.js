/*
 * Private details: a date of birth and a gender the owner may choose to give.
 *
 * They are NEVER public. Nothing in this file is used by the public profile, the owner's
 * preview, link previews, the vCard, the team dashboard or the contact exchange; those are
 * built from explicit field lists that do not name these two columns
 * (profile.private.test.js proves it). Only the owner (GET /api/profile) and an admin
 * (the Users list, its filters and its export) ever read them.
 *
 * Everything here is pure (no database), so it is tested without a connection.
 */
const { z } = require('zod')

const PRIVATE_FIELDS = ['date_of_birth', 'gender']

// UNDISCLOSED is "Prefer Not to Say": an answer the owner gave. No answer at all is null.
const GENDERS = ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED']

const MIN_AGE = 13
const MAX_AGE = 120

// Nepal is UTC+05:45 all year (no daylight saving).
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** The calendar day in Nepal at this instant, as "YYYY-MM-DD". */
function nepalToday(now = new Date()) {
  return new Date(new Date(now).getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 10)
}

/** "YYYY-MM-DD" for a stored date (a Date at UTC midnight, or already a day string). Null for none. */
function dayKey(value) {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'string' && DAY_PATTERN.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10)
}

/** True for a day that exists: "2001-02-29" and "2001-13-01" do not. */
function isRealDay(text) {
  const match = DAY_PATTERN.exec(String(text || ''))
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Completed years between a date of birth and `today` (both "YYYY-MM-DD", or a Date for the
 * birth). The birthday itself counts; someone born on 29 February turns a year older on
 * 1 March in a year without one. This is exactly what Postgres' age() gives, which the admin
 * filters use. Null when there is no usable date of birth or it is after `today`.
 */
function ageOn(dateOfBirth, today) {
  const born = DAY_PATTERN.exec(dayKey(dateOfBirth) || '')
  const on = DAY_PATTERN.exec(String(today || ''))
  if (!born || !on) return null
  let years = Number(on[1]) - Number(born[1])
  if (`${on[2]}-${on[3]}` < `${born[2]}-${born[3]}`) years -= 1
  return years < 0 ? null : years
}

/**
 * The body of PUT /api/profile/private-details, checked against `today` (a Nepal day).
 * Either field may be left out (unchanged) or sent as null or "" (cleared).
 */
function privateDetailsSchema(today = nepalToday()) {
  const blankToNull = (value) => (typeof value === 'string' && value.trim() === '' ? null : value)
  return z
    .object({
      date_of_birth: z.preprocess(
        blankToNull,
        z
          .string({ invalid_type_error: 'Date of birth must be a date like 1998-04-23' })
          .trim()
          .refine(isRealDay, 'Date of birth must be a real date like 1998-04-23')
          .refine((value) => !isRealDay(value) || value <= today, 'Date of birth cannot be in the future')
          .refine((value) => {
            if (!isRealDay(value) || value > today) return true
            return ageOn(value, today) >= MIN_AGE
          }, `You must be at least ${MIN_AGE} years old`)
          .refine((value) => {
            if (!isRealDay(value) || value > today) return true
            return ageOn(value, today) <= MAX_AGE
          }, `Date of birth must be within the last ${MAX_AGE} years`)
          .nullable()
          .optional(),
      ),
      gender: z.preprocess(
        (value) => (typeof value === 'string' ? value.trim().toUpperCase() || null : value),
        z.enum(GENDERS, { errorMap: () => ({ message: `Gender must be one of: ${GENDERS.join(', ')}, or empty` }) }).nullable().optional(),
      ),
    })
    .strict()
    .refine((body) => body.date_of_birth !== undefined || body.gender !== undefined, { message: 'Send date_of_birth, gender, or both' })
}

/** The Prisma `data` for a validated body: only the fields that were sent. */
function privateDetailsData(body) {
  const data = {}
  if (body.date_of_birth !== undefined) data.date_of_birth = body.date_of_birth ? new Date(`${body.date_of_birth}T00:00:00.000Z`) : null
  if (body.gender !== undefined) data.gender = body.gender || null
  return data
}

module.exports = {
  PRIVATE_FIELDS, GENDERS, MIN_AGE, MAX_AGE,
  nepalToday, dayKey, isRealDay, ageOn, privateDetailsSchema, privateDetailsData,
}
