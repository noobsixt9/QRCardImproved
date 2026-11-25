import { useEffect, useState } from "react"
import en from "@/i18n/landing.en"
import ne from "@/i18n/landing.ne"
import { plansApi } from "@/services/saasApi"
import { fallbackPlans, resolvePlans } from "./pricing-plans"

const FALLBACK = fallbackPlans(en, ne)
// A marketing page does not wait long for its prices: after this, the built-in plans are shown.
const TIMEOUT_MS = 6000

// Kept for the visit, so coming back to the landing page does not show the skeleton again.
let cached = null

/**
 * The pricing section's plans: { plans, config, loading, source }. `source` is "live" when they came
 * from the Plans module and "fallback" when the request failed, timed out or returned nothing
 * (the built-in plans of pricing-plans.js are shown then).
 */
export function usePricingPlans() {
  const [state, setState] = useState(() => cached || { plans: [], config: null, loading: true, source: "" })

  useEffect(() => {
    if (cached) return undefined
    let live = true
    const done = (answer, config = null) => {
      // `config`: the rows of the comparison table. Only kept with live plans (the fallback carries no limits).
      const resolved = resolvePlans(answer, FALLBACK)
      const result = { ...resolved, config: resolved.source === "live" ? config : null, loading: false }
      // Only a real answer is remembered: after a failure the next visit to the page tries again.
      if (result.source === "live") cached = result
      if (live) setState(result)
    }
    const timer = setTimeout(() => done(null), TIMEOUT_MS)
    plansApi
      .public()
      .then((data) => done(data?.plans, data?.config || null))
      .catch(() => done(null))
      .finally(() => clearTimeout(timer))
    return () => { live = false; clearTimeout(timer) }
  }, [])

  return state
}
