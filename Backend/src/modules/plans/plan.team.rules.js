/*
 * A team's plan: the rules, with no database and no network.
 *
 *   - which TEAM plans a team owner can buy (isTeamPurchasable) and what a term costs
 *     (teamTermPrice): per-member price × seats × months, the ONE place it is worked out;
 *   - how many people a team may have right now (seatAllowance) and whether one more fits
 *     (seatRefusal);
 *   - what adding seats in the middle of a period costs (seatProration), by whole remaining days;
 *   - what a paid purchase does to the team (teamActivation);
 *   - whether a stored purchase's figures still add up (teamPurchaseAmount), so a damaged row
 *     is never charged or receipted.
 *
 * A seat is a person the team has: a member who is ACTIVE or INVITED. A member the owner has
 * switched off, or who declined or left, holds no seat.
 * There is no automatic renewal. Money is whole paisa.
 */
const { z } = require('zod')
const { TERMS, METHODS, METHOD_WORDS, addNepalMonths, longDay, monthsWord } = require('./plan.purchase.rules')

/** People a team may have with no paid team plan. Applied only while plan limits are enforced. */
const FREE_TEAM_SEATS = 5
/** The most seats one purchase can ask for: a typing-mistake guard. Larger teams are enterprise deals set by an admin. */
const MAX_TEAM_SEATS = 500
/** The member statuses that hold a seat. */
const SEAT_STATUSES = ['ACTIVE', 'INVITED']
const BILLING_PERIODS = ['MONTHLY', 'YEARLY']
/** What a team purchase is: a first or later period (NEW, EXTEND), or more seats for the period that is running (SEATS). */
const TEAM_KINDS = ['NEW', 'EXTEND', 'SEATS']
const ACTIONS = ['BUY', 'ADD_SEATS']
const DAY_MS = 24 * 60 * 60 * 1000
const DAYS_IN_YEAR = 365

const isPrice = (value) => Number.isInteger(value) && value > 0
const isSeats = (value) => Number.isInteger(value) && value >= 1

/** Can a team owner buy this plan online? An active TEAM plan priced per member that is not Coming Soon. */
function isTeamPurchasable(plan) {
  return Boolean(plan)
    && plan.is_active === true
    && plan.kind === 'TEAM'
    && plan.billing === 'PER_MEMBER'
    && isPrice(plan.price_monthly)
    && plan.badge !== 'COMING_SOON'
}

/** Can an admin put a team on this plan? Any active TEAM plan, custom (enterprise) ones included. */
const isTeamAssignable = (plan) => Boolean(plan) && plan.is_active === true && plan.kind === 'TEAM'

/** A per-member plan's yearly rate ("per member per month, billed for a year"), or null when it has none. */
const yearlyRate = (plan) => (isPrice(plan?.price_yearly) && plan.price_yearly < plan.price_monthly ? plan.price_yearly : null)

/**
 * The periods a plan is sold for, shortest first: 1 and 6 months at the monthly price, and a
 * year, at the yearly rate when the plan has one (billing_period YEARLY) and otherwise as 12
 * months at the monthly price.
 */
function teamTerms(plan) {
  if (!plan || !isPrice(plan.price_monthly)) return []
  const yearly = yearlyRate(plan)
  return TERMS.map((months) => (months === 12 && yearly
    ? { billing_period: 'YEARLY', months: 12, unit_price: yearly }
    : { billing_period: 'MONTHLY', months, unit_price: plan.price_monthly }))
}

/**
 * What `seats` seats cost for one term:
 * { billing_period, months, seats, unit_price, list_amount, amount, full_amount, saving }, or
 * null for a term that is not on sale. amount = unit_price × seats × months; `full_amount` is
 * the same at the monthly price and `saving` the difference (a yearly rate).
 */
function teamTermPrice(plan, { billing_period: period, months }, seats) {
  if (!isSeats(seats)) return null
  const term = teamTerms(plan).find((item) => item.billing_period === period && item.months === months)
  if (!term) return null
  const amount = term.unit_price * seats * term.months
  const fullAmount = plan.price_monthly * seats * term.months
  return { ...term, seats, list_amount: amount, amount, full_amount: fullAmount, saving: fullAmount - amount }
}

