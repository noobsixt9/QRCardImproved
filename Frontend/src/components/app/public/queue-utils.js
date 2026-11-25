/*
 * Helpers for queue tokens on the public profile and in the owner's console. Nothing here
 * touches React; the storage and address helpers tolerate having no browser, so the rest can
 * be checked in Node (queue-utils.test.js). Text keys are in the `queue` namespace.
 */

const TOKEN = /^[a-f0-9]{32,128}$/
const PHONE = /^\+?[\d\s().-]+$/

export const TICKET_PARAM = "ticket"
export const TABLE_PARAM = "t"
export const PERSON_NAME_MAX = 60
/** How often a visible page asks for the latest numbers, and the slowest it backs off to. */
export const POLL_MS = 12000
export const POLL_MAX_MS = 120000
/** The owner's console and the display screen ask more often: someone is standing at the counter. */
export const CONSOLE_POLL_MS = 5000

const ENDED = ["SERVED", "CANCELLED", "EXPIRED"]

export const isTicketToken = (value) => typeof value === "string" && TOKEN.test(value)

/** An optional phone: empty is fine, otherwise 7 to 15 digits with the usual separators. */
export function isOptionalPhone(value) {
  const raw = String(value || "").trim()
  if (!raw) return true
  if (!PHONE.test(raw)) return false
  const digits = raw.replace(/\D/g, "")
  return digits.length >= 7 && digits.length <= 15
}

/**
 * How long to wait before asking again after `failures` failed tries in a row: the normal
 * interval, doubled for each failure, up to two minutes. A page that cannot reach the server
 * (or was told to slow down) eases off instead of hammering it.
 */
export function pollDelay(failures = 0, base = POLL_MS, max = POLL_MAX_MS) {
  const count = Math.max(0, Math.min(10, Math.floor(Number(failures) || 0)))
  return Math.min(max, base * 2 ** count)
}

/** True once a ticket has nothing more to wait for; the page stops asking about it. */
export const ticketEnded = (ticket) => Boolean(ticket) && ENDED.includes(ticket.status)

/** The server's ticket as the page uses it, or null when it is not one. */
export function readTicket(result) {
  const status = String(result?.status || "").toUpperCase()
  const number = Number(result?.number)
  if (!["WAITING", "CALLED", "SERVED", "SKIPPED", "CANCELLED", "EXPIRED"].includes(status) || !Number.isInteger(number)) return null
  return {
    status,
    number,
    name: typeof result.name === "string" ? result.name : "",
    ahead: Math.max(0, Number(result.ahead) || 0),
    estimate: readEstimate(result.estimate),
    calledAt: result.called_at || null,
    username: typeof result.username === "string" ? result.username : "",
    queue: readQueue(result.queue),
  }
}

function readEstimate(value) {
  const min = Number(value?.min)
  const max = Number(value?.max)
  return Number.isFinite(min) && Number.isFinite(max) && max > 0 && max >= min ? { min, max } : null
}

/** One queue's public status, or null when it is not one. */
export function readQueue(value) {
  if (!value || typeof value.id !== "string" || typeof value.name !== "string") return null
  return {
    id: value.id,
    name: value.name,
    note: typeof value.note === "string" ? value.note : "",
    isOpen: value.is_open === true,
    nowServing: Number.isInteger(value.now_serving) ? value.now_serving : null,
    next: (Array.isArray(value.next) ? value.next : []).filter(Number.isInteger).slice(0, 3),
    waiting: Math.max(0, Number(value.waiting) || 0),
    full: value.full === true,
    estimate: readEstimate(value.estimate),
  }
}

export const readQueues = (result) => (Array.isArray(result?.queues) ? result.queues : []).map(readQueue).filter(Boolean)

/**
 * Whether the visitor should be alerted (again): their ticket has just become CALLED, or it
 * was already CALLED and the counter pressed Recall (a newer call time).
 */
export function wasJustCalled(previous, next) {
  if (!next || next.status !== "CALLED") return false
  if (!previous || previous.status !== "CALLED") return true
  return Boolean(next.calledAt) && next.calledAt !== previous.calledAt
}

const half = (hours) => String(Math.round(hours * 2) / 2)

/**
 * The estimated wait as words: "about 20–30 min", "under 10 min", "about 1.5–2 hr".
 * Always a range and never a clock time: it comes from the owner's minutes per person.
 * "" when there is nothing to estimate.
 */
export function formatEstimate(estimate, t) {
  if (!estimate) return ""
  const { min, max } = estimate
  if (max > 90) return t("estimate.hours", { min: half(Math.floor(min / 30) / 2), max: half(Math.ceil(max / 30) / 2) })
  if (min <= 0) return t("estimate.under", { max })
  return t("estimate.minutes", { min, max })
}

/** "3 people waiting" in the reader's language. */
export function waitingText(count, t) {
  if (count <= 0) return t("public.waiting.none")
  return t(count === 1 ? "public.waiting.one" : "public.waiting.other", { n: count })
}

/* ---------- the ticket token, kept in this browser per profile ---------- */

const ticketKey = (username) => `qrcard.queue-ticket.${String(username || "").toLowerCase()}`

export function saveTicketToken(username, token) {
  try { localStorage.setItem(ticketKey(username), token) } catch { /* private mode: the ticket still shows until the page closes */ }
}

export function clearTicketToken(username) {
  try { localStorage.removeItem(ticketKey(username)) } catch { /* nothing stored */ }
}

/**
 * The token of this visitor's ticket at this profile. A ticket link (?ticket=<token>) is
 * remembered too, so the same ticket can be followed on another device; it is then taken out
 * of the address, so a link copied from the page afterwards does not carry the ticket.
 */
export function readTicketToken(username) {
  try {
    const fromLink = new URLSearchParams(window.location.search).get(TICKET_PARAM)
    if (isTicketToken(fromLink)) {
      saveTicketToken(username, fromLink)
      const url = new URL(window.location.href)
      url.searchParams.delete(TICKET_PARAM)
      window.history.replaceState(window.history.state, "", url)
      return fromLink
    }
  } catch { /* no address to read */ }
  try {
    const stored = localStorage.getItem(ticketKey(username)) || ""
    return isTicketToken(stored) ? stored : ""
  } catch { return "" }
}

/** The address that opens this ticket on another device: <profile page>?ticket=<token>. */
export function ticketLink(profileUrl, token) {
  return `${profileUrl}${profileUrl.includes("?") ? "&" : "?"}${TICKET_PARAM}=${encodeURIComponent(token)}`
}

/** Buzzes the phone where the browser can. Never relied on: the page changes visibly as well. */
export function buzz() {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate([300, 150, 300, 150, 500])
  } catch { /* not allowed here */ }
}
