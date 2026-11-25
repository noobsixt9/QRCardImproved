import { useCallback, useEffect, useState } from "react"
import { accessApi, hasAuthToken } from "@/services/saasApi"

/**
 * The owner's inbox of people asking to see a phone number, or get a CV, kept "on request".
 * Each item carries `kind`: "PHONE" or "CV".
 * Only fetched when signed in. `status` is "loading" | "ready" | "error".
 */
export function useAccessRequests() {
  const [state, setState] = useState(() => ({ status: hasAuthToken() ? "loading" : "ready", items: [] }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!hasAuthToken()) return
    let alive = true
    accessApi.list()
      .then((data) => { if (alive) setState({ status: "ready", items: Array.isArray(data) ? data : [] }) })
      .catch(() => { if (alive) setState((s) => ({ ...s, status: "error" })) })
    return () => { alive = false }
  }, [attempt])

  const retry = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }))
    setAttempt((n) => n + 1)
  }, [])

  const decide = useCallback(async (id, status) => {
    const updated = await accessApi.decide(id, status)
    setState((s) => ({
      ...s,
      items: s.items.map((item) =>
        item.id === id ? { ...item, status, decided_at: new Date().toISOString(), ...(updated?.id ? updated : {}) } : item),
    }))
  }, [])

  const remove = useCallback(async (id) => {
    await accessApi.remove(id)
    setState((s) => ({ ...s, items: s.items.filter((item) => item.id !== id) }))
  }, [])

  const pending = state.items.filter((item) => item.status === "PENDING").length

  return { status: state.status, items: state.items, pending, retry, decide, remove }
}
