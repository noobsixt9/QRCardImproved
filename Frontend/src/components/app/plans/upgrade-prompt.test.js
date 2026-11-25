// Run with: node --test src/components/app/plans/upgrade-prompt.test.js
import test from "node:test"
import assert from "node:assert/strict"
import {
  allowanceLevel, closeUpgradePrompt, isPlanRefusal, isPlanRefusalError, promptWords, readRefusal,
  reportPlanRefusal, resetUpgradePrompt, upgradePath, upgradePromptState,
} from "./upgrade-prompt-store.js"
import { cellOf, comparablePlans, compareTable, hasComparison, leftOut, rowDiffers } from "./plan-compare.js"
import en from "../../../i18n/plans.en.js"
import ne from "../../../i18n/plans.ne.js"

const limit = { success: false, code: "PLAN_LIMIT", message: "m", feature: "ai_bio", kind: "counter", used: 10, limit: 10, resets_at: "2026-11-30T18:15:00.000Z", plan: "Free", plan_key: "FREE", upgrade: { key: "PRO", name: "Pro", name_ne: "प्रो", price_monthly: 19900, limit: 100 } }
const cap = { success: false, code: "PLAN_CAP", message: "m", feature: "links", cap: "links", kind: "cap", used: 3, limit: 3, resets_at: null, plan: "Free", plan_key: "FREE", upgrade: null }
const feature = { success: false, code: "PLAN_FEATURE", message: "m", feature: "brochure_pdf", kind: "feature", used: null, limit: null, resets_at: null, plan: "Free", plan_key: "FREE", upgrade: { key: "PRO", name: "Pro", name_ne: "", price_monthly: 19900 } }

test("only the three plan refusals are recognised", () => {
  for (const body of [limit, cap, feature]) assert.equal(isPlanRefusal(body), true)
  for (const body of [null, undefined, "PLAN_LIMIT", {}, { code: "PURCHASE_PENDING" }, { code: "plan_limit" }, []]) assert.equal(isPlanRefusal(body), false)
  assert.equal(isPlanRefusalError({ status: 429, body: limit }), true)
  assert.equal(isPlanRefusalError(new Error("x")), false)
  assert.equal(isPlanRefusalError(null), false)
})

test("a refusal is read with safe types, old answers included", () => {
  assert.deepEqual(readRefusal(limit), { code: "PLAN_LIMIT", kind: "counter", feature: "ai_bio", used: 10, limit: 10, resets_at: limit.resets_at, plan: "Free", upgrade: { key: "PRO", name: "Pro", name_ne: "प्रो", limit: 100, has_limit: true } })
  assert.deepEqual(readRefusal(feature).upgrade, { key: "PRO", name: "Pro", name_ne: "", limit: null, has_limit: false })
  assert.equal(readRefusal({ code: "nope" }), null)
  // Before refusals were made uniform: a cap was named by `cap`, and nothing said what was used.
  const old = readRefusal({ code: "PLAN_CAP", cap: "branches", limit: 2, plan: "Free" })
  assert.deepEqual([old.kind, old.feature, old.used, old.limit, old.upgrade], ["cap", "branches", null, 2, null])
  // Nothing odd gets through: a hint without a real plan key is dropped, numbers must be whole and not negative.
  const odd = readRefusal({ code: "PLAN_LIMIT", feature: "x".repeat(99), used: -1, limit: "10", resets_at: "soon", plan: 7, upgrade: { key: "../admin", name: "Evil" } })
  assert.deepEqual([odd.feature.length, odd.used, odd.limit, odd.resets_at, odd.plan, odd.upgrade], [40, null, null, null, "", null])
  // A switch never carries numbers or a reset day; a cap never resets.
  assert.deepEqual([readRefusal({ ...feature, used: 1, limit: 2, resets_at: limit.resets_at }).used, readRefusal({ ...cap, resets_at: limit.resets_at }).resets_at], [null, null])
})

test("the main button leads to the suggested plan's checkout, else to the plans page", () => {
  assert.equal(upgradePath(readRefusal(limit)), "/plans?plan=PRO")
  assert.equal(upgradePath(readRefusal(cap)), "/plans")
  assert.equal(upgradePath(null), "/plans")
})

