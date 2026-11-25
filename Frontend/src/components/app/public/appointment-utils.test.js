// Run with: node --test src/components/app/public/appointment-utils.test.js
import assert from "node:assert/strict"
import { test } from "node:test"
import en from "../../../i18n/requests.en.js"
import ne from "../../../i18n/requests.ne.js"
import {
  addDays, buildIcs, formatNepalDateTime, formatNepalDay, hoursWarning, isAppointmentToken, isEmail, isLiveRequest, isPhone,
  nepalDateKey, nepalParts, readAppointmentSettings, feedbackEnabled, splitNepal, telLink, timeProblem, toNepalIso,
  whatsappDigits, whatsappLink,
} from "./appointment-utils.js"

const fill = (dict) => (key, vars = {}) => (dict[key] || key).replace(/\{(\w+)\}/g, (m, name) => (name in vars ? String(vars[name]) : m))
const tEn = fill(en)
const tNe = fill(ne)

/* A moment given as Nepal wall-clock time ("2026-11-21 11:45"), as a timestamp. */
const nepal = (stamp) => Date.parse(`${stamp.replace(" ", "T")}:00+05:45`)
const NOW = nepal("2026-11-21 11:45")

test("settings are read safely from any shape", () => {
  assert.deepEqual(readAppointmentSettings(null), { enabled: false, services: [], note: "" })
  assert.deepEqual(readAppointmentSettings({ appointments: [] }), { enabled: false, services: [], note: "" })
  assert.deepEqual(
    readAppointmentSettings({ appointments: { enabled: true, services: [" Haircut ", "HAIRCUT", "", 4, "Facial"], note: " Walk-ins welcome " } }),
    { enabled: true, services: ["Haircut", "Facial"], note: "Walk-ins welcome" },
  )
  assert.equal(readAppointmentSettings({ appointments: { enabled: "true" } }).enabled, false)
  assert.equal(readAppointmentSettings({ appointments: { services: Array.from({ length: 20 }, (_, i) => `S${i}`) } }).services.length, 8)
  assert.equal(feedbackEnabled({ feedback_enabled: true }), true)
  assert.equal(feedbackEnabled({ feedback_enabled: "true" }), false)
  assert.equal(feedbackEnabled(null), false)
})

test("Nepali mobiles, landlines and numbers with a country code are phone numbers", () => {
  for (const good of ["9841234567", "984-1234567", "+977 9841234567", "01-4412345", "(061) 520123", "4412345", "+977-1-4412345"]) {
    assert.equal(isPhone(good), true, good)
  }
  for (const bad of ["", "12345", "call me", "98412345ab", "sita@example.com", "1234567890123456", null, undefined]) {
    assert.equal(isPhone(bad), false, String(bad))
  }
  assert.equal(isEmail("sita@example.com"), true)
  assert.equal(isEmail("sita@example"), false)
})

test("WhatsApp links are only made for numbers that can have WhatsApp", () => {
  assert.equal(whatsappDigits("9841234567"), "9779841234567")
  assert.equal(whatsappDigits("984-123 4567"), "9779841234567")
  assert.equal(whatsappDigits("+977 9841234567"), "9779841234567")
  assert.equal(whatsappDigits("9779841234567"), "9779841234567")
  assert.equal(whatsappDigits("+91 98765 43210"), "919876543210")
  assert.equal(whatsappDigits("01-4412345"), "", "a landline has no WhatsApp")
  assert.equal(whatsappDigits("4412345"), "")
  assert.equal(whatsappLink("014412345", "Hello"), null)
  assert.equal(whatsappLink("9841234567", "Hello Sita, see you & thanks"), "https://wa.me/9779841234567?text=Hello%20Sita%2C%20see%20you%20%26%20thanks")
  assert.equal(telLink("01-4412345"), "tel:014412345")
  assert.equal(telLink("+977 9841234567"), "tel:+9779841234567")
  assert.equal(telLink("12"), null)
})

