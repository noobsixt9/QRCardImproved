/*
 * Buying a plan: small rules shared by the Plans & Billing page, the payment return page and
 * the admin's purchases list. Everything here is a plain function over what the server sent
 * (GET /plans/purchasable, a purchase); no price is ever worked out in the browser.
 */

export const ONLINE_METHODS = ["ESEWA", "KHALTI"]

/** A plan key as the server writes it. Anything else in an address is ignored. */
const PLAN_KEY = /^[A-Z][A-Z0-9_]{1,23}$/
export const isPlanKey = (value) => typeof value === "string" && PLAN_KEY.test(value)

/** The app path that opens the checkout for one plan: where the landing page's buttons lead. */
export const planCheckoutPath = (key) => (isPlanKey(key) ? `/plans?plan=${key}` : "/plans")

/** The plan a `?plan=` value names, among the plans on sale. Case does not matter. Null when there is none. */
export function planFromQuery(plans, value) {
  const key = String(value || "").trim().toUpperCase()
  if (!isPlanKey(key) || !Array.isArray(plans)) return null
  return plans.find((plan) => plan.key === key) || null
}

/** One term of a plan ({ months, unit_price, amount, full_amount, saving }), or null. */
export const termOf = (plan, months) => plan?.terms?.find((term) => term.months === months) || null

/** The term a checkout starts on: the one asked for, else one month, else the first on offer. */
export const startingTerm = (plan, months) => termOf(plan, months) || termOf(plan, 1) || plan?.terms?.[0] || null

/** A plan's name and description in the reader's language (the Nepali fields when they are filled in). */
export function planWords(plan, isNepali) {
  const pick = (ne, en) => (isNepali && typeof ne === "string" && ne.trim() ? ne : en || "")
  return { name: pick(plan?.name_ne, plan?.name), description: pick(plan?.description_ne, plan?.description) }
}

/**
 * What a plan includes, in the order of the server's config, ready to be put into words:
 *   { key, kind: "counter" | "cap", count }   count null = no limit
 *   { key, kind: "feature", on }
 * `label` and `unit` are the server's English words, used when the page has none of its own.
 */
export function includedItems(plan, config) {
  const limits = (config?.limits || []).map((limit) => {
    const value = plan?.limits?.[limit.key]
    return { key: limit.key, kind: limit.kind, count: Number.isInteger(value) ? value : null, label: limit.label, unit: limit.unit }
  })
  const features = (config?.features || []).map((feature) => ({ key: feature.key, kind: "feature", on: plan?.features?.[feature.key] !== false, label: feature.label }))
  return [...limits, ...features]
}

/**
 * How a purchase stands, for its badge and buttons:
 * PAID | CONFIRMING (an online payment was started and the provider has not said how it ended)
 * | PROOF (bank transfer, slip uploaded, waiting to be checked) | UNPAID (pending, nothing sent yet)
 * | CANCELLED | EXPIRED.
 */
export function purchaseState(purchase) {
  if (!purchase) return "UNPAID"
  if (purchase.status !== "PENDING") return ["PAID", "CANCELLED", "EXPIRED"].includes(purchase.status) ? purchase.status : "CANCELLED"
  if (purchase.payment_method === "BANK_TRANSFER") return purchase.has_payment_proof ? "PROOF" : "UNPAID"
  return purchase.payment?.open === true || purchase.payment?.status === "INITIATED" ? "CONFIRMING" : "UNPAID"
}

/** Badge variant and text key (`plans` namespace) of each state; `label` is the English, for the admin panel. */
export const PURCHASE_STATE = {
  PAID: { variant: "default", labelKey: "purchase.state.PAID", label: "Paid" },
  CONFIRMING: { variant: "secondary", labelKey: "purchase.state.CONFIRMING", label: "Confirming" },
  PROOF: { variant: "secondary", labelKey: "purchase.state.PROOF", label: "Slip Uploaded" },
  UNPAID: { variant: "destructive", labelKey: "purchase.state.UNPAID", label: "Awaiting Payment" },
  CANCELLED: { variant: "outline", labelKey: "purchase.state.CANCELLED", label: "Cancelled" },
  EXPIRED: { variant: "outline", labelKey: "purchase.state.EXPIRED", label: "Expired" },
}

