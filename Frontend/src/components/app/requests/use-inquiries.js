import { useCallback, useEffect, useState } from "react"
import { STATUSES } from "@/components/app/public/inquiry-utils"
import { formsApi, hasAuthToken } from "@/services/saasApi"
import { refreshRequestCounts } from "./request-counts"

const PAGE_SIZE = 10
const list = (value) => (Array.isArray(value) ? value : [])
const count = (value) => Math.max(0, Number(value) || 0)

/**
 * The owner's inquiries, one page at a time, with the unread count and how many there are
 * in each status. `status` is "loading" | "ready" | "error". `filter` is "" (all) or a
 * status; `search` narrows by the visitor's name or contact.
 * `update`, `remove` and `markAllRead` reject with the request error and correct the list
 * when they succeed.
 */
export function useInquiries() {
  const [state, setState] = useState(() => ({
    status: hasAuthToken() ? "loading" : "ready", items: [], unread: 0, counts: { NEW: 0, CONTACTED: 0, CLOSED: 0 }, allCount: 0,
    isBusiness: false, enabled: false, page: 1, totalPages: 1, total: 0,
  }))
  const [query, setQuery] = useState({ page: 1, filter: "", search: "", attempt: 0 })

  useEffect(() => {
    if (!hasAuthToken()) return undefined
    let alive = true
    formsApi.inquiries({ page: query.page, limit: PAGE_SIZE, status: query.filter, q: query.search })
      .then((data) => {
        if (!alive) return
        setState({
          status: "ready",
          items: list(data?.items),
          unread: count(data?.unread_count),
          counts: Object.fromEntries(STATUSES.map((key) => [key, count(data?.counts?.[key])])),
          allCount: count(data?.all_count),
          isBusiness: data?.is_business === true,
          enabled: data?.enabled === true,
          page: Number(data?.meta?.page) || 1,
          totalPages: Number(data?.meta?.totalPages) || 1,
          total: count(data?.meta?.total),
        })
      })
      .catch(() => { if (alive) setState((s) => ({ ...s, status: "error" })) })
    return () => { alive = false }
  }, [query])

  const reload = useCallback((page) => setQuery((q) => ({ ...q, page: page ?? q.page, attempt: q.attempt + 1 })), [])
  const retry = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }))
    reload()
  }, [reload])
  const setFilter = useCallback((filter) => setQuery((q) => ({ ...q, filter: STATUSES.includes(filter) ? filter : "", page: 1 })), [])
  const setSearch = useCallback((search) => setQuery((q) => ({ ...q, search: String(search || "").trim().slice(0, 80), page: 1 })), [])

  const update = useCallback(async (id, body) => {
    const updated = await formsApi.updateInquiry(id, body)
    if (updated?.id) {
      setState((s) => {
        const before = s.items.find((item) => item.id === id)
        if (!before) return s
        const counts = { ...s.counts }
        if (before.status !== updated.status) {
          if (before.status in counts) counts[before.status] = Math.max(0, counts[before.status] - 1)
          if (updated.status in counts) counts[updated.status] += 1
        }
        return {
          ...s,
          items: s.items.map((item) => (item.id === id ? updated : item)),
          counts,
          unread: Math.max(0, s.unread + Number(before.is_read === true) - Number(updated.is_read === true)),
        }
      })
    }
    if (body.is_read !== undefined) refreshRequestCounts()
    return updated
  }, [])

  const markAllRead = useCallback(async () => {
    await formsApi.markAllInquiriesRead()
    setState((s) => ({ ...s, items: s.items.map((item) => ({ ...item, is_read: true })), unread: 0 }))
    refreshRequestCounts()
  }, [])

  const remove = useCallback(async (id) => {
    await formsApi.removeInquiry(id)
    // The page and every count change, so they are read again from the server.
    setQuery((q) => ({ ...q, page: state.items.length === 1 && q.page > 1 ? q.page - 1 : q.page, attempt: q.attempt + 1 }))
    refreshRequestCounts()
  }, [state.items.length])

  return { ...state, filter: query.filter, search: query.search, retry, goToPage: reload, setFilter, setSearch, update, markAllRead, remove }
}
