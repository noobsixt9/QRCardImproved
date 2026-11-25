/*
 * The installable app: registering the service worker (public/sw.js), the web app manifest,
 * and the "install" prompt. Pure decisions first (tested in pwa.test.js), then the few lines
 * that touch the browser.
 *
 * WHERE THE WORKER RUNS
 *   app address (split mode)       registered as /sw.js?surface=app
 *   one shared address             registered as /sw.js?surface=all; the admin panel's pages
 *                                  are never handled by it (public/sw-routing.js)
 *   admin address, site address    never registered; one found there is unregistered and
 *                                  its caches deleted
 *   the dev server                 nothing is registered (it would get in the way of hot reload)
 *   VITE_PWA=off                   the kill switch: nothing is registered, and a worker left
 *                                  by an earlier build is unregistered and its caches deleted
 */

const CACHE_PREFIX = "qrcard-"

/**
 * What to do about the service worker on this page.
 *   env       import.meta.env ({ PROD, VITE_PWA })
 *   surface   "app" | "site" | "admin" | "all"
 * Returns { action: "register", url } | { action: "unregister" } | { action: "none" }.
 */
export function pwaPlan({ env = {}, surface = "all", hasServiceWorker = false, secure = true } = {}) {
  if (!hasServiceWorker) return { action: "none" }
  const off = String(env.VITE_PWA || "").trim().toLowerCase() === "off"
  if (surface === "admin" || surface === "site" || off) return { action: "unregister" }
  // Development, or a page that is not on https (a worker cannot be registered there).
  if (!env.PROD || !secure) return { action: "none" }
  if (surface !== "app" && surface !== "all") return { action: "none" }
  return { action: "register", url: `/sw.js?surface=${surface}` }
}

/**
 * How this device can install the app.
 *   'installed'   already running as an installed app
 *   'prompt'      the browser offered its install prompt (Android Chrome, desktop Chrome/Edge)
 *   'ios'         an iPhone or iPad: Share → Add to Home Screen, by hand
 *   'manual'      anything else: the browser's own menu, if it has the option
 */
export function installState({ navigator: nav = {}, standalone = false, hasPrompt = false } = {}) {
  if (standalone || nav.standalone === true) return "installed"
  if (hasPrompt) return "prompt"
  const ua = String(nav.userAgent || "")
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && Number(nav.maxTouchPoints) > 1)) return "ios"
  return "manual"
}

/* ── The browser side ────────────────────────────────────────────────────── */

let promptEvent = null
const listeners = new Set()
const emit = () => listeners.forEach((listener) => listener())

/** For useSyncExternalStore: tells when the install prompt becomes available or is used. */
export function subscribeInstall(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const hasInstallPrompt = () => Boolean(promptEvent)

/** Shows the browser's install prompt. Resolves "accepted", "dismissed" or "unavailable". */
export async function promptInstall() {
  const event = promptEvent
  if (!event) return "unavailable"
  promptEvent = null
  emit()
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice?.outcome === "accepted" ? "accepted" : "dismissed"
  } catch {
    return "unavailable"
  }
}

export const isStandalone = () => {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true
  } catch {
    return false
  }
}

async function removeWorkers() {
  try {
    const registrations = await navigator.serviceWorker.getRegistrations()
    await Promise.all(registrations.map((registration) => registration.unregister()))
    if (typeof caches !== "undefined") {
      const names = await caches.keys()
      await Promise.all(names.filter((name) => name.startsWith(CACHE_PREFIX)).map((name) => caches.delete(name)))
    }
  } catch { /* nothing to remove */ }
}

function addHeadLink(rel, href) {
  if (document.querySelector(`link[rel="${rel}"]`)) return
  const link = document.createElement("link")
  link.rel = rel
  link.href = href
  document.head.appendChild(link)
}

/**
 * Run once when the app starts (main.jsx). Never throws: a browser without service workers,
 * or one that refuses the registration, simply has no offline card.
 */
export function initPwa({ env = {}, surface = "all" } = {}) {
  try {
    if (typeof window === "undefined" || typeof navigator === "undefined") return
    const plan = pwaPlan({ env, surface, hasServiceWorker: "serviceWorker" in navigator, secure: window.isSecureContext === true })
    if (plan.action === "unregister") { removeWorkers(); return }
    if (plan.action !== "register") return

    // The manifest is linked only where the app may be installed: never on the admin address.
    addHeadLink("manifest", "/manifest.webmanifest")
    addHeadLink("apple-touch-icon", "/icons/apple-touch-icon.png")

    window.addEventListener("beforeinstallprompt", (event) => {
      // Kept for the app's own Install button instead of the browser's banner.
      event.preventDefault()
      promptEvent = event
      emit()
    })
    window.addEventListener("appinstalled", () => { promptEvent = null; emit() })
    window.addEventListener("load", () => {
      // updateViaCache "none": /sw.js and the script it imports are always asked for afresh,
      // so a new worker (or the kill switch) is picked up on the next page load.
      navigator.serviceWorker.register(plan.url, { scope: "/", updateViaCache: "none" }).catch(() => {})
    })
  } catch { /* the app works without it */ }
}