/* ── Where a team's plan stands ───────────────────────────────────────────── */

/**
 * 'none' (no team plan was ever set), 'active' (a plan with time to run, or with no end date)
 * or 'lapsed' (its period has run out). `team` needs plan_id and plan_expires_at.
 */
function teamPlanState(team, now = new Date()) {
  if (!team?.plan_id) return 'none'
  if (!team.plan_expires_at) return 'active'
  return new Date(team.plan_expires_at).getTime() > new Date(now).getTime() ? 'active' : 'lapsed'
}

/**
 * How many people the team may have: { limit, source, applied }.
 *   source 'plan'  a running team plan: its seat_limit (null: no cap, an admin's enterprise deal)
 *   source 'free'  no team plan, or one that lapsed: FREE_TEAM_SEATS
 * `applied` is false while plan limits are not enforced: the figure is shown, nobody is refused.
 */
function seatAllowance(team, { enforced = false, now = new Date() } = {}) {
  const active = teamPlanState(team, now) === 'active'
  const limit = active ? (isSeats(team.seat_limit) ? team.seat_limit : null) : FREE_TEAM_SEATS
  return { limit, source: active ? 'plan' : 'free', applied: Boolean(enforced) && limit !== null }
}

/**
 * Why `adding` more people do not fit, or null when they do: { used, limit, source }.
 * A team already over its allowance keeps everyone it has; it only cannot add.
 */
function seatRefusal(allowance, used, adding = 1) {
  if (!allowance.applied || adding <= 0) return null
  return used + adding > allowance.limit ? { used, limit: allowance.limit, source: allowance.source } : null
}

/** The fewest seats that can be bought for a team with `used` people: nobody is left without a seat. */
const minSeats = (used) => Math.max(1, Number.isInteger(used) ? used : 1)

/* ── Adding seats in the middle of a period ───────────────────────────────── */

/** Whole days from `now` to `expiresAt`; a started day counts. 0 when it has passed. */
function wholeDaysLeft(expiresAt, now = new Date()) {
  const ms = new Date(expiresAt).getTime() - new Date(now).getTime()
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / DAY_MS) : 0
}

/**
 * What `seats` extra seats cost for the `daysLeft` whole days a period still has, at
 * `unitPrice` per member per month: { seats, days_left, months, unit_price, list_amount,
 * proration_credit, amount }, or null when there is nothing to charge for.
 *
 * A year is 365 days and 12 months, so a day is 12/365 of the monthly price:
 * amount = unit_price × seats × days × 12 / 365, rounded to the paisa. It is written down as
 * the whole months those days touch (`list_amount`) less the part not charged
 * (`proration_credit`), and it never exceeds `list_amount`.
 */
function seatProration({ unitPrice, seats, daysLeft }) {
  if (!isPrice(unitPrice) || !isSeats(seats) || !Number.isInteger(daysLeft) || daysLeft < 1) return null
  const months = Math.max(1, Math.ceil((daysLeft * 12) / DAYS_IN_YEAR))
  const listAmount = unitPrice * seats * months
  const amount = Math.min(listAmount, Math.round((unitPrice * seats * daysLeft * 12) / DAYS_IN_YEAR))
  if (amount < 1) return null
  return { seats, days_left: daysLeft, months, unit_price: unitPrice, list_amount: listAmount, proration_credit: listAmount - amount, amount }
}

/**
 * The per-member monthly rate extra seats are charged at: the yearly rate when the period that
 * is running was bought as a year (`periodBilling` 'YEARLY') and the plan still has one,
 * otherwise the monthly price. Null for a plan with no price (a custom deal: seats are set by an admin).
 */
function seatRate(plan, periodBilling = 'MONTHLY') {
  if (!plan || !isPrice(plan.price_monthly)) return null
  return (periodBilling === 'YEARLY' && yearlyRate(plan)) || plan.price_monthly
}

/* ── What can be bought now, and what a paid purchase does ────────────────── */

/**
 * What buying `planId` means for the team as it stands:
 *   'new'         no team plan, or a lapsed one: the period starts when it is paid
 *   'extend'      the same plan, still running: the months are added after it
 *   'indefinite'  the same plan with no end date: there is nothing to buy
 *   'other'       ANOTHER team plan is still running: it is not replaced online
 */
