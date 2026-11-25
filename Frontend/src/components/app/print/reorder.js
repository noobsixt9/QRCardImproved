import { useEffect, useState } from "react"
import { DELIVERY_CITIES, OTHER } from "@/components/app/print/delivery"
import { reorderApi } from "@/services/saasApi"

/* Repeating an earlier order: loading what the server kept of it and turning that into the checkout's starting values. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PAPER_STEPS = ["100", "200", "500"]
const PAPERS = ["Standard", "Premium", "Matte", "Glossy"]

/**
 * Loads the reorder template for `orderId` (from the address, so it is checked first).
 * Resolves to { status: "idle" | "loading" | "ready" | "blocked" | "missing", template }:
 * "blocked" is an order of the user's that cannot be repeated (template.reason says why),
 * "missing" is one that is not theirs or does not exist.
 */
export function useReorderTemplate(orderId) {
  const valid = UUID.test(orderId || "")
  const [loaded, setLoaded] = useState(null) // { id, template?, failed? }
  useEffect(() => {
    if (!valid) return undefined
    let live = true
    reorderApi
      .template(orderId)
      .then((template) => { if (live) setLoaded({ id: orderId, template }) })
      .catch(() => { if (live) setLoaded({ id: orderId, failed: true }) })
    return () => { live = false }
  }, [orderId, valid])

  if (!orderId) return { status: "idle", template: null }
  if (!valid) return { status: "missing", template: null }
  if (!loaded || loaded.id !== orderId) return { status: "loading", template: null }
  if (loaded.failed || !loaded.template) return { status: "missing", template: null }
  return { status: loaded.template.reorderable ? "ready" : "blocked", template: loaded.template }
}

/** The checkout's starting values for a reorder. Every one can be changed before ordering. */
export function reorderInitial(template) {
  if (!template) return null
  const nfc = String(template.product_type || "").startsWith("NFC_")
  const quantity = Number(template.quantity) || 0
  const delivery = template.delivery || {}
  const listedCity = DELIVERY_CITIES.includes(delivery.city)
  return {
    productFormat: nfc ? "NFC_HYBRID" : "PAPER_PACK",
    nfcMaterial: nfc ? template.product_type : "NFC_PVC",
    nfcQty: nfc ? String(Math.max(1, Math.min(100, quantity || 1))) : "1",
    quantity: nfc ? "100" : PAPER_STEPS.includes(String(quantity)) ? String(quantity) : "Custom",
    customQty: !nfc && quantity >= 50 ? String(quantity) : "150",
    paperType: !nfc && PAPERS.includes(template.paper_type) ? template.paper_type : "Standard",
    fullName: delivery.name || "",
    phone: String(delivery.phone || "").replace(/\D/g, ""),
    deliveryAddress: delivery.address || "",
    orderNotes: delivery.notes || "",
    zone: delivery.zone || "",
    cityChoice: delivery.city ? (listedCity ? delivery.city : OTHER) : "",
    cityOther: delivery.city && !listedCity ? delivery.city : "",
    landmark: delivery.landmark || "",
    company: delivery.company || "",
    pan: /^\d{9}$/.test(delivery.pan || "") ? delivery.pan : "",
  }
}