test("the words of the prompt, and every key they use exists in both languages", () => {
  const words = (body) => promptWords(readRefusal(body))
  assert.deepEqual(words(limit), {
    title: "limit.prompt.title.counter", thing: "limit.thing.ai_bio",
    body: { key: "limit.prompt.counter", values: { used: 10, limit: 10 } },
    plain: "limit.prompt.counterPlain",
    reset: { key: "limit.prompt.resets" },
    more: { key: "limit.prompt.more.counter", values: { count: 100 } },
    action: "upgrade",
  })
  assert.deepEqual([words(cap).title, words(cap).body.key, words(cap).reset, words(cap).more.key, words(cap).action], ["limit.prompt.title.cap", "limit.prompt.cap", null, "limit.prompt.more.none", "plans"])
  assert.deepEqual([words(feature).title, words(feature).body.key, words(feature).more.key, words(feature).action], ["limit.prompt.title.feature", "limit.prompt.feature", "limit.prompt.more.feature", "upgrade"])
  assert.equal(words({ ...limit, upgrade: { ...limit.upgrade, limit: null } }).more.key, "limit.prompt.more.any")
  assert.equal(words({ ...cap, upgrade: { key: "PRO", name: "Pro", limit: 6 } }).more.key, "limit.prompt.more.cap")
  assert.equal(words({ ...limit, used: undefined }).body.key, "limit.prompt.counterPlain")
  assert.equal(words({ code: "PLAN_CAP", cap: "links", limit: 2 }).body.key, "limit.prompt.capPlain")
  assert.equal(promptWords(null), null)

  const used = new Set()
  for (const body of [limit, cap, feature, { ...limit, upgrade: { ...limit.upgrade, limit: null } }, { ...cap, upgrade: { key: "PRO", limit: 6 } }, { ...limit, used: undefined }, { code: "PLAN_CAP", cap: "links" }, { ...limit, upgrade: { key: "PRO", name: "Pro" } }]) {
    const w = words(body)
    for (const key of [w.title, w.body.key, w.plain, w.reset?.key, w.more?.key]) if (key) used.add(key)
  }
  for (const key of [...used, "limit.prompt.upgradeTo", "limit.prompt.seePlans", "limit.prompt.close", "limit.prompt.onPlan", "limit.low", "limit.noPayment.title", "limit.noPayment.short"]) {
    assert.equal(typeof en[key], "string", `plans.en: ${key}`)
    assert.equal(typeof ne[key], "string", `plans.ne: ${key}`)
  }
  // What ran out has a word for every limit and switch the server knows today.
  for (const key of ["ai_bio", "ai_followup", "card_scan", "gallery_photos", "links", "branches", "notices", "appointments", "private_feedback", "brochure_pdf", "event_badges", "counter_stand", "contacts_export"]) {
    assert.equal(typeof en[`limit.thing.${key}`], "string", key)
    assert.equal(typeof ne[`limit.thing.${key}`], "string", key)
    assert.equal(typeof (en[`feature.${key}`] ?? en[`compare.row.${key}`]), "string", `row label: ${key}`)
    assert.equal(typeof (ne[`feature.${key}`] ?? ne[`compare.row.${key}`]), "string", `row label ne: ${key}`)
  }
})

test("the store: a refusal opens the one prompt, anything else does not, and closing keeps the words", () => {
  resetUpgradePrompt()
  assert.deepEqual(upgradePromptState(), { open: false, refusal: null })
  assert.equal(reportPlanRefusal({ code: "SOMETHING_ELSE" }), false)
  assert.equal(reportPlanRefusal(null), false)
  assert.equal(upgradePromptState().open, false)

  assert.equal(reportPlanRefusal(limit), true)
  assert.deepEqual([upgradePromptState().open, upgradePromptState().refusal.feature], [true, "ai_bio"])
  // A second refusal replaces the first: there is one window, never a stack.
  assert.equal(reportPlanRefusal(cap), true)
  assert.equal(upgradePromptState().refusal.feature, "links")

  closeUpgradePrompt()
  assert.deepEqual([upgradePromptState().open, upgradePromptState().refusal.feature], [false, "links"])
  const closed = upgradePromptState()
  closeUpgradePrompt()
  assert.equal(upgradePromptState(), closed, "closing twice changes nothing")
  resetUpgradePrompt()
})

