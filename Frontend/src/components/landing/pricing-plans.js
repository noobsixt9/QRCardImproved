/*
 * The pricing section's data. The plans come from the Plans module (GET /api/plans/public,
 * edited by an admin at /admin-plans); everything here is plain functions over that list, so
 * the landing page and the admin's preview read a plan the same way.
 *
 * A plan, as the public endpoint sends it:
 *   { key, kind: ACCOUNT | PRODUCT | TEAM, billing: FREE | ONE_TIME | MONTHLY | PER_MEMBER | CUSTOM,
 *     name, description, price_monthly, price_yearly (paisa), badge: BEST_VALUE | COMING_SOON | null,
 *     marketing: { name_ne, description_ne, features_en[], features_ne[], cta_en, cta_ne, cta_href } }
 */
import { kindOfPath, surfaceOfPath } from "../../config/surface-routes.js"

/*
 * ── The built-in fallback ──
 * The six plans the page showed before it was driven by the Plans module. They are used when
 * the request fails or returns nothing, so the pricing section is never empty or broken.
 * Their text is still in the `landing` dictionaries under `pricing.<id>.*` (name, description,
 * cta and the features f1…fN); prices are in paisa, and a team tier's `price_yearly` is its
 * per-member monthly figure when billed annually (20% off, rounded to the rupee).
 */
const FALLBACK = [
  { id: "free", key: "FREE", kind: "ACCOUNT", billing: "FREE", price_monthly: 0, price_yearly: 0, badge: null, features: 6 },
  { id: "print", key: "PRINT_PACK", kind: "PRODUCT", billing: "ONE_TIME", price_monthly: 79900, price_yearly: 0, badge: "BEST_VALUE", features: 6 },
  { id: "pro", key: "PRO", kind: "ACCOUNT", billing: "MONTHLY", price_monthly: 19900, price_yearly: 0, badge: "COMING_SOON", features: 6 },
  { id: "starter", key: "TEAM_STARTER", kind: "TEAM", billing: "PER_MEMBER", price_monthly: 14900, price_yearly: 11900, badge: "COMING_SOON", features: 5 },
  { id: "growth", key: "TEAM_GROWTH", kind: "TEAM", billing: "PER_MEMBER", price_monthly: 24900, price_yearly: 19900, badge: "COMING_SOON", features: 5 },
  { id: "enterprise", key: "TEAM_ENTERPRISE", kind: "TEAM", billing: "CUSTOM", price_monthly: 0, price_yearly: 0, badge: "COMING_SOON", features: 5 },
]

/** The fallback plans in the endpoint's shape. `en` and `ne` are the `landing` dictionaries. */
export function fallbackPlans(en, ne) {
  return FALLBACK.map(({ id, features, ...plan }) => {
    const lines = (dict) => Array.from({ length: features }, (_, n) => dict[`pricing.${id}.f${n + 1}`] || "").filter(Boolean)
    return {
      ...plan,
      name: en[`pricing.${id}.name`] || plan.key,
      description: en[`pricing.${id}.description`] || "",
      marketing: {
        name_ne: ne[`pricing.${id}.name`] || "",
        description_ne: ne[`pricing.${id}.description`] || "",
        features_en: lines(en),
        features_ne: lines(ne),
        cta_en: en[`pricing.${id}.cta`] || "",
        cta_ne: ne[`pricing.${id}.cta`] || "",
        cta_href: "/register",
      },
    }
  })
}

const KINDS = ["ACCOUNT", "PRODUCT", "TEAM"]
const isPlan = (plan) => Boolean(plan) && typeof plan === "object" && typeof plan.key === "string" && typeof plan.name === "string" && KINDS.includes(plan.kind)

/**
 * What the section shows for an answer from the endpoint. `answer` is the list it sent, or
 * null/undefined when the request failed. A failed request, an empty list or a list with
 * nothing usable in it all give the fallback: { plans, source: "live" | "fallback" }.
 */
export function resolvePlans(answer, fallback) {
  const live = Array.isArray(answer) ? answer.filter(isPlan) : []
  return live.length ? { plans: live, source: "live" } : { plans: fallback, source: "fallback" }
}

/* ── Tabs ─────────────────────────────────────────────────────────────────── */

/** "individuals" shows account plans and products; "teams" shows team tiers. */
export const audienceOf = (plan) => (plan.kind === "TEAM" ? "teams" : "individuals")
export const plansFor = (plans, audience) => plans.filter((plan) => audienceOf(plan) === audience)

/** The audiences that have something to show, in tab order. The toggle is only drawn when there are two. */
export const audiencesOf = (plans) => ["individuals", "teams"].filter((audience) => plans.some((plan) => audienceOf(plan) === audience))

/* ── Prices ───────────────────────────────────────────────────────────────── */

const isRecurring = (plan) => plan.billing === "MONTHLY" || plan.billing === "PER_MEMBER"

/** Does this plan have a different (per-month) figure when billed annually? */
export const hasAnnualPrice = (plan) =>
  isRecurring(plan) && Number.isInteger(plan.price_yearly) && plan.price_yearly > 0 && plan.price_yearly !== plan.price_monthly

/** The Monthly / Annual toggle is only drawn when it would change a figure. */
export const hasAnnualToggle = (plans) => plans.some(hasAnnualPrice)

