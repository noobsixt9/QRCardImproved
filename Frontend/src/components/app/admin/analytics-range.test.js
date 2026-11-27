/* Run with: node --test src/components/app/admin/analytics-range.test.js */
import assert from "node:assert/strict"
import test from "node:test"
import {
  DAILY_COLUMNS, chartRows, dailyRows, daysBetween, defaultCustom, describeWindow, formatDate, formatSpan,
  isRealDay, nepalToday, presets, readSelection, selectionKey, selectionParams, shiftDay, validateRange, weekLabel, windowOf,
} from "./analytics-range.js"
import { toCsv } from "../analytics/util.js"

const TODAY = "2026-11-23"
const params = (text) => new URLSearchParams(text)

test("today in Nepal changes at 18:15 UTC, whatever the browser's own zone", () => {
  assert.equal(nepalToday(new Date("2026-11-23T18:14:59Z")), "2026-11-23")
  assert.equal(nepalToday(new Date("2026-11-23T18:15:00Z")), "2026-11-24")
  assert.equal(nepalToday(new Date("2026-12-31T20:00:00Z")), "2027-01-01")
})

test("day arithmetic crosses months, years and leap days", () => {
  assert.equal(shiftDay("2024-03-01", -1), "2024-02-29")
  assert.equal(shiftDay("2025-12-31", 1), "2026-01-01")
  assert.equal(daysBetween("2026-10-01", "2026-10-31"), 31)
  assert.equal(daysBetween("2026-10-01", "2026-10-01"), 1)
  assert.equal(daysBetween("2024-01-01", "2024-12-31"), 366)
  assert.equal(isRealDay("2024-02-29"), true)
  assert.equal(isRealDay("2025-02-29"), false)
  assert.equal(isRealDay("2026-1-1"), false)
  assert.equal(isRealDay(null), false)
})

test("the Custom control starts with today and 30 days earlier", () => {
  assert.deepEqual(defaultCustom(TODAY), { from: "2026-10-24", to: TODAY })
})

test("presets are worked out from the Nepal date and always pass the rules", () => {
  const byKey = (today) => Object.fromEntries(presets(today).map((p) => [p.key, [p.from, p.to]]))
  assert.deepEqual(byKey(TODAY), {
    "this-month": ["2026-11-01", "2026-11-23"],
    "last-month": ["2026-10-01", "2026-10-31"],
    "this-year": ["2026-01-01", "2026-11-23"],
    "last-12-months": ["2025-11-24", "2026-11-23"],
  })
  // January: last month is December of the year before. March in a leap year: February has 29 days.
  assert.deepEqual(byKey("2027-01-05")["last-month"], ["2026-12-01", "2026-12-31"])
  assert.deepEqual(byKey("2028-03-10")["last-month"], ["2028-02-01", "2028-02-29"])
  assert.deepEqual(byKey("2026-11-01")["this-month"], ["2026-11-01", "2026-11-01"])
  for (const today of [TODAY, "2027-01-01", "2028-02-29", "2028-12-31", "2029-02-28", "2028-03-01"]) {
    for (const preset of presets(today)) {
      assert.equal(validateRange(preset, today), null, `${today} ${preset.key}`)
      assert.ok(daysBetween(preset.from, preset.to) <= 366)
    }
  }
  assert.equal(daysBetween(...byKey(TODAY)["last-12-months"]), 365)
  assert.equal(daysBetween(...byKey("2028-12-31")["this-year"]), 366)
})

