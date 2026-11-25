// Run with: node --test src/components/app/public/business-days.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import en from "../../../i18n/bizinfo.en.js"
import ne from "../../../i18n/bizinfo.ne.js"
import {
  activeNotices, addDays, bsHint, closureOn, closureStatus, describeDay, describeDays, isOpenNow, nepalNow, nextOpen,
  normalizeClosures, normalizeHours, noticeStatus, openState, parseDay, upcomingClosures, weekdayOf,
} from "./business-days.js"

/* A moment given as Nepal wall-clock time ("2026-11-10 12:00"), as a timestamp. */
const nepal = (stamp) => Date.parse(`${stamp.replace(" ", "T")}:00+05:45`)

const fill = (dict) => (key, vars) => (dict[key] ?? key).replace(/\{(\w+)\}/g, (m, name) => (vars?.[name] ?? m))
const tEn = fill(en)
const tNe = fill(ne)

/* Sunday to Friday 10:00–18:00, Saturday closed. */
const WEEK = normalizeHours([
  ...[0, 1, 2, 3, 4, 5].map((day) => ({ day, open: "10:00", close: "18:00" })),
  { day: 6, closed: true },
])
/* A bar: every day 18:00 to 02:00 the next morning. */
const LATE = normalizeHours([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "18:00", close: "02:00" })))

/* ---------- Nepal's day ---------- */

test("Nepal's date, weekday and time come from the moment, not from the visitor's zone", () => {
  // Tuesday 10 Nov 2026, 12:00 in Nepal.
  assert.deepEqual(nepalNow(nepal("2026-11-10 12:00")), { date: "2026-11-10", day: 2, minutes: 720 })
  // The same instant written as UTC and as New York time gives the same answer.
  assert.deepEqual(nepalNow(Date.parse("2026-11-10T06:15:00Z")), { date: "2026-11-10", day: 2, minutes: 720 })
  assert.deepEqual(nepalNow(Date.parse("2026-11-10T01:15:00-05:00")), { date: "2026-11-10", day: 2, minutes: 720 })
})

test("the day turns over at midnight in Nepal", () => {
  // 18:14 UTC is 23:59 in Nepal; a visitor in London is still mid-evening on the 10th either way.
  assert.equal(nepalNow(Date.parse("2026-11-10T18:14:00Z")).date, "2026-11-10")
  assert.deepEqual(nepalNow(Date.parse("2026-11-10T18:15:00Z")), { date: "2026-11-11", day: 3, minutes: 0 })
  // A visitor in Sydney is already on the 11th at 04:00 while Nepal is still on the 10th (22:45).
  assert.equal(nepalNow(Date.parse("2026-11-11T04:00:00+11:00")).date, "2026-11-10")
  // New Year's Eve.
  assert.equal(nepalNow(Date.parse("2026-12-31T18:15:00Z")).date, "2027-01-01")
})

test("day arithmetic", () => {
  assert.equal(addDays("2026-10-30", 3), "2026-11-02")
  assert.equal(addDays("2027-01-01", -1), "2026-12-31")
  assert.equal(addDays("2028-02-28", 1), "2028-02-29")
  assert.equal(weekdayOf("2026-11-10"), 2)
  assert.equal(weekdayOf("2026-11-14"), 6)
  assert.deepEqual(parseDay("2026-11-10"), { year: 2026, month: 11, day: 10 })
  for (const bad of ["2026-02-30", "2026-11-1", "", null, undefined, 5]) assert.equal(parseDay(bad), null)
})

/* ---------- closures ---------- */

test("closures are cleaned and put in date order", () => {
  const list = normalizeClosures([
    { from: "2026-11-08", to: "2026-11-12", reason: " Tihar " },
    { from: "2026-10-19", to: "2026-10-19" },
    { from: "2026-12-05", to: "2026-12-01", reason: "backwards" },
    { from: "soon", to: "2026-12-01" },
    null,
  ])
  assert.deepEqual(list, [
    { from: "2026-10-19", to: "2026-10-19", reason: "" },
    { from: "2026-11-08", to: "2026-11-12", reason: "Tihar" },
  ])
  assert.deepEqual(normalizeClosures("x"), [])
})