/**
 * The saving the Annual toggle advertises ("-20%"): only when every plan with an annual figure
 * is cheaper by the same whole percentage. Otherwise 0, and no figure is shown.
 */
export function annualSaving(plans) {
  const savings = plans.filter(hasAnnualPrice).map((plan) => Math.round((1 - plan.price_yearly / plan.price_monthly) * 100))
  return savings.length && savings[0] > 0 && savings.every((value) => value === savings[0]) ? savings[0] : 0
}

/** Paisa as the page writes rupees: "Rs. 799", "Rs. 1,200", "Rs. 99.50". */
export function rupees(paisa) {
  const value = (Number(paisa) || 0) / 100
  return `Rs. ${value.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`
}

/** The big figure on a card. Null for custom billing: the page then writes its word for "Custom". */
export function priceOf(plan, annual = false) {
  if (plan.billing === "CUSTOM") return null
  if (plan.billing === "FREE") return rupees(0)
  return rupees(annual && hasAnnualPrice(plan) ? plan.price_yearly : plan.price_monthly)
}

/** The `landing` text key of the words after the figure ("/ per month"), or null for none. */
export function periodKeyOf(plan, annual = false) {
  const yearly = annual && hasAnnualPrice(plan)
  switch (plan.billing) {
    case "FREE": return "pricing.period.forever"
    case "ONE_TIME": return "pricing.period.oneTime"
    case "MONTHLY": return yearly ? "pricing.period.perMonthAnnual" : "pricing.period.perMonth"
    case "PER_MEMBER": return yearly ? "pricing.period.memberMonthAnnual" : "pricing.period.memberMonth"
    default: return null
  }
}

export const BADGE_KEYS = { BEST_VALUE: "pricing.badge.bestValue", COMING_SOON: "pricing.badge.comingSoon" }
export const isComingSoon = (plan) => plan.badge === "COMING_SOON"
export const anyComingSoon = (plans) => plans.some(isComingSoon)

/* ── Words ────────────────────────────────────────────────────────────────── */

/**
 * A plan's words in the visitor's language: the Nepali field when the page is in Nepali and
 * that field is filled in, otherwise the English one. `cta` may be "": the page then uses its
 * own default label.
 */
export function planText(plan, isNepali) {
  const m = plan.marketing || {}
  const lines = (value) => (Array.isArray(value) ? value.filter((line) => typeof line === "string" && line.trim()) : [])
  const pick = (ne, en) => (isNepali && typeof ne === "string" && ne.trim() ? ne : en || "")
  const neLines = lines(m.features_ne)
  return {
    name: pick(m.name_ne, plan.name),
    description: pick(m.description_ne, plan.description),
    features: isNepali && neLines.length ? neLines : lines(m.features_en),
    cta: pick(m.cta_ne, m.cta_en),
  }
}

/** True for a path of the public site other than the landing page itself ("/contact", "/blog/…"). */
export const isSitePage = (path) => surfaceOfPath(path) === "site" && kindOfPath(String(path).split(/[?#]/)[0]) !== "home"

const IN_APP_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%]*$/

/**
 * Can a visitor buy this plan themselves (Plans & Billing in the app)? The same rule the
 * server applies, as far as the public fields say: an account plan billed monthly, with a
 * price, that is not Coming Soon. The server decides again when the purchase is started.
 */
export const isPurchasable = (plan) =>
  Boolean(plan) && plan.kind === "ACCOUNT" && plan.billing === "MONTHLY" && Number.isInteger(plan.price_monthly) && plan.price_monthly > 0 && !isComingSoon(plan)

const PLAN_KEY = /^[A-Z][A-Z0-9_]{1,23}$/

/** The app page that opens the checkout for one plan. The page asks for sign-in first when needed. */
export const checkoutPath = (plan) => (PLAN_KEY.test(plan.key || "") ? `/plans?plan=${plan.key}` : "/plans")

/**
 * Where a card's button leads. `visitor` is useCta(): { loggedIn, href } (sign-up for a new
 * visitor, the dashboard for someone signed in).
 * - A plan that cannot be bought yet (Coming Soon) keeps what the page always did: a team tier
 *   opens sign-up, anything else goes where the main call to action goes.
 * - A plan a visitor can buy themselves (isPurchasable) opens its checkout in the app,
 *   /plans?plan=<KEY>, unless an admin gave the card another target of its own.
 * - A target of "/register" (or none) on any other individual plan follows the main call to
 *   action, so someone already signed in is not sent to the sign-up form.
 * - Any other in-app path is used as it is. Anything that is not an in-app path is ignored.
 * - A target that is a page of the SITE ("/contact?topic=teams", "/blog") is used as it is on
 *   every plan, Coming Soon included: "Talk to Us" and "Join the Waitlist" can open the
 *   Contact page. The button is a SurfaceLink, which keeps such a path on the site address.
 */
export function hrefOf(plan, visitor) {
  const target = plan.marketing?.cta_href
  const safe = typeof target === "string" && IN_APP_PATH.test(target) ? target : "/register"
  const team = plan.kind === "TEAM"
  if (isSitePage(safe)) return safe
  if (isComingSoon(plan)) return team ? "/register" : visitor.href
  if (safe === "/register" && isPurchasable(plan)) return checkoutPath(plan)
  if (safe === "/register") return team ? "/register" : visitor.href
  return safe
}
