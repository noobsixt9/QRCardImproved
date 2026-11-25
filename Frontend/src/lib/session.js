/*
 * The signed-in session as this browser holds it, in one place.
 *
 * Where it lives: localStorage ("token", "user", "userRole"), sent as `Authorization: Bearer`.
 * Anything a script on the page can read, a script injected into the page can read too; the
 * page's Content-Security-Policy (vite.config.js) and the server's short admin lifetime,
 * "Sign Out Everywhere" and per-account token version are what limit that.
 *
 *   storeSession      after any successful sign-in
 *   replaceToken      when the server hands this device a new token (password change,
 *                     "sign out other devices")
 *   clearSession      signing out: forgets the session and everything cached for the account
 *   endSession        the server refused the session (expired, revoked, deactivated): forgets
 *                     it and opens the sign-in page with a plain message. Runs once.
 *   installSessionWatch   the one central place that notices such a refusal, on ANY call the
 *                     site makes to the API (services/saasApi.js and the pages' own fetches)
 *   checkSessionOnce  asks the server once per page load whether the remembered session is
 *                     still good (the user area's guard); the watch handles the answer
 */

import { surfaces } from "../config/surfaces.js"
import { adminPath, loginPath } from "../config/surface-routes.js"
import { forgetOfflineData } from "./offline-card.js"

// What the server answers when a session is over (Backend/src/utils/session.js).
export const SESSION_ENDED_CODES = ["SESSION_INVALID", "SESSION_EXPIRED", "SESSION_REVOKED", "SESSION_ROLE_CHANGED"]
export const DEACTIVATED_CODE = "ACCOUNT_DEACTIVATED"
// A server from before the codes existed says it with these words.
const LEGACY_ENDED_MESSAGES = ["Invalid token", "Token has expired", "Invalid Firebase token"]

const SESSION_KEYS = ["token", "user", "userRole"]
const LAST_ACCOUNT_KEY = "qrcard.lastAccount"
// Kept in this browser FOR one account: unfinished card designs, a dismissed notice, the
// details typed during sign-up. Removed when signing out, and when a different account signs in.
const ACCOUNT_DATA_KEYS = [
  "qrcard.design.v1",
  "qrCardActiveDesign",
  "qrcard.printedCard.dismissed",
  "pendingFullName",
  "pendingPhone",
]

export const SESSION_FLAG = "session"
export const SESSION_REASONS = ["ended", "deactivated"]

const safely = (run, fallback = null) => {
  try { return run() } catch { return fallback }
}

export const readToken = () => safely(() => localStorage.getItem("token"))

function forgetAccountData() {
  safely(() => { for (const key of ACCOUNT_DATA_KEYS) localStorage.removeItem(key) })
}

/** Everything fetched for whoever was signed in (utils/cache.js keeps it in sessionStorage). */
function forgetCachedAnswers() {
  safely(() => sessionStorage.clear())
}

/**
 * Remembers a sign-in. `role` is stored as the caller gives it (the user pages keep it in
 * lower case, the admin page as the server sends it).
 * Anything left in this browser by a DIFFERENT account is removed first, so a second person
 * signing in on the same browser never sees the first person's cached pages or drafts.
 */
export function storeSession({ token, user, role }) {
  if (!token || !user) return false
  forgetCachedAnswers()
  const previous = safely(() => localStorage.getItem(LAST_ACCOUNT_KEY))
  if (previous && user.id && previous !== String(user.id)) forgetAccountData()
  return safely(() => {
    localStorage.setItem("token", token)
    localStorage.setItem("user", JSON.stringify(user))
    localStorage.setItem("userRole", role ?? user.role ?? "")
    if (user.id) localStorage.setItem(LAST_ACCOUNT_KEY, String(user.id))
    return true
  }, false)
}

/** The server replaced this device's token; nothing else about the session changes. */
export function replaceToken(token) {
  if (typeof token !== "string" || !token) return false
  return safely(() => { localStorage.setItem("token", token); return true }, false)
}

/**
 * Forgets the session. With `keepDrafts` the account's unfinished work stays in the browser
 * for when the same person signs in again (it is removed if someone else does).
 */
export function clearSession({ keepDrafts = false } = {}) {
  safely(() => { for (const key of SESSION_KEYS) localStorage.removeItem(key) })
  forgetCachedAnswers()
  // The card saved for offline use and every cache of the installed app (lib/offline-card.js).
  // Not waited for, and it never throws.
  forgetOfflineData()
  if (!keepDrafts) {
    forgetAccountData()
    safely(() => localStorage.removeItem(LAST_ACCOUNT_KEY))
  }
}

/** Pages that work signed out: a refused session there is just forgotten, nobody is moved. */
const PUBLIC_PATH = /^\/(?:$|login$|register$|verify-otp$|check-email$|confirm-account$|privacy$|terms$|verify-human$|verify-id(?:$|\/)|admin\/?$|u\/|s\/|n\/|v\/|team-invite\/)/

