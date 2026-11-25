/*
 * Testimonials on the public profile: reading the `testimonials` part of the payload.
 * The server decides what may be shown (Backend modules/appointments/feedback.testimonials.js);
 * this only refuses to draw anything that is not in the expected shape.
 */

export const MAX_TESTIMONIALS = 12
export const SUMMARY_MIN = 5
export const MAX_COMMENT = 500
export const MAX_DISPLAY_NAME = 40

const plain = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {})

/**
 * { items: [{ rating, comment, display_name, month, year }], summary: { average, count, months } | null }.
 * A summary is kept only when it is a real average over at least 5 ratings: with anything
 * less the page shows no number at all.
 */
export function readTestimonials(raw) {
  const data = plain(raw)
  const items = []
  for (const entry of Array.isArray(data.items) ? data.items : []) {
    const item = plain(entry)
    const comment = typeof item.comment === "string" ? item.comment.trim().slice(0, MAX_COMMENT) : ""
    if (!comment || !Number.isInteger(item.rating) || item.rating < 1 || item.rating > 5) continue
    items.push({
      rating: item.rating,
      comment,
      display_name: typeof item.display_name === "string" ? item.display_name.replace(/\s+/g, " ").trim().slice(0, MAX_DISPLAY_NAME) : "",
      month: Number.isInteger(item.month) && item.month >= 1 && item.month <= 12 ? item.month : null,
      year: Number.isInteger(item.year) ? item.year : null,
    })
    if (items.length >= MAX_TESTIMONIALS) break
  }
  const s = plain(data.summary)
  const valid = typeof s.average === "number" && s.average >= 1 && s.average <= 5
    && Number.isInteger(s.count) && s.count >= SUMMARY_MIN && Number.isInteger(s.months) && s.months > 0
  return { items, summary: items.length > 0 && valid ? { average: s.average, count: s.count, months: s.months } : null }
}

/** Whether the owner switched the section on in a business object. */
export const testimonialsEnabled = (business) => plain(business).testimonials_enabled === true
