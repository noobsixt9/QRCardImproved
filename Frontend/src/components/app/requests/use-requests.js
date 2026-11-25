import { useCallback, useEffect, useState } from "react"
import { hasAuthToken, requestsApi } from "@/services/saasApi"
import { refreshRequestCounts } from "./request-counts"

const list = (value) => (Array.isArray(value) ? value : [])

/**
 * The owner's appointment requests. `status` is "loading" | "ready" | "error".
 * `decide(id, body)` confirms, declines or suggests another time; `remove(id)` deletes one
 * that is over. Both reject with the request error and update the list when they succeed.
 */
export function useAppointments() {
  const [state, setState] = useState(() => ({
    status: hasAuthToken() ? "loading" : "ready", items: [], businessName: "", isBusiness: false, enabled: false,
  }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!hasAuthToken()) return undefined
    let alive = true
    requestsApi.appointments()
      .then((data) => {
        if (!alive) return
        setState({
          status: "ready",
          items: list(data?.items),
          businessName: typeof data?.business_name === "string" ? data.business_name : "",
          isBusiness: data?.is_business === true,
          enabled: data?.enabled === true,
        })
      })
      .catch(() => { if (alive) setState((s) => ({ ...s, status: "error" })) })
    return () => { alive = false }
  }, [attempt])

  const retry = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }))
    setAttempt((n) => n + 1)
  }, [])

  const decide = useCallback(async (id, body) => {
    const updated = await requestsApi.decideAppointment(id, body)
    if (updated?.id) setState((s) => ({ ...s, items: s.items.map((item) => (item.id === id ? updated : item)) }))
    refreshRequestCounts()
    return updated
  }, [])

  const remove = useCallback(async (id) => {
    await requestsApi.removeAppointment(id)
    setState((s) => ({ ...s, items: s.items.filter((item) => item.id !== id) }))
    refreshRequestCounts()
  }, [])

  const pending = state.items.filter((item) => item.group === "pending").length

  return { ...state, pending, retry, decide, remove }
}

const PAGE_SIZE = 10

/**
 * The owner's private feedback, one page at a time, with the unread count and the 90-day
 * summary (null until there are enough ratings). `status` is "loading" | "ready" | "error".
 */
export function useFeedback() {
  const [state, setState] = useState(() => ({
    status: hasAuthToken() ? "loading" : "ready", items: [], unread: 0, summary: null, summaryMin: 3, summaryDays: 90,
    isBusiness: false, enabled: false, page: 1, totalPages: 1, total: 0,
    // Testimonials: how many are shown on the profile, the most allowed, and whether the section is switched on.
    publishedCount: 0, publishedMax: 12, testimonialsEnabled: false,
  }))
  const [query, setQuery] = useState({ page: 1, attempt: 0 })

  useEffect(() => {
    if (!hasAuthToken()) return undefined
    let alive = true
    requestsApi.feedback(query.page, PAGE_SIZE)
      .then((data) => {
        if (!alive) return
        setState({
          status: "ready",
          items: list(data?.items),
          unread: Number(data?.unread_count) || 0,
          summary: data?.summary && typeof data.summary === "object" ? data.summary : null,
          summaryMin: Number(data?.summary_min) || 3,
          summaryDays: Number(data?.summary_days) || 90,
          isBusiness: data?.is_business === true,
          enabled: data?.enabled === true,
          page: Number(data?.meta?.page) || 1,
          totalPages: Number(data?.meta?.totalPages) || 1,
          total: Number(data?.meta?.total) || 0,
          publishedCount: Number(data?.published_count) || 0,
          publishedMax: Number(data?.published_max) || 12,
          testimonialsEnabled: data?.testimonials_enabled === true,
        })
      })
      .catch(() => { if (alive) setState((s) => ({ ...s, status: "error" })) })
    return () => { alive = false }
  }, [query])

  const reload = useCallback((page) => {
    setQuery((q) => ({ page: page ?? q.page, attempt: q.attempt + 1 }))
  }, [])

  const retry = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }))
    reload()
  }, [reload])

  const markRead = useCallback(async (id) => {
    await requestsApi.markFeedbackRead(id)
    setState((s) => {
      const wasUnread = s.items.some((item) => item.id === id && !item.is_read)
      return {
        ...s,
        items: s.items.map((item) => (item.id === id ? { ...item, is_read: true } : item)),
        unread: Math.max(0, s.unread - (wasUnread ? 1 : 0)),
      }
    })
    refreshRequestCounts()
  }, [])

  const markAllRead = useCallback(async () => {
    await requestsApi.markAllFeedbackRead()
    setState((s) => ({ ...s, items: s.items.map((item) => ({ ...item, is_read: true })), unread: 0 }))
    refreshRequestCounts()
  }, [])

  const remove = useCallback(async (id) => {
    await requestsApi.removeFeedback(id)
    // The page, the counts and the summary all change, so they are read again from the server.
    setQuery((q) => ({ page: state.items.length === 1 && q.page > 1 ? q.page - 1 : q.page, attempt: q.attempt + 1 }))
    refreshRequestCounts()
  }, [state.items.length])

  /** Shows one piece of feedback on the public profile, or hides it. Rejects with the server's refusal. */
  const setPublished = useCallback(async (id, published) => {
    const updated = await requestsApi.publishFeedback(id, published)
    setState((s) => {
      const before = s.items.find((item) => item.id === id)
      const change = before && updated?.id ? Number(updated.is_published === true) - Number(before.is_published === true) : 0
      return {
        ...s,
        items: s.items.map((item) => (item.id === id && updated?.id ? { ...item, ...updated } : item)),
        publishedCount: Math.max(0, s.publishedCount + change),
      }
    })
    return updated
  }, [])

  return { ...state, retry, goToPage: reload, markRead, markAllRead, remove, setPublished }
}
