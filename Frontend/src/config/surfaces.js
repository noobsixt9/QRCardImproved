/*
 * The three addresses the product answers on ("surfaces"). One build serves all three; the
 * page reads its own hostname and mounts only that surface's routes (App.jsx).
 *
 *   site    landing page, legal pages, public profiles      VITE_SITE_URL    http://localhost:<port>
 *   app     sign-in, sign-up, the signed-in user area       VITE_APP_URL     http://app.localhost:<port>
 *   admin   the admin panel                                 VITE_ADMIN_URL   http://admin.localhost:<port>
 *
 * Single-address mode (`current` is "all"): the three variables unset in a production build,
 * or all the same, or the page is open on a host that is none of them (a tunnel, a preview
 * deployment, 127.0.0.1). Everything is on one origin and behaves as it did before the split.
 *
 * In development with the variables unset the three local addresses are worked out from the
 * address bar, so nothing needs configuring: localhost is the site, app.localhost the app,
 * admin.localhost the admin panel, all on the port the dev server is using.
 *
 * resolveSurfaces() is pure (everything is passed in) and tested in surfaces.test.js. The
 * value for this page load is `surfaces`, worked out once below.
 */

export const SURFACES = ["site", "app", "admin"]

const LOCAL_HOSTS = { localhost: "site", "app.localhost": "app", "admin.localhost": "admin" }
const LOCAL_PREFIX = { site: "", app: "app.", admin: "admin." }

/** "https://qrcard.dev/" → "https://qrcard.dev"; anything that is not an http(s) address → "". */
export function cleanOrigin(value) {
  const raw = typeof value === "string" ? value.trim() : ""
  if (!raw) return ""
  try {
    const url = new URL(raw)
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : ""
  } catch {
    return ""
  }
}

const originOf = (location) => {
  if (!location) return ""
  if (typeof location.origin === "string" && location.origin && location.origin !== "null") return location.origin
  if (!location.protocol || !location.hostname) return ""
  return `${location.protocol}//${location.hostname}${location.port ? `:${location.port}` : ""}`
}

/**
 * Which surface this page is and where the other two live.
 *   env        the build's variables (import.meta.env)
 *   location   { protocol, hostname, port } of the page (window.location); null outside a browser
 *   dev        true on the dev server (import.meta.env.DEV)
 * Returns { split, current, urls: { site, app, admin }, problem }.
 *   split      true when this page is on one of three different origins
 *   current    "site" | "app" | "admin", or "all" in single-address mode
 *   problem    a sentence when the variables are set but unusable (they are then ignored)
 */
export function resolveSurfaces({ env = {}, location = null, dev = false } = {}) {
  const here = originOf(location)
  const single = (problem = "") => ({ split: false, current: "all", urls: { site: here, app: here, admin: here }, problem })

  const site = cleanOrigin(env?.VITE_SITE_URL)
  const app = cleanOrigin(env?.VITE_APP_URL)
  const admin = cleanOrigin(env?.VITE_ADMIN_URL)

  if (site || app || admin) {
    if (!site || !app || !admin) return single("VITE_SITE_URL, VITE_APP_URL and VITE_ADMIN_URL must be set together: running on one address.")
    const distinct = new Set([site, app, admin]).size
    if (distinct === 1) return single()
    if (distinct === 2) return single("Two of VITE_SITE_URL, VITE_APP_URL and VITE_ADMIN_URL are the same while the third differs: running on one address.")
    const urls = { site, app, admin }
    const current = SURFACES.find((surface) => urls[surface] === here)
    // Open on some other host (a tunnel, a preview deployment): one address, this one.
    return current ? { split: true, current, urls, problem: "" } : single()
  }

  if (dev && location) {
    const current = LOCAL_HOSTS[String(location.hostname || "").toLowerCase()]
    if (current) {
      const port = location.port ? `:${location.port}` : ""
      const urls = Object.fromEntries(SURFACES.map((surface) => [surface, `${location.protocol}//${LOCAL_PREFIX[surface]}localhost${port}`]))
      return { split: true, current, urls, problem: "" }
    }
  }
  return single()
}

/* ── Language and theme travel in the link: each origin has its own storage ─────────────── */

export const HANDOFF_LANGS = ["en", "ne"]
export const HANDOFF_THEMES = ["light", "dark"]
const DEFAULT_PREFS = { lang: "en", theme: "light" }

/** Only what differs from the defaults, and only known values: { lang?, theme? }. */
export function handoffParams({ lang, theme } = {}) {
  const out = {}
  if (HANDOFF_LANGS.includes(lang) && lang !== DEFAULT_PREFS.lang) out.lang = lang
  if (HANDOFF_THEMES.includes(theme) && theme !== DEFAULT_PREFS.theme) out.theme = theme
  return out
}

