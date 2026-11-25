/* How an order's card design is described and drawn on the admin Orders page. */

export const ORDER_FILTERS = [
  { value: "all", label: "All Orders" },
  { value: "pending", label: "Pending" },
  { value: "confirmed", label: "Confirmed" },
  { value: "processing", label: "Processing" },
  { value: "delivered", label: "Delivered" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
]

/** The status filter named in the page address, e.g. `?status=pending`, or "all". */
export const filterFromParam = (value) => {
  const wanted = String(value || "").toLowerCase()
  return ORDER_FILTERS.some((filter) => filter.value === wanted) ? wanted : "all"
}

/* How the corners are cut, as saved with the order. Older orders did not record it. */
const CORNER_LABELS = { square: "Square Corners", sharp: "Square Corners", soft: "Rounded Corners", rounded: "Rounded Corners", round: "Extra Round Corners" }
export const cornerLabel = (config) => CORNER_LABELS[config?.corner] || CORNER_LABELS[config?.corner_style] || "Corners Not Set"

const cornerOf = (config) => config?.corner || config?.corner_style || "soft"
const isSquare = (config) => ["square", "sharp"].includes(cornerOf(config))

/** Corner radius for a preview image of the 7:4 card, matching the order page the customer saw. */
export const previewImageRadius = (config) => (isSquare(config) ? 0 : cornerOf(config) === "round" ? "6.9% / 12%" : "3.4% / 6%")

export const accentOf = (config) => {
  const colour = config?.primary_color || config?.theme_color
  return /^#[0-9a-f]{6}$/i.test(colour || "") ? colour : "#2e8b65"
}

/**
 * CardPreview props for an order made from a template. The order keeps the template's
 * settings but not the profile text, so the customer's account name stands in for it.
 */
export function templatePreviewProps(order) {
  const config = order?.design_config || {}
  const name = order?.user?.username || ""
  return {
    accent: accentOf(config),
    fontFamily: config.font_style === "classic" ? "Georgia, serif" : config.font_style === "mono" ? "'Courier New', monospace" : "inherit",
    cornerRadius: isSquare(config) ? "4px" : "16px",
    layout: config.layout || "standard",
    showLogo: config.show_logo !== false,
    initials: (name || "US").split(/[\s_]+/).map((word) => word[0]).join("").slice(0, 2).toUpperCase(),
    name,
    role: "",
    email: order?.user?.email,
    username: name,
  }
}
