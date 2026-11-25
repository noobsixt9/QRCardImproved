/*
 * Calendar days in Nepal time (Asia/Kathmandu, UTC+5:45, no daylight saving).
 * "Yesterday" and "due today" are decided here, whatever time zone the server runs in.
 * A day is written as a key: "YYYY-MM-DD".
 */
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

/** The Nepal calendar day an instant falls on, as "YYYY-MM-DD". */
function nepalDateKey(date = new Date()) {
  return new Date(new Date(date).getTime() + NEPAL_OFFSET_MS).toISOString().slice(0, 10)
}

/** The instant a Nepal calendar day begins (00:00 in Kathmandu). */
function nepalDayStart(key) {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) - NEPAL_OFFSET_MS)
}

/** The day `days` after (or before, when negative) the given one. */
function addDays(key, days) {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

/** Yesterday in Nepal: its key and the instants it starts and ends at. */
function nepalYesterday(now = new Date()) {
  const today = nepalDateKey(now)
  const key = addDays(today, -1)
  return { key, start: nepalDayStart(key), end: nepalDayStart(today) }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// The months of the same (AD) calendar as Nepali writes them. Digits stay Latin.
const MONTHS_NE = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const WEEKDAYS_NE = ['आइतबार', 'सोमबार', 'मङ्गलबार', 'बुधबार', 'बिहीबार', 'शुक्रबार', 'शनिबार']

/** "19 Nov" for a day key; "19 नोभेम्बर" with lang "ne". */
function shortDay(key, lang) {
  const [, month, day] = key.split('-').map(Number)
  return `${day} ${(lang === 'ne' ? MONTHS_NE : MONTHS)[month - 1]}`
}

/* Nepali names the part of the day where English writes AM / PM. */
function dayPart(hour) {
  if (hour < 4) return 'राति'
  if (hour < 12) return 'बिहान'
  if (hour < 17) return 'दिउँसो'
  if (hour < 20) return 'बेलुका'
  return 'राति'
}

/**
 * An instant as Nepal time, the way notifications and emails write it:
 * "Sun, 22 Nov 2026, 2:30 PM (Nepal time)", or with lang "ne"
 * "आइतबार, 22 नोभेम्बर 2026, दिउँसो 2:30 (नेपाली समय)". "" for something that is not a date.
 */
function nepalTimeText(value, lang) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const local = new Date(date.getTime() + NEPAL_OFFSET_MS)
  const hour = local.getUTCHours()
  const clock = `${hour % 12 || 12}:${String(local.getUTCMinutes()).padStart(2, '0')}`
  const day = local.getUTCDate()
  const year = local.getUTCFullYear()
  if (lang === 'ne') {
    return `${WEEKDAYS_NE[local.getUTCDay()]}, ${day} ${MONTHS_NE[local.getUTCMonth()]} ${year}, ${dayPart(hour)} ${clock} (नेपाली समय)`
  }
  return `${WEEKDAYS[local.getUTCDay()]}, ${day} ${MONTHS[local.getUTCMonth()]} ${year}, ${clock} ${hour < 12 ? 'AM' : 'PM'} (Nepal time)`
}

module.exports = { nepalDateKey, nepalDayStart, addDays, nepalYesterday, shortDay, nepalTimeText, DAY_MS }