test("dates are worked out in Nepal time, whatever zone the browser is in", () => {
  assert.deepEqual(nepalParts("2026-11-22T08:45:00Z"), { year: 2026, month: 11, day: 22, weekday: 0, hour: 14, minute: 30 })
  // 18:30 UTC is a quarter past midnight the next day in Kathmandu.
  assert.deepEqual(nepalParts("2026-12-31T18:30:00Z"), { year: 2027, month: 1, day: 1, weekday: 5, hour: 0, minute: 15 })
  assert.equal(nepalParts("nonsense"), null)
  assert.equal(nepalDateKey(NOW), "2026-11-21")
  assert.equal(nepalDateKey(Date.parse("2026-11-21T19:00:00Z")), "2026-11-22")
  assert.equal(addDays("2026-11-21", 60), "2027-01-20")
  assert.equal(toNepalIso("2026-11-22", "14:30"), "2026-11-22T14:30:00+05:45")
  assert.equal(Date.parse(toNepalIso("2026-11-22", "14:30")), Date.parse("2026-11-22T08:45:00Z"))
  assert.equal(toNepalIso("", "14:30"), "")
  assert.equal(toNepalIso("2026-11-22", ""), "")
  assert.equal(toNepalIso("2026-13-45", "10:00"), "")
  assert.deepEqual(splitNepal("2026-11-22T08:45:00Z"), { date: "2026-11-22", time: "14:30" })
  assert.deepEqual(splitNepal(null), { date: "1970-01-01", time: "05:45" })
  assert.deepEqual(splitNepal("x"), { date: "", time: "" })
})

test("times read naturally in both languages, with Latin digits", () => {
  assert.equal(formatNepalDateTime("2026-11-22T08:45:00Z", tEn, NOW), "Sun, 22 Nov, 2:30 PM")
  assert.equal(formatNepalDateTime("2026-11-22T08:45:00Z", tNe, NOW), "आइतबार, नोभेम्बर 22, दिउँसो 2:30")
  assert.equal(formatNepalDateTime("2026-11-22T03:30:00Z", tEn, NOW), "Sun, 22 Nov, 9:15 AM")
  assert.equal(formatNepalDateTime("2026-11-22T03:30:00Z", tNe, NOW), "आइतबार, नोभेम्बर 22, बिहान 9:15")
  assert.equal(formatNepalDateTime("2026-11-21T18:15:00Z", tEn, NOW), "Sun, 22 Nov, 12:00 AM")
  assert.equal(formatNepalDateTime("2027-01-05T06:15:00Z", tEn, NOW), "Tue, 5 Jan 2027, 12:00 PM", "another year is spelled out")
  assert.equal(formatNepalDateTime("2027-01-05T13:15:00Z", tNe, NOW), "मङ्गलबार, जनवरी 5, 2027, बेलुका 7:00")
  assert.equal(formatNepalDateTime("nonsense", tEn, NOW), "")
  assert.equal(formatNepalDay("2026-11-20T10:00:00Z", tEn, NOW), "20 Nov")
  assert.equal(formatNepalDay("2025-11-20T10:00:00Z", tNe, NOW), "नोभेम्बर 20, 2025")
})

test("a time must be complete, not in the past and within 60 days", () => {
  assert.equal(timeProblem("", "", NOW), "missing")
  assert.equal(timeProblem("2026-11-22", "", NOW), "missing")
  assert.equal(timeProblem("2026-11-21", "11:44", NOW), "past")
  assert.equal(timeProblem("2026-11-20", "15:00", NOW), "past")
  assert.equal(timeProblem("2026-11-21", "11:45", NOW), "")
  assert.equal(timeProblem("2026-11-21", "16:00", NOW), "")
  assert.equal(timeProblem("2027-01-20", "11:45", NOW), "", "exactly 60 days ahead")
  assert.equal(timeProblem("2027-01-20", "11:46", NOW), "tooFar")
  assert.equal(timeProblem("2027-03-01", "10:00", NOW), "tooFar")
})

/* The contract of isOpenNow in ./helpers: true / false, or null when the hours do not say. */
const isOpen = (rows, clock) => {
  const today = rows.filter((row) => row.day === clock.day)
  if (today.length === 0) return null
  return today.some((row) => !row.closed && clock.minutes >= row.open && clock.minutes < row.close)
}
const HOURS = [
  { day: 0, closed: false, open: 600, close: 1080 }, // Sunday 10:00 to 18:00
  { day: 6, closed: true }, // Saturday closed
]

