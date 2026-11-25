/*
 * Run with: node --test src/components/app/admin/user-filters-rules.test.js
 * The admin Users page: filters to and from the page address, and what is sent to the API.
 */
import test from "node:test"
import assert from "node:assert/strict"
import {
  activeFilterChips, apiFilters, checkTypedFilters, CLEARED, filtersFromParams, hasAgeFilter, hasFilters,
  paramsFromFilters, planOptions, requestKey, share,
} from "./user-filters-rules.js"
import { ageOn, dateOfBirthProblem, dayOf, nepalToday, yearsBefore } from "../account/private-details.js"

const read = (query) => filtersFromParams(new URLSearchParams(query))
const PLAN = "3f2a9c1b-0000-4000-8000-000000000001"

test("an empty address is: no filter, newest first, page 1", () => {
  const filters = read("")
  assert.equal(hasFilters(filters), false)
  assert.deepEqual(apiFilters(filters), {})
  assert.deepEqual(paramsFromFilters(filters), {})
  assert.equal(filters.sort, "newest")
  assert.equal(filters.page, 1)
})

test("every filter survives the trip address → filters → address", () => {
  const query = {
    q: "sita", profession: "engineer", company: "Himal", city: "Pokhara", profile_type: "STUDENT", gender: "FEMALE", role: "USER",
    status: "active", email_verified: "yes", badge: "no", open_to_work: "yes", has_order: "no", team: "in",
    age_min: "18", age_max: "24", plan: PLAN, joined_from: "2026-01-01", joined_to: "2026-06-30", sort: "name", page: "3",
  }
  const filters = read(new URLSearchParams(query).toString())
  assert.deepEqual(paramsFromFilters(filters), query)
  const onlyFilters = Object.fromEntries(Object.entries(query).filter(([key]) => key !== "sort" && key !== "page"))
  assert.deepEqual(apiFilters(filters), onlyFilters, "the API gets the filters, without sort or page")
  assert.equal(hasFilters(filters), true)
  assert.equal(JSON.parse(requestKey(filters)).limit, 20)
})

test("anything not understood reads as no filter, so an old or mistyped link still opens", () => {
  const filters = read("gender=ROBOT&age_min=5&age_max=abc&plan=pro&joined_from=2026-02-30&status=blocked&sort=visits&page=-2&team=yes")
  assert.equal(hasFilters(filters), false)
  assert.equal(filters.sort, "newest")
  assert.equal(filters.page, 1)
  assert.equal(read("age_min=40&age_max=30").age_max, "", "a range the wrong way round keeps the minimum only")
  assert.equal(read("joined_from=2026-03-02&joined_to=2026-03-01").joined_to, "")
  assert.equal(read("gender=female").gender, "FEMALE")
  assert.equal(read("plan=DEFAULT").plan, "default")
  assert.equal(read(`q=${"x".repeat(300)}`).q.length, 100)
})

test("the chips name each filter in use and how to remove it", () => {
  const plans = [{ id: PLAN, name: "Pro", is_active: true }]
  const chips = activeFilterChips(read(`q=sita&gender=NOT_GIVEN&age_min=18&age_max=24&plan=${PLAN}&joined_from=2026-01-01&badge=yes`), plans)
  assert.deepEqual(chips.map((chip) => chip.label), ["Search: sita", "Gender: Not Given", "Has a Verified Badge", "Age 18 to 24", "Plan: Pro", "Joined From 2026-01-01"])
  assert.deepEqual(chips.find((chip) => chip.key === "age").clear, { age_min: "", age_max: "" })
  assert.equal(activeFilterChips(read("age_min=30"))[0].label, "Age 30 or Older")
  assert.equal(activeFilterChips(read("age_max=30"))[0].label, "Age 30 or Younger")
  assert.equal(activeFilterChips(read("age_min=30&age_max=30"))[0].label, "Age 30")
  assert.equal(activeFilterChips(read(`plan=${PLAN}`), [])[0].label, "Plan: Selected Plan", "a plan the list does not name yet")
  assert.equal(activeFilterChips(read("plan=default"))[0].label, "Plan: Default / None")
  assert.deepEqual(activeFilterChips(read("")), [])
  assert.equal(hasFilters({ ...read("q=a&gender=MALE&age_min=20"), ...CLEARED }), false, "Clear All clears everything")
})

test("an age filter is flagged, because it leaves out users with no date of birth", () => {
  assert.equal(hasAgeFilter(read("age_min=18")), true)
  assert.equal(hasAgeFilter(read("age_max=60")), true)
  assert.equal(hasAgeFilter(read("gender=MALE")), false)
})

test("typed filters are checked before they are applied", () => {
  const ok = checkTypedFilters({ profession: "  Engineer ", company: "", city: "", age_min: "18", age_max: "018", joined_from: "", joined_to: "2026-03-01" })
  assert.deepEqual(ok.errors, {})
  assert.deepEqual(ok.values, { profession: "Engineer", company: "", city: "", age_min: "18", age_max: "18", joined_from: "", joined_to: "2026-03-01" })
  assert.ok(checkTypedFilters({ age_min: "12" }).errors.age_min)
  assert.ok(checkTypedFilters({ age_max: "121" }).errors.age_max)
  assert.ok(checkTypedFilters({ age_min: "18.5" }).errors.age_min)
  assert.ok(checkTypedFilters({ age_min: "40", age_max: "30" }).errors.age_max)
  assert.ok(checkTypedFilters({ joined_from: "2026-02-30" }).errors.joined_from)
  assert.ok(checkTypedFilters({ joined_from: "2026-03-02", joined_to: "2026-03-01" }).errors.joined_to)
})

test("the plan list offers Default / None and marks inactive plans", () => {
  assert.deepEqual(planOptions([{ id: PLAN, name: "Pro", is_active: false }]).map((item) => item.label), ["Any Plan", "Default / None", "Pro (Inactive)"])
  assert.equal(planOptions().length, 2)
})

test("a share of nothing is zero, not NaN", () => {
  assert.equal(share(0, 0), 0)
  assert.equal(share(1, 3), 33)
  assert.equal(share(5, 5), 100)
})

test("the customer's date of birth is checked like the server checks it", () => {
  const today = "2026-11-23"
  assert.equal(dateOfBirthProblem("", today), "", "empty is allowed")
  assert.equal(dateOfBirthProblem("1998-04-23", today), "")
  assert.equal(dateOfBirthProblem("2026-11-24", today), "error.future")
  assert.equal(dateOfBirthProblem("2013-11-24", today), "error.tooYoung")
  assert.equal(dateOfBirthProblem("2013-11-23", today), "", "13 today")
  assert.equal(dateOfBirthProblem("1905-11-23", today), "error.tooOld")
  assert.equal(dateOfBirthProblem("1905-11-24", today), "", "120, 121 tomorrow")
  assert.equal(dateOfBirthProblem("2001-02-29", today), "error.invalid")
  assert.equal(dateOfBirthProblem("23/04/1998", today), "error.invalid")
  assert.equal(ageOn("2008-02-29", "2026-02-28"), 17)
  assert.equal(ageOn("2008-02-29", "2026-03-01"), 18)
  assert.equal(nepalToday(new Date("2026-11-23T18:14:59Z")), "2026-11-23")
  assert.equal(nepalToday(new Date("2026-11-23T18:15:00Z")), "2026-11-24")
  assert.equal(dayOf("1998-04-23T00:00:00.000Z"), "1998-04-23")
  assert.equal(dayOf(null), "")
  assert.equal(yearsBefore("2026-11-23", 121), "1905-11-23")
})
