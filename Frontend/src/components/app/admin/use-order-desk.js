import { useCallback, useEffect, useState } from "react"
import { adminOrderDeskApi, adminVendorsApi } from "@/services/saasApi"
import { apiFilters, PAGE_SIZE } from "./orders-desk"

/**
 * What the admin Orders page shows: one page of orders for the filters in the address,
 * the counts over all orders, and the vendors an order may be sent to.
 *
 * The list and the counts are asked from the server again whenever the filters change or
 * `reload()` is called; nothing is worked out from the rows that happen to be loaded.
 */
export function useOrderDesk(filters) {
  const [round, setRound] = useState(0)
  const request = JSON.stringify({ ...apiFilters(filters), page: filters.page, limit: PAGE_SIZE })
  const key = `${round}:${request}`

  const [page, setPage] = useState({ key: "", orders: [], meta: null, error: "" })
  const [summary, setSummary] = useState(null)
  const [vendors, setVendors] = useState([])

  useEffect(() => {
    let live = true
    adminOrderDeskApi
      .list(JSON.parse(key.slice(key.indexOf(":") + 1)))
      .then((json) => { if (live) setPage({ key, orders: Array.isArray(json.data) ? json.data : [], meta: json.meta || null, error: "" }) })
      .catch((err) => { if (live) setPage((current) => ({ ...current, key, error: err.message })) })
    return () => { live = false }
  }, [key])

  useEffect(() => {
    let live = true
    adminOrderDeskApi.summary().then((data) => { if (live) setSummary(data) }).catch(() => {})
    adminVendorsApi.assignable().then((data) => { if (live) setVendors(Array.isArray(data) ? data : []) }).catch(() => {})
    return () => { live = false }
  }, [round])

  const reload = useCallback(() => setRound((current) => current + 1), [])

  /** Puts an order the server just returned in place of the loaded one, until the next load. */
  const applyOrder = useCallback((updated) => {
    if (!updated?.id) return
    setPage((current) => ({ ...current, orders: current.orders.map((order) => (order.id === updated.id ? { ...order, ...updated } : order)) }))
  }, [])

  return {
    orders: page.orders,
    meta: page.meta,
    error: page.error,
    // True until the first answer, and again while a different page or filter is on its way.
    loading: page.key !== key,
    loadedOnce: page.key !== "",
    summary,
    vendors,
    reload,
    applyOrder,
  }
}
