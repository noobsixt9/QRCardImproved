/*
 * Testimonials: private feedback that is shown on the public card, with consent on both
 * sides. Everything here is pure and is covered by feedback.testimonials.test.js.
 *
 *   - The CUSTOMER decides first, when sending: `may_publish` (off unless they tick it) and
 *     how they would like to be named (`display_name`, or nothing).
 *   - The OWNER then decides whether to show it: `is_published`. The owner can only show or
 *     hide: the words and the rating are never edited.
 *   - Stars alone are not a testimonial: without a comment it cannot be shown.
 *
 * Honesty rules of the public payload (buildPublicTestimonials):
 *   - only rows that are published AND allowed AND have a comment are ever in it;
 *   - each one carries the rating, the comment, the display name (or null) and the month and
 *     year. No id, no contact, never the private `name` field;
 *   - a number (average, count) is given only when the owner switched it on, and then it is
 *     worked out over ALL feedback of the last 12 months, shown or not, and only when there
 *     are at least 5 ratings. Otherwise there is no number at all, so a few picked five-star
 *     comments can never read as "5.0 average".
 */

const MAX_PUBLISHED = 12
const MAX_DISPLAY_NAME = 40
const MAX_PUBLIC_COMMENT = 500
const SUMMARY_MONTHS = 12
const SUMMARY_MIN = 5

const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000

const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** One line of plain text: no line breaks or control characters. */
function oneLine(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
}

/** The comment as plain text: line breaks kept (at most two in a row), other control characters gone. */
function plainComment(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const hasComment = (row) => plainComment(row?.comment).length > 0
const validRating = (rating) => Number.isInteger(rating) && rating >= 1 && rating <= 5

/** What a visitor's consent is stored as. The name is kept only together with the consent. */
function consentFields(input) {
  const may = plainObject(input).may_publish === true
  const name = may ? oneLine(plainObject(input).display_name).slice(0, MAX_DISPLAY_NAME) : ''
  return { may_publish: may, display_name: name || null }
}

/** Why this feedback cannot be shown publicly: 'no_consent', 'no_comment', or null when it can. */
function publishRefusal(row) {
  if (!row || row.may_publish !== true) return 'no_consent'
  if (!hasComment(row)) return 'no_comment'
  return null
}

const canPublish = (row) => publishRefusal(row) === null

/** Whether a row is on the public card right now: every condition, every time. */
const isShown = (row) => Boolean(row) && row.is_published === true && canPublish(row) && validRating(row.rating)

/** Whether the owner switched the section on (a Business profile only). */
function testimonialsEnabled(profile) {
  return profile?.profile_type === 'BUSINESS' && plainObject(profile.business).testimonials_enabled === true
}

const averageWanted = (profile) => plainObject(profile?.business).testimonials_average === true

/** The month (1 to 12) and year of a moment, in Nepal time. */
function nepalMonth(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const local = new Date(date.getTime() + NEPAL_OFFSET_MS)
  return { month: local.getUTCMonth() + 1, year: local.getUTCFullYear() }
}

/** The moment 12 months before `now`. */
function summarySince(now = new Date()) {
  const since = new Date(now)
  since.setUTCMonth(since.getUTCMonth() - SUMMARY_MONTHS)
  return since
}

/**
 * The average over ALL feedback of the last 12 months, published or not:
 * { average, count, months } or null when there are fewer than 5 ratings.
 * `rows` is every feedback row of the profile (at least { rating, created_at }).
 */
function publicSummary(rows, now = new Date()) {
  const since = summarySince(now).getTime()
  const until = new Date(now).getTime()
  const ratings = (Array.isArray(rows) ? rows : [])
    .filter((row) => {
      const at = new Date(row?.created_at).getTime()
      return validRating(row?.rating) && at >= since && at <= until
    })
    .map((row) => row.rating)
  if (ratings.length < SUMMARY_MIN) return null
  const average = ratings.reduce((sum, n) => sum + n, 0) / ratings.length
  return { average: Math.round(average * 10) / 10, count: ratings.length, months: SUMMARY_MONTHS }
}

/** One testimonial as a visitor gets it. Exactly these five keys. */
function publicTestimonial(row) {
  const when = nepalMonth(row.created_at)
  return {
    rating: row.rating,
    comment: plainComment(row.comment).slice(0, MAX_PUBLIC_COMMENT),
    display_name: oneLine(row.display_name).slice(0, MAX_DISPLAY_NAME) || null,
    month: when ? when.month : null,
    year: when ? when.year : null,
  }
}

/**
 * The `testimonials` part of the public profile: { items, summary } or null when there is
 * nothing to show (not a business, switched off, or nothing published).
 *   profile    the profile row being shown
 *   published  the feedback rows to show. Rows that may not be shown are dropped here
 *              again, whatever the caller passed in.
 *   recent     EVERY feedback row of the last 12 months (at least { rating, created_at }),
 *              shown or not: what the average is worked out from.
 */
function buildPublicTestimonials(profile, { published, recent } = {}, now = new Date()) {
  if (!testimonialsEnabled(profile)) return null
  const items = (Array.isArray(published) ? published : [])
    .filter(isShown)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, MAX_PUBLISHED)
    .map(publicTestimonial)
  if (items.length === 0) return null
  return { items, summary: averageWanted(profile) ? publicSummary(recent, now) : null }
}

module.exports = {
  MAX_PUBLISHED, MAX_DISPLAY_NAME, MAX_PUBLIC_COMMENT, SUMMARY_MONTHS, SUMMARY_MIN,
  oneLine, plainComment, consentFields, publishRefusal, canPublish, isShown,
  testimonialsEnabled, averageWanted, nepalMonth, summarySince, publicSummary, publicTestimonial, buildPublicTestimonials,
}
