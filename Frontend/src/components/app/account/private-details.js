/*
 * Rules for the private details in My Profile (date of birth and gender), the same ones the
 * server applies (Backend profile.private.js). Days are "YYYY-MM-DD".
 */

export const GENDERS = ["FEMALE", "MALE", "OTHER", "UNDISCLOSED"]

/** The Select's value for "no answer": a Select item cannot have an empty value. */
export const NO_GENDER = "none"

export const MIN_AGE = 13
export const MAX_AGE = 120

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** Today's date in Nepal, whatever time zone the browser is in. */
export const nepalToday = (now = new Date()) => new Date(now.getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 10)

/** A stored date of birth ("1998-04-23" or an ISO moment) as a plain day; "" for none. */
export const dayOf = (value) => (typeof value === "string" && DAY.test(value.slice(0, 10)) ? value.slice(0, 10) : "")

/** The same calendar day `years` earlier (29 February becomes 1 March when that year has none). */
export function yearsBefore(day, years) {
  const match = DAY.exec(day)
  if (!match) return ""
  return new Date(Date.UTC(Number(match[1]) - years, Number(match[2]) - 1, Number(match[3]))).toISOString().slice(0, 10)
}

/** Completed years on `today`; null when `day` is not a real date or is after `today`. */
export function ageOn(day, today) {
  const born = DAY.exec(day)
  const on = DAY.exec(today)
  if (!born || !on) return null
  const real = new Date(Date.UTC(Number(born[1]), Number(born[2]) - 1, Number(born[3])))
  if (real.toISOString().slice(0, 10) !== day) return null
  let years = Number(on[1]) - Number(born[1])
  if (`${on[2]}-${on[3]}` < `${born[2]}-${born[3]}`) years -= 1
  return years < 0 ? null : years
}

/** The dictionary key of what is wrong with a date of birth, or "" when it can be saved (empty is fine). */
export function dateOfBirthProblem(day, today = nepalToday()) {
  if (!day) return ""
  if (!DAY.test(day)) return "error.invalid"
  if (day > today) return "error.future"
  const years = ageOn(day, today)
  if (years === null) return "error.invalid"
  if (years < MIN_AGE) return "error.tooYoung"
  if (years > MAX_AGE) return "error.tooOld"
  return ""
}
