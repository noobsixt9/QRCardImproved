import { Link } from "react-router-dom"
import { surfaceLink } from "@/config/surfaces"
import { surfaceOfPath } from "@/config/surface-routes"

/**
 * A link to a page on a named surface ("site" | "app" | "admin").
 * On the same address it is a router link; across addresses (split mode) it is a real
 * <a href> to the full address, because a router link cannot leave the origin. The visitor's
 * language and theme ride along on a cross-address link.
 *
 * Without `surface` the path decides ("/register" is the app's, "/u/…" the site's); a path
 * that belongs to no surface in particular stays on this address.
 */
export function SurfaceLink({ surface, to = "/", ...props }) {
  const target = surface || surfaceOfPath(to)
  if (!target) return <Link to={to} {...props} />
  const link = surfaceLink(target, to)
  if (link.external) return <a href={link.href} {...props} />
  return <Link to={link.href} {...props} />
}
