import assert from "node:assert/strict"
import { test } from "node:test"
import { dateInputValue, endOfNepalDay, seatLine, teamPlanName, teamPlanRequest } from "./team-plan-admin.js"

const NOW = Date.parse("2026-11-23T06:00:00.000Z")

test("the plan's name and the seat line", () => {
  assert.equal(teamPlanName({ plan: { name: "Starter Team" } }), "Starter Team")
  assert.equal(teamPlanName({ plan: null }), "No Team Plan")
  assert.equal(seatLine({ seats: { used: 7, limit: 10, source: "plan" } }), "7 / 10 seats")
  assert.equal(seatLine({ seats: { used: 7, limit: 5, source: "free" } }), "7 / 5 (free allowance)")
  assert.equal(seatLine({ seats: { used: 7, limit: null, source: "plan" } }), "7 in use, no cap")
  assert.equal(seatLine(null), "")
})

test("an expiry date is the end of that day in Nepal", () => {
  assert.equal(endOfNepalDay("2027-03-31"), "2027-03-31T18:14:59.000Z")
  assert.equal(endOfNepalDay("31/03/2027"), null)
  assert.equal(endOfNepalDay(""), null)
  // And it reads back as the same day.
  assert.equal(dateInputValue("2027-03-31T18:14:59.000Z"), "2027-03-31")
  assert.equal(dateInputValue(null), "")
  assert.equal(dateInputValue("nonsense"), "")
})

test("the Set Team Plan request", () => {
  const form = { planId: "p1", expires: "2027-03-31", seats: "40", note: "  Invoice 12 " }
  assert.deepEqual(teamPlanRequest(form, NOW), { body: { plan_id: "p1", expires_at: "2027-03-31T18:14:59.000Z", seat_limit: 40, note: "Invoice 12" } })
  // No end date and no cap: an enterprise deal.
  assert.deepEqual(teamPlanRequest({ planId: "p1", expires: "", seats: "", note: "" }, NOW).body, { plan_id: "p1", expires_at: null, seat_limit: null, note: "" })
  // No team plan clears everything, whatever else was typed.
  assert.deepEqual(teamPlanRequest({ ...form, planId: "" }, NOW).body, { plan_id: null, expires_at: null, seat_limit: null, note: "Invoice 12" })
  assert.match(teamPlanRequest({ ...form, expires: "2026-11-22" }, NOW).error, /future/)
  assert.match(teamPlanRequest({ ...form, seats: "0" }, NOW).error, /whole number/)
  assert.match(teamPlanRequest({ ...form, seats: "2.5" }, NOW).error, /whole number/)
  assert.match(teamPlanRequest({ ...form, seats: "many" }, NOW).error, /whole number/)
})
