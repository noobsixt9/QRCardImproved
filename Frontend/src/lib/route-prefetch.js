import { adminPath } from "@/config/surface-routes"

/**
 * Shared dynamic import loaders for app and admin routes.
 * Calling a loader more than once returns the browser's cached module promise,
 * so hovering a sidebar link or tab warms the chunk before the click happens.
 */
export const ROUTE_LOADERS = {
  "/dashboard": () => import("../Pages/User/Dashboard"),
  "/digital-profile": () => import("../Pages/User/DigitalProfile"),
  "/links": () => import("../Pages/User/Links"),
  "/appearance": () => import("../Pages/User/Appearance"),
  "/event-mode": () => import("../Pages/User/EventMode"),
  "/qr-codes": () => import("../Pages/User/QRCodes"),
  "/card-design": () => import("../Pages/User/CardDesign"),
  "/orders": () => import("../Pages/User/Orders"),
  "/printing-order": () => import("../Pages/User/PrintingOrders"),
  "/plans": () => import("../Pages/User/Plans"),
  "/welcome": () => import("../Pages/User/Welcome"),
  "/settings": () => import("../Pages/User/Settings"),
  "/analytics": () => import("../Pages/User/Analytics"),
  "/contacts": () => import("../Pages/User/Contacts"),
  "/requests": () => import("../Pages/User/Requests"),
  "/cards": () => import("../Pages/User/Cards"),
  "/team": () => import("../Pages/User/Teams"),
}

export const ADMIN_LOADERS = {
  dashboard: () => import("../Pages/Admin/AdminDashboard"),
  analytics: () => import("../Pages/Admin/Analytics"),
  users: () => import("../Pages/Admin/Users"),
  teams: () => import("../Pages/Admin/Teams"),
  plans: () => import("../Pages/Admin/Plans"),
  orders: () => import("../Pages/Admin/Orders"),
  payments: () => import("../Pages/Admin/Payments"),
  vendors: () => import("../Pages/Admin/Vendors"),
  coupons: () => import("../Pages/Admin/Coupons"),
  blog: () => import("../Pages/Admin/Blog"),
  messages: () => import("../Pages/Admin/Messages"),
  settings: () => import("../Pages/Admin/Settings"),
  "audit-log": () => import("../Pages/Admin/AuditLog"),
}

const prefetched = new Set()

function resolveLoader(path) {
  if (!path) return null
  const clean = String(path).split(/[?#]/)[0]
  if (ROUTE_LOADERS[clean]) return ROUTE_LOADERS[clean]
  for (const [key, loader] of Object.entries(ADMIN_LOADERS)) {
    if (adminPath(key) === clean || `/admin-${key}` === clean) return loader
  }
  return null
}

/**
 * Warms the JS chunk for `path` once. Safe to call from mouseEnter/focus handlers;
 * network failures are ignored so normal navigation can retry.
 */
export function prefetchRoute(path) {
  const loader = resolveLoader(path)
  if (!loader || prefetched.has(loader)) return
  prefetched.add(loader)
  try {
    loader().catch(() => {
      prefetched.delete(loader)
    })
  } catch {
    prefetched.delete(loader)
  }
}

/**
 * Prefetches a list of route paths during browser idle time so switching modules
 * in the sidebar never triggers a full-screen Suspense spinner.
 */
export function prefetchRoutesOnIdle(paths) {
  if (typeof window === "undefined" || !Array.isArray(paths) || paths.length === 0) return () => {}
  let cancelled = false
  const schedule = window.requestIdleCallback || ((cb) => window.setTimeout(cb, 180))
  const cancel = window.cancelIdleCallback || window.clearTimeout

  const id = schedule(() => {
    if (cancelled) return
    for (const path of paths) {
      prefetchRoute(path)
    }
  })

  return () => {
    cancelled = true
    cancel(id)
  }
}
