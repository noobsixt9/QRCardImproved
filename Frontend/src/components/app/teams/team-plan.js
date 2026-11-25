/*
 * A team's plan on the Teams page: small rules over what the server sent
 * (GET /teams/:id/plan, POST /teams/:id/plan/quote). No price is ever worked out in the
 * browser: every total shown is the server's quote.
 */

/** A plan key as the server writes it. Anything else in an address is ignored. */
const PLAN_KEY = /^[A-Z][A-Z0-9_]{1,23}$/
export const isPlanKey = (value) => typeof value === "string" && PLAN_KEY.test(value)

/** The Teams page with one team plan's checkout open: where a team card on a plan list leads. */
export const teamPlanPath = (key) => (isPlanKey(key) ? `/team?plan=${key}` : "/team")

/** The page of the public site where an enterprise (custom) team plan is arranged. */
export const TEAM_CONTACT_PATH = "/contact?topic=teams"

/**
 * Can a team owner buy this plan online, as far as the public fields say? The same rule the
 * server applies: a team plan priced per member that is not Coming Soon.
 */
export const isTeamPlanOnSale = (plan) =>
  Boolean(plan) && plan.kind === "TEAM" && plan.billing === "PER_MEMBER" && Number.isInteger(plan.price_monthly) && plan.price_monthly > 0 && plan.badge !== "COMING_SOON"

/** A team plan arranged with QRCard directly: its card leads to the contact page. */
export const isCustomTeamPlan = (plan) => Boolean(plan) && plan.kind === "TEAM" && plan.billing === "CUSTOM"

/** The plan a `?plan=` value names, among the team plans on sale. Case does not matter. Null when there is none. */
export function teamPlanFromQuery(plans, value) {
  const key = String(value || "").trim().toUpperCase()
  if (!isPlanKey(key) || !Array.isArray(plans)) return null
  return plans.find((plan) => plan.key === key) || null
}

/** "MONTHLY:6": one term of a plan, as a value for a choice. */
export const termKey = (term) => (term ? `${term.billing_period}:${term.months}` : "")
export const termOf = (plan, key) => plan?.terms?.find((term) => termKey(term) === key) || null
/** The term a checkout starts on: one month, else the first on offer. */
export const startingTerm = (plan) => plan?.terms?.find((term) => term.months === 1) || plan?.terms?.[0] || null
/** The cheapest per-member rate among a plan's terms, when it is lower than the monthly price. */
export function bestRate(plan) {
  const rates = (plan?.terms || []).map((term) => term.unit_price)
  const best = rates.length ? Math.min(...rates) : null
  return best !== null && best < plan.price_monthly ? best : null
}

/** A seat count kept inside what can be bought: whole, at least `min`, at most `max`. */
export function clampSeats(value, min, max) {
  const whole = Math.floor(Number(value))
  if (!Number.isFinite(whole)) return min
  return Math.min(Math.max(whole, min), Math.max(min, max))
}

/** How full the seats are, 0 to 100, for the bar. 0 when there is no cap. */
export function seatPercent(seats) {
  if (!seats || !Number.isInteger(seats.limit) || seats.limit < 1) return 0
  return Math.min(100, Math.max(0, Math.round((seats.used / seats.limit) * 100)))
}

/**
 * What the banner above the team says, or null for nothing:
 *   "lapsed"  the team plan's period has ended
 *   "over"    more people than the allowance (they are all kept; nobody can be added)
 *   "full"    every seat is in use
 * `view` is the team plan as the server sent it.
 */
export function seatNotice(view) {
  if (!view) return null
  if (view.state === "lapsed") return "lapsed"
  if (!view.seats?.applied) return null
  if (view.seats.over) return "over"
  return view.seats.full ? "full" : null
}

/** The plans a team can start a purchase of right now: a plan it is not already on for good, with nothing else running. */
export const buyablePlans = (view) => (view?.plans || []).filter((plan) => plan.relation === "new" || plan.relation === "extend")

/**
 * Which buttons the Team Plan card offers: { buy, renew, addSeats }.
 * Nothing can be started while a purchase is waiting for its payment.
 */
export function planActions(view) {
  if (!view || view.pending) return { buy: false, renew: false, addSeats: false }
  const running = view.state === "active"
  return {
    buy: !running && buyablePlans(view).length > 0,
    renew: running && Boolean(view.renew) && buyablePlans(view).some((plan) => plan.id === view.renew.plan_id),
    addSeats: running && view.add_seats?.available === true,
  }
}

/** The request body for a quote or a purchase from the checkout's choices. */
export function checkoutBody({ mode, plan, term, seats }) {
  if (mode === "ADD_SEATS") return { action: "ADD_SEATS", seats }
  if (!plan || !term) return null
  return { action: "BUY", plan_id: plan.id, seats, billing_period: term.billing_period, months: term.months }
}

/** The text key (`plans` namespace) of a team purchase's one-line description, with its values. */
export function purchaseLine(purchase) {
  const values = { plan: purchase?.plan?.name || "", seats: purchase?.seats ?? 0, months: purchase?.months ?? 0 }
  if (purchase?.kind === "SEATS") return { key: "teamplan.line.seats", values }
  if (purchase?.billing_period === "YEARLY") return { key: "teamplan.line.year", values }
  return { key: purchase?.months === 1 ? "teamplan.line.month" : "teamplan.line.months", values }
}

/**
 * What a TEAM plan's card does on a plan list (the first-sign-in chooser, the Upgrade window):
 * { labelKey, noteKey, path, surface, primary }.
 *   on sale        the Teams page with that plan's checkout (the team is created first when there is none)
 *   custom         the contact page of the public site, topic "teams": it is arranged, not bought
 *   anything else  the Teams page
 * A plan marked Coming Soon never gets here: the list shows it as not available.
 */
export function teamCardTarget(plan) {
  if (isTeamPlanOnSale(plan)) return { labelKey: "teamplan.catalog.buy", path: teamPlanPath(plan.key), surface: "app", primary: true }
  if (isCustomTeamPlan(plan)) return { labelKey: "teamplan.catalog.contact", path: TEAM_CONTACT_PATH, surface: "site", primary: false }
  return { labelKey: "welcome.chooseTeam", noteKey: "welcome.teamNote", path: "/team", surface: "app", primary: false }
}