test("bad ranges are caught before any request, with the message under the right field", () => {
  assert.equal(validateRange({ from: "2026-10-01", to: "2026-10-31" }, TODAY), null)
  assert.equal(validateRange({ from: TODAY, to: TODAY }, TODAY), null)
  assert.equal(validateRange({ from: "2020-01-01", to: "2020-12-31" }, TODAY), null)
  assert.match(validateRange({ from: "", to: TODAY }, TODAY).from, /Choose a From date/)
  assert.match(validateRange({ from: "2026-10-01", to: "" }, TODAY).to, /Choose a To date/)
  assert.match(validateRange({ from: "2026-02-30", to: TODAY }, TODAY).from, /not a real date/)
  assert.match(validateRange({ from: "2026-10-31", to: "2026-10-01" }, TODAY).from, /on or before/)
  assert.match(validateRange({ from: "2026-11-01", to: "2026-11-24" }, TODAY).to, /future \(today is 23 Nov 2026/)
  assert.match(validateRange({ from: "2019-12-31", to: "2020-01-05" }, TODAY).from, /before 1 Jan 2020/)
  assert.match(validateRange({ from: "2025-01-01", to: "2026-01-02" }, TODAY).to, /367 days.*at most 366/)
  assert.equal(validateRange({ from: "2025-01-01", to: "2026-01-01" }, TODAY), null)
  // The server's own limits are used when it has sent them.
  assert.match(validateRange({ from: "2026-01-01", to: "2026-03-01" }, TODAY, { min_from: "2020-01-01", max_days: 31 }).to, /at most 31/)
})

test("the address bar decides the range; dates win over range; bad dates fall back and say why", () => {
  assert.deepEqual(readSelection(params("range=7"), TODAY), { kind: "range", range: 7 })
  assert.deepEqual(readSelection(params("range=12"), TODAY), { kind: "range", range: 30 })
  assert.deepEqual(readSelection(params(""), TODAY), { kind: "range", range: 30 })
  assert.deepEqual(readSelection(params(""), TODAY, 90), { kind: "range", range: 90 })
  assert.deepEqual(readSelection(params(""), TODAY, "junk"), { kind: "range", range: 30 })
  assert.deepEqual(readSelection(params("from=2026-10-01&to=2026-10-31"), TODAY), { kind: "custom", from: "2026-10-01", to: "2026-10-31" })
  assert.deepEqual(readSelection(params("range=7&from=2026-10-01&to=2026-10-31"), TODAY).kind, "custom")
  const bad = readSelection(params("from=2026-10-31&to=2026-10-01"), TODAY, 90)
  assert.deepEqual([bad.kind, bad.range], ["range", 30])
  assert.match(bad.problem, /on or before/)
  assert.match(readSelection(params("from=2026-10-01"), TODAY).problem, /Choose a To date/)
  assert.match(readSelection(params("from=x&to=y"), TODAY).problem, /not a real date/)
  assert.match(readSelection(params("from=2026-11-01&to=2027-01-01"), TODAY).problem, /future/)
})

test("a selection round-trips through the query string", () => {
  for (const selection of [{ kind: "range", range: 90 }, { kind: "custom", from: "2026-10-01", to: "2026-10-31" }]) {
    assert.deepEqual(readSelection(new URLSearchParams(selectionParams(selection)), TODAY), selection)
  }
  assert.equal(selectionKey({ kind: "range", range: 7 }), "range-7")
  assert.equal(selectionKey({ kind: "custom", from: "2026-10-01", to: "2026-10-31" }), "2026-10-01_2026-10-31")
})

test("dates read the same in every browser time zone", () => {
  assert.equal(formatDate("2026-10-01"), "1 Oct 2026")
  assert.equal(formatDate("2026-10-01", false), "1 Oct")
  assert.equal(formatDate("nope"), "")
  assert.equal(formatSpan("2026-10-01", "2026-10-31"), "1 Oct 2026 – 31 Oct 2026")
  assert.equal(formatSpan("2026-10-01", "2026-10-01"), "1 Oct 2026")
})

test("every range-dependent sentence follows the window the server sent", () => {
  const custom = describeWindow({ custom: true, from: "2026-10-01", to: "2026-10-31", days: 31, previous_from: "2026-08-31", previous_to: "2026-09-30", chart: "day" })
  assert.equal(custom.headline, "1 Oct 2026 – 31 Oct 2026 · 31 days, compared with 31 Aug – 30 Sep")
  assert.equal(custom.phrase, "from 1 Oct 2026 to 31 Oct 2026")
  assert.equal(custom.short, "1 Oct 2026 – 31 Oct 2026")
  assert.equal(custom.versus, "vs 31 Aug – 30 Sep")
  assert.equal(custom.file, "2026-10-01-to-2026-10-31")
  assert.equal(custom.weekly, false)

  const quick = describeWindow({ custom: false, from: "2026-10-25", to: "2026-11-23", days: 30, previous_from: "2026-09-25", previous_to: "2026-10-24", chart: "day" })
  assert.equal(quick.headline, "Last 30 days · 25 Oct 2026 – 23 Nov 2026, compared with 25 Sep – 24 Oct")
  assert.equal(quick.phrase, "in the last 30 days")
  assert.equal(quick.versus, "vs previous 30 days")
  assert.equal(quick.file, "30d")

  const oneDay = describeWindow({ custom: true, from: "2026-01-01", to: "2026-01-01", days: 1, previous_from: "2025-12-31", previous_to: "2025-12-31", chart: "day" })
  assert.equal(oneDay.headline, "1 Jan 2026 · 1 day, compared with 31 Dec 2025")
  assert.equal(oneDay.phrase, "on 1 Jan 2026")
  assert.equal(oneDay.versus, "vs 31 Dec 2025")
  assert.equal(oneDay.file, "2026-01-01")

  const year = describeWindow({ custom: true, from: "2026-01-01", to: "2026-11-23", days: 327, previous_from: "2025-02-08", previous_to: "2025-12-31", chart: "week" })
  assert.equal(year.headline, "1 Jan 2026 – 23 Nov 2026 · 327 days, compared with 8 Feb 2025 – 31 Dec 2025")
  assert.equal(year.weekly, true)

  // Data from a server that has not been restarted yet has no window: neutral words, no crash.
  assert.equal(describeWindow(undefined).phrase, "in this period")
  assert.equal(describeWindow(undefined).versus, "vs previous period")
})

test("the daily CSV has one row per day, revenue in rupees, and is safe to open in a spreadsheet", () => {
  const series = [
    { date: "2026-10-01", scans: 3, unique: 2, clicks: 1, saves: 0, signups: 1, orders: 1, revenue: 150050 },
    { date: "2026-10-02", scans: 0, unique: 0, clicks: 0, saves: 0, signups: 0, orders: 0, revenue: 0 },
  ]
  const csv = toCsv(DAILY_COLUMNS, dailyRows(series))
  assert.deepEqual(csv.split("\r\n"), [
    "Date,Visits,Estimated Unique Visitors,Link Clicks,Contacts Saved,Sign-ups,Orders,Revenue (Rs.)",
    "2026-10-01,3,2,1,0,1,1,1500.50",
    "2026-10-02,0,0,0,0,0,0,0.00",
  ])
  assert.deepEqual(dailyRows(), [])
  // A text cell that a spreadsheet would run as a formula is defused by the shared helper.
  assert.equal(toCsv([{ key: "city", label: "City" }], [{ city: "=HYPERLINK(1)" }]).split("\r\n")[1], "'=HYPERLINK(1)")
})

test("the chart uses weeks only when the server says so and sent them", () => {
  const series = [{ date: "2026-10-01", scans: 1 }]
  const weekly = [{ date: "2026-10-01", end_date: "2026-10-07", days: 7, scans: 9 }]
  assert.deepEqual(chartRows({ window: { chart: "week" }, series, series_weekly: weekly }), { weekly: true, rows: weekly })
  assert.deepEqual(chartRows({ window: { chart: "day" }, series, series_weekly: null }), { weekly: false, rows: series })
  assert.deepEqual(chartRows({ window: { chart: "week" }, series, series_weekly: null }), { weekly: false, rows: series })
  assert.deepEqual(chartRows({ series }), { weekly: false, rows: series })
  assert.deepEqual(chartRows(null), { weekly: false, rows: [] })
  assert.equal(weekLabel(weekly[0]), "1 Oct – 7 Oct 2026")
  assert.equal(weekLabel({ date: "2026-12-30", end_date: "2026-12-30" }), "30 Dec 2026")
})

test("an answer without a window (an older server) is still described by its own rows", () => {
  const sent = { custom: true, from: "2026-10-01", to: "2026-10-02", days: 2 }
  assert.equal(windowOf({ window: sent, series: [] }), sent)
  const old = windowOf({ range: 7, series: ["17", "18", "19", "20", "21", "22", "23"].map((d) => ({ date: `2026-11-${d}` })) })
  assert.deepEqual(old, { custom: false, from: "2026-11-17", to: "2026-11-23", days: 7, previous_from: "2026-11-10", previous_to: "2026-11-16", up_to_now: true, chart: "day" })
  assert.equal(describeWindow(old).headline, "Last 7 days · 17 Nov 2026 – 23 Nov 2026, compared with 10 Nov – 16 Nov")
  assert.equal(windowOf({ series: [] }), null)
  assert.equal(windowOf(null), null)
})
