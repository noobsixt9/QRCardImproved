/* Print vendors in the admin panel: the form's checks and the list's filter. The server checks again. */

export const VENDOR_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "blocked", label: "Blocked" },
]

export const EMPTY_VENDOR_FORM = { name: "", email: "", phone: "", address: "", notes: "" }

export const vendorFormFrom = (vendor) => ({
  name: vendor?.name || "",
  email: vendor?.email || "",
  phone: vendor?.phone || "",
  address: vendor?.address || "",
  notes: vendor?.notes || "",
})

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^\+?[0-9][0-9 ()-]{5,}$/

/**
 * Checks the vendor form. Resolves { payload } ready for the API, or { errors } keyed by
 * field. `requirePhone` is for a new vendor: the printer has to be reachable by phone.
 */
export function buildVendorPayload(form, { requirePhone = false } = {}) {
  const name = form.name.trim()
  const email = form.email.trim().toLowerCase()
  const phone = form.phone.trim()
  const address = form.address.trim()
  const notes = form.notes.trim()
  const errors = {}

  if (!name) errors.name = "Enter the vendor name."
  else if (name.length > 120) errors.name = "The name can be at most 120 characters."
  if (!email) errors.email = "Enter the vendor email."
  else if (!EMAIL.test(email) || email.length > 254) errors.email = "Enter a valid email address, such as press@example.com."
  if (!phone && requirePhone) errors.phone = "Enter a phone number."
  else if (phone && (!PHONE.test(phone) || phone.length > 30)) errors.phone = "Use digits only, such as 9800000000."
  if (address.length > 255) errors.address = "The address can be at most 255 characters."
  if (notes.length > 500) errors.notes = "Notes can be at most 500 characters."

  if (Object.keys(errors).length) return { errors }
  return { payload: { name, email, phone, address, notes } }
}

/** The form field a refused save belongs to, from the server's answer; null for a general failure. */
export function vendorErrorField(err) {
  const field = err?.body?.errors?.[0]?.field
  if (field && field in EMPTY_VENDOR_FORM) return field
  return err?.status === 409 ? "email" : null
}

/** The vendors matching the status filter and the search text (name, email, phone or address). */
export function filterVendors(vendors, filter, query) {
  const text = query.trim().toLowerCase()
  return vendors.filter((vendor) => {
    if (filter === "active" && !vendor.is_active) return false
    if (filter === "blocked" && vendor.is_active) return false
    if (!text) return true
    return [vendor.name, vendor.email, vendor.phone, vendor.address].some((value) => String(value || "").toLowerCase().includes(text))
  })
}