export const isOnline = (purchase) => ONLINE_METHODS.includes(purchase?.payment_method)
export const canResume = (purchase) => purchase?.status === "PENDING" && isOnline(purchase)
export const canUploadSlip = (purchase) => purchase?.status === "PENDING" && purchase.payment_method === "BANK_TRANSFER"
export const canCancel = (purchase) => purchase?.status === "PENDING"
/** An admin may mark these paid by hand: bank transfers that are pending, or expired while the buyer was at the bank. */
export const canMarkPaid = (purchase) => purchase?.payment_method === "BANK_TRANSFER" && (purchase.status === "PENDING" || purchase.status === "EXPIRED")
export const canRejectSlip = (purchase) => purchase?.status === "PENDING" && purchase.payment_method === "BANK_TRANSFER" && Boolean(purchase.has_payment_proof)

/** The payment methods a plan can be bought with: those that are set up, in the server's order. */
export const usableMethods = (methods) => (Array.isArray(methods) ? methods.filter((method) => method.available) : [])

/** Whole days from now until `value` (0 when it is today or past), or null without a date. */
export function daysLeft(value, now = Date.now()) {
  if (!value) return null
  const ms = new Date(value).getTime() - now
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms / (24 * 60 * 60 * 1000))) : null
}

/* ── Checkout: yearly billing, coupons, store credit, changing plan (round 9) ─────────────── */

/** Stored as the method of a purchase that needed no payment (covered by credit, a coupon or the change credit). */
export const NO_PAYMENT = "NONE"

/** The text key (`plans` namespace) of a purchase's payment method when it has none; "" otherwise. */
export const noPaymentKey = (method) => (method === NO_PAYMENT ? "checkout.method.none" : "")

/** True for the yearly term: twelve months at the plan's yearly price. */
export const isYearly = (term) => term?.billing_period === "YEARLY"

/** A typed coupon code as it is sent: trimmed, upper case, at most 20 characters. "" when nothing was typed. */
export const cleanCoupon = (value) => String(value ?? "").trim().toUpperCase().slice(0, 20)

/** What the server is asked to price (POST /plans/quote): the plan, the term, the coupon and the credit switch. */
export function quoteRequest({ plan, term, coupon = "", useCredit = false }) {
  if (!plan?.id || !term) return null
  const code = cleanCoupon(coupon)
  return {
    plan_id: plan.id,
    months: term.months,
    ...(term.billing_period ? { billing_period: term.billing_period } : {}),
    ...(code ? { coupon_code: code } : {}),
    ...(useCredit ? { use_credit: true } : {}),
  }
}

/**
 * What is sent to start the purchase: the same request, the amount the buyer was shown (so the
 * server refuses if it would now charge something else) and, only when something is left to
 * pay, the payment method. A coupon that did not apply is left out.
 */
export function purchaseRequest({ plan, term, quote, method = "", useCredit = false }) {
  const base = quoteRequest({ plan, term, coupon: quote?.coupon?.applied ? quote.coupon.code : "", useCredit })
  if (!base || !quote) return null
  return { ...base, expected_amount: quote.amount, ...(quote.needs_payment && method ? { payment_method: method } : {}) }
}

/** The text key for why a coupon does not apply. Unknown reasons read as "not recognised". */
const COUPON_PROBLEMS = ["COUPON_UNKNOWN", "COUPON_INACTIVE", "COUPON_NOT_STARTED", "COUPON_EXPIRED", "COUPON_USED_UP", "COUPON_ALREADY_USED", "COUPON_MIN_AMOUNT", "COUPON_NOTHING_DUE"]
export const couponProblemKey = (problem) => `checkout.coupon.error.${COUPON_PROBLEMS.includes(problem) ? problem : "COUPON_UNKNOWN"}`
/** True when a failed request was refused because of its coupon (the server's code starts with COUPON_). */
export const isCouponRefusal = (err) => typeof err?.body?.code === "string" && err.body.code.startsWith("COUPON_")

const whole = (value) => (Number.isInteger(value) && value > 0 ? value : 0)

