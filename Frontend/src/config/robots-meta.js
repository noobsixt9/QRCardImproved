/*
 * Which pages ask search engines not to index them (a <meta name="robots" content="noindex">
 * set by components/surface/use-robots-meta.js). robots.txt already keeps well-behaved
 * crawlers out of these pages; the tag covers a page that is reached anyway, and the app and
 * admin addresses on a static host that serves one robots.txt for every address.
 *
 * Pure, tested in robots-meta.test.js.
 */
import { kindOfPath } from "./surface-routes.js"

// Site pages opened with a one-time link or code, and the owner's preview.
const PRIVATE_SITE_PATHS = ["/verify-human", "/preview"]

/**
 * "noindex" for a page that must not be indexed, or "" for a public one.
 *   config     resolveSurfaces()'s answer ({ current: "site" | "app" | "admin" | "all" })
 *   location   { pathname, search }
 */
export function robotsForPage(config, location) {
  // The app's and the admin panel's own addresses: nothing on them is a public page.
  if (config?.current === "app" || config?.current === "admin") return "noindex"
  const pathname = String(location?.pathname || "/")
  const kind = kindOfPath(pathname)
  // The signed-in area, sign-in pages, admin pages and team invitations (a one-time link).
  if (kind === "app" || kind === "admin" || kind === "shared") return "noindex"
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname
  if (PRIVATE_SITE_PATHS.includes(path)) return "noindex"
  // The owner's preview of unpublished changes on a shared address: /u/<name>?preview=1.
  if (/[?&]preview=/.test(String(location?.search || ""))) return "noindex"
  // An address this app has no page for (its "not found" page).
  if (kind === "unknown") return "noindex"
  return ""
}
