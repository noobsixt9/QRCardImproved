/* Run with: node --test src/components/app/public/testimonial-utils.test.js */
import test from "node:test"
import assert from "node:assert/strict"
import { readTestimonials } from "./testimonial-utils.js"

const item = (extra = {}) => ({ rating: 5, comment: "Friendly staff.", display_name: "Sita S.", month: 11, year: 2026, ...extra })

test("only well-formed testimonials are drawn; a missing name stays empty", () => {
  const { items } = readTestimonials({ items: [item(), item({ display_name: null }), item({ comment: "  " }), item({ rating: 9 }), item({ rating: "5" }), null, "x"] })
  assert.equal(items.length, 2)
  assert.equal(items[1].display_name, "")
  assert.deepEqual(readTestimonials(null), { items: [], summary: null })
  assert.deepEqual(readTestimonials({ items: "x", summary: { average: 5, count: 50, months: 12 } }), { items: [], summary: null })
  assert.equal(readTestimonials({ items: Array(30).fill(item()) }).items.length, 12)
  assert.equal(readTestimonials({ items: [item({ comment: "<b>bold</b>" })] }).items[0].comment, "<b>bold</b>")
})

test("a number is shown only for a real average over at least 5 ratings", () => {
  const items = [item()]
  assert.deepEqual(readTestimonials({ items, summary: { average: 4.6, count: 23, months: 12 } }).summary, { average: 4.6, count: 23, months: 12 })
  for (const summary of [null, undefined, {}, { average: 4.6, count: 4, months: 12 }, { average: "4.6", count: 23, months: 12 }, { average: 6, count: 23, months: 12 }, { average: 4.6, count: 23 }, { average: 0, count: 23, months: 12 }]) {
    assert.equal(readTestimonials({ items, summary }).summary, null, JSON.stringify(summary))
  }
})
