import assert from "node:assert/strict"
import { test } from "node:test"
import {
  bestRate, buyablePlans, checkoutBody, clampSeats, isCustomTeamPlan, isTeamPlanOnSale, planActions, purchaseLine,
  seatNotice, seatPercent, startingTerm, teamCardTarget, teamPlanFromQuery, teamPlanPath, termKey, termOf,
} from "./team-plan.js"

const TERMS = [
  { billing_period: "MONTHLY", months: 1, unit_price: 14900 },
  { billing_period: "MONTHLY", months: 6, unit_price: 14900 },
  { billing_period: "YEARLY", months: 12, unit_price: 11900 },
]
const STARTER = { id: "p1", key: "TEAM_STARTER", name: "Starter Team", price_monthly: 14900, terms: TERMS, relation: "new" }
const GROWTH = { id: "p2", key: "TEAM_GROWTH", name: "Growth", price_monthly: 24900, terms: TERMS.slice(0, 2).map((term) => ({ ...term, unit_price: 24900 })), relation: "new" }
const view = (extra = {}) => ({
  state: "none", plan: null, expires_at: null, pending: null, renew: null,
  seats: { used: 3, limit: 5, source: "free", applied: true, full: false, over: false },
  add_seats: { available: false, reason: "NO_PLAN" }, plans: [STARTER, GROWTH], ...extra,
})

test("where a team card on a plan list leads", () => {
  assert.equal(teamPlanPath("TEAM_STARTER"), "/team?plan=TEAM_STARTER")
  assert.equal(teamPlanPath("x' or 1=1"), "/team")
  assert.equal(teamPlanPath(undefined), "/team")
})

test("which team plans are on sale, and which are arranged by contact", () => {
  const plan = { kind: "TEAM", billing: "PER_MEMBER", price_monthly: 14900, badge: null }
  assert.equal(isTeamPlanOnSale(plan), true)
  assert.equal(isTeamPlanOnSale({ ...plan, badge: "COMING_SOON" }), false)
  assert.equal(isTeamPlanOnSale({ ...plan, kind: "ACCOUNT" }), false)
  assert.equal(isTeamPlanOnSale({ ...plan, billing: "CUSTOM", price_monthly: 0 }), false)
  assert.equal(isTeamPlanOnSale(null), false)
  assert.equal(isCustomTeamPlan({ kind: "TEAM", billing: "CUSTOM" }), true)
  assert.equal(isCustomTeamPlan(plan), false)
})

test("the plan named in the address", () => {
  assert.equal(teamPlanFromQuery([STARTER, GROWTH], "team_growth"), GROWTH)
  assert.equal(teamPlanFromQuery([STARTER], "TEAM_GROWTH"), null)
  assert.equal(teamPlanFromQuery([STARTER], "<script>"), null)
  assert.equal(teamPlanFromQuery(null, "TEAM_STARTER"), null)
})

test("terms", () => {
  assert.equal(termKey(TERMS[2]), "YEARLY:12")
  assert.equal(termOf(STARTER, "MONTHLY:6"), TERMS[1])
  assert.equal(termOf(STARTER, "MONTHLY:12"), null)
  assert.equal(startingTerm(STARTER), TERMS[0])
  assert.equal(startingTerm({ terms: [TERMS[2]] }), TERMS[2])
  assert.equal(startingTerm({ terms: [] }), null)
  assert.equal(bestRate(STARTER), 11900)
  assert.equal(bestRate(GROWTH), null)
})

test("seats stay whole and inside what can be bought", () => {
  assert.equal(clampSeats(7, 3, 500), 7)
  assert.equal(clampSeats(1, 3, 500), 3)
  assert.equal(clampSeats(900, 3, 500), 500)
  assert.equal(clampSeats("12", 3, 500), 12)
  assert.equal(clampSeats(4.9, 3, 500), 4)
  assert.equal(clampSeats("abc", 3, 500), 3)
  // A team with more people than the most that can be bought online: the minimum wins.
  assert.equal(clampSeats(10, 600, 500), 600)
})

test("the seat bar", () => {
  assert.equal(seatPercent({ used: 3, limit: 5 }), 60)
  assert.equal(seatPercent({ used: 9, limit: 5 }), 100)
  assert.equal(seatPercent({ used: 0, limit: 5 }), 0)
  assert.equal(seatPercent({ used: 9, limit: null }), 0)
  assert.equal(seatPercent(null), 0)
})

