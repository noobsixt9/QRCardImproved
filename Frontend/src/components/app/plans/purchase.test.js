// Run with: node --test src/components/app/plans/purchase.test.js
import test from "node:test"
import assert from "node:assert/strict"
import {
  canCancel, canMarkPaid, canRejectSlip, canResume, canUploadSlip, daysLeft, includedItems, isPlanKey, planCheckoutPath,
  planFromQuery, planWords, purchaseState, startingTerm, termOf, usableMethods,
  breakdownRows, canRefund, cleanCoupon, couponProblemKey, hasDiscounts, isCouponRefusal, isRenewQuery, isYearly, noPaymentKey,
  purchaseRequest, quoteRequest, refundableAmount, refundFormErrors, refundState, renewalBanner, renewTerm,
} from "./purchase.js"

const PLAN = {
  key: "PRO", name: "Pro", name_ne: "प्रो", description: "More.", description_ne: " ",
  limits: { ai_bio: 30, links: null, gallery_photos: 12 }, features: { appointments: true, brochure_pdf: false },
  terms: [{ months: 1, unit_price: 50000, amount: 50000, saving: 0 }, { months: 12, unit_price: 40000, amount: 480000, saving: 120000 }],
}

test("a plan named in the address is only ever one that is on sale", () => {
  assert.equal(planFromQuery([PLAN], "PRO"), PLAN)
  assert.equal(planFromQuery([PLAN], " pro "), PLAN)
  for (const bad of ["FREE", "", null, undefined, "PRO<script>", "../x", "A", 7]) assert.equal(planFromQuery([PLAN], bad), null, String(bad))
  assert.equal(planFromQuery(null, "PRO"), null)
  assert.equal(isPlanKey("TEAM_STARTER"), true)
  assert.equal(isPlanKey("pro"), false)
  assert.equal(planCheckoutPath("PRO"), "/plans?plan=PRO")
  assert.equal(planCheckoutPath("x&y=1"), "/plans")
})

test("terms come from the server; the checkout starts on one month", () => {
  assert.equal(termOf(PLAN, 12).amount, 480000)
  assert.equal(termOf(PLAN, 6), null)
  assert.equal(startingTerm(PLAN).months, 1)
  assert.equal(startingTerm(PLAN, 12).months, 12)
  assert.equal(startingTerm({ terms: [{ months: 6 }] }).months, 6)
  assert.equal(startingTerm({}), null)
})

test("words: Nepali only where it is filled in", () => {
  assert.deepEqual(planWords(PLAN, false), { name: "Pro", description: "More." })
  assert.deepEqual(planWords(PLAN, true), { name: "प्रो", description: "More." })
})

test("what a plan includes follows the server's config, with no limit as null", () => {
  const config = {
    limits: [{ key: "ai_bio", kind: "counter", label: "AI Bio Writer", unit: "bios per month" }, { key: "links", kind: "cap", label: "Custom Links", unit: "links" }, { key: "card_scan", kind: "counter", label: "Scanner", unit: "scans per month" }],
    features: [{ key: "appointments", label: "Appointment Requests" }, { key: "brochure_pdf", label: "Brochure PDF" }, { key: "event_badges", label: "Event Badges" }],
  }
  assert.deepEqual(includedItems(PLAN, config).map((item) => [item.key, item.kind, item.kind === "feature" ? item.on : item.count]), [
    ["ai_bio", "counter", 30], ["links", "cap", null], ["card_scan", "counter", null],
    ["appointments", "feature", true], ["brochure_pdf", "feature", false], ["event_badges", "feature", true],
  ])
  assert.deepEqual(includedItems(PLAN, null), [])
})

