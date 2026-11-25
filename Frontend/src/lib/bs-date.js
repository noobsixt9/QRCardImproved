/*
 * Bikram Sambat (BS) ↔ AD dates, with no dependency.
 *
 * BS month lengths follow no formula: they are fixed each year by Nepal's calendar
 * committee, so conversion needs a table. The table below covers BS 2070 to 2083
 * (14 Apr 2013 to 13 Apr 2027) and only those years, because they are the ones that
 * could be verified: five independently maintained open-source tables agree on every
 * month of them, and the lengths reproduce the known New Year and festival dates in
 * bs-date.test.js. From BS 2084 on the published tables disagree with each other
 * (they are forecasts), so those years are left out on purpose.
 *
 * Outside the table every function answers null. Callers must then show the AD date
 * instead; a missing BS date is better than a wrong one.
 *
 * To add a year: append its twelve month lengths to MONTH_DAYS once the official
 * calendar (पात्रो) for that year is published, and add its New Year to the test.
 *
 * Dates go in and out as plain numbers ({ year, month, day }, month 1 to 12) or as
 * "YYYY-MM-DD" text. Nothing here reads the clock or a time zone.
 */

const FIRST_YEAR = 2070
/* 1 Baisakh 2070 is 14 April 2013. */
const ANCHOR_AD = Date.UTC(2013, 3, 14)
const DAY_MS = 86400000

/* Baisakh … Chait for each year from FIRST_YEAR. */
const MONTH_DAYS = [
  [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30], // 2070
  [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 2071
  [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30], // 2072
  [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31], // 2073
  [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30], // 2074
  [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 2075
  [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30], // 2076
  [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31], // 2077
  [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30], // 2078
  [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 2079
  [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30], // 2080
  [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31], // 2081
  [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 2082
  [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30], // 2083
]

const YEAR_DAYS = MONTH_DAYS.map((months) => months.reduce((sum, days) => sum + days, 0))
const TOTAL_DAYS = YEAR_DAYS.reduce((sum, days) => sum + days, 0)

/** The first and last BS years that can be converted. */
export const BS_MIN_YEAR = FIRST_YEAR
export const BS_MAX_YEAR = FIRST_YEAR + MONTH_DAYS.length - 1

/** Month names, Baisakh first. The Nepali ones are the everyday spellings. */
export const BS_MONTH_NAMES = {
  en: ["Baisakh", "Jeth", "Asar", "Saun", "Bhadau", "Asoj", "Kartik", "Mangsir", "Pus", "Magh", "Fagun", "Chait"],
  ne: ["बैशाख", "जेठ", "असार", "साउन", "भदौ", "असोज", "कार्तिक", "मंसिर", "पुस", "माघ", "फागुन", "चैत"],
}

/** The name of BS month 1 to 12 in "en" or "ne"; "" for anything else. */
export function bsMonthName(month, lang = "en") {
  return (BS_MONTH_NAMES[lang] || BS_MONTH_NAMES.en)[month - 1] || ""
}

/** Days in a BS month, or null outside the table. */
export function daysInBsMonth(year, month) {
  return MONTH_DAYS[year - FIRST_YEAR]?.[month - 1] ?? null
}

const whole = (...values) => values.every((v) => Number.isInteger(v))

/** AD → BS. Null for a date that does not exist or is outside the table. */
export function adToBs(year, month, day) {
  if (!whole(year, month, day)) return null
  const ms = Date.UTC(year, month - 1, day)
  const check = new Date(ms)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null
  let rest = Math.round((ms - ANCHOR_AD) / DAY_MS)
  if (rest < 0 || rest >= TOTAL_DAYS) return null
  let y = 0
  while (rest >= YEAR_DAYS[y]) { rest -= YEAR_DAYS[y]; y += 1 }
  let m = 0
  while (rest >= MONTH_DAYS[y][m]) { rest -= MONTH_DAYS[y][m]; m += 1 }
  return { year: FIRST_YEAR + y, month: m + 1, day: rest + 1 }
}

/** BS → AD. Null for a date that does not exist or is outside the table. */
export function bsToAd(year, month, day) {
  if (!whole(year, month, day)) return null
  const length = daysInBsMonth(year, month)
  if (length === null || day < 1 || day > length) return null
  let days = day - 1
  for (let y = 0; y < year - FIRST_YEAR; y += 1) days += YEAR_DAYS[y]
  for (let m = 0; m < month - 1; m += 1) days += MONTH_DAYS[year - FIRST_YEAR][m]
  const date = new Date(ANCHOR_AD + days * DAY_MS)
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/
const pad = (n) => String(n).padStart(2, "0")

/** "2026-10-22" (AD) → { year, month, day } in BS, or null. */
export function isoToBs(iso) {
  const m = typeof iso === "string" ? ISO.exec(iso) : null
  return m ? adToBs(Number(m[1]), Number(m[2]), Number(m[3])) : null
}

/** A BS date → "YYYY-MM-DD" in AD, or null. */
export function bsToIso(year, month, day) {
  const ad = bsToAd(year, month, day)
  return ad ? `${ad.year}-${pad(ad.month)}-${pad(ad.day)}` : null
}

/**
 * A ready-to-read BS date for an AD "YYYY-MM-DD": "Kartik 5" or "कार्तिक 5", with
 * `{ year: true }` "Kartik 5, 2083". Digits stay Latin in both languages. Null outside
 * the table, so `formatBsDate(iso, lang) ?? adText` always shows something true.
 */
export function formatBsDate(iso, lang = "en", { year = false } = {}) {
  const bs = isoToBs(iso)
  if (!bs) return null
  const text = `${bsMonthName(bs.month, lang)} ${bs.day}`
  return year ? `${text}, ${bs.year}` : text
}
