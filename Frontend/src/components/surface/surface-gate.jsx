import { useEffect } from "react"
import { Navigate, useLocation } from "react-router-dom"
import { surfaces, storedPrefs } from "@/config/surfaces"
import { surfaceDecision } from "@/config/surface-routes"
import { useRobotsMeta } from "@/components/surface/use-robots-meta"

/**
 * Applies the rule for a page opened on the wrong address (config/surface-routes.js) on every
 * navigation: an admin path on the site or the app goes to the admin address, sign-in and the
 * user area go to the app, public pages go to the site. Path, query and # are kept. In
 * single-address mode it does nothing.
 */
export function SurfaceGate({ fallback = null, children }) {
  const location = useLocation()
  // noindex on every page that is not a public one (config/robots-meta.js).
  useRobotsMeta()
  const decision = surfaceDecision(surfaces, location)
  const leaving = decision.action === "leave"

  useEffect(() => {
    if (!leaving) return
    // Worked out again here so the language and theme in storage are read outside render.
    const final = surfaceDecision(surfaces, { pathname: location.pathname, search: location.search, hash: location.hash }, storedPrefs())
    if (final.action === "leave") window.location.replace(final.url)
  }, [leaving, location.pathname, location.search, location.hash])

  if (leaving) return fallback
  if (decision.action === "navigate") return <Navigate to={decision.to} replace />
  return children
}

/** "/" on the app and admin addresses: the dashboard when signed in, otherwise the sign-in page. */
export function SurfaceHome({ signedInPath, signInPath }) {
  let token = null
  try { token = localStorage.getItem("token") } catch { /* storage blocked: signed out */ }
  return <Navigate to={token ? signedInPath : signInPath} replace />
}
