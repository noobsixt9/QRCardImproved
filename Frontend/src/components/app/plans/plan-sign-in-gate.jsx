import { useEffect } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { isPlanKey, planCheckoutPath } from "@/components/app/plans/purchase"

const RETURN_KEY = "afterLoginRedirect"

const hasToken = () => {
  try { return Boolean(localStorage.getItem("token")) } catch { return false }
}

/**
 * Wraps the Plans & Billing route. A visitor who is not signed in (they came from a pricing
 * button on the landing page) is sent to sign in, and the plan they chose is remembered the
 * way every other "come back here after signing in" is: Login, Register and the sign-up code
 * page read `afterLoginRedirect` and return to it. Only a real plan key is ever kept.
 */
export function PlanSignInGate({ children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const signedIn = hasToken()

  useEffect(() => {
    if (signedIn) return
    const key = String(new URLSearchParams(location.search).get("plan") || "").toUpperCase()
    try { localStorage.setItem(RETURN_KEY, isPlanKey(key) ? planCheckoutPath(key) : "/plans") } catch { /* they can open Plans & Billing again after signing in */ }
    navigate("/login", { replace: true })
  }, [signedIn, location.search, navigate])

  return signedIn ? children : null
}
