import { API_URL, getHeaders } from "@/config/api"

/* Fetching print-ready PDFs from the API and handing them to the browser as downloads. */

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

async function pdfFrom(response, fallback) {
  if (!response.ok) {
    let message = fallback
    try { message = (await response.json()).message || fallback } catch { /* not JSON */ }
    throw new Error(message)
  }
  const blob = await response.blob()
  if (blob.type && !blob.type.includes("pdf")) throw new Error(fallback)
  return blob
}

/** The print file of a design that has not been ordered, built from the editor's two print renders. */
export async function downloadDesignPrintFile({ front, back, corner }) {
  const response = await fetch(`${API_URL}/orders/print-file`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ print_front: front, print_back: back, corner }),
  })
  saveBlob(await pdfFrom(response, "The print file could not be created."), "qrcard-print-file.pdf")
}

/**
 * The PDF of one order. A user gets the stored print file of their own order.
 * An admin gets the stored file, or the legacy layout when the order has none.
 * Returns "print-ready" or "legacy".
 */
export async function downloadOrderPrintFile(orderId, { admin = false } = {}) {
  const response = await fetch(`${API_URL}/${admin ? "admin/" : ""}orders/${orderId}/print-file`, {
    headers: getHeaders(null),
  })
  const blob = await pdfFrom(response, "The print file could not be downloaded.")
  const legacy = response.headers.get("X-Print-File-Kind") === "legacy"
  const ref = String(orderId).slice(0, 8)
  saveBlob(blob, legacy ? `qrcard-legacy-layout-${ref}.pdf` : `qrcard-print-${ref}.pdf`)
  return legacy ? "legacy" : "print-ready"
}