function teamRelation(team, planId, now = new Date()) {
  if (teamPlanState(team, now) !== 'active') return 'new'
  if (team.plan_id !== planId) return 'other'
  return team.plan_expires_at ? 'extend' : 'indefinite'
}

/**
 * What a paid purchase does to its team, worked out at the moment it is paid:
 * { starts_at, ends_at, team: { plan_id, plan_expires_at, seat_limit } } (only the keys of
 * `team` that change), and `lapsed: true` for extra seats paid after their period ended.
 *
 * NEW / EXTEND: the period starts where a running period of the same plan ends, otherwise now.
 * The seat limit becomes the seats bought; while the same plan is running it is never lowered.
 * SEATS: the limit rises by the seats bought and the period is left alone. A team with no cap
 * (an admin's deal) keeps no cap.
 */
function teamActivation(team, purchase, now = new Date()) {
  const state = teamPlanState(team, now)
  if (purchase.kind === 'SEATS') {
    const samePlan = state === 'active' && team.plan_id === purchase.plan_id
    const uncapped = samePlan && !isSeats(team.seat_limit)
    return {
      starts_at: new Date(now),
      ends_at: samePlan && team.plan_expires_at ? new Date(team.plan_expires_at) : new Date(now),
      team: uncapped ? {} : { seat_limit: (isSeats(team.seat_limit) ? team.seat_limit : 0) + purchase.seats },
      lapsed: !samePlan,
    }
  }
  const relation = teamRelation(team, purchase.plan_id, now)
  const running = relation === 'extend' || relation === 'indefinite'
  const startsAt = relation === 'extend' ? new Date(team.plan_expires_at) : new Date(now)
  const endsAt = addNepalMonths(startsAt, purchase.months)
  return {
    starts_at: startsAt,
    ends_at: endsAt,
    team: {
      plan_id: purchase.plan_id,
      plan_expires_at: relation === 'indefinite' ? null : endsAt,
      seat_limit: running && isSeats(team.seat_limit) ? Math.max(team.seat_limit, purchase.seats) : purchase.seats,
    },
    lapsed: false,
  }
}

/**
 * The paisa a stored TEAM purchase is charged and receipted for, or null when its snapshot
 * does not add up: list_amount = unit_price × seats × months, and
 * list_amount - proration_credit - coupon_discount - credit_used = amount. Only extra seats
 * carry a proration.
 */
function teamPurchaseAmount(purchase) {
  if (!purchase || !purchase.team_id || !TEAM_KINDS.includes(purchase.kind)) return null
  if (!isSeats(purchase.seats) || !isPrice(purchase.unit_price) || !isSeats(purchase.months) || !isPrice(purchase.amount)) return null
  const list = purchase.unit_price * purchase.seats * purchase.months
  if (purchase.list_amount !== list) return null
  const off = [purchase.proration_credit, purchase.coupon_discount, purchase.credit_used].map((value) => value || 0)
  if (off.some((value) => !Number.isInteger(value) || value < 0)) return null
  if (purchase.kind !== 'SEATS' && off[0] !== 0) return null
  return list - off[0] - off[1] - off[2] === purchase.amount ? purchase.amount : null
}

/* ── Words ────────────────────────────────────────────────────────────────── */

const seatsWord = (seats) => `${seats} ${seats === 1 ? 'seat' : 'seats'}`

/** One line for a receipt, a list or a notification: "Starter Team Plan - 8 seats, 6 months". */
function teamPurchaseLine(purchase) {
  const name = String(purchase.plan_name || 'Team').slice(0, 60)
  if (purchase.kind === 'SEATS') return `${name} Plan - ${seatsWord(purchase.seats)} added for the rest of the period`
  return `${name} Plan - ${seatsWord(purchase.seats)}, ${purchase.billing_period === 'YEARLY' ? '1 year' : monthsWord(purchase.months)}`
}

/**
 * What a TEAM purchase's receipt says in place of an account purchase's words: the line (the
 * table beside it carries months, the per-member monthly price and the list amount) and the
 * name of what came off the list price of extra seats.
 */
