import { API_URL, getHeaders } from "@/config/api"
import { FILE_RULES } from "@/lib/file-check"

/* Files of a plan purchase, handed out only to a signed-in caller: the payment receipt and the bank transfer slip. */

/* What a transfer slip may be, for checkFile() in lib/file-check.js. The server checks again. */
export const SLIP_FILE = { rule: FILE_RULES.image, maxBytes: 5 * 1024 * 1024 }

async function blobFrom(response, fallback) {
  if (!response.ok) {
    let message = fallback
    try { message = (await response.json()).message || fallback } catch { /* not JSON */ }
    const err = new Error(message)
    err.status = response.status
    throw err
  }
  return response.blob()
}

/** Downloads the payment receipt PDF of one of the caller's own paid purchases. */
export async function downloadPurchaseReceipt(purchaseId) {
  const response = await fetch(`${API_URL}/plans/purchases/${encodeURIComponent(purchaseId)}/receipt`, { headers: getHeaders(null) })
  const blob = await blobFrom(response, "The receipt could not be downloaded.")
  if (blob.type && !blob.type.includes("pdf")) throw new Error("The receipt could not be downloaded.")
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `qrcard-plan-receipt-${String(purchaseId).slice(0, 8).toUpperCase()}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/**
 * The stored transfer slip of one purchase as an object URL for an <img>: the buyer's own,
 * or any purchase's for an admin. The caller revokes it when it is no longer shown.
 */
export async function fetchPurchaseSlip(purchaseId, { admin = false } = {}) {
  const path = admin ? `/admin/plan-purchases/${encodeURIComponent(purchaseId)}/payment-proof` : `/plans/purchases/${encodeURIComponent(purchaseId)}/payment-proof`
  const response = await fetch(`${API_URL}${path}`, { headers: getHeaders(null) })
  const blob = await blobFrom(response, "The transfer slip could not be loaded.")
  if (!SLIP_FILE.rule.types.includes(blob.type)) throw new Error("The transfer slip could not be loaded.")
  return URL.createObjectURL(blob)
}