/**
 * How an amount was reached, for a quote or a stored purchase, as rows to draw:
 * [{ key: "list" | "change" | "coupon" | "credit" | "total" | "refunded", amount, code? }].
 * What comes off is negative. Only the rows that apply are listed, besides the list price and the total.
 */
export function breakdownRows(source) {
  if (!source) return []
  const amount = Number.isInteger(source.amount) ? source.amount : 0
  const list = Number.isInteger(source.list_amount) ? source.list_amount : amount
  const rows = [{ key: "list", amount: list }]
  if (whole(source.proration_credit)) rows.push({ key: "change", amount: -source.proration_credit })
  if (whole(source.coupon_discount)) rows.push({ key: "coupon", amount: -source.coupon_discount, code: source.coupon?.code || source.coupon_code || "" })
  if (whole(source.credit_used)) rows.push({ key: "credit", amount: -source.credit_used })
  rows.push({ key: "total", amount })
  if (whole(source.refunded_amount)) rows.push({ key: "refunded", amount: -Math.min(source.refunded_amount, amount) })
  return rows
}

/** True when something came off the list price, so the breakdown is worth showing. */
export const hasDiscounts = (source) => breakdownRows(source).some((row) => ["change", "coupon", "credit"].includes(row.key))

/** "none" | "part" | "full": how much of a paid purchase an admin has recorded as refunded. */
export function refundState(purchase) {
  const refunded = whole(purchase?.refunded_amount)
  if (!refunded) return "none"
  return refunded >= whole(purchase.amount) ? "full" : "part"
}

/** The money of a paid purchase that can still be recorded as refunded (paisa). */
export const refundableAmount = (purchase) => (purchase?.status === "PAID" ? Math.max(0, whole(purchase.amount) - whole(purchase.refunded_amount)) : 0)
/** An admin may record a refund on a paid purchase with money still to refund. */
export const canRefund = (purchase) => refundableAmount(purchase) > 0

/**
 * Checks the admin's refund form: `amountPaisa` is the typed amount in paisa (null when it is
 * not an amount). Returns { amount?, note? } with what is wrong; empty when it can be sent.
 */
export function refundFormErrors(purchase, { amountPaisa, note }) {
  const errors = {}
  const left = refundableAmount(purchase)
  if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) errors.amount = "Enter the amount that was refunded, in rupees."
  else if (amountPaisa > left) errors.amount = "The refund cannot be more than what was paid and not yet refunded."
  if (String(note ?? "").trim().length < 5) errors.note = "Say how the refund was sent, in at least 5 characters."
  return errors
}

/** True for `?renew=1`: the address asks for the checkout of the plan the account is (or was) on. */
export const isRenewQuery = (value) => value === "1" || value === "true"

/**
 * The term a renewal starts on: the one the account last paid for on this plan, when it is
 * still on sale; else the usual starting term.
 */
export function renewTerm(plan, purchases) {
  const last = (Array.isArray(purchases) ? purchases : []).find((purchase) => purchase.status === "PAID" && purchase.plan?.id === plan?.id)
  return startingTerm(plan, last?.months)
}

/**
 * The banner about the end of the account's plan, from the quote's `renewal`:
 * { state: "ending" | "ended", titleKey, bodyKey, canRenew, planKey, name, date, days } or null.
 */
export function renewalBanner(renewal) {
  if (!renewal || !["ending", "ended"].includes(renewal.state) || !renewal.date) return null
  const ended = renewal.state === "ended"
  const days = Number.isInteger(renewal.days_left) ? renewal.days_left : 0
  const canRenew = renewal.can_renew === true && isPlanKey(renewal.plan_key)
  return {
    state: renewal.state,
    titleKey: ended ? "renew.ended.title" : days <= 0 ? "renew.ending.title.today" : days === 1 ? "renew.ending.title.tomorrow" : "renew.ending.title",
    bodyKey: ended ? (canRenew ? "renew.ended.body" : "renew.ended.bodyNoRenew") : canRenew ? "renew.ending.body" : "renew.ending.bodyNoRenew",
    canRenew,
    planKey: renewal.plan_key,
    name: renewal.plan_name || "",
    date: renewal.date,
    days,
  }
}