test("a closure covers its first and last day and nothing outside them", () => {
  const list = normalizeClosures([{ from: "2026-11-08", to: "2026-11-12", reason: "Tihar" }])
  assert.equal(closureOn(list, "2026-11-07"), null)
  assert.equal(closureOn(list, "2026-11-08").reason, "Tihar")
  assert.equal(closureOn(list, "2026-11-12").reason, "Tihar")
  assert.equal(closureOn(list, "2026-11-13"), null)
})

test("a single-day closure closes exactly that day", () => {
  const closures = [{ from: "2026-11-10", to: "2026-11-10", reason: "Staff Training" }]
  assert.equal(openState(WEEK, closures, nepal("2026-11-09 12:00")).open, true)
  const state = openState(WEEK, closures, nepal("2026-11-10 12:00"))
  assert.equal(state.open, false)
  assert.equal(state.closure.reason, "Staff Training")
  assert.equal(openState(WEEK, closures, nepal("2026-11-10 00:00")).open, false)
  assert.equal(openState(WEEK, closures, nepal("2026-11-10 23:59")).open, false)
  assert.equal(openState(WEEK, closures, nepal("2026-11-11 12:00")).open, true)
})

test("overlapping closures act as one stretch, and the one with a reason is named", () => {
  const closures = [
    { from: "2026-11-08", to: "2026-11-10" },
    { from: "2026-11-10", to: "2026-11-12", reason: "Tihar" },
    { from: "2026-11-09", to: "2026-11-09", reason: "Laxmi Puja" },
  ]
  const list = normalizeClosures(closures)
  assert.equal(closureOn(list, "2026-11-08").reason, "")
  assert.equal(closureOn(list, "2026-11-09").reason, "Laxmi Puja")
  assert.equal(closureOn(list, "2026-11-10").reason, "Tihar")
  for (const day of ["08", "09", "10", "11", "12"]) {
    assert.equal(openState(WEEK, closures, nepal(`2026-11-${day} 12:00`)).open, false, day)
  }
  // Closed Sun 8 to Thu 12; Friday the 13th is the first day back.
  assert.deepEqual(nextOpen(WEEK, closures, nepal("2026-11-08 12:00")), { date: "2026-11-13", offset: 5, day: 5, minutes: 600 })
})

test("without a closure the weekly hours decide, as before", () => {
  assert.deepEqual(openState(WEEK, [], nepal("2026-11-10 12:00")), { open: true, closure: null })
  assert.deepEqual(openState(WEEK, undefined, nepal("2026-11-10 09:59")), { open: false, closure: null })
  assert.deepEqual(openState(WEEK, null, nepal("2026-11-10 18:00")), { open: false, closure: null })
  assert.deepEqual(openState(WEEK, [], nepal("2026-11-14 12:00")), { open: false, closure: null }) // Saturday
  assert.deepEqual(openState([], [], nepal("2026-11-10 12:00")), { open: null, closure: null })
  // No row for today: the hours do not say.
  assert.equal(openState(normalizeHours([{ day: 0, open: "10:00", close: "18:00" }]), [], nepal("2026-11-10 12:00")).open, null)
  // A closure still says "closed" when there are no hours at all.
  assert.equal(openState([], [{ from: "2026-11-10", to: "2026-11-10" }], nepal("2026-11-10 12:00")).open, false)
})

test("a visitor abroad sees Nepal's closed day, not their own", () => {
  const closures = [{ from: "2026-11-10", to: "2026-11-10", reason: "Tihar" }]
  // 20:00 on the 9th in London is 01:45 on the 10th in Nepal: the closure has begun.
  assert.equal(openState(WEEK, closures, Date.parse("2026-11-09T20:00:00Z")).closure.reason, "Tihar")
  // 08:00 on the 11th in Sydney is 02:45 on the 11th in Nepal: the closure is over.
  assert.equal(openState(WEEK, closures, Date.parse("2026-11-11T08:00:00+11:00")).closure, null)
  // 19:00 on the 10th in New York is 05:45 on the 11th in Nepal: over as well.
  assert.equal(openState(WEEK, closures, Date.parse("2026-11-10T19:00:00-05:00")).closure, null)
})

