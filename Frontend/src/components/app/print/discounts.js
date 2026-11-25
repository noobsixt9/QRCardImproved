import { useState } from "react"
import { formatPaisa } from "@/components/app/print/payment"

/* Coupon codes and referral credit at checkout: the small state and wording shared by the checkout and the team order form. */

const COUPON_PROBLEMS = [
  "COUPON_UNKNOWN", "COUPON_INACTIVE", "COUPON_NOT_STARTED", "COUPON_EXPIRED",
  "COUPON_USED_UP", "COUPON_ALREADY_USED", "COUPON_MIN_AMOUNT", "COUPON_RATE_LIMITED",
]

/** A typed code as the server stores it: no spaces, upper case, at most 20 characters. */
export const tidyCode = (value) => String(value || "").replace(/\s+/g, "").toUpperCase().slice(0, 20)

/** Why a coupon does not apply, in the current language. `t` is the `print` text function. */
export function couponProblemText(t, problem, minAmount) {
  if (problem === "COUPON_MIN_AMOUNT") {
    return minAmount ? t("coupon.error.COUPON_MIN_AMOUNT", { amount: formatPaisa(minAmount) }) : t("coupon.error.COUPON_MIN_AMOUNT.plain")
  }
  return COUPON_PROBLEMS.includes(problem) ? t(`coupon.error.${problem}`) : t("coupon.error.generic")
}

/** The short code of a refused request ("" when it has none). */
export const refusalCode = (err) => String(err?.body?.code || err?.code || "")

/**
 * The wording for a refused order when the server named the reason, or "" when it did not
 * (the caller then falls back to its own message).
 */
export function refusalText(t, err) {
  const code = refusalCode(err)
  if (code.startsWith("COUPON_")) return couponProblemText(t, code, err?.body?.details?.min_amount)
  if (code === "PRICE_CHANGED") return t("checkout.toast.priceChanged")
  if (code === "REORDER_FILE_MISSING") return t("reorder.fileMissing.title")
  if (code === "TEAM_MEMBER_GONE" || code === "TEAM_QUANTITY_STEP" || code === "TEAM_NOT_FOUND") return t(`team.error.${code}`)
  return ""
}

/**
 * What the buyer has asked for: a coupon code to try and whether to spend credit.
 * `params` goes into the quote and the order; `key` changes whenever they do, and `round`
 * can be bumped to ask for the price again. `blocked` is a problem found here rather than
 * by a quote (too many codes tried).
 */
export function useDiscounts() {
  const [state, setState] = useState({ code: "", useCredit: false, blocked: "", round: 0 })
  return {
    code: state.code,
    useCredit: state.useCredit,
    blocked: state.blocked,
    params: { ...(state.code ? { coupon_code: state.code } : {}), ...(state.useCredit ? { use_credit: true } : {}) },
    key: `${state.code}:${state.useCredit ? 1 : 0}:${state.round}`,
    applyCoupon: (typed) => setState((current) => ({ ...current, code: tidyCode(typed), blocked: "" })),
    removeCoupon: () => setState((current) => ({ ...current, code: "", blocked: "" })),
    /** Drops the code and remembers why, when the server refused to look at it. */
    blockCoupon: (problem) => setState((current) => ({ ...current, code: "", blocked: problem })),
    setUseCredit: (next) => setState((current) => ({ ...current, useCredit: Boolean(next) })),
    refresh: () => setState((current) => ({ ...current, round: current.round + 1 })),
  }
}

/** What to send with an order so it is charged exactly what the quote showed. */
export function discountPayload(discounts, quote) {
  return {
    // Only a code the quote accepted: a refused one must not stop the order.
    ...(quote?.coupon?.applied ? { coupon_code: quote.coupon.code } : {}),
    ...(discounts.useCredit && quote?.credit_used > 0 ? { use_credit: true } : {}),
    // Not a price: the server refuses the order if its own total is different.
    ...(Number.isInteger(quote?.total) ? { expected_total: quote.total } : {}),
  }
}
