import { profileSaasApi } from "@/services/saasApi"

/*
 * How a visit to a public profile is reported.
 *
 * The site, not the API, knows how the visitor arrived (the address they opened), so
 * it tells the API once per page entry. The API decides whether it counts: repeats
 * within 30 minutes, bots and the owner's own views are left out there.
 */

const VID_KEY = "qrcard.vid"
const VID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/
const SOURCES = ["qr", "nfc", "vcard", "link", "email-sig"]

function randomId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  // randomUUID needs https; this works on any connection.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")
}

/**
 * A random ID made once per browser, so reloads and return visits are recognised as
 * the same visitor. It says nothing about the person, and the server keeps only a
 * hash of it. "" when the browser will not store one (private mode): the server then
 * tells visitors apart as best it can without it.
 */
export function getVisitorId() {
  try {
    const stored = localStorage.getItem(VID_KEY)
    if (stored && VID_PATTERN.test(stored)) return stored
    const id = randomId()
    localStorage.setItem(VID_KEY, id)
    return id
  } catch {
    return ""
  }
}

/* One entry per mounted profile page: how the visitor arrived, and whether that was reported. */
const visits = new Map()

const visitKey = (username) => String(username || "").toLowerCase()

/**
 * How this page load arrived at a profile: "qr", "nfc", "vcard", "email-sig" or "link".
 * The first answer is kept, so tidying the address afterwards (or anything else that
 * re-renders the page) cannot change it.
 */
export function entrySource(username, candidate) {
  const key = visitKey(username)
  if (!visits.has(key)) {
    const source = String(candidate || "").toLowerCase()
    visits.set(key, { source: SOURCES.includes(source) ? source : "link", sent: false })
  }
  return visits.get(key).source
}

/**
 * Reports the visit, once per page entry however often it is called (effects run twice
 * in development, and the page re-renders when its address is tidied).
 */
export function recordVisit(username) {
  const visit = visits.get(visitKey(username))
  if (!visit || visit.sent) return
  visit.sent = true
  profileSaasApi.recordView(username, { src: visit.source, vid: getVisitorId() })
}

/** End this page entry so a later client-side return can report a fresh visit. */
export function endVisit(username) {
  visits.delete(visitKey(username))
}

/** True when the signed-in user is looking at their own profile. Their views are never counted. */
export function isOwnProfile(username) {
  try {
    if (!localStorage.getItem("token")) return false
    const user = JSON.parse(localStorage.getItem("user") || "null")
    return Boolean(user?.username) && visitKey(user.username) === visitKey(username)
  } catch {
    return false
  }
}