test("hours past midnight do not carry into or out of a closed day", () => {
  assert.equal(isOpenNow(LATE, { day: 2, minutes: 60 }), true)
  // No closure: 01:00 is still last night's opening.
  assert.equal(openState(LATE, [], nepal("2026-11-10 01:00")).open, true)
  // The 10th is closed: nothing at 01:00 on the 10th (last night's hours stop at midnight) …
  const closures = [{ from: "2026-11-10", to: "2026-11-10" }]
  assert.equal(openState(LATE, closures, nepal("2026-11-10 01:00")).open, false)
  assert.equal(openState(LATE, closures, nepal("2026-11-10 20:00")).open, false)
  // … and nothing at 01:00 on the 11th, because the closed day never opened.
  assert.equal(openState(LATE, closures, nepal("2026-11-11 01:00")).open, false)
  assert.equal(openState(LATE, closures, nepal("2026-11-11 18:00")).open, true)
  assert.equal(openState(LATE, closures, nepal("2026-11-12 01:00")).open, true)
  // The evening before the closure is a normal evening.
  assert.equal(openState(LATE, closures, nepal("2026-11-09 23:00")).open, true)
})

/* ---------- next opening ---------- */

test("next opening: later today, tomorrow, or after the weekly closed day", () => {
  assert.deepEqual(nextOpen(WEEK, [], nepal("2026-11-10 08:00")), { date: "2026-11-10", offset: 0, day: 2, minutes: 600 })
  assert.deepEqual(nextOpen(WEEK, [], nepal("2026-11-10 19:00")), { date: "2026-11-11", offset: 1, day: 3, minutes: 600 })
  // Friday evening: Saturday is closed, so Sunday.
  assert.deepEqual(nextOpen(WEEK, [], nepal("2026-11-13 19:00")), { date: "2026-11-15", offset: 2, day: 0, minutes: 600 })
  // During opening hours the next opening is tomorrow's.
  assert.equal(nextOpen(WEEK, [], nepal("2026-11-10 12:00")).date, "2026-11-11")
})

test("next opening skips closures, including one that runs into the weekly closed day", () => {
  // Closed today only.
  assert.equal(nextOpen(WEEK, [{ from: "2026-11-10", to: "2026-11-10" }], nepal("2026-11-10 08:00")).date, "2026-11-11")
  // Closed Tue 10 to Fri 13, then Saturday is the weekly day off: Sunday the 15th.
  const tihar = [{ from: "2026-11-10", to: "2026-11-13", reason: "Tihar" }]
  assert.deepEqual(nextOpen(WEEK, tihar, nepal("2026-11-10 08:00")), { date: "2026-11-15", offset: 5, day: 0, minutes: 600 })
  // The evening before a closure, the next opening is after it, not tomorrow.
  assert.equal(nextOpen(WEEK, tihar, nepal("2026-11-09 19:00")).date, "2026-11-15")
  // Two closures with one working day between them: that day is found.
  const two = [{ from: "2026-11-10", to: "2026-11-11" }, { from: "2026-11-13", to: "2026-11-16" }]
  assert.equal(nextOpen(WEEK, two, nepal("2026-11-10 08:00")).date, "2026-11-12")
  assert.equal(nextOpen(WEEK, two, nepal("2026-11-12 19:00")).date, "2026-11-17")
  // A long closure across a month end.
  assert.equal(nextOpen(WEEK, [{ from: "2026-11-10", to: "2027-01-05" }], nepal("2026-11-10 08:00")).date, "2027-01-06")
})

test("next opening: several openings in a day, 24 hours, and hours that never open", () => {
  const split = normalizeHours([{ day: 2, open: "07:00", close: "10:00" }, { day: 2, open: "16:00", close: "20:00" }])
  assert.equal(nextOpen(split, [], nepal("2026-11-10 06:00")).minutes, 420)
  assert.equal(nextOpen(split, [], nepal("2026-11-10 12:00")).minutes, 960)
  assert.deepEqual(nextOpen(split, [], nepal("2026-11-10 21:00")), { date: "2026-11-17", offset: 7, day: 2, minutes: 420 })
  const always = normalizeHours([0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "00:00", close: "00:00" })))
  assert.deepEqual(nextOpen(always, [{ from: "2026-11-10", to: "2026-11-10" }], nepal("2026-11-10 12:00")), { date: "2026-11-11", offset: 1, day: 3, minutes: 0 })
  assert.equal(nextOpen([], [], nepal("2026-11-10 12:00")), null)
  assert.equal(nextOpen(normalizeHours([{ day: 1, closed: true }]), [], nepal("2026-11-10 12:00")), null)
  // Closed for longer than the search looks ahead: no date is promised.
  assert.equal(nextOpen(WEEK, [{ from: "2026-01-01", to: "2029-01-01" }], nepal("2026-11-10 12:00")), null)
})

