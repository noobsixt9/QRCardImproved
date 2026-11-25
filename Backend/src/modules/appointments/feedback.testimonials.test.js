/*
 * Run with: node --test src/modules/appointments/feedback.testimonials.test.js
 *
 * Testimonials: consent on both sides, what the public payload may carry, and the rule that
 * no number is ever shown that says more than the feedback really does.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const t = require('./feedback.testimonials')
const { feedbackCreateSchema, feedbackPublishSchema } = require('./appointment.schema')
const { updateProfileSchema } = require('../profile/profile.schema')

const NOW = new Date('2026-11-23T06:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const ago = (days) => new Date(NOW.getTime() - days * DAY)
const EVIL = '<img src=x onerror=alert(1)><script>alert(2)</script>'

const row = (overrides = {}) => ({
  id: '11111111-2222-4333-8444-555555555555',
  user_id: '99999999-2222-4333-8444-555555555555',
  rating: 5,
  comment: 'Friendly staff and quick service.',
  name: 'Sita Private Name',
  contact: '9800000000',
  is_read: true,
  may_publish: true,
  is_published: true,
  display_name: 'Sita S.',
  published_at: ago(1),
  created_at: ago(10),
  ...overrides,
})
const business = (overrides = {}) => ({ profile_type: 'BUSINESS', business: { testimonials_enabled: true, ...overrides } })

/* ── Consent ─────────────────────────────────────────────────────────────── */

test('the customer\'s tick is off unless it is exactly true, and the name is kept only with it', () => {
  assert.deepEqual(t.consentFields({}), { may_publish: false, display_name: null })
  assert.deepEqual(t.consentFields({ display_name: 'Sita' }), { may_publish: false, display_name: null })
  for (const value of ['true', 1, 'yes', null, undefined, {}]) {
    assert.deepEqual(t.consentFields({ may_publish: value, display_name: 'Sita' }), { may_publish: false, display_name: null }, String(value))
  }
  assert.deepEqual(t.consentFields({ may_publish: true }), { may_publish: true, display_name: null })
  assert.deepEqual(t.consentFields({ may_publish: true, display_name: '   ' }), { may_publish: true, display_name: null })
  assert.deepEqual(t.consentFields({ may_publish: true, display_name: '  Sita \n S. ' }), { may_publish: true, display_name: 'Sita S.' })
  assert.equal(t.consentFields({ may_publish: true, display_name: 'x'.repeat(90) }).display_name.length, t.MAX_DISPLAY_NAME)
})

test('the public form: the tick and the name are optional, typed and capped; nothing is assumed', () => {
  assert.deepEqual(feedbackCreateSchema.parse({ rating: 4 }), { rating: 4, comment: '', name: '', contact: '' })
  const ticked = feedbackCreateSchema.parse({ rating: 5, comment: 'Good', may_publish: true, display_name: '  Hari  ' })
  assert.equal(ticked.may_publish, true)
  assert.equal(ticked.display_name, 'Hari')
  assert.equal(feedbackCreateSchema.safeParse({ rating: 5, may_publish: 'true' }).success, false)
  assert.equal(feedbackCreateSchema.safeParse({ rating: 5, may_publish: 1 }).success, false)
  assert.equal(feedbackCreateSchema.safeParse({ rating: 5, may_publish: true, display_name: 'x'.repeat(41) }).success, false)
  // A visitor cannot publish for the owner: is_published is not part of the form at all.
  assert.equal('is_published' in feedbackCreateSchema.parse({ rating: 5, may_publish: true, is_published: true, published_at: 'now' }), false)
})

test('the owner can send only show or hide: no text, no rating', () => {
  assert.deepEqual(feedbackPublishSchema.parse({ published: true }), { published: true })
  assert.deepEqual(feedbackPublishSchema.parse({ published: false }), { published: false })
  for (const body of [{}, { published: 'true' }, { published: true, comment: 'Edited' }, { published: true, rating: 5 }, { published: true, may_publish: true }, { published: true, display_name: 'X' }]) {
    assert.equal(feedbackPublishSchema.safeParse(body).success, false, JSON.stringify(body))
  }
})

test('the consent matrix: may_publish x is_published x comment', () => {
  const comments = { words: 'Good food', empty: '', spaces: '  \n ', none: null }
  for (const may_publish of [true, false]) {
    for (const is_published of [true, false]) {
      for (const [kind, comment] of Object.entries(comments)) {
        const r = row({ may_publish, is_published, comment })
        const label = JSON.stringify({ may_publish, is_published, comment: kind })
        const hasWords = kind === 'words'
        // Whether the owner MAY show it.
        assert.equal(t.publishRefusal(r), !may_publish ? 'no_consent' : hasWords ? null : 'no_comment', label)
        assert.equal(t.canPublish(r), may_publish && hasWords, label)
        // Whether it IS on the public card: all three, nothing less.
        const shown = may_publish && is_published && hasWords
        assert.equal(t.isShown(r), shown, label)
        const payload = t.buildPublicTestimonials(business(), { published: [r], recent: [r] }, NOW)
        assert.equal(payload === null ? 0 : payload.items.length, shown ? 1 : 0, label)
      }
    }
  }
  // A truthy value that is not `true` is not consent.
  for (const value of ['true', 1, null, undefined]) {
    assert.equal(t.publishRefusal(row({ may_publish: value })), 'no_consent')
    assert.equal(t.isShown(row({ may_publish: value })), false)
    assert.equal(t.isShown(row({ is_published: value })), false)
  }
  assert.equal(t.publishRefusal(null), 'no_consent')
})

