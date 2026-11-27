import { useEffect, useState } from "react"
import en from "@/i18n/landing.en"
import ne from "@/i18n/landing.ne"
import { plansApi } from "@/services/saasApi"
import { fallbackPlans, resolvePlans } from "./pricing-plans"

const FALLBACK = fallbackPlans(en, ne)
// Do not leave visitors waiting indefinitely for current prices.
const TIMEOUT_MS = 6000

// Kept for the visit, so coming back to the landing page does not show the skeleton again.
let cached = null

/**
 * The pricing section's plans: { plans, config, loading, source }. `source` is "live" when they came
 * from the Plans module and "fallback" when the request failed, timed out or returned nothing.
 * The landing page only displays prices from the live source.
 */
export function usePricingPlans() {
  const [state, setState] = useState(() => cached || { plans: [], config: null, loading: true, source: "" })
  const [attempt, setAttempt] = useState(0)

  const retry = () => {
    setState({ plans: [], config: null, loading: true, source: "" })
    setAttempt((previous) => previous + 1)
  }

  useEffect(() => {
    if (cached) return undefined
    let live = true
    let settled = false
    const done = (answer, config = null) => {
      if (settled || !live) return
      settled = true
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
  }, [attempt])

  return { ...state, retry }
}
