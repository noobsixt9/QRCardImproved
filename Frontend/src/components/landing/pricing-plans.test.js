/*
 * Run with: node --test src/components/landing/pricing-plans.test.js
 * The pricing section's data rules: the fallback, tabs, prices, wording and button targets.
 */
import test from "node:test"
import assert from "node:assert/strict"
import en from "../../i18n/landing.en.js"
import ne from "../../i18n/landing.ne.js"
import { surfaceOfPath } from "../../config/surface-routes.js"
import {
  annualSaving, anyComingSoon, audiencesOf, checkoutPath, fallbackPlans, hasAnnualToggle, hrefOf, isPurchasable, isSitePage, periodKeyOf, planText, plansFor,
  priceOf, resolvePlans, rupees,
} from "./pricing-plans.js"

const fallback = fallbackPlans(en, ne)
const live = [
  { key: "A", kind: "ACCOUNT", billing: "MONTHLY", name: "Plus", description: "More.", price_monthly: 29900, price_yearly: 24900, badge: null, marketing: { features_en: ["One"], cta_en: "Buy", cta_href: "/printing-order" } },
]

test("a failed request, an empty list or junk gives the built-in plans; a real list is used as it is", () => {
  for (const answer of [null, undefined, [], "oops", {}, [null, 5, { key: "X" }, { key: "X", name: "X", kind: "OTHER" }]]) {
    const result = resolvePlans(answer, fallback)
    assert.equal(result.source, "fallback", JSON.stringify(answer))
    assert.equal(result.plans, fallback)
  }
  const result = resolvePlans(live, fallback)
  assert.deepEqual([result.source, result.plans], ["live", live])
  // Unusable rows are dropped; the rest still counts as live.
  assert.deepEqual(resolvePlans([null, ...live], fallback).plans, live)
})

test("the fallback is the six plans the page always showed, in both languages", () => {
  assert.deepEqual(fallback.map((p) => [p.key, p.kind, p.billing, p.badge]), [
    ["FREE", "ACCOUNT", "FREE", null],
    ["PRINT_PACK", "PRODUCT", "ONE_TIME", "BEST_VALUE"],
    ["PRO", "ACCOUNT", "MONTHLY", "COMING_SOON"],
    ["TEAM_STARTER", "TEAM", "PER_MEMBER", "COMING_SOON"],
    ["TEAM_GROWTH", "TEAM", "PER_MEMBER", "COMING_SOON"],
    ["TEAM_ENTERPRISE", "TEAM", "CUSTOM", "COMING_SOON"],
  ])
  for (const plan of fallback) {
    const [e, n] = [planText(plan, false), planText(plan, true)]
    assert.ok(e.name && e.description && e.cta && e.features.length >= 5, plan.key)
    assert.ok(n.name && n.description && n.cta && n.features.length === e.features.length, plan.key)
    assert.notEqual(n.description, e.description)
  }
  assert.deepEqual(plansFor(fallback, "individuals").map((p) => priceOf(p)), ["Rs. 0", "Rs. 799", "Rs. 199"])
  assert.deepEqual(plansFor(fallback, "teams").map((p) => priceOf(p)), ["Rs. 149", "Rs. 249", null])
  // What the Annual toggle showed before: 20% off, rounded.
  assert.deepEqual(plansFor(fallback, "teams").map((p) => priceOf(p, true)), ["Rs. 119", "Rs. 199", null])
  assert.equal(annualSaving(plansFor(fallback, "teams")), 20)
})

test("tabs and toggles are only there when they have something to switch", () => {
  assert.deepEqual(audiencesOf(fallback), ["individuals", "teams"])
  assert.deepEqual(audiencesOf(fallback.filter((p) => p.kind !== "TEAM")), ["individuals"])
  assert.deepEqual(audiencesOf(fallback.filter((p) => p.kind === "TEAM")), ["teams"])
  assert.equal(hasAnnualToggle(plansFor(fallback, "individuals")), false)
  assert.equal(hasAnnualToggle(plansFor(fallback, "teams")), true)
  assert.equal(hasAnnualToggle(live), true)
  // The same figure for both, or none: no toggle. Different savings: a toggle, but no "-N%".
  const same = [{ ...live[0], price_yearly: 29900 }, { ...live[0], price_yearly: 0 }, { ...live[0], billing: "ONE_TIME" }]
  assert.equal(hasAnnualToggle(same), false)
  assert.equal(annualSaving(same), 0)
  assert.equal(annualSaving([live[0], { ...live[0], price_yearly: 14950 }]), 0)
  assert.equal(annualSaving([{ ...live[0], price_yearly: 39900 }]), 0)
  assert.equal(anyComingSoon(plansFor(fallback, "individuals")), true)
  assert.equal(anyComingSoon(live), false)
})