/* ---------- upcoming closures ---------- */

test("upcoming closures are those that begin in the next 14 days", () => {
  const list = normalizeClosures([
    { from: "2026-11-01", to: "2026-11-03", reason: "Past" },
    { from: "2026-11-09", to: "2026-11-11", reason: "Running" },
    { from: "2026-11-11", to: "2026-11-11", reason: "Tomorrow" },
    { from: "2026-11-24", to: "2026-11-30", reason: "Day 14" },
    { from: "2026-11-25", to: "2026-11-25", reason: "Day 15" },
  ])
  assert.deepEqual(upcomingClosures(list, "2026-11-10").map((c) => c.reason), ["Tomorrow", "Day 14"])
  assert.deepEqual(upcomingClosures(list, "2026-11-10", 1).map((c) => c.reason), ["Tomorrow"])
  assert.deepEqual(upcomingClosures([], "2026-11-10"), [])
})

/* ---------- notices ---------- */

test("a notice is scheduled, active or ended by Nepal's date", () => {
  const n = { starts_on: "2026-11-10", ends_on: "2026-11-20" }
  assert.equal(noticeStatus(n, "2026-11-09"), "scheduled")
  assert.equal(noticeStatus(n, "2026-11-10"), "active")
  assert.equal(noticeStatus(n, "2026-11-20"), "active")
  assert.equal(noticeStatus(n, "2026-11-21"), "ended")
  assert.equal(noticeStatus({ ends_on: "2026-11-20" }, "2020-01-01"), "active")
  assert.equal(noticeStatus({ starts_on: "", ends_on: "2026-11-20" }, "2026-11-20"), "active")
  assert.equal(noticeStatus({ ends_on: "" }, "2026-11-20"), "incomplete")
  assert.equal(noticeStatus(null, "2026-11-20"), "incomplete")
  assert.equal(closureStatus({ from: "2026-11-10", to: "2026-11-12" }, "2026-11-09"), "scheduled")
  assert.equal(closureStatus({ from: "2026-11-10", to: "2026-11-12" }, "2026-11-12"), "active")
  assert.equal(closureStatus({ from: "2026-11-10", to: "2026-11-12" }, "2026-11-13"), "ended")
  assert.equal(closureStatus({ from: "", to: "" }, "2026-11-13"), "incomplete")
})

test("only running notices are shown, offers first, and never an expired one", () => {
  const notices = [
    { id: "a", kind: "NOTICE", title: "Closed for Tihar", text: "", ends_on: "2026-11-12" },
    { id: "b", kind: "OFFER", title: "Dashain Offer", text: "15% off", ends_on: "2026-11-10" },
    { id: "c", kind: "OFFER", title: "Ended", ends_on: "2026-11-09" },
    { id: "d", kind: "OFFER", title: "Not Yet", starts_on: "2026-11-11", ends_on: "2026-11-30" },
    { id: "e", kind: "OFFER", title: "  ", ends_on: "2026-11-30" },
    { id: "f", kind: "SALE", title: "Odd Kind", ends_on: "2026-11-30" },
    null,
  ]
  const shown = activeNotices(notices, nepal("2026-11-10 23:59"))
  assert.deepEqual(shown.map((n) => n.id), ["b", "a", "f"])
  assert.equal(shown[2].kind, "NOTICE")
  // One minute later it is the 11th in Nepal: "b" has ended and "d" has begun.
  assert.deepEqual(activeNotices(notices, nepal("2026-11-11 00:00")).map((n) => n.id), ["d", "a", "f"])
  assert.deepEqual(activeNotices(undefined, 0), [])
})

/* ---------- writing dates ---------- */

const at = (style, t = tEn, lang = "en", today = "2026-10-01") => ({ style, t, lang, today })

test("one day in AD, in BS and in both", () => {
  // 2026-10-22 is 5 Kartik 2083.
  assert.equal(describeDay("2026-10-22", at("AD")).text, "22 Oct")
  assert.equal(describeDay("2026-10-22", at("BS")).text, "Kartik 5")
  assert.equal(describeDay("2026-10-22", at("BOTH")).text, "Kartik 5 (22 Oct)")
  assert.equal(describeDay("2026-10-22", at(undefined)).text, "Kartik 5 (22 Oct)")
  assert.equal(describeDay("2026-10-22", at("BS", tNe, "ne")).text, "कार्तिक 5")
  assert.equal(describeDay("2026-10-22", at("AD", tNe, "ne")).text, "अक्टोबर 22")
  assert.equal(describeDay("2026-10-22", at("BOTH", tNe, "ne")).text, "कार्तिक 5 (अक्टोबर 22)")
})

