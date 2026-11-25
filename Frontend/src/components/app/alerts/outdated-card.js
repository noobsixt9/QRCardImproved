/* Helpers for the "printed cards are out of date" alert. */

const DISMISS_KEY = "qrcard.printedCard.dismissed"

const LABELS = {
  full_name: "Name",
  job_title: "Job Title",
  company: "Company",
  phone: "Phone",
  public_email: "Email",
  website: "Website",
  full_name_ne: "Name (Nepali)",
  job_title_ne: "Job Title (Nepali)",
  company_ne: "Company (Nepali)",
}

/** The differences the server reported, cleaned up for display. `labelKey` is the field's name in the share text, when the app knows the field. */
export function changedFields(card) {
  if (!card?.outdated || !Array.isArray(card.changed)) return []
  return card.changed
    .filter((item) => item && item.field)
    .map((item) => ({
      field: String(item.field),
      label: item.label || LABELS[item.field] || String(item.field),
      labelKey: LABELS[item.field] ? `outdated.field.${item.field}` : "",
      printed: item.printed == null ? "" : String(item.printed).trim(),
      current: item.current == null ? "" : String(item.current).trim(),
    }))
}

/** Identifies one order and one exact set of differences, without keeping the values themselves. */
export function changeSignature(card, changes) {
  const text = changes.map((item) => `${item.field}\u0001${item.printed}\u0001${item.current}`).sort().join("\u0002")
  let hash = 5381
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0
  return `${card?.order_id ?? "order"}:${hash.toString(36)}`
}

export function readDismissed() {
  try { return localStorage.getItem(DISMISS_KEY) || "" } catch { return "" }
}

export function saveDismissed(signature) {
  try { localStorage.setItem(DISMISS_KEY, signature) } catch { /* private mode: dismissed for this visit only */ }
}

/** "5 Mar 2026"; with `nepali`, Nepali month names and Latin digits. */
export function formatOrderDate(iso, nepali = false) {
  if (!iso) return ""
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  try { return new Intl.DateTimeFormat(nepali ? "ne-u-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date) }
  catch { return "" }
}