test("prices and period wording follow the billing", () => {
  assert.equal(rupees(79900), "Rs. 799")
  assert.equal(rupees(120000), "Rs. 1,200")
  assert.equal(rupees(9950), "Rs. 99.50")
  const plan = (billing, extra = {}) => ({ key: "P", kind: "ACCOUNT", name: "P", billing, price_monthly: 19900, price_yearly: 15900, ...extra })
  assert.deepEqual([priceOf(plan("FREE")), periodKeyOf(plan("FREE"))], ["Rs. 0", "pricing.period.forever"])
  assert.deepEqual([priceOf(plan("ONE_TIME"), true), periodKeyOf(plan("ONE_TIME"), true)], ["Rs. 199", "pricing.period.oneTime"])
  assert.deepEqual([priceOf(plan("MONTHLY")), periodKeyOf(plan("MONTHLY"))], ["Rs. 199", "pricing.period.perMonth"])
  assert.deepEqual([priceOf(plan("MONTHLY"), true), periodKeyOf(plan("MONTHLY"), true)], ["Rs. 159", "pricing.period.perMonthAnnual"])
  assert.deepEqual([priceOf(plan("PER_MEMBER"), true), periodKeyOf(plan("PER_MEMBER"), true)], ["Rs. 159", "pricing.period.memberMonthAnnual"])
  assert.deepEqual([priceOf(plan("PER_MEMBER", { price_yearly: 0 }), true), periodKeyOf(plan("PER_MEMBER", { price_yearly: 0 }), true)], ["Rs. 199", "pricing.period.memberMonth"])
  assert.deepEqual([priceOf(plan("CUSTOM")), periodKeyOf(plan("CUSTOM"))], [null, null])
  // Every period key the page can ask for exists in both dictionaries.
  for (const key of ["forever", "oneTime", "perMonth", "perMonthAnnual", "memberMonth", "memberMonthAnnual"]) {
    assert.ok(en[`pricing.period.${key}`] && ne[`pricing.period.${key}`], key)
  }
})

test("words: Nepali when the page is in Nepali and the field is filled, otherwise English", () => {
  const plan = { name: "Plus", description: "More.", marketing: { name_ne: "प्लस", description_ne: " ", features_en: ["One", "", 5], features_ne: [], cta_en: "Buy", cta_ne: "किन्नुहोस्" } }
  assert.deepEqual(planText(plan, false), { name: "Plus", description: "More.", features: ["One"], cta: "Buy" })
  assert.deepEqual(planText(plan, true), { name: "प्लस", description: "More.", features: ["One"], cta: "किन्नुहोस्" })
  assert.deepEqual(planText({ name: "Bare" }, true), { name: "Bare", description: "", features: [], cta: "" })
})

test("button targets: in-app only, and Coming Soon keeps leading to sign-up or the free plan", () => {
  const visitor = { loggedIn: false, href: "/register" }
  const member = { loggedIn: true, href: "/dashboard" }
  const plan = (kind, badge, cta_href) => ({ kind, badge, marketing: { cta_href } })
  // Exactly what the page did before, for every built-in plan.
  for (const p of fallback) {
    assert.equal(hrefOf(p, visitor), "/register", p.key)
    assert.equal(hrefOf(p, member), p.kind === "TEAM" ? "/register" : "/dashboard", p.key)
  }
  assert.equal(hrefOf(plan("PRODUCT", "BEST_VALUE", "/printing-order"), visitor), "/printing-order")
  assert.equal(hrefOf(plan("PRODUCT", "COMING_SOON", "/printing-order"), member), "/dashboard")
  assert.equal(hrefOf(plan("TEAM", "COMING_SOON", "/printing-order"), member), "/register")
  assert.equal(hrefOf(plan("TEAM", null, "/team"), member), "/team")
  for (const bad of ["https://evil.example", "//evil.example", "javascript:alert(1)", "/\\evil", "", undefined, 7]) {
    assert.equal(hrefOf(plan("PRODUCT", null, bad), visitor), "/register", String(bad))
    assert.equal(hrefOf(plan("PRODUCT", null, bad), member), "/dashboard", String(bad))
  }
})