test("how a purchase stands, and what can be done with it", () => {
  const pending = (extra) => ({ status: "PENDING", payment_method: "ESEWA", ...extra })
  assert.equal(purchaseState(pending()), "UNPAID")
  assert.equal(purchaseState(pending({ payment: { open: true } })), "CONFIRMING")
  assert.equal(purchaseState(pending({ payment: { status: "INITIATED" } })), "CONFIRMING")
  assert.equal(purchaseState(pending({ payment: { status: "FAILED", open: false } })), "UNPAID")
  assert.equal(purchaseState(pending({ payment_method: "BANK_TRANSFER" })), "UNPAID")
  assert.equal(purchaseState(pending({ payment_method: "BANK_TRANSFER", has_payment_proof: true })), "PROOF")
  for (const status of ["PAID", "CANCELLED", "EXPIRED"]) assert.equal(purchaseState({ status, payment_method: "ESEWA", payment: { open: true } }), status)

  assert.equal(canResume(pending()), true)
  assert.equal(canResume(pending({ payment_method: "BANK_TRANSFER" })), false)
  assert.equal(canUploadSlip(pending({ payment_method: "BANK_TRANSFER" })), true)
  assert.equal(canUploadSlip(pending()), false)
  assert.equal(canCancel(pending()), true)
  for (const status of ["PAID", "CANCELLED", "EXPIRED"]) {
    assert.equal(canResume({ status, payment_method: "ESEWA" }), false)
    assert.equal(canCancel({ status }), false)
    assert.equal(canUploadSlip({ status, payment_method: "BANK_TRANSFER" }), false)
  }
  // The admin: bank transfers only, never an online payment, never a cancelled purchase.
  assert.equal(canMarkPaid({ status: "PENDING", payment_method: "BANK_TRANSFER" }), true)
  assert.equal(canMarkPaid({ status: "EXPIRED", payment_method: "BANK_TRANSFER" }), true)
  assert.equal(canMarkPaid({ status: "CANCELLED", payment_method: "BANK_TRANSFER" }), false)
  assert.equal(canMarkPaid({ status: "PAID", payment_method: "BANK_TRANSFER" }), false)
  assert.equal(canMarkPaid({ status: "PENDING", payment_method: "KHALTI" }), false)
  assert.equal(canRejectSlip({ status: "PENDING", payment_method: "BANK_TRANSFER", has_payment_proof: true }), true)
  assert.equal(canRejectSlip({ status: "PENDING", payment_method: "BANK_TRANSFER", has_payment_proof: false }), false)
})

test("only methods that are set up are offered", () => {
  assert.deepEqual(usableMethods([{ id: "ESEWA", available: true }, { id: "KHALTI", available: false }]).map((m) => m.id), ["ESEWA"])
  assert.deepEqual(usableMethods(null), [])
})

test("days left: whole days, never negative", () => {
  const now = Date.parse("2026-11-23T06:00:00Z")
  assert.equal(daysLeft("2026-11-28T06:00:00Z", now), 5)
  assert.equal(daysLeft("2026-11-23T07:00:00Z", now), 1)
  assert.equal(daysLeft("2026-11-20T07:00:00Z", now), 0)
  assert.equal(daysLeft(null, now), null)
  assert.equal(daysLeft("nonsense", now), null)
})

/* ── Checkout: yearly billing, coupons, store credit, changing plan ───────── */

const YEARLY = { months: 12, billing_period: "YEARLY", unit_price: 40000, amount: 480000, full_amount: 600000, saving: 120000 }
const MONTHLY = { months: 1, billing_period: "MONTHLY", unit_price: 50000, amount: 50000, full_amount: 50000, saving: 0 }
const BUYABLE = { id: "plan-1", key: "PRO", terms: [MONTHLY, YEARLY] }

test("the price request carries the term, a cleaned coupon and the credit switch, never an amount", () => {
  assert.deepEqual(quoteRequest({ plan: BUYABLE, term: YEARLY }), { plan_id: "plan-1", months: 12, billing_period: "YEARLY" })
  assert.deepEqual(quoteRequest({ plan: BUYABLE, term: MONTHLY, coupon: "  save10 ", useCredit: true }), { plan_id: "plan-1", months: 1, billing_period: "MONTHLY", coupon_code: "SAVE10", use_credit: true })
  assert.equal(quoteRequest({ plan: BUYABLE, term: null }), null)
  assert.equal(quoteRequest({ plan: null, term: MONTHLY }), null)
  assert.equal(cleanCoupon("  abc  "), "ABC")
  assert.equal(cleanCoupon("x".repeat(40)).length, 20)
  assert.equal(cleanCoupon(null), "")
  assert.equal(isYearly(YEARLY), true)
  assert.equal(isYearly(MONTHLY), false)
})

