/* Order statuses for the admin print pages. Mirrors STATUS in ../dashboard-view.jsx. */
export const ORDER_STATUS = {
  PENDING: { label: "Pending", variant: "outline", step: 1 },
  CONFIRMED: { label: "Confirmed", variant: "secondary", step: 2 },
  PROCESSING: { label: "Processing", variant: "secondary", step: 3 },
  DELIVERED: { label: "Delivered", variant: "default", step: 4 },
  COMPLETED: { label: "Completed", variant: "default", step: 5 },
  CANCELLED: { label: "Cancelled", variant: "destructive", step: 0 },
}

export const shortId = (id) => `#${String(id).slice(0, 8).toUpperCase()}`
