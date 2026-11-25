/*
 * Run with: node --test src/components/app/admin/plan-admin.test.js
 * The admin Plans page's own form checks, wording and Nepal-time helpers.
 */
import test from "node:test"
import assert from "node:assert/strict"
import {
  checkPlanForm, endOfNepalDay, limitText, nepalDate, nepalDateInput, periodLabel, planErrorField, planForm,
  isInAppPath, kindFilters, movedOrder, planReasonText, previewPlan, priceSummary, priceToPaisa, recentPeriods,
} from "./plan-admin.js"

const config = {
  limits: [
    { key: "ai_bio", kind: "counter", label: "AI Bio Writer", unit: "bios per month" },
    { key: "gallery_photos", kind: "cap", ceiling: 8, label: "Gallery Photos", unit: "photos" },
    { key: "links", kind: "cap", ceiling: null, label: "Custom Links", unit: "links" },
  ],
  features: [{ key: "appointments", label: "Appointment Requests" }, { key: "brochure_pdf", label: "Brochure PDF" }],
  cta_targets: [{ href: "/register", label: "Sign Up" }, { href: "/printing-order", label: "Order Cards" }, { href: "/", label: "Contact" }],
  kinds: [{ key: "ACCOUNT", plural: "Account Plans" }, { key: "PRODUCT", plural: "Products" }, { key: "TEAM", plural: "Team Tiers" }],
  billings: [{ key: "FREE", label: "Free" }, { key: "ONE_TIME", label: "One-Time" }, { key: "MONTHLY", label: "Monthly" }, { key: "PER_MEMBER", label: "Per Member" }, { key: "CUSTOM", label: "Custom" }],
}

test("the form starts from the plan, and an empty limit is a switched-off one", () => {
  const blank = planForm(config, null)
  assert.deepEqual(blank.limits.ai_bio, { unlimited: true, value: "" })
  assert.deepEqual(blank.features, { appointments: true, brochure_pdf: true })

  const form = planForm(config, {
    key: "PRO", name: "Pro", description: "", price_monthly: 49900, price_yearly: 0,
    limits: { ai_bio: 0, gallery_photos: 4 }, resolved_features: { appointments: false, brochure_pdf: true },
  })
  assert.deepEqual(form.limits, { ai_bio: { unlimited: false, value: "0" }, gallery_photos: { unlimited: false, value: "4" }, links: { unlimited: true, value: "" } })
  assert.deepEqual([form.price_monthly, form.price_yearly], ["499", ""])
  assert.deepEqual(form.features, { appointments: false, brochure_pdf: true })
})

test("checking the form: key, name, prices, whole numbers and the product's ceiling", () => {
  const good = { ...planForm(config, null), key: " pro ", name: " Pro ", price_monthly: "1,200", price_yearly: "" }
  good.limits = { ai_bio: { unlimited: false, value: "10" }, gallery_photos: { unlimited: false, value: "8" }, links: { unlimited: true, value: "99" } }
  assert.deepEqual(checkPlanForm(good, config, { editing: false }).payload, {
    key: "PRO", name: "Pro", description: null, price_monthly: 120000, price_yearly: 0,
    kind: "ACCOUNT", billing: "MONTHLY", badge: null, show_on_landing: false,
    limits: { ai_bio: 10, gallery_photos: 8 }, features: { appointments: true, brochure_pdf: true },
    marketing: { name_ne: "", description_ne: "", features_en: [], features_ne: [], cta_en: "", cta_ne: "", cta_href: "/register" },
  })
  // Editing never sends the key.
  assert.equal("key" in checkPlanForm({ ...good, key: "" }, config, { editing: true }).payload, false)

  const errorsOf = (changes, limits = {}) => checkPlanForm({ ...good, ...changes, limits: { ...good.limits, ...limits } }, config, { editing: false }).errors || {}
  assert.ok(errorsOf({ key: "1x" }).key)
  assert.ok(errorsOf({ name: "  " }).name)
  assert.ok(errorsOf({ price_monthly: "abc" }).price_monthly)
  assert.ok(errorsOf({ price_yearly: "-5" }).price_yearly)
  assert.match(errorsOf({}, { gallery_photos: { unlimited: false, value: "9" } })["limit.gallery_photos"], /At most 8/)
  assert.ok(errorsOf({}, { ai_bio: { unlimited: false, value: "" } })["limit.ai_bio"])
  assert.ok(errorsOf({}, { ai_bio: { unlimited: false, value: "1.5" } })["limit.ai_bio"])
  assert.ok(errorsOf({}, { ai_bio: { unlimited: false, value: "100001" } })["limit.ai_bio"])
  assert.ok(errorsOf({}, { links: { unlimited: false, value: "1001" } })["limit.links"])
})