/* ── The public payload ──────────────────────────────────────────────────── */

test('a testimonial carries exactly five keys: no id, no contact, never the private name', () => {
  const payload = t.buildPublicTestimonials(business(), { published: [row()], recent: [] }, NOW)
  assert.deepEqual(Object.keys(payload).sort(), ['items', 'summary'])
  assert.equal(payload.summary, null)
  assert.deepEqual(Object.keys(payload.items[0]).sort(), ['comment', 'display_name', 'month', 'rating', 'year'])
  assert.deepEqual(payload.items[0], { rating: 5, comment: 'Friendly staff and quick service.', display_name: 'Sita S.', month: 11, year: 2026 })

  const text = JSON.stringify(payload)
  for (const secret of ['Sita Private Name', '9800000000', '11111111-2222-4333-8444-555555555555', '99999999-2222-4333-8444-555555555555', 'user_id', 'contact', 'is_read', 'published_at', 'created_at', 'may_publish']) {
    assert.ok(!text.includes(secret), `the payload shows ${secret}`)
  }
  // No display name was given: null, never the private name.
  const unnamed = t.buildPublicTestimonials(business(), { published: [row({ display_name: null })], recent: [] }, NOW)
  assert.equal(unnamed.items[0].display_name, null)
  assert.ok(!JSON.stringify(unnamed).includes('Sita'))
})

test('unpublished and unconsented rows never reach the payload, even when handed in', () => {
  const rows = [
    row({ comment: 'Shown one' }),
    row({ comment: 'Hidden by owner', is_published: false }),
    row({ comment: 'No consent', may_publish: false }),
    row({ comment: '', display_name: 'Stars Only' }),
    row({ comment: 'Bad rating', rating: 9 }),
    null,
    'x',
  ]
  const payload = t.buildPublicTestimonials(business(), { published: rows, recent: [] }, NOW)
  assert.deepEqual(payload.items.map((item) => item.comment), ['Shown one'])
  const text = JSON.stringify(payload)
  for (const hidden of ['Hidden by owner', 'No consent', 'Stars Only', 'Bad rating']) assert.ok(!text.includes(hidden), hidden)
})

test('nothing is shown unless a Business profile switched the section on, or when nothing is published', () => {
  const rows = { published: [row()], recent: [row()] }
  assert.equal(t.buildPublicTestimonials({ profile_type: 'BUSINESS', business: {} }, rows, NOW), null)
  assert.equal(t.buildPublicTestimonials({ profile_type: 'BUSINESS', business: { testimonials_enabled: 'true' } }, rows, NOW), null)
  assert.equal(t.buildPublicTestimonials({ profile_type: 'BUSINESS', business: null }, rows, NOW), null)
  for (const profile_type of ['PERSONAL', 'STUDENT', undefined]) {
    assert.equal(t.buildPublicTestimonials({ profile_type, business: { testimonials_enabled: true } }, rows, NOW), null)
  }
  assert.equal(t.buildPublicTestimonials(null, rows, NOW), null)
  assert.equal(t.buildPublicTestimonials(business(), { published: [], recent: [row(), row(), row(), row(), row()] }, NOW), null)
  assert.equal(t.buildPublicTestimonials(business(), undefined, NOW), null)
  assert.ok(t.buildPublicTestimonials(business(), rows, NOW))
})

test('newest first, capped at 12, the month and year in Nepal time', () => {
  const many = Array.from({ length: 20 }, (_, i) => row({ comment: `Comment ${i}`, created_at: ago(i) }))
  const payload = t.buildPublicTestimonials(business(), { published: [...many].reverse(), recent: [] }, NOW)
  assert.equal(payload.items.length, t.MAX_PUBLISHED)
  assert.equal(t.MAX_PUBLISHED, 12)
  assert.deepEqual(payload.items.map((item) => item.comment), many.slice(0, 12).map((r) => r.comment))
  // 31 Oct 2026 18:30 UTC is already 1 Nov in Nepal (UTC+05:45).
  assert.deepEqual(t.nepalMonth('2026-10-31T18:30:00Z'), { month: 11, year: 2026 })
  assert.deepEqual(t.nepalMonth('2026-10-31T18:00:00Z'), { month: 10, year: 2026 })
  assert.deepEqual(t.nepalMonth('2025-12-31T19:00:00Z'), { month: 1, year: 2026 })
  assert.equal(t.nepalMonth('nonsense'), null)
})

