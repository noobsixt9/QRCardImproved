/*
 * "This browser belongs to the profile's owner" (split mode only).
 *
 * On one address the public profile sees the owner's session and the server leaves the
 * owner's own visits out of the numbers. On three addresses the public page (site) cannot see
 * the session (app), so:
 *
 *   1. the app's "View My Profile" link asks the server for a one-use, 5-minute marker and
 *      opens  <site>/u/<username>?own=<marker>                       (ownProfileAddress)
 *   2. the public page hands the marker in once and keeps the owner token it gets back in
 *      this address's storage, under the username                    (adoptOwnerMarker)
 *   3. the view, event and contact-exchange calls send that token in X-Profile-Owner and the
 *      server does not count them                                    (ownerHeaders)
 *
 * The token is not a session: it grants nothing but "do not count this visit", and only on
 * that one profile. The server checks it every time; nothing here decides anything.
 */

export const OWNER_PARAM = "own"
export const OWNER_HEADER = "X-Profile-Owner"
const KEY_PREFIX = "qrcard.owner."
const MARKER_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

const keyOf = (username) => `${KEY_PREFIX}${String(username || "").toLowerCase()}`
const nowSeconds = () => Math.floor(Date.now() / 1000)

/** The username a public profile path names ("/u/asha", "/s/asha", "/n/…", "/v/…"), or "". */
export function profileUsernameOf(pathname) {
  const match = /^\/(?:u|s|n|v)\/([^/]+)\/?$/.exec(String(pathname || ""))
  if (!match) return ""
  try { return decodeURIComponent(match[1]) } catch { return "" }
}

/**
 * Takes the marker out of a public profile address.
 * Returns { username, marker, search } where `search` is the query string without the
 * parameter; marker is "" when there is none or it is not shaped like one (it is still removed).
 */
export function readOwnerMarker(pathname, search) {
  const params = new URLSearchParams(typeof search === "string" ? search : "")
  const had = params.has(OWNER_PARAM)
  const value = params.get(OWNER_PARAM) || ""
  params.delete(OWNER_PARAM)
  const rest = params.toString()
  const username = profileUsernameOf(pathname)
  return { had, username, marker: username && value.length <= 1024 && MARKER_SHAPE.test(value) ? value : "", search: rest ? `?${rest}` : "" }
}

/** The address the app opens for the owner: the public profile with the marker attached. */
export function ownProfileAddress(profileUrl, marker) {
  if (!marker) return profileUrl
  const url = new URL(profileUrl)
  url.searchParams.set(OWNER_PARAM, marker)
  return url.toString()
}

export function storeOwnerToken(username, token, expiresIn, storage = globalThis.localStorage) {
  if (!username || typeof token !== "string" || !token) return false
  try {
    storage.setItem(keyOf(username), JSON.stringify({ token, exp: nowSeconds() + (Number(expiresIn) || 0) }))
    return true
  } catch { return false }
}

/** The owner token kept for a profile, or "" (none, unreadable, or past its date: then it is removed). */
export function readOwnerToken(username, storage = globalThis.localStorage) {
  try {
    const kept = JSON.parse(storage.getItem(keyOf(username)) || "null")
    if (!kept || typeof kept.token !== "string" || !kept.token) return ""
    if (!Number.isFinite(kept.exp) || kept.exp <= nowSeconds()) { storage.removeItem(keyOf(username)); return "" }
    return kept.token
  } catch { return "" }
}

/** The header to send with a view, event or contact-exchange call for that profile. */
export function ownerHeaders(username, storage = globalThis.localStorage) {
  const token = readOwnerToken(username, storage)
  return token ? { [OWNER_HEADER]: token } : {}
}

// The hand-in for this page load. The calls that report a visit wait for it, so the very
// visit that carried the marker is already the owner's.
let settled = Promise.resolve()
export const ownerSettled = () => settled

/**
 * Run once before the app renders (main.jsx), in split mode. When the page is a public profile
 * opened with ?own=<marker>: the parameter is removed from the address bar at once, and the
 * marker is handed to the server for the owner token.
 */
export function adoptOwnerMarker({ apiUrl, enabled, location = globalThis.location, history = globalThis.history, fetcher = globalThis.fetch } = {}) {
  if (!enabled || !location) return settled
  const found = readOwnerMarker(location.pathname, location.search)
  if (!found.had) return settled
  try { history.replaceState(history.state, "", `${location.pathname}${found.search}${location.hash || ""}`) } catch { /* the address keeps the parameter; nothing else changes */ }
  if (!found.marker) return settled
  settled = fetcher(`${apiUrl}/profile/public/${encodeURIComponent(found.username)}/owner-token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ marker: found.marker }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((json) => { if (json?.data?.owner_token) storeOwnerToken(found.username, json.data.owner_token, json.data.expires_in) })
    .catch(() => { /* offline or refused: the visit is counted like anyone's */ })
  return settled
}