test("prices in rupees become paisa", () => {
  assert.equal(priceToPaisa(""), 0)
  assert.equal(priceToPaisa("499"), 49900)
  assert.equal(priceToPaisa("499.5"), 49950)
  assert.equal(priceToPaisa("1,200"), 120000)
  assert.equal(priceToPaisa("12.345"), null)
  assert.equal(priceToPaisa("free"), null)
})

test("wording: limits, the reason for the effective plan, and where a refusal belongs", () => {
  assert.equal(limitText(config.limits[0], 10), "10 bios per month")
  assert.equal(limitText(config.limits[0], null), "No limit")
  assert.equal(limitText(config.limits[1], 8), "Up to 8 photos")
  assert.equal(limitText(config.limits[2], null), "No limit")

  const view = (source, reason, assigned = null) => ({ effective: { source, reason }, assigned })
  assert.equal(planReasonText(view("assigned", "assigned")), "Assigned")
  assert.equal(planReasonText(view("default", "none")), "Default plan")
  assert.equal(planReasonText(view("default", "expired", { name: "Pro" })), "Pro expired · default plan")
  assert.equal(planReasonText(view("default", "inactive", { name: "Pro" })), "Pro inactive · default plan")
  assert.equal(planReasonText(view("fallback", "none")), "No plan, no limits")

  assert.equal(planErrorField({ body: { code: "KEY_TAKEN" } }), "key")
  assert.equal(planErrorField({ body: { errors: [{ field: "limits.gallery_photos" }] } }), "limit.gallery_photos")
  assert.equal(planErrorField({ body: { errors: [{ field: "name" }] } }), "name")
  assert.equal(planErrorField({ body: { code: "PLAN_IN_USE" } }), "")
})

test("months and days are Nepal's", () => {
  assert.equal(periodLabel("2026-11"), "November 2026")
  assert.deepEqual(recentPeriods("2026-02", 4), ["2026-02", "2026-01", "2025-12", "2025-11"])
  assert.deepEqual(recentPeriods("", 4), [])
  // The last day chosen runs to the end of that day in Nepal (18:14:59 UTC).
  assert.equal(endOfNepalDay("2026-12-31"), "2026-12-31T18:14:59.000Z")
  assert.equal(endOfNepalDay(""), null)
  assert.equal(nepalDateInput("2026-12-31T18:14:59.000Z"), "2026-12-31")
  assert.equal(nepalDateInput("2026-12-31T18:15:00.000Z"), "2027-01-01")
  assert.equal(nepalDate("2026-11-30T18:15:00.000Z"), "1 December 2026")
})

test("kinds, billing and the landing page text in the form", () => {
  // A new product or team tier starts as a pricing entry: shown on the landing page, with fitting billing.
  assert.deepEqual([planForm(config, null, "PRODUCT").billing, planForm(config, null, "PRODUCT").show_on_landing], ["ONE_TIME", true])
  assert.deepEqual([planForm(config, null, "TEAM").billing, planForm(config, null).show_on_landing], ["PER_MEMBER", false])

  const stored = {
    key: "TEAM_STARTER", name: "Starter Team", kind: "TEAM", billing: "PER_MEMBER", badge: "COMING_SOON", show_on_landing: true, sort_order: 3,
    price_monthly: 14900, price_yearly: 11900, limits: {}, resolved_features: {},
    marketing: { name_ne: "स्टार्टर टिम", description_ne: "", features_en: ["Up to 10 members"], features_ne: ["10 जनासम्म सदस्य"], cta_en: "Join", cta_ne: "", cta_href: "/team" },
  }
  const form = planForm(config, stored)
  assert.deepEqual([form.kind, form.billing, form.badge, form.sort_order, form.cta_href, form.cta_custom], ["TEAM", "PER_MEMBER", "COMING_SOON", "3", "/team", true])
  assert.equal(planForm(config, { ...stored, marketing: { cta_href: "/printing-order" } }).cta_custom, false)

  // A pricing entry sends no limits or switches, whatever the form still holds.
  form.limits.ai_bio = { unlimited: false, value: "not a number" }
  form.features_en = [" Up to 10 members ", "", "One shared design"]
  const { payload } = checkPlanForm(form, config, { editing: true })
  assert.deepEqual([payload.limits, payload.features, payload.kind, payload.badge, payload.sort_order], [{}, {}, "TEAM", "COMING_SOON", 3])
  assert.deepEqual(payload.marketing.features_en, ["Up to 10 members", "One shared design"])
  assert.deepEqual([payload.price_monthly, payload.price_yearly], [14900, 11900])

  const errorsOf = (changes) => checkPlanForm({ ...form, ...changes }, config, { editing: true }).errors || {}
  // A figure the billing does not use is not sent, whatever the (disabled) box still holds.
  const pricesFor = (billing) => { const { payload: p } = checkPlanForm({ ...form, billing }, config, { editing: true }); return [p.price_monthly, p.price_yearly] }
  assert.deepEqual(pricesFor("FREE"), [0, 0])
  assert.deepEqual(pricesFor("CUSTOM"), [0, 0])
  assert.deepEqual(pricesFor("ONE_TIME"), [14900, 0])
  assert.deepEqual(pricesFor("MONTHLY"), [14900, 11900])
  assert.deepEqual(errorsOf({ billing: "FREE", price_monthly: "abc" }), {})
  assert.ok(errorsOf({ price_yearly: "abc" }).price_yearly)
  assert.ok(errorsOf({ sort_order: "1000" }).sort_order)
  assert.ok(errorsOf({ sort_order: "-1" }).sort_order)
  assert.ok(errorsOf({ features_ne: Array(9).fill("line") }).features_ne)
  assert.ok(errorsOf({ features_en: ["x".repeat(81)] }).features_en)
  assert.ok(errorsOf({ description_ne: "x".repeat(161) }).description_ne)
  for (const bad of ["https://evil.example", "//evil.example", "javascript:alert(1)", "register", ""]) {
    assert.ok(errorsOf({ cta_href: bad }).cta_href, bad)
    assert.equal(isInAppPath(bad), false, bad)
  }
  assert.equal(isInAppPath("/printing-order"), true)

  assert.equal(planErrorField({ body: { errors: [{ field: "marketing.cta_href" }] } }), "cta_href")
  assert.equal(planErrorField({ body: { errors: [{ field: "marketing.features_ne.2" }] } }), "features_ne")
  assert.equal(planErrorField({ body: { code: "FREE_HAS_PRICE" } }), "price_monthly")
})

