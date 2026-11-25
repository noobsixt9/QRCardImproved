/*
 * Where each admin detail panel opens. The panel is named in the page address, so a link
 * can be shared and the panel survives a refresh:
 *   /admin-orders?order=<id>   /admin-vendors?vendor=<id>   /admin-users?user=<id>
 * On the admin panel's own address (split mode) the same pages are /orders, /vendors and
 * /users: adminPath() gives the right one, the query string is the same on both.
 */
import { adminPath } from "../../../config/surface-routes.js"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The id named by an address parameter, or "" when it is not shaped like one. */
export const idFromParam = (value) => {
  const id = String(value || "").trim()
  return UUID.test(id) ? id.toLowerCase() : ""
}

/**
 * The Orders page with one order's panel open. The list behind it is searched for the same
 * order, so the row is there when the panel closes (and an older `?q=<id>` link still works).
 */
export const orderDetailPath = (id) => adminPath("orders", `?q=${encodeURIComponent(id)}&order=${encodeURIComponent(id)}`)

/** The Vendors page with one vendor's panel open. */
export const vendorDetailPath = (id) => adminPath("vendors", `?vendor=${encodeURIComponent(id)}`)

/** The Users page with one user's panel open. */
export const userDetailPath = (id) => adminPath("users", `?user=${encodeURIComponent(id)}`)

/** The Orders page searched for some text (an email, a name): no panel. */
export const ordersSearchPath = (query) => adminPath("orders", `?q=${encodeURIComponent(query)}`)
