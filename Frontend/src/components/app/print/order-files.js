import { API_URL, getHeaders } from "@/config/api"
import { FILE_RULES } from "@/lib/file-check"

/* Files that belong to an order and are only handed out to a signed-in user: the payment receipt and the bank transfer proof. */

/* What a payment proof may be, for checkFile() in lib/file-check.js. The server checks again. */
export const PROOF_FILE = { rule: FILE_RULES.image, maxBytes: 5 * 1024 * 1024 }
const PROOF_TYPES = PROOF_FILE.rule.types

async function blobFrom(response, fallback) {
  if (!response.ok) {
    let message = fallback
    try { message = (await response.json()).message || fallback } catch { /* not JSON */ }
    throw new Error(message)
  }
  return response.blob()
}

const base = (admin) => `${API_URL}/${admin ? "admin/" : ""}orders`

/** Downloads the payment receipt PDF of one order. */
export async function downloadReceipt(orderId, { admin = false } = {}) {
  const response = await fetch(`${base(admin)}/${orderId}/receipt`, { headers: getHeaders(null) })
  const blob = await blobFrom(response, "The receipt could not be downloaded.")
  if (blob.type && !blob.type.includes("pdf")) throw new Error("The receipt could not be downloaded.")
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `qrcard-payment-receipt-${String(orderId).slice(0, 8).toUpperCase()}.pdf`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/**
 * The stored bank transfer proof of one order as an object URL for an <img>.
 * The caller revokes it when it is no longer shown.
 */
export async function fetchPaymentProof(orderId, { admin = false } = {}) {
  const response = await fetch(`${base(admin)}/${orderId}/payment-proof`, { headers: getHeaders(null) })
  const blob = await blobFrom(response, "The payment proof could not be loaded.")
  if (!PROOF_TYPES.includes(blob.type)) throw new Error("The payment proof could not be loaded.")
  return URL.createObjectURL(blob)
}
