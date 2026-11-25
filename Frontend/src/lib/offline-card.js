/*
 * "Make My Card Available Offline": the copy of the owner's own card that the offline page
 * (public/offline-card.html) shows when there is no connection.
 *
 * WHAT IS SAVED. Only what the card's public page shows to anyone: buildSnapshot() takes the
 * PUBLIC profile answer (fetched without the session) and keeps a fixed list of its fields,
 * the two QR images, the vCard of that same public view, and the photo. No token, no email
 * address of the account, nothing from a signed-in API answer other than those QR images.
 *
 * WHERE. One entry in Cache Storage (cache "qrcard-offline-card", the same names as
 * public/sw-routing.js; a test holds them equal). It is written here, by the page, when the
 * owner switches the option on; the service worker never writes it.
 *
 * WHEN IT GOES. Switching the option off, and signing out (lib/session.js clearSession),
 * delete it together with every other cache of this product.
 */

export const SNAPSHOT_CACHE = "qrcard-offline-card"
export const SNAPSHOT_URL = "/__offline-card/snapshot.json"
export const SNAPSHOT_VERSION = 1
const CACHE_PREFIX = "qrcard-"

// The fields of a public profile the offline page shows. Nothing else is copied.
export const SNAPSHOT_FIELDS = ["username", "full_name", "job_title", "company", "phone", "public_email", "website"]
const MAX_TEXT = 300
const MAX_IMAGE = 1400000
const IMAGE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/

const text = (value, max = MAX_TEXT) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null)
const image = (value) => (typeof value === "string" && value.length < MAX_IMAGE && IMAGE.test(value) ? value : null)

/**
 * The snapshot, or null when there is not enough for a card (no username, or no QR at all).
 *   profile   the PUBLIC profile answer for the card
 *   codes     { url, online: { qr_data_url }, offline: { qr_data_url, vcard_content } }
 *   avatar    the photo as a data: URL, or null
 */
export function buildSnapshot({ profile, codes, avatar = null, lang = "en", now = new Date() } = {}) {
  if (!profile || typeof profile !== "object" || !text(profile.username, 60)) return null
  const card = {}
  for (const key of SNAPSHOT_FIELDS) card[key] = text(profile[key])
  const qr = { online: image(codes?.online?.qr_data_url), offline: image(codes?.offline?.qr_data_url) }
  if (!qr.online && !qr.offline) return null
  const vcard = typeof codes?.offline?.vcard_content === "string" && codes.offline.vcard_content.startsWith("BEGIN:VCARD") ? codes.offline.vcard_content.slice(0, 6000) : null
  return {
    v: SNAPSHOT_VERSION,
    saved_at: new Date(now).toISOString(),
    lang: lang === "ne" ? "ne" : "en",
    url: text(codes?.url),
    card,
    avatar: image(avatar),
    qr,
    vcard,
  }
}

const storage = (given) => given || (typeof caches !== "undefined" ? caches : null)

/** True when this browser can keep an offline copy at all. */
export const offlineCardSupported = (given) => Boolean(storage(given))

/** Stores the snapshot. Resolves true when it was written. */
export async function saveOfflineCard(snapshot, { caches: given, ResponseCtor = globalThis.Response } = {}) {
  const store = storage(given)
  if (!store || !snapshot || snapshot.v !== SNAPSHOT_VERSION) return false
  try {
    const cache = await store.open(SNAPSHOT_CACHE)
    await cache.put(SNAPSHOT_URL, new ResponseCtor(JSON.stringify(snapshot), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }))
    return true
  } catch {
    return false
  }
}

/** The stored snapshot, or null. */
export async function readOfflineCard({ caches: given } = {}) {
  const store = storage(given)
  if (!store) return null
  try {
    const cache = await store.open(SNAPSHOT_CACHE)
    const response = await cache.match(SNAPSHOT_URL)
    const data = response ? await response.json() : null
    return data && data.v === SNAPSHOT_VERSION && data.card ? data : null
  } catch {
    return null
  }
}

/** Deletes the saved card only (the option switched off). */
export async function removeOfflineCard({ caches: given } = {}) {
  const store = storage(given)
  if (!store) return false
  try {
    return await store.delete(SNAPSHOT_CACHE)
  } catch {
    return false
  }
}

/**
 * Signing out: the saved card and every other cache of this product are deleted, and the
 * service worker (when there is one) is told, so it puts back only the impersonal offline
 * page. Never throws; safe to call with nothing to delete.
 */
export async function forgetOfflineData({ caches: given, serviceWorker = globalThis.navigator?.serviceWorker } = {}) {
  const store = storage(given)
  try {
    if (store) {
      const names = await store.keys()
      await Promise.all(names.filter((name) => typeof name === "string" && name.startsWith(CACHE_PREFIX)).map((name) => store.delete(name)))
    }
  } catch { /* storage unavailable: nothing was kept */ }
  try {
    serviceWorker?.controller?.postMessage({ type: "QRCARD_SW_SIGNED_OUT" })
  } catch { /* no worker */ }
}

/** A fetched image as a data: URL, or null when it is not an image or is too large. */
export async function imageAsDataUrl(blob, { FileReaderCtor = globalThis.FileReader } = {}) {
  if (!blob || !/^image\/(png|jpeg|webp)$/.test(blob.type || "") || blob.size > 1000000 || typeof FileReaderCtor !== "function") return null
  return new Promise((resolve) => {
    const reader = new FileReaderCtor()
    reader.onload = () => resolve(image(reader.result))
    reader.onerror = () => resolve(null)
    reader.readAsDataURL(blob)
  })
}