/**
 * Where someone is sent when their session ends: `/login?session=ended`, or the admin page's.
 * Always a path on the address the page is open on: on the admin address that is its own
 * /login, on a shared address /admin for the admin pages (config/surface-routes.js).
 */
export function signInAddress(pathname, reason = "ended") {
  const flag = SESSION_REASONS.includes(reason) ? reason : "ended"
  return `${loginPath(pathname)}?${SESSION_FLAG}=${flag}`
}

/** "ended" | "deactivated" | null from a page address's query string. Never a token. */
export function sessionEndReason(search) {
  const value = safely(() => new URLSearchParams(search || "").get(SESSION_FLAG))
  return SESSION_REASONS.includes(value) ? value : null
}

let ending = false

/**
 * The server no longer accepts this session. Forgets it and, on a signed-in page, opens the
 * sign-in page with the reason as a flag in the address. A full page load, so nothing of the
 * old session survives in memory. However many refusals arrive together, this runs once.
 */
export function endSession(reason = "ended") {
  if (ending) return
  ending = true
  clearSession({ keepDrafts: true })
  const path = safely(() => window.location.pathname, "/")
  if (PUBLIC_PATH.test(path)) { ending = false; return }
  safely(() => window.location.replace(signInAddress(path, reason)))
}

/**
 * Signing out by choice: forgets everything for the account, then loads the site afresh.
 * On one address that is the landing page, as before. In split mode the app and the admin
 * panel have no landing page of their own, so each goes to its own sign-in page.
 */
export function signOut(to) {
  clearSession()
  const path = safely(() => window.location.pathname, "/")
  safely(() => window.location.assign(to || (surfaces.split ? loginPath(path) : "/")))
}

/**
 * What a refused API answer means for the session.
 *   status, body   the answer;  sentToken   the token the request carried
 *   currentToken   the token held now (a late answer to an old token changes nothing)
 * Returns "ended", "deactivated" or null. Pure, so it can be tested.
 */
export function refusalMeaning({ status, body, sentToken, currentToken }) {
  if (!sentToken || !currentToken || sentToken !== currentToken) return null
  const code = body && typeof body === "object" ? body.code : null
  if (status === 403) return code === DEACTIVATED_CODE || body?.message === "Account has been deactivated" ? "deactivated" : null
  if (status !== 401) return null
  if (SESSION_ENDED_CODES.includes(code)) return "ended"
  // A 401 with another code is about something else (a wrong password on a confirm step).
  if (code) return null
  return LEGACY_ENDED_MESSAGES.includes(body?.message) ? "ended" : null
}

function bearerOf(input, init) {
  const read = (headers) => {
    if (!headers) return null
    if (typeof headers.get === "function") return headers.get("Authorization")
    return headers.Authorization || headers.authorization || null
  }
  const value = read(init?.headers) || (typeof input === "object" && input !== null ? read(input.headers) : null)
  return typeof value === "string" && value.startsWith("Bearer ") ? value.slice(7) : null
}

/**
 * The server keeps an administrator without two-step sign-in out of /api/admin when
 * REQUIRE_ADMIN_2FA is on (403 ADMIN_TWO_STEP_REQUIRED). The session itself is fine: the
 * panel's Settings page, where it is turned on, still works.
 */
export const needsAdminTwoStep = (status, body) => status === 403 && body?.code === "ADMIN_TWO_STEP_REQUIRED"

function openAdminTwoStepSetup() {
  const target = adminPath("settings")
  if (typeof window === "undefined" || window.location.pathname === target) return
  window.location.assign(`${target}?two-step=required`)
}

let installed = false

/**
 * Wraps the page's fetch once. Requests and answers pass through untouched; a 401 or 403
 * given to a request that carried this browser's token is read (from a copy) and, when the
 * server says the session is over, endSession() runs. Nothing else in the app needs to
 * handle that case.
 */
export function installSessionWatch() {
  if (installed || typeof window === "undefined" || typeof window.fetch !== "function") return
  installed = true
  const plainFetch = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const response = await plainFetch(input, init)
    if (response.status === 401 || response.status === 403) {
      const sentToken = bearerOf(input, init)
      if (sentToken) {
        response.clone().json()
          .then((body) => {
            const meaning = refusalMeaning({ status: response.status, body, sentToken, currentToken: readToken() })
            if (meaning) endSession(meaning)
            else if (needsAdminTwoStep(response.status, body)) openAdminTwoStepSetup()
          })
          .catch(() => { /* not JSON: not an answer about the session */ })
      }
    }
    return response
  }
}

let checkedToken = null

/**
 * Asks the server whether the remembered session still stands: once per page load and token,
 * however many guarded pages mount. The answer is handled by installSessionWatch().
 */
export function checkSessionOnce(apiUrl) {
  const token = readToken()
  if (!token || token === checkedToken) return
  checkedToken = token
  fetch(`${apiUrl}/auth/me`, { headers: { Authorization: `Bearer ${token}` } }).catch(() => { /* offline: pages report it */ })
}