test("the preview is the plan as the landing page would receive it", () => {
  const form = { ...planForm(config, null, "PRODUCT"), name: " Print Pack ", price_monthly: "799", badge: "BEST_VALUE", features_en: ["100 cards", " "], cta_en: "Order Cards" }
  assert.deepEqual(previewPlan(form), {
    key: "PREVIEW", kind: "PRODUCT", billing: "ONE_TIME", name: "Print Pack", description: "", price_monthly: 79900, price_yearly: 0, badge: "BEST_VALUE",
    marketing: { name_ne: "", description_ne: "", features_en: ["100 cards"], features_ne: [], cta_en: "Order Cards", cta_ne: "", cta_href: "/register" },
  })
  assert.equal(previewPlan({ ...form, name: "", price_monthly: "abc", badge: "none" }).price_monthly, 0)
  assert.deepEqual([previewPlan({ ...form, name: "", badge: "none" }).name, previewPlan({ ...form, badge: "none" }).badge], ["Plan Name", null])
})

test("moving an entry swaps it with its neighbour on screen and leaves the rest in place", () => {
  const all = ["free", "pack", "pro", "starter", "growth"].map((id) => ({ id, kind: id === "pack" ? "PRODUCT" : ["starter", "growth"].includes(id) ? "TEAM" : "ACCOUNT" }))
  assert.deepEqual(movedOrder(all, all, "pro", -1), ["free", "pro", "pack", "starter", "growth"])
  assert.deepEqual(movedOrder(all, all, "pro", 1), ["free", "pack", "starter", "pro", "growth"])
  assert.equal(movedOrder(all, all, "free", -1), null)
  assert.equal(movedOrder(all, all, "growth", 1), null)
  // Filtered to account plans: Pro moves above Free, and the product between them stays where it was.
  const accounts = all.filter((p) => p.kind === "ACCOUNT")
  assert.deepEqual(movedOrder(all, accounts, "pro", -1), ["pro", "pack", "free", "starter", "growth"])
  assert.equal(movedOrder(all, accounts, "pro", 1), null)
  assert.equal(movedOrder(all, accounts, "missing", 1), null)

  assert.deepEqual(kindFilters(config.kinds, all).map((f) => [f.value, f.count]), [["ALL", 5], ["ACCOUNT", 2], ["PRODUCT", 1], ["TEAM", 2]])
})

test("how a price reads on an admin card", () => {
  const plan = (billing, price_monthly, price_yearly = 0) => ({ billing, price_monthly, price_yearly })
  assert.deepEqual(priceSummary(plan("FREE", 0), config.billings), { main: "Rs. 0", note: "Free" })
  assert.deepEqual(priceSummary(plan("ONE_TIME", 79900), config.billings), { main: "Rs. 799", note: "One-Time" })
  assert.deepEqual(priceSummary(plan("MONTHLY", 19900), config.billings), { main: "Rs. 199 / month", note: "No annual figure" })
  assert.deepEqual(priceSummary(plan("PER_MEMBER", 14900, 11900), config.billings), { main: "Rs. 149 per member / month", note: "Rs. 119 per member / month when billed annually" })
  assert.deepEqual(priceSummary(plan("CUSTOM", 0), config.billings), { main: "Custom", note: "No figure is shown" })
  assert.equal(priceSummary(plan("MONTHLY", 0), config.billings).main, "No price set")
})