test("the allowance hint beside a button: none, low at one left, nothing when there is no limit", () => {
  assert.equal(allowanceLevel({ limit: 10, remaining: 0 }), "none")
  assert.equal(allowanceLevel({ limit: 10, remaining: 1 }), "low")
  assert.equal(allowanceLevel({ limit: 10, remaining: 2 }), "ok")
  assert.equal(allowanceLevel({ limit: null, remaining: null }), "")
  assert.equal(allowanceLevel(null), "")
  assert.equal(allowanceLevel({ limit: 0, remaining: 0 }), "none")
})

/* ── The comparison table ── */

const config = {
  limits: [
    { key: "ai_bio", kind: "counter", label: "AI Bio Writer", unit: "bios per month" },
    { key: "links", kind: "cap", label: "Custom Links", unit: "links" },
  ],
  features: [{ key: "brochure_pdf", label: "Brochure PDF" }, { key: "contacts_export", label: "Contacts Export" }],
}
const free = { key: "FREE", kind: "ACCOUNT", billing: "FREE", name: "Free", limits: { ai_bio: 10, links: 3 }, features: { brochure_pdf: false, contacts_export: true } }
const pro = { key: "PRO", kind: "ACCOUNT", billing: "MONTHLY", name: "Pro", limits: { ai_bio: 100, links: null }, features: { brochure_pdf: true, contacts_export: true } }
const print = { key: "PRINT_PACK", kind: "PRODUCT", billing: "ONE_TIME", name: "Print Pack", limits: null, features: null }
const team = { key: "TEAM_STARTER", kind: "TEAM", billing: "PER_MEMBER", name: "Starter Team", limits: null, features: null }
const all = [free, print, pro, team]

test("only account plans are columns; products and team tiers are left out and said so", () => {
  assert.deepEqual(comparablePlans(all).map((p) => p.key), ["FREE", "PRO"])
  assert.deepEqual(comparablePlans(all, "teams"), [])
  assert.deepEqual(comparablePlans(null), [])
  // An account plan from an older server (no limits in the public list) cannot be compared.
  assert.deepEqual(comparablePlans([{ key: "OLD", kind: "ACCOUNT" }]), [])
  assert.deepEqual(leftOut(all, "individuals"), { products: true, teams: false })
  assert.deepEqual(leftOut(all, "teams"), { products: false, teams: true })
  assert.deepEqual(leftOut([free, pro]), { products: false, teams: false })
})

test("rows follow the server's config, with a cell per plan: numbers, no limit, ticks", () => {
  const table = compareTable(all, config)
  assert.deepEqual(table.plans.map((p) => p.key), ["FREE", "PRO"])
  assert.deepEqual(table.rows.map((r) => [r.key, r.kind, r.label]), [["ai_bio", "counter", "AI Bio Writer"], ["links", "cap", "Custom Links"], ["brochure_pdf", "feature", "Brochure PDF"], ["contacts_export", "feature", "Contacts Export"]])
  assert.deepEqual(table.rows[0].cells, [{ type: "count", count: 10, per: "month" }, { type: "count", count: 100, per: "month" }])
  assert.deepEqual(table.rows[1].cells, [{ type: "count", count: 3, per: null }, { type: "any" }])
  assert.deepEqual(table.rows[2].cells, [{ type: "no" }, { type: "yes" }])
  assert.deepEqual(table.rows[3].cells, [{ type: "yes" }, { type: "yes" }])
  assert.deepEqual(table.rows.map(rowDiffers), [true, true, true, false])
  assert.equal(hasComparison(table), true)
  // Zero is a number, not "no limit".
  assert.deepEqual(cellOf({ limits: { links: 0 }, features: {} }, { key: "links", kind: "cap" }), { type: "count", count: 0, per: null })
  // A switch the plan does not mention is on.
  assert.deepEqual(cellOf({ limits: {}, features: {} }, { key: "x", kind: "feature" }), { type: "yes" })
})

test("nothing to compare: the teams tab, no config, a failed request", () => {
  for (const table of [compareTable(all, config, "teams"), compareTable(all, null), compareTable(null, config), compareTable([print, team], config), compareTable(all, { limits: "x", features: [{}] })]) {
    assert.equal(hasComparison(table), false)
  }
})