test("the other calendar is always available as the title", () => {
  assert.equal(describeDay("2026-10-22", at("BS")).title, "22 Oct 2026")
  assert.equal(describeDay("2026-10-22", at("AD")).title, "Kartik 5, 2083")
  assert.equal(describeDay("2026-10-22", at("BOTH")).title, "Kartik 5, 2083 (22 Oct 2026)")
})

test("ranges: within a month, across months, and a single day", () => {
  // 1–3 Nov 2026 is Kartik 15–17; 30 Oct – 2 Nov is Kartik 13–16.
  assert.equal(describeDays("2026-11-01", "2026-11-03", at("AD")).text, "1–3 Nov")
  assert.equal(describeDays("2026-11-01", "2026-11-03", at("BS")).text, "Kartik 15–17")
  assert.equal(describeDays("2026-11-01", "2026-11-03", at("BOTH")).text, "Kartik 15–17 (1–3 Nov)")
  assert.equal(describeDays("2026-10-30", "2026-11-02", at("AD")).text, "30 Oct – 2 Nov")
  assert.equal(describeDays("2026-10-30", "2026-11-02", at("BS")).text, "Kartik 13–16")
  // 15–20 Nov 2026 crosses from Kartik (30 days) into Mangsir.
  assert.equal(describeDays("2026-11-15", "2026-11-20", at("BS")).text, "Kartik 29 – Mangsir 4")
  assert.equal(describeDays("2026-11-15", "2026-11-20", at("BS", tNe, "ne")).text, "कार्तिक 29 – मंसिर 4")
  assert.equal(describeDays("2026-11-01", "2026-11-01", at("AD")).text, "1 Nov")
  assert.equal(describeDays("2026-11-01", "", at("AD")).text, "1 Nov")
  assert.equal(describeDays("2026-11-01", "2026-11-03", at("AD", tNe, "ne")).text, "नोभेम्बर 1–3")
})

test("the year is written only when it is not this year", () => {
  assert.equal(describeDay("2027-01-05", at("AD")).text, "5 Jan 2027")
  // Still BS 2083, so the BS side needs no year.
  assert.equal(describeDay("2027-01-05", at("BS")).text, "Pus 21")
  assert.equal(describeDay("2027-01-05", at("BOTH")).text, "Pus 21 (5 Jan 2027)")
  assert.equal(describeDays("2026-12-30", "2027-01-02", at("AD")).text, "30 Dec 2026 – 2 Jan 2027")
  // A date in the BS year before: 1 Apr 2026 is Chait 2082.
  assert.equal(describeDay("2026-04-01", at("BS")).text, "Chait 18, 2082")
  assert.equal(describeDay("2026-04-01", at("AD")).text, "1 Apr")
})

test("outside the BS table the AD date is shown alone, whatever the style", () => {
  // 14 Apr 2027 is the first day the table does not cover.
  for (const style of ["AD", "BS", "BOTH"]) {
    const out = describeDay("2027-04-14", at(style))
    assert.equal(out.text, "14 Apr 2027", style)
    assert.equal(out.calendar, "AD")
    assert.equal(out.title, "14 Apr 2027")
  }
  // A range with one end outside the table is AD as a whole.
  assert.equal(describeDays("2027-04-12", "2027-04-15", at("BS")).text, "12–15 Apr 2027")
  assert.equal(describeDay("2027-04-13", at("BS")).text, "Chait 30")
})

test("unusable dates give null, and the input hint is empty when there is nothing to say", () => {
  assert.equal(describeDay("", at("BS")), null)
  assert.equal(describeDay("2026-02-30", at("BS")), null)
  assert.equal(describeDays("2026-11-01", "soon", at("BS")), null)
  assert.equal(bsHint("2026-10-22", "en", tEn), "Kartik 5, 2083")
  assert.equal(bsHint("2026-10-22", "ne", tNe), "कार्तिक 5, 2083")
  assert.equal(bsHint("", "en", tEn), "")
  assert.equal(bsHint("2030-01-01", "en", tEn), "")
})
