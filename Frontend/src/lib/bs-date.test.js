// Run with: node --test src/lib/bs-date.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import {
  BS_MAX_YEAR, BS_MIN_YEAR, BS_MONTH_NAMES, adToBs, bsMonthName, bsToAd, bsToIso, daysInBsMonth, formatBsDate, isoToBs,
} from "./bs-date.js"

const bs = (year, month, day) => ({ year, month, day })

/* Nepali New Year (1 Baisakh) for every year in the table. */
const NEW_YEARS = [
  [2070, "2013-04-14"], [2071, "2014-04-14"], [2072, "2015-04-14"], [2073, "2016-04-13"],
  [2074, "2017-04-14"], [2075, "2018-04-14"], [2076, "2019-04-14"], [2077, "2020-04-13"],
  [2078, "2021-04-14"], [2079, "2022-04-14"], [2080, "2023-04-14"], [2081, "2024-04-13"],
  [2082, "2025-04-14"], [2083, "2026-04-14"],
]

/* Well-known days inside a year, which pin down the month lengths and not only their total. */
const KNOWN = [
  ["2015-04-25", bs(2072, 1, 12)],  // the Gorkha earthquake, 12 Baisakh 2072
  ["2015-09-20", bs(2072, 6, 3)],   // the constitution, 3 Asoj 2072 (Constitution Day)
  ["2025-09-19", bs(2082, 6, 3)],   // Constitution Day 2082
  ["2023-01-15", bs(2079, 10, 1)],  // Maghe Sankranti, 1 Magh 2079
  ["2025-01-14", bs(2081, 10, 1)],  // Maghe Sankranti, 1 Magh 2081
  ["2023-02-19", bs(2079, 11, 7)],  // Democracy Day, 7 Fagun 2079
  ["2023-05-29", bs(2080, 2, 15)],  // Republic Day, 15 Jeth 2080
  ["2024-06-29", bs(2081, 3, 15)],  // Asar 15 (rice planting day) 2081
  ["2024-10-12", bs(2081, 6, 26)],  // Vijaya Dashami 2081
  ["2025-10-02", bs(2082, 6, 16)],  // Vijaya Dashami 2082
  ["2025-03-13", bs(2081, 11, 29)], // Fagu Purnima (Holi in the hills) 2081, the last day of a 29-day Fagun
  ["2025-03-14", bs(2081, 12, 1)],  // 1 Chait 2081
]

test("New Year falls on the known AD date for every year in the table", () => {
  assert.equal(NEW_YEARS.length, BS_MAX_YEAR - BS_MIN_YEAR + 1)
  for (const [year, iso] of NEW_YEARS) {
    assert.deepEqual(isoToBs(iso), bs(year, 1, 1), iso)
    assert.equal(bsToIso(year, 1, 1), iso)
  }
})

test("the day before each New Year is the last day of Chait", () => {
  for (const [year, iso] of NEW_YEARS.slice(1)) {
    const [y, m, d] = iso.split("-").map(Number)
    const eve = new Date(Date.UTC(y, m - 1, d - 1))
    const found = adToBs(eve.getUTCFullYear(), eve.getUTCMonth() + 1, eve.getUTCDate())
    assert.deepEqual(found, bs(year - 1, 12, daysInBsMonth(year - 1, 12)), iso)
  }
})

test("well-known dates convert both ways", () => {
  for (const [iso, expected] of KNOWN) {
    assert.deepEqual(isoToBs(iso), expected, iso)
    assert.equal(bsToIso(expected.year, expected.month, expected.day), iso)
  }
})

test("every day in the table survives a round trip, and the days run on without a gap", () => {
  let previous = null
  let count = 0
  for (let year = BS_MIN_YEAR; year <= BS_MAX_YEAR; year += 1) {
    for (let month = 1; month <= 12; month += 1) {
      for (let day = 1; day <= daysInBsMonth(year, month); day += 1) {
        const ad = bsToAd(year, month, day)
        assert.deepEqual(adToBs(ad.year, ad.month, ad.day), bs(year, month, day))
        const ms = Date.UTC(ad.year, ad.month - 1, ad.day)
        if (previous !== null) assert.equal(ms - previous, 86400000)
        previous = ms
        count += 1
      }
    }
  }
  // 14 Apr 2013 to 13 Apr 2027 inclusive.
  assert.equal(count, (Date.UTC(2027, 3, 14) - Date.UTC(2013, 3, 14)) / 86400000)
})

test("every year is 365 or 366 days and every month 29 to 32", () => {
  for (let year = BS_MIN_YEAR; year <= BS_MAX_YEAR; year += 1) {
    let total = 0
    for (let month = 1; month <= 12; month += 1) {
      const days = daysInBsMonth(year, month)
      assert.ok(days >= 29 && days <= 32, `${year}-${month}`)
      total += days
    }
    assert.ok(total === 365 || total === 366, `${year}: ${total}`)
  }
})

test("outside the table the answer is null, never a guess", () => {
  assert.equal(isoToBs("2013-04-13"), null)
  assert.deepEqual(isoToBs("2013-04-14"), bs(2070, 1, 1))
  assert.deepEqual(isoToBs("2027-04-13"), bs(2083, 12, 30))
  assert.equal(isoToBs("2027-04-14"), null)
  assert.equal(isoToBs("2040-01-01"), null)
  assert.equal(bsToAd(2069, 12, 30), null)
  assert.equal(bsToAd(2084, 1, 1), null)
  assert.equal(daysInBsMonth(2084, 1), null)
  assert.equal(formatBsDate("2030-01-01", "en"), null)
})

test("dates that do not exist are refused", () => {
  assert.equal(adToBs(2026, 2, 30), null)
  assert.equal(adToBs(2026, 13, 1), null)
  assert.equal(adToBs(2026.5, 1, 1), null)
  assert.equal(bsToAd(2083, 1, 32), null) // Baisakh 2083 has 31 days
  assert.equal(bsToAd(2083, 13, 1), null)
  assert.equal(bsToAd(2083, 1, 0), null)
  for (const bad of ["", "2026-1-5", "22-10-2026", "2026-10-22T00:00:00Z", null, undefined, 20261022]) assert.equal(isoToBs(bad), null)
})

test("month names and ready-made text, with Latin digits in both languages", () => {
  assert.equal(BS_MONTH_NAMES.en.length, 12)
  assert.equal(BS_MONTH_NAMES.ne.length, 12)
  assert.equal(bsMonthName(7, "en"), "Kartik")
  assert.equal(bsMonthName(7, "ne"), "कार्तिक")
  assert.equal(bsMonthName(1, "xx"), "Baisakh")
  assert.equal(bsMonthName(13), "")
  // 2026-10-22 is 5 Kartik 2083 by the table.
  assert.equal(formatBsDate("2026-10-22", "en"), "Kartik 5")
  assert.equal(formatBsDate("2026-10-22", "ne"), "कार्तिक 5")
  assert.equal(formatBsDate("2026-10-22", "en", { year: true }), "Kartik 5, 2083")
  assert.doesNotMatch(formatBsDate("2026-10-22", "ne", { year: true }), /[०-९]/)
})