test("a plan a visitor can buy opens its checkout in the app; every other plan leads where it always did", () => {
  const visitor = { loggedIn: false, href: "/register" }
  const member = { loggedIn: true, href: "/dashboard" }
  const pro = { key: "PRO", kind: "ACCOUNT", billing: "MONTHLY", price_monthly: 19900, price_yearly: 0, badge: null, marketing: { cta_href: "/register" } }
  assert.equal(isPurchasable(pro), true)
  assert.equal(hrefOf(pro, visitor), "/plans?plan=PRO")
  assert.equal(hrefOf(pro, member), "/plans?plan=PRO")
  assert.equal(hrefOf({ ...pro, badge: "BEST_VALUE", marketing: {} }, visitor), "/plans?plan=PRO")
  // An admin's own target for the card still wins.
  assert.equal(hrefOf({ ...pro, marketing: { cta_href: "/printing-order" } }, visitor), "/printing-order")

  // Not on sale: Coming Soon, free, no price, a product, a team tier, custom billing.
  for (const change of [{ badge: "COMING_SOON" }, { billing: "FREE", price_monthly: 0 }, { price_monthly: 0 }, { kind: "PRODUCT", billing: "ONE_TIME" }, { kind: "TEAM", billing: "PER_MEMBER" }, { billing: "CUSTOM" }, { price_monthly: "199" }]) {
    const plan = { ...pro, ...change }
    assert.equal(isPurchasable(plan), false, JSON.stringify(change))
    assert.equal(hrefOf(plan, visitor), "/register", JSON.stringify(change))
    assert.equal(hrefOf(plan, member), plan.kind === "TEAM" ? "/register" : "/dashboard", JSON.stringify(change))
  }
  // The built-in plans: Pro is Coming Soon there, so none of them is for sale.
  assert.equal(fallback.some(isPurchasable), false)
  // A key that is not a plan key never reaches the address.
  assert.equal(checkoutPath({ key: "A&next=//evil" }), "/plans")
  assert.equal(hrefOf({ ...pro, key: "x y" }, visitor), "/plans")
})

test("a button aimed at a page of the site (the Contact page) goes there on every plan, Coming Soon included", () => {
  const visitor = { loggedIn: false, href: "/register" }
  const member = { loggedIn: true, href: "/dashboard" }
  const plan = (kind, badge, cta_href, more = {}) => ({ key: "K", kind, billing: "CUSTOM", name: "K", price_monthly: 0, price_yearly: 0, badge, marketing: { cta_href }, ...more })
  for (const who of [visitor, member]) {
    // "Talk to Us" on the Enterprise tier and "Join the Waitlist" on a Coming Soon plan.
    assert.equal(hrefOf(plan("TEAM", "COMING_SOON", "/contact?topic=teams"), who), "/contact?topic=teams")
    assert.equal(hrefOf(plan("TEAM", null, "/contact?topic=teams"), who), "/contact?topic=teams")
    assert.equal(hrefOf(plan("ACCOUNT", "COMING_SOON", "/contact?topic=sales"), who), "/contact?topic=sales")
    assert.equal(hrefOf(plan("PRODUCT", "BEST_VALUE", "/contact"), who), "/contact")
    assert.equal(hrefOf(plan("ACCOUNT", null, "/blog/qr-tips", { billing: "MONTHLY", price_monthly: 19900 }), who), "/blog/qr-tips")
  }
  // The address resolves to the SITE surface, so the button never leaves for the app address.
  assert.equal(surfaceOfPath(hrefOf(plan("TEAM", "COMING_SOON", "/contact?topic=teams"), visitor)), "site")
  assert.equal(isSitePage("/contact?topic=teams"), true)
  assert.equal(isSitePage("/contact#form"), true)
  // App pages, the landing page itself and unknown paths are not "site pages": the older rules apply.
  for (const path of ["/register", "/plans", "/team", "/", "/?x=1", "/nowhere", "/contacts", "/contact-us", "//evil.example/contact"]) assert.equal(isSitePage(path), false, path)
  assert.equal(hrefOf(plan("TEAM", "COMING_SOON", "/team"), member), "/register")
  assert.equal(hrefOf(plan("TEAM", "COMING_SOON", "//evil.example/contact"), visitor), "/register")
})
