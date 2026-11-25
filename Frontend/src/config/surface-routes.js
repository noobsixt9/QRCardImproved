/*
 * Which page lives on which surface, and at what path.
 *
 * One table for the admin panel: on its own address (split mode) the pages have clean paths
 * (/orders, /users); on a shared address they keep the older /admin-… paths so they do not
 * collide with the user area's /orders and /settings. Every link to an admin page is built
 * with adminPath(), never written out.
 *
 * surfaceDecision() is the rule for a page opened on the wrong address: stay, move to another
 * path on this address, or leave for another address (path, query and # kept). Pure, tested in
 * surface-routes.test.js; components/surface/surface-gate.jsx applies it on every navigation.
 */
import { surfaces, handoffParams } from "./surfaces.js"

/** logical page → [path on a shared address, path on the admin address] */
export const ADMIN_PAGES = {
  login: ["/admin", "/login"],
  dashboard: ["/admin-dashboard", "/dashboard"],
  analytics: ["/admin-analytics", "/analytics"],
  users: ["/admin-users", "/users"],
  teams: ["/admin-teams", "/teams"],
  plans: ["/admin-plans", "/plans"],
  orders: ["/admin-orders", "/orders"],
  payments: ["/admin-payments", "/payments"],
  vendors: ["/admin-vendors", "/vendors"],
  coupons: ["/admin-coupons", "/coupons"],
  // The site's blog is managed here. Its clean path is /posts: /blog is the public blog on the site.
  blog: ["/admin-blog", "/posts"],
  // Messages sent from the site's Contact page (/contact is that page, on the site).
  messages: ["/admin-messages", "/messages"],
  settings: ["/admin-settings", "/settings"],
  // Every change an admin made, and every export (read-only).
  "audit-log": ["/admin-audit-log", "/audit-log"],
}

// Older addresses that were folded into another page.
const ADMIN_ALIASES = { "/admin-profiles": "users", "/admin-design-requests": "orders" }

const LEGACY_TO_PAGE = Object.fromEntries([
  ...Object.entries(ADMIN_PAGES).map(([page, [legacy]]) => [legacy, page]),
  ...Object.entries(ADMIN_ALIASES),
])

/**
 * The path of an admin page on the address this page is open on, with `suffix` ("?order=…",
 * "#notes") appended: adminPath("orders", "?queue=to_send").
 */
export function adminPathOn(config, page, suffix = "") {
  const entry = ADMIN_PAGES[page]
  if (!entry) throw new Error(`Unknown admin page: ${page}`)
  return `${config.current === "admin" ? entry[1] : entry[0]}${suffix}`
}
export const adminPath = (page, suffix = "") => adminPathOn(surfaces, page, suffix)

/** The logical admin page an older /admin-… path names, or null. */
export function adminPageOfLegacyPath(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "") || "/"
  return LEGACY_TO_PAGE[path] || null
}

// Signed-in user area and the sign-in pages: the app surface.
const APP_PATHS = [
  "/login", "/register", "/verify-otp",
  // Email sign-up: the "Check Your Email" screen, and the page the emailed confirmation link opens.
  "/check-email", "/confirm-account", "/confirm-email",
  "/dashboard", "/digital-profile", "/qr-codes", "/ai-bio",
  "/card-design", "/orders", "/printing-order", "/settings", "/analytics", "/contacts", "/requests",
  "/links", "/appearance", "/cards", "/share-tools", "/team", "/event-mode", "/preview",
  // Plans & Billing (the user's own page; the admin's Plans page is /admin-plans, or /plans on the admin address).
  "/plans",
  // The plan chooser a new account sees once, right after signing up.
  "/welcome",
]
const APP_PREFIXES = ["/payment/", "/queue-display/", "/save-card/"]
// Pages anyone can open: the site surface.
const SITE_PATHS = ["/privacy", "/terms", "/verify-human", "/blog", "/contact", "/verify-id"]
const SITE_PREFIXES = ["/u/", "/s/", "/n/", "/v/", "/blog/", "/verify-id/"]
// Team invitations are read on the site and accepted (signed in) on the app: both serve them.
const SHARED_PREFIXES = ["/team-invite/"]