function teamReceiptWords(purchase) {
  const seats = seatsWord(purchase.seats)
  const name = String(purchase.plan_name || 'Team').slice(0, 60)
  if (purchase.kind === 'SEATS') {
    return { description: `${name} Plan - ${seats} added for the rest of the period (price per member per month)`, proration_label: 'Part of the Period Already Passed (Not Charged)' }
  }
  const term = purchase.billing_period === 'YEARLY' ? `${monthsWord(purchase.months)} (yearly billing)` : monthsWord(purchase.months)
  return { description: `${name} Plan - ${seats}, ${term} (price per member per month)${purchase.kind === 'EXTEND' ? ' - Renewal' : ''}`, proration_label: 'Adjustment' }
}

/* ── What the routes accept ───────────────────────────────────────────────── */

const seatsField = z
  .number({ required_error: 'Choose how many seats', invalid_type_error: 'Choose how many seats' })
  .int('Seats must be a whole number')
  .min(1, 'Choose at least 1 seat')
  .max(MAX_TEAM_SEATS, `One purchase can cover up to ${MAX_TEAM_SEATS} seats. Contact us for a larger team.`)

const buyShape = {
  action: z.literal('BUY'),
  plan_id: z.string({ required_error: 'Choose a plan' }).uuid('Choose a plan'),
  seats: seatsField,
  billing_period: z.enum(BILLING_PERIODS, { errorMap: () => ({ message: 'Choose monthly or yearly' }) }),
  months: z.number({ required_error: 'Choose how many months', invalid_type_error: 'Choose how many months' }).int('Choose how many months')
    .refine((value) => TERMS.includes(value), { message: `Team plans are sold for ${TERMS.join(', ')} months` }),
}
const addShape = { action: z.literal('ADD_SEATS'), seats: seatsField }
const method = { payment_method: z.enum(METHODS, { errorMap: () => ({ message: 'Choose a payment method' }) }) }

/** POST /api/teams/:id/plan/quote */
const teamQuoteSchema = z.discriminatedUnion('action', [z.object(buyShape).strict(), z.object(addShape).strict()], {
  errorMap: (issue, ctx) => ({ message: issue.code === 'invalid_union_discriminator' ? 'action must be BUY or ADD_SEATS' : ctx.defaultError }),
})
/** POST /api/teams/:id/plan/purchases */
const teamPurchaseSchema = z.discriminatedUnion('action', [z.object({ ...buyShape, ...method }).strict(), z.object({ ...addShape, ...method }).strict()], {
  errorMap: (issue, ctx) => ({ message: issue.code === 'invalid_union_discriminator' ? 'action must be BUY or ADD_SEATS' : ctx.defaultError }),
})

/** PUT /api/admin/teams/:id/team-plan: an admin sets (or removes) a team's plan by hand. */
const adminTeamPlanSchema = z
  .object({
    // null: the team has no team plan any more (it is back on the free allowance).
    plan_id: z.string().uuid('Choose a plan').nullable(),
    // The last moment of the plan, or null for no end date.
    expires_at: z.string().datetime({ offset: true, message: 'Enter a valid expiry date' }).nullable(),
    // null: no cap on members.
    seat_limit: z.number().int('Seats must be a whole number').min(1, 'At least 1 seat').max(100000, 'That is too many seats').nullable(),
    note: z.string().trim().max(200, 'Note must be 200 characters or fewer').optional().default(''),
    password: z.string().max(200).optional(),
    username: z.string().max(60).optional(),
  })
  .strict()

module.exports = {
  FREE_TEAM_SEATS,
  MAX_TEAM_SEATS,
  SEAT_STATUSES,
  BILLING_PERIODS,
  TEAM_KINDS,
  ACTIONS,
  METHOD_WORDS,
  isTeamPurchasable,
  isTeamAssignable,
  yearlyRate,
  teamTerms,
  teamTermPrice,
  teamPlanState,
  seatAllowance,
  seatRefusal,
  minSeats,
  wholeDaysLeft,
  seatProration,
  seatRate,
  teamRelation,
  teamActivation,
  teamPurchaseAmount,
  seatsWord,
  teamPurchaseLine,
  teamReceiptWords,
  longDay,
  teamQuoteSchema,
  teamPurchaseSchema,
  adminTeamPlanSchema,
}
