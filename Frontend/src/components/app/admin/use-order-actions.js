import { useRef, useState } from "react"
import { toast } from "sonner"
import { downloadOrderPrintFile } from "@/components/app/designer/print-file"
import { downloadReceipt } from "@/components/app/print/order-files"
import { adminOrderDeskApi, adminOrdersApi } from "@/services/saasApi"
import { STATUS_ACTIONS } from "./order-next-step"
import { shortId } from "./print-status"

/* The dialog each action opens. An action not listed here changes the status or downloads a file. */
const DIALOG_OF = {
  check_proof: "proof",
  mark_paid: "paid",
  send_to_vendor: "vendor",
  upload_artwork: "team",
  view_team: "team",
  add_tracking: "tracking",
  refund: "refund",
  refund_details: "refund",
  view_design: "design",
  cancel: "cancel",
}

/* Longer than a dialog takes to close. */
const FOCUS_RETURN_MS = 350

const STATUS_WORDS = { CONFIRMED: "Confirmed", PROCESSING: "Processing", DELIVERED: "Delivered", COMPLETED: "Completed", CANCELLED: "Cancelled" }

/**
 * Everything an admin can do to an order, in one place, so a table row and the order's
 * detail panel run the very same action and open the very same dialog.
 *
 *   run(actionId, orderId)   an id from order-next-step.js, or view_design, view_team,
 *                            download_print_file, download_receipt
 *   orders                   the page of orders on screen
 *   detail                   the open panel's order: { data, reload, setData } (useAdminResource)
 *
 * After any change the server's answer is shown at once in the row and the panel, then the
 * list, the counts and the panel's order are all asked for again.
 */
export function useOrderActions({ orders, applyOrder, reload, detail }) {
  // An order the server just returned is kept here too, so a dialog showing it keeps its
  // content even when the order has left the filtered page (a proof marked paid, say).
  const [touched, setTouched] = useState({})
  const panelOrder = detail.data && !detail.data.not_found ? detail.data : null

  const orderById = (id) => {
    if (!id) return null
    const row = orders.find((order) => order.id === id) || touched[id] || null
    // The panel's order knows the most (previews, the member list), so it wins while it is the one shown.
    return panelOrder?.id === id ? { ...row, ...panelOrder } : row
  }

  const changed = (updated) => {
    if (updated?.id) {
      applyOrder(updated)
      setTouched((current) => ({ ...current, [updated.id]: { ...(orderById(updated.id) || {}), ...updated } }))
      if (panelOrder?.id === updated.id) {
        // The answers to an action leave the preview images out; the panel keeps its own.
        // `allowed_statuses` belongs to the old status, so it is dropped until the reload.
        detail.setData({ ...panelOrder, ...updated, design_config: panelOrder.design_config, allowed_statuses: undefined })
      }
    }
    reload()
    detail.reload()
  }

  // Which order each dialog shows. The one last shown is kept so a dialog keeps its content while it closes.
  const [open, setOpen] = useState({})
  const [last, setLast] = useState({})
  // The button each dialog was opened from. These dialogs have no trigger of their own, so
  // when one closes the keyboard would be left on nothing: it is sent back to that button.
  const openers = useRef({})
  const show = (kind, id) => {
    openers.current[kind] = document.activeElement
    setOpen((current) => ({ ...current, [kind]: id }))
    setLast((current) => ({ ...current, [kind]: id }))
  }
  const hide = (kind) => {
    setOpen((current) => ({ ...current, [kind]: null }))
    const opener = openers.current[kind]
    openers.current[kind] = null
    // Once the dialog has gone, and only if the focus really was lost: never taken from where it is.
    setTimeout(() => {
      if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus()
    }, FOCUS_RETURN_MS)
  }

  const [statusBusy, setStatusBusy] = useState(false)
  const setStatus = async (id, status) => {
    if (statusBusy) return
    setStatusBusy(true)
    try {
      const updated = await adminOrderDeskApi.setStatus(id, status)
      // The status answer carries no payment summary; the rest of the order is kept until the reload.
      changed({ id, status: updated?.status || status })
      toast.success(`Order ${shortId(id)} updated to ${STATUS_WORDS[status] || status}.`)
    } catch (err) {
      toast.error(err.message)
      // Someone else may have moved it: show the order as it now is.
      reload()
      detail.reload()
    } finally {
      setStatusBusy(false)
    }
  }

  const [markingPaid, setMarkingPaid] = useState(false)
  const markPaid = async (id) => {
    if (!id || markingPaid) return
    setMarkingPaid(true)
    try {
      changed(await adminOrdersApi.markPaid(id))
      toast.success(`Order ${shortId(id)} marked as paid. The customer has been notified.`)
      hide("proof")
    } catch (err) {
      toast.error(err.message)
    } finally {
      setMarkingPaid(false)
      hide("paid")
    }
  }

  // The PDF for the printer: the stored print-ready file, or the legacy layout for an order without one.
  const [downloading, setDownloading] = useState(null)
  const downloadPrintFile = async (id) => {
    if (downloading) return
    setDownloading(id)
    try {
      const kind = await downloadOrderPrintFile(id, { admin: true })
      toast.success(kind === "legacy" ? "Legacy layout downloaded. It has no bleed or crop marks." : "Print-ready file downloaded.")
    } catch (err) {
      toast.error(err.message)
    } finally {
      setDownloading(null)
    }
  }

  const [receiptFor, setReceiptFor] = useState(null)
  const getReceipt = async (id) => {
    if (receiptFor) return
    setReceiptFor(id)
    try {
      await downloadReceipt(id, { admin: true })
      toast.success("Payment receipt downloaded.")
    } catch (err) {
      toast.error(err.message)
    } finally {
      setReceiptFor(null)
    }
  }

  const run = (action, id) => {
    if (!id) return
    if (action === "download_print_file") return downloadPrintFile(id)
    if (action === "download_receipt") return getReceipt(id)
    if (DIALOG_OF[action]) return show(DIALOG_OF[action], id)
    if (STATUS_ACTIONS[action]) return setStatus(id, STATUS_ACTIONS[action])
  }

  return {
    run,
    changed,
    /** Whether `action` on order `id` is running now, for a button's disabled state. */
    isBusy: (action, id) => {
      if (action === "download_print_file") return downloading === id
      if (action === "download_receipt") return receiptFor === id
      if (action === "mark_paid") return markingPaid
      return Boolean(STATUS_ACTIONS[action]) && statusBusy
    },
    // For <OrderDialogs>.
    dialogs: {
      isOpen: (kind) => Boolean(open[kind]),
      order: (kind) => orderById(open[kind] || last[kind]),
      openId: (kind) => open[kind] || null,
      show,
      hide,
      setStatus,
      markPaid,
      markingPaid,
      downloadPrintFile,
      downloading: Boolean(downloading),
    },
  }
}