const trimmed = (pathname) => {
  const path = String(pathname || "/")
  return path.length > 1 ? path.replace(/\/+$/, "") || "/" : path
}
const under = (prefixes, path) => prefixes.some((prefix) => path.startsWith(prefix))

/**
 * What kind of page a path (in the shared-address naming) is:
 * "home" | "admin" | "app" | "site" | "shared" | "unknown".
 */
export function kindOfPath(pathname) {
  const path = trimmed(pathname)
  if (path === "/") return "home"
  if (adminPageOfLegacyPath(path)) return "admin"
  if (under(SHARED_PREFIXES, path)) return "shared"
  if (APP_PATHS.includes(path) || under(APP_PREFIXES, path)) return "app"
  if (SITE_PATHS.includes(path) || under(SITE_PREFIXES, path)) return "site"
  return "unknown"
}

/**
 * The surface a path belongs to when that is certain from the path alone: "app" for sign-in
 * and the user area, "admin" for an /admin-… path, "site" for the landing page and public
 * pages. null for a path this table does not know (it stays on the page's own address).
 */
export function surfaceOfPath(path) {
  const pathname = String(path || "").split(/[?#]/)[0]
  const kind = kindOfPath(pathname)
  if (kind === "app" || kind === "admin" || kind === "site") return kind
  return kind === "home" ? "site" : null
}

function addressOn(config, surface, path, search, hash, prefs) {
  const url = new URL(`${config.urls[surface]}${path}${search || ""}${hash || ""}`)
  for (const [name, value] of Object.entries(handoffParams(prefs))) {
    if (!url.searchParams.has(name)) url.searchParams.set(name, value)
  }
  return url.toString()
}

/**
 * What to do with the address a page was opened on.
 *   config     resolveSurfaces()'s answer
 *   location   { pathname, search, hash }
 *   prefs      { lang, theme } to carry to another address
 * Returns one of
 *   { action: "stay" }
 *   { action: "navigate", to }   another path on this address (router, replace)
 *   { action: "leave", url }     another address (window.location.replace)
 */
export function surfaceDecision(config, location, prefs = {}) {
  const stay = { action: "stay" }
  if (!config?.split) return stay
  const pathname = trimmed(location?.pathname)
  const search = location?.search || ""
  const hash = location?.hash || ""
  const leave = (surface, path = pathname) => ({ action: "leave", url: addressOn(config, surface, path, search, hash, prefs) })

  const adminPage = adminPageOfLegacyPath(pathname)
  if (adminPage) {
    const clean = ADMIN_PAGES[adminPage][1]
    if (config.current === "admin") return { action: "navigate", to: `${clean}${search}${hash}` }
    return leave("admin", clean)
  }

  const kind = kindOfPath(pathname)
  if (config.current === "site") return kind === "app" ? leave("app") : stay
  // On the app and admin addresses: the public pages belong to the site. Everything else is
  // this surface's own page or its error page ("/orders" is a different page on each).
  if (kind === "site") return leave("site")
  return stay
}

/** Where a signed-in account lands: the admin dashboard for an admin on a shared address or the admin address. */
export function homePathOn(config, role) {
  const isAdmin = String(role || "").toUpperCase() === "ADMIN"
  if (config.current === "admin") return ADMIN_PAGES.dashboard[1]
  if (config.current === "all" && isAdmin) return ADMIN_PAGES.dashboard[0]
  return "/dashboard"
}
export const homePath = (role) => homePathOn(surfaces, role)

/** The sign-in page a path's surface uses: the admin one for admin pages, /login otherwise. */
export function loginPathOn(config, pathname) {
  if (config.current === "admin") return ADMIN_PAGES.login[1]
  if (config.current === "all" && String(pathname || "").startsWith("/admin")) return ADMIN_PAGES.login[0]
  return "/login"
}
export const loginPath = (pathname) => loginPathOn(surfaces, pathname)

/**
 * The owner's preview of unpublished changes. On a shared address it is the public profile
 * with ?preview=1 (the page has the owner's session); in split mode the site cannot see that
 * session, so the preview is a page of the app.
 */
export function previewPathOn(config, username) {
  return config.split ? "/preview" : `/u/${encodeURIComponent(String(username || ""))}?preview=1`
}
export const previewPath = (username) => previewPathOn(surfaces, username)
