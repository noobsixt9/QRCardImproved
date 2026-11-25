/*
 * Nepali mobile numbers, in one form.
 *
 * normalisePhone() is the only place a typed number becomes the stored one. It is pure.
 *
 *   accepted   a 10-digit Nepali mobile number, written with or without the country code
 *              (+977, 977, 00977), one leading 0, spaces, dashes, dots or brackets
 *   stored     E.164: +977 followed by the ten digits, e.g. +9779812345678
 *
 * Which numbers count as a mobile: ten digits starting 96, 97 or 98. That covers every
 * prefix the operators use today (Nepal Telecom 984/985/986 and 974/975/976, Ncell
 * 980/981/982 and 970, Smart 961/962/988, and the other 96x/97x ranges) without keeping a
 * list of single prefixes that goes stale whenever an operator opens a new one.
 *
 * Refused in this version, each with its own reason: landlines (01-4XXXXXX and the like,
 * which cannot receive an SMS code) and numbers of any other country.
 */

const COUNTRY_CODE = '977'
const MOBILE = /^9[678]\d{8}$/

const MESSAGES = {
  empty: 'Enter your mobile number.',
  invalid: 'Enter a 10-digit Nepali mobile number, for example 98XXXXXXXX.',
  foreign: 'Only Nepali mobile numbers (+977) can be used for now.',
  landline: 'Landline numbers cannot receive a code. Enter a mobile number starting with 96, 97 or 98.',
}

const refuse = (reason) => ({ ok: false, reason, message: MESSAGES[reason] })

/**
 * { ok: true, phone: '+97798XXXXXXXX', national: '98XXXXXXXX' }
 * or { ok: false, reason: 'empty' | 'invalid' | 'foreign' | 'landline', message }.
 */
function normalisePhone(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return refuse('empty')
  const raw = String(input).trim()
  if (!raw) return refuse('empty')
  if (raw.length > 32) return refuse('invalid')
  // Only digits and the usual ways of spacing a number; a "+" may only come first.
  if (!/^\(?\+?[\d\s().-]+$/.test(raw)) return refuse('invalid')

  const international = /^\(?\+/.test(raw)
  let digits = raw.replace(/\D/g, '')
  if (!digits) return refuse('invalid')

  if (international) {
    if (!digits.startsWith(COUNTRY_CODE)) return refuse('foreign')
    digits = digits.slice(COUNTRY_CODE.length)
  } else if (digits.startsWith(`00${COUNTRY_CODE}`)) {
    digits = digits.slice(COUNTRY_CODE.length + 2)
  } else if (digits.startsWith('00')) {
    return refuse('foreign')
  } else if (digits.startsWith(COUNTRY_CODE) && digits.length > 10) {
    digits = digits.slice(COUNTRY_CODE.length)
  }
  // One trunk zero, as in 098XXXXXXXX or +977 (0) 98XXXXXXXX.
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)

  if (MOBILE.test(digits)) return { ok: true, phone: `+${COUNTRY_CODE}${digits}`, national: digits }
  // Area codes start with 0 (or, once that is dropped, with 1 to 9 but never 96 to 98).
  if (/^0?[1-9]\d{6,8}$/.test(digits) && !/^9[678]/.test(digits)) return refuse('landline')
  return refuse('invalid')
}

/** True for a string that is already a stored number. */
const isStoredPhone = (value) => typeof value === 'string' && /^\+9779[678]\d{8}$/.test(value)

/** The ten national digits of a stored number ("98XXXXXXXX"), or "" for anything else. */
const nationalDigits = (value) => (isStoredPhone(value) ? value.slice(4) : '')

/**
 * A stored number with its middle hidden, for showing back to its owner: +977 98•••••678.
 * Anything that is not a stored number comes back as an empty string.
 */
function maskPhone(value) {
  if (!isStoredPhone(value)) return ''
  const national = value.slice(4)
  return `+${COUNTRY_CODE} ${national.slice(0, 2)}${'•'.repeat(5)}${national.slice(-3)}`
}

module.exports = { normalisePhone, isStoredPhone, nationalDigits, maskPhone, MESSAGES }