test("the banner: a lapsed plan always, a full team only while limits are applied", () => {
  assert.equal(seatNotice(view()), null)
  assert.equal(seatNotice(view({ state: "lapsed" })), "lapsed")
  assert.equal(seatNotice(view({ seats: { used: 5, limit: 5, applied: true, full: true, over: false } })), "full")
  assert.equal(seatNotice(view({ seats: { used: 8, limit: 5, applied: true, full: true, over: true } })), "over")
  assert.equal(seatNotice(view({ seats: { used: 8, limit: 5, applied: false, full: true, over: true } })), null)
  assert.equal(seatNotice(null), null)
})

test("what the card offers", () => {
  assert.deepEqual(planActions(view()), { buy: true, renew: false, addSeats: false })
  const running = view({
    state: "active", plan: { id: "p1" }, renew: { plan_id: "p1", seats: 8 },
    add_seats: { available: true, unit_price: 14900, days_left: 20, max: 492 },
    plans: [{ ...STARTER, relation: "extend" }, { ...GROWTH, relation: "other" }],
  })
  assert.deepEqual(planActions(running), { buy: false, renew: true, addSeats: true })
  assert.deepEqual(buyablePlans(running).map((p) => p.key), ["TEAM_STARTER"])
  // A purchase is waiting: nothing else can be started.
  assert.deepEqual(planActions({ ...running, pending: { id: "x" } }), { buy: false, renew: false, addSeats: false })
  // An admin's deal with no end date: nothing to renew, no seats to add.
  const forever = view({ state: "active", plan: { id: "p9" }, renew: null, add_seats: { available: false, reason: "NO_CAP" }, plans: [{ ...STARTER, relation: "other" }] })
  assert.deepEqual(planActions(forever), { buy: false, renew: false, addSeats: false })
  // Lapsed: it is bought again like a new plan.
  assert.deepEqual(planActions(view({ state: "lapsed", plan: { id: "p1" } })), { buy: true, renew: false, addSeats: false })
  assert.deepEqual(planActions(view({ plans: [] })), { buy: false, renew: false, addSeats: false })
  assert.deepEqual(planActions(null), { buy: false, renew: false, addSeats: false })
})

test("the request the checkout sends carries choices, never an amount", () => {
  assert.deepEqual(checkoutBody({ mode: "BUY", plan: STARTER, term: TERMS[2], seats: 8 }), { action: "BUY", plan_id: "p1", seats: 8, billing_period: "YEARLY", months: 12 })
  assert.deepEqual(checkoutBody({ mode: "RENEW", plan: STARTER, term: TERMS[0], seats: 8 }), { action: "BUY", plan_id: "p1", seats: 8, billing_period: "MONTHLY", months: 1 })
  assert.deepEqual(checkoutBody({ mode: "ADD_SEATS", seats: 2 }), { action: "ADD_SEATS", seats: 2 })
  assert.equal(checkoutBody({ mode: "BUY", plan: STARTER, term: null, seats: 8 }), null)
})

test("a team purchase in one line", () => {
  const p = { plan: { name: "Starter Team" }, seats: 8, months: 6, billing_period: "MONTHLY", kind: "NEW" }
  assert.deepEqual(purchaseLine(p), { key: "teamplan.line.months", values: { plan: "Starter Team", seats: 8, months: 6 } })
  assert.equal(purchaseLine({ ...p, months: 1 }).key, "teamplan.line.month")
  assert.equal(purchaseLine({ ...p, months: 12, billing_period: "YEARLY" }).key, "teamplan.line.year")
  assert.equal(purchaseLine({ ...p, kind: "SEATS" }).key, "teamplan.line.seats")
})

test("what a team plan's card does on a plan list", () => {
  const onSale = { key: "TEAM_STARTER", kind: "TEAM", billing: "PER_MEMBER", price_monthly: 14900, badge: null }
  assert.deepEqual(teamCardTarget(onSale), { labelKey: "teamplan.catalog.buy", path: "/team?plan=TEAM_STARTER", surface: "app", primary: true })
  const custom = teamCardTarget({ key: "TEAM_ENTERPRISE", kind: "TEAM", billing: "CUSTOM", price_monthly: 0, badge: null })
  assert.deepEqual([custom.path, custom.surface, custom.labelKey], ["/contact?topic=teams", "site", "teamplan.catalog.contact"])
  // Priced per member but with no price yet: the team can be set up, nothing is sold.
  assert.deepEqual([teamCardTarget({ key: "T", kind: "TEAM", billing: "PER_MEMBER", price_monthly: 0 }).path], ["/team"])
})
