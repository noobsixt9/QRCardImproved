import { useEffect, useState } from "react"
import { cardsApi } from "@/services/saasApi"
import { previewPayload } from "./card-utils"

const DEBOUNCE_MS = 500

/**
 * The card's page as a visitor would get it with the form's unsaved values: asked for a
 * moment after typing stops (POST /cards/preview, which stores nothing). While a field is
 * invalid the last good preview stays. Returns { data, loading, failed }.
 */
export function useCardPreview(values, enabled) {
  const payload = enabled ? previewPayload(values) : null
  const key = payload ? JSON.stringify(payload) : ""
  const [answer, setAnswer] = useState(null)

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const data = await cardsApi.preview(JSON.parse(key))
        if (!cancelled) setAnswer({ key, data })
      } catch {
        if (!cancelled) setAnswer((last) => ({ key, data: last?.data || null, failed: true }))
      }
    }, DEBOUNCE_MS)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [key])

  return {
    data: answer?.data || null,
    loading: Boolean(key) && answer?.key !== key,
    failed: Boolean(answer?.failed) && answer?.key === key,
  }
}
