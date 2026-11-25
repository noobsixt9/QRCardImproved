/* Print order statuses as the signed-in user sees them. `labelKey` names the same text in the `print` namespace, for pages that follow the language switch. */
export const ORDER_STATUS = {
  PENDING: { label: "Pending", labelKey: "status.PENDING", variant: "outline", step: 1 },
  CONFIRMED: { label: "Confirmed", labelKey: "status.CONFIRMED", variant: "secondary", step: 2 },
  PROCESSING: { label: "Processing", labelKey: "status.PROCESSING", variant: "secondary", step: 3 },
  DELIVERED: { label: "Delivered", labelKey: "status.DELIVERED", variant: "secondary", step: 4 },
  COMPLETED: { label: "Completed", labelKey: "status.COMPLETED", variant: "default", step: 5 },
  CANCELLED: { label: "Cancelled", labelKey: "status.CANCELLED", variant: "destructive", step: 0 },
}

/* The five steps an order moves through, in order. */
export const ORDER_STEPS = [
  { status: "PENDING", label: "Pending", labelKey: "status.PENDING" },
  { status: "CONFIRMED", label: "Confirmed", labelKey: "status.CONFIRMED" },
  { status: "PROCESSING", label: "Processing", labelKey: "status.PROCESSING" },
  { status: "DELIVERED", label: "Delivered", labelKey: "status.DELIVERED" },
  { status: "COMPLETED", label: "Completed", labelKey: "status.COMPLETED" },
]

/* Groups for the status filter above the orders table. */
export const ORDER_FILTERS = [
  { value: "all", label: "All", labelKey: "filter.all", match: () => true },
  { value: "open", label: "Open", labelKey: "filter.open", match: (s) => s === "PENDING" || s === "CONFIRMED" || s === "PROCESSING" },
  { value: "done", label: "Delivered", labelKey: "filter.done", match: (s) => s === "DELIVERED" || s === "COMPLETED" },
  { value: "cancelled", label: "Cancelled", labelKey: "filter.cancelled", match: (s) => s === "CANCELLED" },
]

export const shortId = (id) => `#${String(id).slice(0, 8).toUpperCase()}`

export function statusLabel(status) {
  if (ORDER_STATUS[status]) return ORDER_STATUS[status].label
  return status ? status.charAt(0) + status.slice(1).toLowerCase() : "—"
}

/** The text key of a known status, or "" for one this page does not know. */
export const statusLabelKey = (status) => ORDER_STATUS[status]?.labelKey || ""

export const statusStep = (status) => ORDER_STATUS[status]?.step ?? 0

export function formatDate(value) {
  if (!value) return "—"
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })
}

export function formatDateTime(value) {
  if (!value) return "—"
  return new Date(value).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
}

/**
 * The order form packs delivery details into the notes string, as
 *   "Product: … . Name: … . Address: … . Phone: … . Notes: …"   (current)
 *   "Name: … . Paper: … . Address: … . Phone: … . Notes: …"     (older orders)
 * Returns the parts, or null when the notes follow neither shape.
 */
export function parseOrderNotes(notes) {
  const text = notes || ""
  const current = /^Product: ([\s\S]*?)\. Name: ([\s\S]*?)\. Address: ([\s\S]*?)\. Phone: ([\s\S]*?)\. Notes: ([\s\S]*)$/.exec(text)
  if (current) {
    const [, product, name, address, phone, extra] = current
    return { name, product, paper: "", address, phone, extra: extra === "None" ? "" : extra }
  }
  const match = /^Name: ([\s\S]*?)\. Paper: ([\s\S]*?)\. Address: ([\s\S]*?)\. Phone: ([\s\S]*?)\. Notes: ([\s\S]*)$/.exec(text)
  if (!match) return null
  const [, name, paper, address, phone, extra] = match
  return { name, product: "", paper, address, phone, extra: extra === "None" ? "" : extra }
}
