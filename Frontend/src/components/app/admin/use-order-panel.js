import { useEffect } from "react"
import { useLocation, useSearchParams } from "react-router-dom"
import { adminOrderDeskApi } from "@/services/saasApi"
import { paramsFromFilters } from "./orders-desk"
import { useAdminResource } from "./use-admin-resource"
import { usePanelOpener } from "./use-panel-opener"

/* An id the server does not know is an answer, not a failure: the panel says "Order Not Found". */
const loadOrder = (id) =>
  adminOrderDeskApi.get(id).catch((err) => {
    if (err.status === 404 || err.status === 400) return { not_found: true, id }
    throw err
  })

/**
 * The order detail panel of the admin Orders page. Which order is open lives in the page
 * address (?order=<id>, beside the filters), so the panel can be linked to and survives a
 * refresh. One request loads the order.
 *
 * An id that names no order (or is not shaped like one) is taken out of the address at
 * once; the panel stays open saying so until it is closed.
 */
export function useOrderPanel(filters) {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const detail = useAdminResource(loadOrder, filters.orderId)
  const opener = usePanelOpener()

  const typed = (searchParams.get("order") || "").trim().slice(0, 64)
  // Named in the address but unknown to the server, or not an id at all.
  const unknown = detail.data?.not_found ? detail.data.id : !filters.orderId && typed ? typed : ""
  const withoutOrder = JSON.stringify(paramsFromFilters({ ...filters, orderId: "" }))

  useEffect(() => {
    if (unknown) setSearchParams(JSON.parse(withoutOrder), { replace: true, state: { orderNotFound: unknown } })
  }, [unknown, withoutOrder, setSearchParams])

  return {
    orderId: filters.orderId,
    missing: unknown || (!filters.orderId && location.state?.orderNotFound) || "",
    order: detail.data && !detail.data.not_found ? detail.data : null,
    error: detail.error,
    loading: detail.loading,
    detail,
    /** Opens the panel of one order: a new entry in the history, so Back closes it. */
    open: (id) => { opener.remember(); setSearchParams(paramsFromFilters({ ...filters, orderId: id })) },
    /** For the panel's onCloseAutoFocus: the keyboard goes back to the row that opened it. */
    returnFocus: opener.returnFocus,
    close: () => setSearchParams(JSON.parse(withoutOrder), { replace: true }),
  }
}
