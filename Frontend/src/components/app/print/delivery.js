/* Where a print order goes and who carries it: wording and small rules shared by the checkout, the orders pages and the admin page. */

/* `labelKey` is the name in the `print` text namespace, for pages that follow the language switch. */
/* Used until the server's price rules (GET /orders/pricing → delivery_zones) have loaded, and for labels. Fees always come from the server. */
export const DELIVERY_ZONES = [
  { id: "INSIDE_RING_ROAD", label: "Inside Ring Road (Kathmandu)", labelKey: "zone.INSIDE_RING_ROAD" },
  { id: "KATHMANDU_VALLEY", label: "Kathmandu Valley (Outside Ring Road)", labelKey: "zone.KATHMANDU_VALLEY" },
  { id: "OUTSIDE_VALLEY", label: "Outside Valley", labelKey: "zone.OUTSIDE_VALLEY" },
]

export const DELIVERY_CITIES = ["Pokhara", "Chitwan / Bharatpur", "Biratnagar", "Butwal", "Dharan"]

/* The value of the "Other" choice in a select whose real value is typed in. */
export const OTHER = "__other__"

/* Couriers an admin can pick. Any other name is typed in. */
export const COURIERS = ["Pathao Parcel", "Upaya", "Nepal Can Move"]

/** The zone's name, or "" for an order placed before zones existed. */
export const zoneLabel = (zone) => DELIVERY_ZONES.find((item) => item.id === zone)?.label || ""

/** The text key of the zone's name, or "" for an order placed before zones existed. */
export const zoneLabelKey = (zone) => DELIVERY_ZONES.find((item) => item.id === zone)?.labelKey || ""

/** "Outside Valley · Pokhara", or "" when the order has no zone. */
export function zoneLine(order) {
  const zone = zoneLabel(order?.delivery_zone)
  if (!zone) return ""
  return order?.delivery_city ? `${zone} · ${order.delivery_city}` : zone
}

/** A PAN / VAT number is exactly nine digits. Blank is fine: it is optional. */
export const panProblem = (value) => (value && !/^\d{9}$/.test(value) ? "A PAN / VAT number has exactly 9 digits." : "")

/** The same check as a text key ("" when the number is fine). */
export const panProblemKey = (value) => (value && !/^\d{9}$/.test(value) ? "pan.invalid" : "")

export async function copyText(text) {
  await navigator.clipboard.writeText(String(text))
}
