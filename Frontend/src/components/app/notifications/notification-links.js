/*
 * Where a notification's link leads. Pure, so it is tested without a browser.
 *
 * The server stores a path inside the app ("/contacts"). A notification for an admin names an
 * admin page instead, as `/_admin/<page><suffix>`, because the admin pages have different
 * paths on a shared address (/admin-orders) and on the admin panel's own (/orders):
 * `<page>` is a key of ADMIN_PAGES and `<suffix>` is the query string that page already
 * understands (`?queue=proofs`, `?message=<id>`). Anything else opens nothing.
 */
import { ADMIN_PAGES, adminPathOn } from "../../../config/surface-routes.js"
import { surfaces } from "../../../config/surfaces.js"

/** A link is followed only when it is a path inside the app: one leading slash, nothing else. */
export function appPath(link) {
  return typeof link === "string" && /^\/(?![/\\])/.test(link) && !/[\\\s]/.test(link) ? link : null
}

const ADMIN_LINK = /^\/_admin\/([a-z][a-z-]*)([?#][^\s\\]*)?$/
// The sign-in page is not somewhere a notification leads.
const NOT_LINKED = ["login"]

/** `{ page, suffix }` of an admin link, or null when it is not one or names a page that does not exist. */
export function adminLinkParts(link) {
  const found = ADMIN_LINK.exec(appPath(link) || "")
  if (!found) return null
  const page = found[1]
  if (!Object.hasOwn(ADMIN_PAGES, page) || NOT_LINKED.includes(page)) return null
  return { page, suffix: found[2] || "" }
}

/** The path of an admin link on this address (`config` is resolveSurfaces()'s answer), or null. */
export function adminNotificationPathOn(config, link) {
  const parts = adminLinkParts(link)
  return parts ? adminPathOn(config, parts.page, parts.suffix) : null
}

/**
 * Where a click on a notification goes, or null for nowhere.
 *   admin bell   only an admin link, turned into this address's path
 *   app's bell   only an ordinary path inside the app, never an admin link
 */
export function notificationPathOn(config, link, { admin = false } = {}) {
  if (admin) return adminNotificationPathOn(config, link)
  const path = appPath(link)
  return path && !path.startsWith("/_admin/") && path !== "/_admin" ? path : null
}
export const notificationPath = (link, options) => notificationPathOn(surfaces, link, options)