test("starting a purchase sends the amount that was shown; a method only when something is owed; never a coupon that did not apply", () => {
  const quote = { amount: 430000, needs_payment: true, coupon: { code: "SAVE10", applied: true } }
  assert.deepEqual(purchaseRequest({ plan: BUYABLE, term: YEARLY, quote, method: "ESEWA", useCredit: true }), {
    plan_id: "plan-1", months: 12, billing_period: "YEARLY", coupon_code: "SAVE10", use_credit: true, expected_amount: 430000, payment_method: "ESEWA",
  })
  const refused = { amount: 480000, needs_payment: true, coupon: { code: "OLD", applied: false, problem: "COUPON_EXPIRED" } }
  assert.equal("coupon_code" in purchaseRequest({ plan: BUYABLE, term: YEARLY, quote: refused, method: "KHALTI" }), false)
  // Covered in full: no payment method is sent even if one was picked.
  const covered = purchaseRequest({ plan: BUYABLE, term: MONTHLY, quote: { amount: 0, needs_payment: false, coupon: null }, method: "ESEWA", useCredit: true })
  assert.deepEqual(covered, { plan_id: "plan-1", months: 1, billing_period: "MONTHLY", use_credit: true, expected_amount: 0 })
  assert.equal(purchaseRequest({ plan: BUYABLE, term: MONTHLY, quote: null, method: "ESEWA" }), null)
})

test("a coupon problem has its own words; anything unknown reads as not recognised", () => {
  assert.equal(couponProblemKey("COUPON_EXPIRED"), "checkout.coupon.error.COUPON_EXPIRED")
  assert.equal(couponProblemKey("COUPON_NOTHING_DUE"), "checkout.coupon.error.COUPON_NOTHING_DUE")
  for (const odd of ["", null, "SOMETHING_ELSE", "__proto__"]) assert.equal(couponProblemKey(odd), "checkout.coupon.error.COUPON_UNKNOWN")
  assert.equal(isCouponRefusal({ body: { code: "COUPON_USED_UP" } }), true)
  assert.equal(isCouponRefusal({ body: { code: "PRICE_CHANGED" } }), false)
  assert.equal(isCouponRefusal(new Error("x")), false)
})

test("the breakdown lists what came off the list price, in order, and the refund after the total", () => {
  const quote = { list_amount: 718800, proration_credit: 16633, coupon_discount: 70216, coupon: { code: "SAVE10", applied: true }, credit_used: 10000, amount: 621951 }
  assert.deepEqual(breakdownRows(quote), [
    { key: "list", amount: 718800 }, { key: "change", amount: -16633 }, { key: "coupon", amount: -70216, code: "SAVE10" }, { key: "credit", amount: -10000 }, { key: "total", amount: 621951 },
  ])
  assert.equal(breakdownRows(quote).reduce((sum, row) => (row.key === "total" ? sum : sum + row.amount), 0), 621951)
  assert.equal(hasDiscounts(quote), true)
  // A stored purchase: the code is on the row itself, and a refund is shown after the total.
  const stored = { list_amount: 50000, coupon_code: "OFF", coupon_discount: 10000, credit_used: 9900, amount: 30100, refunded_amount: 10000 }
  assert.deepEqual(breakdownRows(stored).map((row) => [row.key, row.amount]), [["list", 50000], ["coupon", -10000], ["credit", -9900], ["total", 30100], ["refunded", -10000]])
  assert.equal(breakdownRows(stored)[1].code, "OFF")
  // Nothing taken off: the list price and the total, and no discount to speak of.
  const plain = { list_amount: 50000, amount: 50000, proration_credit: 0, coupon_discount: 0, credit_used: 0, refunded_amount: 0 }
  assert.deepEqual(breakdownRows(plain).map((row) => row.key), ["list", "total"])
  assert.equal(hasDiscounts(plain), false)
  // A purchase from before discounts existed has no list price of its own.
  assert.deepEqual(breakdownRows({ amount: 480000 }), [{ key: "list", amount: 480000 }, { key: "total", amount: 480000 }])
  assert.deepEqual(breakdownRows(null), [])
  assert.equal(noPaymentKey("NONE"), "checkout.method.none")
  assert.equal(noPaymentKey("ESEWA"), "")
})

