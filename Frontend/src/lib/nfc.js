/*
 * Writing the card's address to an NFC tag (Web NFC). Pure helpers and one function that
 * talks to the browser; everything is passed in, so it is tested with fakes (nfc.test.js).
 *
 * Web NFC exists only in Chrome on Android, and only on a secure (https) page. Nothing here
 * pretends otherwise: nfcSupport() says exactly why it cannot work on this device.
 *
 * What is written is ONE record: the card's own NFC address on the site
 * (https://<site>/n/<username>), built here from the site address the app is configured with
 * and a username that passes the username shape. No text typed by anyone reaches the tag.
 */

const USERNAME = /^[A-Za-z0-9_]{3,20}$/
export const NFC_TIMEOUT_MS = 30000

/**
 * Whether this browser can write a tag, and why not when it cannot.
 *   env   { navigator, isSecureContext, NDEFReader }   (window's, or fakes)
 * Returns { supported, reason } with reason one of
 *   null         it can
 *   'ios'        an iPhone or iPad: no browser there can write NFC tags
 *   'desktop'    not an Android phone
 *   'insecure'   Android, but the page is not on https
 *   'browser'    Android on https, but this browser has no Web NFC (use Chrome)
 */
export function nfcSupport(env = {}) {
  const nav = env.navigator || {}
  const ua = String(nav.userAgent || "")
  // An iPad says it is a Mac; a Mac with a touch screen is an iPad.
  const ios = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(nav.maxTouchPoints) > 1)
  if (ios) return { supported: false, reason: "ios" }
  if (!/Android/i.test(ua)) return { supported: false, reason: "desktop" }
  if (env.isSecureContext !== true) return { supported: false, reason: "insecure" }
  if (typeof env.NDEFReader !== "function") return { supported: false, reason: "browser" }
  return { supported: true, reason: null }
}

/**
 * The address a tag for this card holds: the card's /n/ address on the site, which opens the
 * card and counts the visit as an NFC tap. null when either part is not what it must be.
 */
export function nfcCardUrl(siteOrigin, username) {
  if (typeof username !== "string" || !USERNAME.test(username)) return null
  let origin
  try {
    const url = new URL(String(siteOrigin || ""))
    if (url.protocol !== "https:" && url.protocol !== "http:") return null
    // An origin and nothing else: no path, query, fragment or sign-in details.
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null
    origin = url.origin
  } catch {
    return null
  }
  return `${origin}/n/${username.toLowerCase()}`
}

/** The NDEF message: a single URL record. Throws for anything nfcCardUrl would not have made. */
export function nfcMessage(url) {
  if (typeof url !== "string" || !/^https?:\/\/[^\s/]+\/n\/[a-z0-9_]{3,20}$/.test(url)) throw new TypeError("Not a card address")
  return { records: [{ recordType: "url", data: url }] }
}

/**
 * What went wrong, as a short word the page has text for:
 * 'denied' | 'unsupported' | 'unreadable' | 'timeout' | 'cancelled' | 'failed' | 'locked'.
 */
export function nfcErrorKind(error, { timedOut = false } = {}) {
  const name = String(error?.name || "")
  if (name === "AbortError") return timedOut ? "timeout" : "cancelled"
  if (name === "NotAllowedError" || name === "SecurityError") return "denied"
  if (name === "NotSupportedError") return "unsupported"
  if (name === "NotReadableError") return "unreadable"
  return "failed"
}

/**
 * Writes the card's address to the next tag held to the phone.
 *   NDEFReader     the browser's constructor
 *   url            from nfcCardUrl()
 *   makeReadOnly   also lock the tag for good (irreversible); off unless asked
 *   signal         the caller's AbortSignal (the Cancel button)
 *   timeoutMs      give up when no tag is touched in this long
 * Resolves { ok: true, locked, lockUnsupported } or { ok: false, kind, wrote } and never
 * throws. `wrote` is true when the address was written but locking failed.
 */
export async function writeNfcTag({ NDEFReader, url, makeReadOnly = false, signal, timeoutMs = NFC_TIMEOUT_MS, timers = globalThis } = {}) {
  let message
  try {
    message = nfcMessage(url)
  } catch {
    return { ok: false, kind: "failed", wrote: false }
  }
  if (typeof NDEFReader !== "function") return { ok: false, kind: "unsupported", wrote: false }

  const controller = new AbortController()
  let timedOut = false
  const stop = () => controller.abort()
  if (signal?.aborted) return { ok: false, kind: "cancelled", wrote: false }
  signal?.addEventListener?.("abort", stop, { once: true })
  const timer = timers.setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)

  let wrote = false
  try {
    const reader = new NDEFReader()
    await reader.write(message, { signal: controller.signal, overwrite: true })
    wrote = true
    if (!makeReadOnly) return { ok: true, locked: false, lockUnsupported: false }
    if (typeof reader.makeReadOnly !== "function") return { ok: true, locked: false, lockUnsupported: true }
    await reader.makeReadOnly({ signal: controller.signal })
    return { ok: true, locked: true, lockUnsupported: false }
  } catch (error) {
    return { ok: false, kind: nfcErrorKind(error, { timedOut }), wrote }
  } finally {
    timers.clearTimeout(timer)
    signal?.removeEventListener?.("abort", stop)
  }
}
