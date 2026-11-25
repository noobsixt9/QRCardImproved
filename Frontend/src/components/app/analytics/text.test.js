/* Run with: node --test src/components/app/analytics/text.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import en from "../../../i18n/analytics.en.js"
import ne from "../../../i18n/analytics.ne.js"
import { translate } from "../../../i18n/language.js"
import { actionLabel, agoText, cityLabel, countText, dayText, deviceLabel, hourRangeText, hourText, momentText, sourceLabel } from "./text.js"
import { formatDay, formatHour } from "./util.js"

const DICT = { en, ne }
const tEn = (key, vars) => translate(DICT, "en", key, vars)
const tNe = (key, vars) => translate(DICT, "ne", key, vars)
const DEVANAGARI_DIGIT = /[०-९]/

test("English dates and hours are exactly what the shared charts already write", () => {
  for (const iso of ["2026-11-12", "2026-01-01", "2026-12-31"]) {
    assert.equal(dayText(iso, tEn, "en"), formatDay(iso))
    assert.equal(dayText(iso, tEn, "en", true), formatDay(iso, true))
  }
  for (let hour = 0; hour <= 24; hour += 1) assert.equal(hourText(hour, tEn, "en"), formatHour(hour))
  assert.equal(hourRangeText(9, tEn, "en"), "9 AM to 10 AM")
  assert.equal(hourRangeText(23, tEn, "en"), "11 PM to 12 AM")
})

test("Nepali dates spell the month and keep Latin digits", () => {
  assert.equal(dayText("2026-11-12", tNe, "ne"), "12 नोभेम्बर")
  assert.equal(dayText("2026-11-12", tNe, "ne", true), "बिही, 12 नोभेम्बर")
  assert.equal(dayText("2026-01-01", tNe, "ne"), "1 जनवरी")
  assert.equal(dayText("not-a-date", tNe, "ne"), "")
  assert.equal(dayText("not-a-date", tEn, "en"), "")
  assert.ok(!DEVANAGARI_DIGIT.test(dayText("2026-11-12", tNe, "ne", true)))
})

test("Nepali hours name the part of the day", () => {
  assert.equal(hourText(0, tNe, "ne"), "राति 12 बजे")
  assert.equal(hourText(3, tNe, "ne"), "राति 3 बजे")
  assert.equal(hourText(4, tNe, "ne"), "बिहान 4 बजे")
  assert.equal(hourText(11, tNe, "ne"), "बिहान 11 बजे")
  assert.equal(hourText(12, tNe, "ne"), "दिउँसो 12 बजे")
  assert.equal(hourText(15, tNe, "ne"), "दिउँसो 3 बजे")
  assert.equal(hourText(17, tNe, "ne"), "बेलुका 5 बजे")
  assert.equal(hourText(20, tNe, "ne"), "राति 8 बजे")
  assert.equal(hourText(24, tNe, "ne"), "राति 12 बजे", "the hour after 11 PM wraps to midnight")
  assert.equal(hourRangeText(9, tNe, "ne"), "बिहान 9 बजे देखि बिहान 10 बजे सम्म")
})

test("time since an event, in both languages", () => {
  assert.deepEqual([0, 4, 59, 60, 180, 1440, 2880].map((m) => agoText(m, tEn)), ["just now", "4 min ago", "59 min ago", "1 h ago", "3 h ago", "1 d ago", "2 d ago"])
  assert.deepEqual([0, 4, 180, 2880].map((m) => agoText(m, tNe)), ["भर्खरै", "4 मिनेट अघि", "3 घण्टा अघि", "2 दिन अघि"])
})

test("a moment is a day, a month and a 24-hour clock", () => {
  const at = new Date(2026, 10, 12, 14, 5).getTime()
  assert.equal(momentText(at, tEn), "12 Nov, 14:05")
  assert.equal(momentText(at, tNe), "12 नोभेम्बर, 14:05")
  assert.equal(momentText("nonsense", tNe), "")
})

test("sources, actions, devices and cities are named in the reader's language", () => {
  assert.equal(sourceLabel("qr", tNe), "छापिएको कार्डको QR")
  assert.equal(sourceLabel("nfc", tNe), "NFC ट्याप")
  assert.equal(sourceLabel("qr", tEn), "Printed Card QR")
  // A source this build does not know keeps the server's own label.
  assert.equal(sourceLabel("billboard", tNe, "Billboard"), "Billboard")
  assert.equal(sourceLabel(undefined, tNe, "Printed Card QR"), "Printed Card QR")
  assert.equal(sourceLabel("constructor", tNe, ""), ne["source.unknown"])

  assert.equal(actionLabel("Viewed profile", tNe), "प्रोफाइल हेर्‍यो")
  assert.equal(actionLabel("Exchanged contact", tEn), "Exchanged contact")
  assert.equal(actionLabel("Did something new", tNe), "Did something new")
  assert.equal(actionLabel("toString", tNe), "toString")
  assert.equal(actionLabel(undefined, tNe), "")

  assert.equal(deviceLabel("Desktop", tNe), "कम्प्युटर")
  assert.equal(deviceLabel("iPhone", tNe), "iPhone")
  assert.equal(deviceLabel("Android", tNe), "Android")
  assert.equal(cityLabel("Unknown", tNe), "थाहा नभएको")
  assert.equal(cityLabel("Kathmandu", tNe), "Kathmandu")
  assert.equal(cityLabel("Unknown", tEn), "Unknown")
})

test("counts pick the right word for one and for many", () => {
  assert.equal(countText(tEn, "export.count", 1), "Exported 1 row")
  assert.equal(countText(tEn, "export.count", 0), "Exported 0 rows")
  assert.equal(countText(tEn, "export.rows", 12, { file: "x" }), "12 rows saved as x.csv")
  assert.equal(countText(tEn, "recent.showing", 1, { shown: 1, total: 1 }), "Showing 1 of the latest 1 event")
  assert.equal(countText(tNe, "recent.showing", 20, { shown: 3, total: 20 }), "पछिल्ला 20 गतिविधिमध्ये 3 देखाइएको")
})

test("no Nepali text of this namespace uses Devanagari digits, and sentences end with the danda", () => {
  for (const [key, text] of Object.entries(ne)) {
    assert.ok(!DEVANAGARI_DIGIT.test(text), key)
    assert.ok(!/[ऀ-ॿ]\.\s*$/.test(text), `${key} ends with a full stop`)
  }
})