test("refunds: how much is left to refund, and the admin's form", () => {
  const paid = { status: "PAID", amount: 30100, refunded_amount: 0 }
  assert.equal(refundState(paid), "none")
  assert.equal(refundableAmount(paid), 30100)
  assert.equal(canRefund(paid), true)
  const part = { ...paid, refunded_amount: 10000 }
  assert.deepEqual([refundState(part), refundableAmount(part), canRefund(part)], ["part", 20100, true])
  const full = { ...paid, refunded_amount: 30100 }
  assert.deepEqual([refundState(full), refundableAmount(full), canRefund(full)], ["full", 0, false])
  // Not paid, or paid Rs. 0 (covered by credit or a coupon): nothing to refund.
  assert.equal(canRefund({ status: "PENDING", amount: 30100, refunded_amount: 0 }), false)
  assert.equal(canRefund({ status: "PAID", amount: 0, refunded_amount: 0 }), false)

  assert.deepEqual(refundFormErrors(part, { amountPaisa: 20100, note: "Sent by eSewa" }), {})
  assert.ok(refundFormErrors(part, { amountPaisa: 20101, note: "Sent by eSewa" }).amount)
  assert.ok(refundFormErrors(part, { amountPaisa: null, note: "Sent by eSewa" }).amount)
  assert.ok(refundFormErrors(part, { amountPaisa: 0, note: "Sent by eSewa" }).amount)
  assert.ok(refundFormErrors(part, { amountPaisa: 100, note: " abc " }).note)
})

test("the renewal banner: ends on a day with Renew, or ended; a renewal starts on the term last paid for", () => {
  const ending = renewalBanner({ state: "ending", plan_key: "PRO", plan_name: "Pro", date: "2026-11-30T17:15:00.000Z", days_left: 7, can_renew: true })
  assert.deepEqual([ending.titleKey, ending.bodyKey, ending.canRenew, ending.planKey, ending.days], ["renew.ending.title", "renew.ending.body", true, "PRO", 7])
  assert.equal(renewalBanner({ state: "ending", plan_key: "PRO", date: "2026-11-24T00:00:00Z", days_left: 1, can_renew: true }).titleKey, "renew.ending.title.tomorrow")
  assert.equal(renewalBanner({ state: "ending", plan_key: "PRO", date: "2026-11-23T20:00:00Z", days_left: 0, can_renew: true }).titleKey, "renew.ending.title.today")
  const ended = renewalBanner({ state: "ended", plan_key: "PRO", plan_name: "Pro", date: "2026-11-20T00:00:00Z", days_left: 0, can_renew: false })
  assert.deepEqual([ended.titleKey, ended.bodyKey, ended.canRenew], ["renew.ended.title", "renew.ended.bodyNoRenew", false])
  // A plan key that is not one is never put into a link.
  assert.equal(renewalBanner({ state: "ending", plan_key: "x&y=1", date: "2026-11-30T00:00:00Z", days_left: 3, can_renew: true }).canRenew, false)
  for (const none of [null, undefined, {}, { state: "active", date: "2026-11-30T00:00:00Z" }, { state: "ending" }]) assert.equal(renewalBanner(none), null)

  assert.equal(isRenewQuery("1"), true)
  for (const no of ["0", "", null, "yes"]) assert.equal(isRenewQuery(no), false)
  const history = [{ status: "CANCELLED", plan: { id: "plan-1" }, months: 1 }, { status: "PAID", plan: { id: "plan-1" }, months: 12 }, { status: "PAID", plan: { id: "plan-1" }, months: 1 }]
  assert.equal(renewTerm(BUYABLE, history).months, 12)
  assert.equal(renewTerm(BUYABLE, [{ status: "PAID", plan: { id: "plan-1" }, months: 6 }]).months, 1) // six months is no longer on sale
  assert.equal(renewTerm(BUYABLE, []).months, 1)
})
