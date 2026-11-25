import { useEffect, useState } from "react"
import { planPurchasesApi } from "@/services/saasApi"

/**
 * The server's price for a checkout (POST /plans/quote). `request` is what quoteRequest() made,
 * or null when there is nothing to price yet. Every amount the checkout shows comes from here:
 * nothing is worked out in the browser.
 *
 *   quote     the price for exactly this request, or null while it is being worked out
 *   last      the newest price that arrived, shown dimmed while a new one is on its way
 *   loading   a price for this request has been asked for and has not arrived
 *   error     why this request could not be priced, or null
 *   refresh   ask again (after a failure, or when the server says the price changed)
 */
export function usePurchasePrice(request) {
  const key = request ? JSON.stringify(request) : ""
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState({ id: "", data: null, error: null })
  const [last, setLast] = useState(null)
  const id = key ? `${key}#${attempt}` : ""

  useEffect(() => {
    if (!key) return undefined
    let live = true
    planPurchasesApi.price(JSON.parse(key))
      .then((data) => { if (live) { setResult({ id, data, error: null }); setLast(data) } })
      .catch((error) => { if (live) setResult({ id, data: null, error }) })
    return () => { live = false }
  }, [key, id])

  const current = Boolean(id) && result.id === id
  return {
    quote: current ? result.data : null,
    last,
    loading: Boolean(id) && !current,
    error: current ? result.error : null,
    refresh: () => setAttempt((count) => count + 1),
  }
}