test("a time outside the opening hours is a warning, never a refusal", () => {
  assert.equal(hoursWarning(HOURS, "2026-11-22", "14:30", isOpen), "", "Sunday afternoon is inside the hours")
  assert.equal(hoursWarning(HOURS, "2026-11-22", "08:00", isOpen), "outsideHours")
  assert.equal(hoursWarning(HOURS, "2026-11-22", "18:00", isOpen), "outsideHours", "closing time itself is outside")
  assert.equal(hoursWarning(HOURS, "2026-11-28", "12:00", isOpen), "closedDay", "Saturday is closed")
  assert.equal(hoursWarning(HOURS, "2026-11-23", "12:00", isOpen), "", "no row for Monday: the hours do not say")
  assert.equal(hoursWarning([], "2026-11-22", "08:00", isOpen), "", "no hours listed")
  assert.equal(hoursWarning(HOURS, "", "08:00", isOpen), "", "nothing picked yet")
  assert.equal(hoursWarning(null, "2026-11-22", "08:00", isOpen), "")
})

test("the visitor's token must look like one", () => {
  assert.equal(isAppointmentToken("a".repeat(48)), true)
  assert.equal(isAppointmentToken("A".repeat(48)), false)
  assert.equal(isAppointmentToken("abc"), false)
  assert.equal(isAppointmentToken("../../etc"), false)
  assert.equal(isAppointmentToken(null), false)
})

test("a request is live while its time is still ahead", () => {
  const ahead = new Date(NOW + 864e5).toISOString()
  const behind = new Date(NOW - 864e5).toISOString()
  assert.equal(isLiveRequest({ status: "PENDING", preferred_at: ahead }, NOW), true)
  assert.equal(isLiveRequest({ status: "PENDING", preferred_at: behind }, NOW), false)
  assert.equal(isLiveRequest({ status: "CONFIRMED", preferred_at: ahead }, NOW), true)
  assert.equal(isLiveRequest({ status: "PROPOSED", preferred_at: behind, proposed_at: ahead }, NOW), true)
  assert.equal(isLiveRequest({ status: "PROPOSED", preferred_at: ahead, proposed_at: behind }, NOW), false)
  assert.equal(isLiveRequest({ status: "DECLINED", preferred_at: ahead }, NOW), false)
  assert.equal(isLiveRequest({ status: "CANCELLED", preferred_at: ahead }, NOW), false)
  assert.equal(isLiveRequest(null, NOW), false)
})

test("the calendar file is a valid one-event calendar in UTC", () => {
  const ics = buildIcs({
    id: "0f8fad5b-d9cb-469f-a165-70867728950e",
    start: "2026-11-22T08:45:00Z",
    summary: "Appointment: Sita; Gurung, (Haircut)",
    description: "Phone: 9841234567\nNote: first visit",
    now: NOW,
  })
  const lines = ics.split("\r\n")
  assert.equal(lines[0], "BEGIN:VCALENDAR")
  assert.equal(lines.at(-2), "END:VCALENDAR")
  assert.equal(lines.at(-1), "", "ends with a line break")
  assert.ok(lines.includes("DTSTART:20261122T084500Z"))
  assert.ok(lines.includes("DTEND:20261122T091500Z"), "30 minutes by default")
  assert.ok(lines.includes("DTSTAMP:20261121T060000Z"))
  assert.ok(lines.includes("UID:0f8fad5b-d9cb-469f-a165-70867728950e@qrcard"))
  assert.ok(lines.includes("SUMMARY:Appointment: Sita\\; Gurung\\, (Haircut)"), "separators are escaped")
  assert.ok(lines.includes("DESCRIPTION:Phone: 9841234567\\nNote: first visit"), "line breaks are escaped")
  assert.equal(ics.includes("LOCATION"), false)
  assert.equal(buildIcs({ id: "x", start: "nonsense", summary: "x" }), "")
})

test("long calendar lines are folded at 75 bytes, counting Nepali text in bytes", () => {
  const ics = buildIcs({ id: "x", start: "2026-11-22T08:45:00Z", summary: `भेटघाट: ${"सीता गुरुङ ".repeat(12)}`, now: NOW })
  const bytes = new TextEncoder()
  for (const line of ics.split("\r\n")) assert.ok(bytes.encode(line).length <= 75, `${bytes.encode(line).length} bytes`)
  // Unfolding gives the summary back unchanged.
  assert.ok(ics.replace(/\r\n /g, "").includes(`SUMMARY:भेटघाट: ${"सीता गुरुङ ".repeat(12)}`))
})