/**
 * Reads `lang` / `theme` from a page address's query string.
 * Returns { lang, theme, search }: the accepted values (null when absent or not a known
 * value) and the query string with both parameters removed, whatever they held.
 */
export function readHandoff(search) {
  const params = new URLSearchParams(typeof search === "string" ? search : "")
  const lang = params.get("lang")
  const theme = params.get("theme")
  const had = params.has("lang") || params.has("theme")
  params.delete("lang")
  params.delete("theme")
  const rest = params.toString()
  return {
    lang: HANDOFF_LANGS.includes(lang) ? lang : null,
    theme: HANDOFF_THEMES.includes(theme) ? theme : null,
    had,
    search: rest ? `?${rest}` : "",
  }
}

const isInSitePath = (path) => typeof path === "string" && /^\/(?!\/)/.test(path) && !path.includes("\\")

/**
 * The full address of `path` on a surface: `https://qrcard.dev/u/asha`. For addresses that
 * are shown, copied, printed or shared, so nothing is ever added to them. In single-address
 * mode every surface is the page's own origin.
 */
export function urlFor(config, surface, path = "/") {
  if (!SURFACES.includes(surface)) throw new Error(`Unknown surface: ${surface}`)
  return `${config.urls[surface] || ""}${isInSitePath(path) ? path : "/"}`
}

/**
 * Where a link to `path` on `surface` should point from this page:
 *   { external: false, href: "/orders" }                      same origin: a router link
 *   { external: true,  href: "https://app.…/orders?lang=ne" }  another origin: a real <a href>
 * `prefs` ({ lang, theme }) ride along on a cross-origin link when they are not the defaults.
 */
export function linkFor(config, surface, path = "/", prefs = {}) {
  const safe = isInSitePath(path) ? path : "/"
  if (!config.split || config.current === surface) return { external: false, href: safe }
  const url = new URL(safe, `${config.urls[surface]}/`)
  for (const [name, value] of Object.entries(handoffParams(prefs))) url.searchParams.set(name, value)
  return { external: true, href: url.toString() }
}

/* ── This page load ──────────────────────────────────────────────────────────────────────── */

const pageLocation = typeof window !== "undefined" && window.location ? window.location : null
// `import.meta.env` exists only under Vite; under `node --test` there is none.
const buildEnv = import.meta.env ?? {}

export const surfaces = resolveSurfaces({ env: buildEnv, location: pageLocation, dev: Boolean(buildEnv.DEV) })

export const isSplit = () => surfaces.split
export const currentSurface = () => surfaces.current
/** True when this page serves that surface's pages (always, in single-address mode). */
export const serves = (surface) => surfaces.current === "all" || surfaces.current === surface

/** The visitor's language and theme as this origin's storage holds them. */
export function storedPrefs() {
  const prefs = {}
  try {
    prefs.lang = localStorage.getItem("qrcard.lang")
    prefs.theme = localStorage.getItem("theme")
  } catch { /* storage blocked: nothing to carry */ }
  return prefs
}

/** Full address for sharing, copying and printing (never carries language or theme). */
export const surfaceUrl = (surface, path = "/") => urlFor(surfaces, surface, path)
/** Link target from this page, with the visitor's language and theme carried across origins. */
export const surfaceLink = (surface, path = "/") => linkFor(surfaces, surface, path, storedPrefs())
/** The address of somebody's public profile, always on the site. */
export const publicProfileUrl = (username) => surfaceUrl("site", `/u/${encodeURIComponent(String(username || ""))}`)

/**
 * Goes to `path` on a surface from an event handler: the router's `navigate` on the same
 * address, a full page load on another one.
 */
export function openOn(surface, path, navigate, options) {
  const link = surfaceLink(surface, path)
  if (link.external) window.location.assign(link.href)
  else navigate(link.href, options)
}

/**
 * Run once before the app renders (main.jsx). In split mode a link from another surface may
 * carry `?lang=` / `?theme=`: they are stored in THIS origin's storage and removed from the
 * address bar. Unknown values are dropped. Does nothing in single-address mode.
 */
export function adoptHandoff() {
  if (!surfaces.split || !pageLocation) return
  try {
    const found = readHandoff(pageLocation.search)
    if (!found.had) return
    if (found.lang) localStorage.setItem("qrcard.lang", found.lang)
    if (found.theme) {
      localStorage.setItem("theme", found.theme)
      document.documentElement.setAttribute("data-theme", found.theme)
    }
    window.history.replaceState(window.history.state, "", `${pageLocation.pathname}${found.search}${pageLocation.hash}`)
  } catch { /* storage or history unavailable: the page still works */ }
}