test('a comment is plain text, length-capped; markup stays the characters the visitor typed', () => {
  const item = t.publicTestimonial(row({ comment: `  ${EVIL}\r\n\r\n\r\n\r\nSecond\u0000line  `, display_name: `${EVIL}\nName` }))
  assert.equal(item.comment, `${EVIL}\n\nSecond line`)
  assert.equal(typeof item.comment, 'string')
  assert.equal(item.display_name.length <= t.MAX_DISPLAY_NAME, true)
  assert.ok(!item.display_name.includes('\n'))
  assert.equal(t.publicTestimonial(row({ comment: 'x'.repeat(5000) })).comment.length, t.MAX_PUBLIC_COMMENT)
})

/* ── The honesty rule for numbers ────────────────────────────────────────── */

const ratings = (list, days = 5) => list.map((rating) => ({ rating, created_at: ago(days), may_publish: false, is_published: false }))

test('no number at all with fewer than 5 ratings in the last 12 months', () => {
  assert.equal(t.SUMMARY_MIN, 5)
  assert.equal(t.SUMMARY_MONTHS, 12)
  assert.equal(t.publicSummary([], NOW), null)
  assert.equal(t.publicSummary(null, NOW), null)
  assert.equal(t.publicSummary(ratings([5, 5, 5, 5]), NOW), null)
  // Old ratings do not make up the numbers, and neither do broken ones or ones dated in the future.
  assert.equal(t.publicSummary([...ratings([5, 5, 5, 5]), ...ratings([5, 5, 5], 400)], NOW), null)
  assert.equal(t.publicSummary([...ratings([5, 5, 5, 5]), ...ratings([0, 6, 4.5, '5', null])], NOW), null)
  assert.equal(t.publicSummary([...ratings([5, 5, 5, 5]), ...ratings([5], -3)], NOW), null)
})

test('the average is over ALL feedback of the last 12 months, shown or not', () => {
  // Three five-star comments are shown; twenty poor private ratings sit behind them.
  const shown = [row({ comment: 'A' }), row({ comment: 'B' }), row({ comment: 'C' })]
  const hiddenPoor = ratings(Array(20).fill(2))
  const all = [...shown, ...hiddenPoor]
  const payload = t.buildPublicTestimonials(business({ testimonials_average: true }), { published: shown, recent: all }, NOW)
  assert.equal(payload.items.length, 3)
  assert.deepEqual(payload.summary, { average: 2.4, count: 23, months: 12 })
  // Never the average or the count of the shown ones.
  assert.notEqual(payload.summary.average, 5)
  assert.notEqual(payload.summary.count, 3)

  assert.deepEqual(t.publicSummary(ratings([5, 4, 4, 5, 5]), NOW), { average: 4.6, count: 5, months: 12 })
  assert.deepEqual(t.publicSummary(ratings([1, 2, 2, 5, 5, 3]), NOW), { average: 3, count: 6, months: 12 })
  // Exactly 12 months back counts; a day more does not.
  const edge = new Date(NOW); edge.setUTCMonth(edge.getUTCMonth() - 12)
  assert.equal(t.publicSummary([...ratings([5, 5, 5, 5]), { rating: 1, created_at: edge }], NOW).count, 5)
  assert.equal(t.publicSummary([...ratings([5, 5, 5, 5]), { rating: 1, created_at: new Date(edge.getTime() - DAY) }], NOW), null)
})

test('the number shows only when the owner switched it on, and never without enough ratings', () => {
  const shown = [row()]
  const enough = [...shown, ...ratings([4, 4, 4, 4])]
  assert.equal(t.buildPublicTestimonials(business(), { published: shown, recent: enough }, NOW).summary, null)
  assert.equal(t.buildPublicTestimonials(business({ testimonials_average: 'yes' }), { published: shown, recent: enough }, NOW).summary, null)
  assert.deepEqual(t.buildPublicTestimonials(business({ testimonials_average: true }), { published: shown, recent: enough }, NOW).summary, { average: 4.2, count: 5, months: 12 })
  // Switched on, but only 4 ratings: still no number, and nothing that hints at one.
  const few = t.buildPublicTestimonials(business({ testimonials_average: true }), { published: shown, recent: enough.slice(0, 4) }, NOW)
  assert.equal(few.summary, null)
  assert.deepEqual(Object.keys(few).sort(), ['items', 'summary'])
  // The summary itself has nothing but the three numbers.
  assert.deepEqual(Object.keys(t.publicSummary(ratings([5, 5, 5, 5, 5]), NOW)).sort(), ['average', 'count', 'months'])
})

/* ── The switches in the profile ─────────────────────────────────────────── */

test('the two switches are stored only when on, and must be real booleans', () => {
  const parse = (business) => updateProfileSchema.parse({ business }).business
  const on = parse({ testimonials_enabled: true, testimonials_average: true })
  assert.equal(on.testimonials_enabled, true)
  assert.equal(on.testimonials_average, true)
  const off = parse({ testimonials_enabled: false, testimonials_average: null })
  assert.equal('testimonials_enabled' in off, false)
  assert.equal('testimonials_average' in off, false)
  assert.equal(updateProfileSchema.safeParse({ business: { testimonials_enabled: 'yes' } }).success, false)
  assert.equal(updateProfileSchema.safeParse({ business: { testimonials_average: 1 } }).success, false)
})
