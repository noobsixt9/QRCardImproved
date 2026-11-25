const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./plan.team.rules')
const notices = require('./plan.team.notices')
const { teamReminderFor } = require('./plan.team.service')

const NOW = new Date('2026-11-23T06:00:00.000Z')
const days = (n) => new Date(NOW.getTime() + n * 86400000)
const PLAN = { id: 'p1', key: 'T_START', name: 'Starter Team', kind: 'TEAM', billing: 'PER_MEMBER', is_active: true, badge: null, price_monthly: 14900, price_yearly: 11900 }
const NO_YEARLY = { ...PLAN, id: 'p2', price_yearly: 0 }

test('which team plans can be bought online, and which an admin can assign', () => {
  assert.equal(rules.isTeamPurchasable(PLAN), true)
  assert.equal(rules.isTeamPurchasable({ ...PLAN, badge: 'COMING_SOON' }), false)
  assert.equal(rules.isTeamPurchasable({ ...PLAN, is_active: false }), false)
  assert.equal(rules.isTeamPurchasable({ ...PLAN, kind: 'ACCOUNT' }), false)
  assert.equal(rules.isTeamPurchasable({ ...PLAN, billing: 'CUSTOM', price_monthly: 0 }), false)
  assert.equal(rules.isTeamPurchasable({ ...PLAN, price_monthly: 0 }), false)
  assert.equal(rules.isTeamPurchasable(null), false)
  // An enterprise (custom) plan is assigned by an admin, never bought.
  assert.equal(rules.isTeamAssignable({ ...PLAN, billing: 'CUSTOM', price_monthly: 0, badge: 'COMING_SOON' }), true)
  assert.equal(rules.isTeamAssignable({ ...PLAN, kind: 'ACCOUNT' }), false)
  assert.equal(rules.isTeamAssignable({ ...PLAN, is_active: false }), false)
})

test('terms: 1 and 6 months at the monthly price, a year at the yearly rate when there is one', () => {
  assert.deepEqual(rules.teamTerms(PLAN), [
    { billing_period: 'MONTHLY', months: 1, unit_price: 14900 },
    { billing_period: 'MONTHLY', months: 6, unit_price: 14900 },
    { billing_period: 'YEARLY', months: 12, unit_price: 11900 },
  ])
  assert.deepEqual(rules.teamTerms(NO_YEARLY).map((t) => `${t.billing_period}:${t.months}`), ['MONTHLY:1', 'MONTHLY:6', 'MONTHLY:12'])
  // A yearly figure that is not cheaper is not a yearly rate.
  assert.equal(rules.yearlyRate({ ...PLAN, price_yearly: 14900 }), null)
  assert.equal(rules.yearlyRate({ ...PLAN, price_yearly: 20000 }), null)
  assert.deepEqual(rules.teamTerms({ ...PLAN, price_monthly: 0 }), [])
})

test('amount = per-member price x seats x months', () => {
  assert.deepEqual(rules.teamTermPrice(PLAN, { billing_period: 'MONTHLY', months: 6 }, 8), {
    billing_period: 'MONTHLY', months: 6, unit_price: 14900, seats: 8, list_amount: 715200, amount: 715200, full_amount: 715200, saving: 0,
  })
  const year = rules.teamTermPrice(PLAN, { billing_period: 'YEARLY', months: 12 }, 10)
  assert.equal(year.amount, 11900 * 10 * 12)
  assert.equal(year.full_amount, 14900 * 10 * 12)
  assert.equal(year.saving, 3000 * 10 * 12)
  // A term that is not on sale for this plan, or a seat count that is not one.
  assert.equal(rules.teamTermPrice(PLAN, { billing_period: 'MONTHLY', months: 12 }, 5), null)
  assert.equal(rules.teamTermPrice(NO_YEARLY, { billing_period: 'YEARLY', months: 12 }, 5), null)
  assert.equal(rules.teamTermPrice(PLAN, { billing_period: 'MONTHLY', months: 3 }, 5), null)
  assert.equal(rules.teamTermPrice(PLAN, { billing_period: 'MONTHLY', months: 1 }, 0), null)
  assert.equal(rules.teamTermPrice(PLAN, { billing_period: 'MONTHLY', months: 1 }, 2.5), null)
})

test('where a team plan stands', () => {
  assert.equal(rules.teamPlanState({ plan_id: null }, NOW), 'none')
  assert.equal(rules.teamPlanState({ plan_id: 'p1', plan_expires_at: null }, NOW), 'active')
  assert.equal(rules.teamPlanState({ plan_id: 'p1', plan_expires_at: days(1) }, NOW), 'active')
  assert.equal(rules.teamPlanState({ plan_id: 'p1', plan_expires_at: NOW }, NOW), 'lapsed')
  assert.equal(rules.teamPlanState({ plan_id: 'p1', plan_expires_at: days(-1) }, NOW), 'lapsed')
})

test('seat allowance: the plan while it runs, the free allowance otherwise, applied only when enforced', () => {
  const running = { plan_id: 'p1', plan_expires_at: days(10), seat_limit: 8 }
  assert.deepEqual(rules.seatAllowance(running, { enforced: true, now: NOW }), { limit: 8, source: 'plan', applied: true })
  assert.deepEqual(rules.seatAllowance(running, { enforced: false, now: NOW }), { limit: 8, source: 'plan', applied: false })
  // Lapsed: the old seat limit means nothing any more.
  assert.deepEqual(rules.seatAllowance({ ...running, plan_expires_at: days(-1) }, { enforced: true, now: NOW }), { limit: rules.FREE_TEAM_SEATS, source: 'free', applied: true })
  assert.deepEqual(rules.seatAllowance({ plan_id: null, seat_limit: null }, { enforced: true, now: NOW }), { limit: rules.FREE_TEAM_SEATS, source: 'free', applied: true })
  assert.deepEqual(rules.seatAllowance({ plan_id: null }, { enforced: false, now: NOW }), { limit: rules.FREE_TEAM_SEATS, source: 'free', applied: false })
  // An admin's deal with no cap is never "applied".
  assert.deepEqual(rules.seatAllowance({ plan_id: 'p1', plan_expires_at: null, seat_limit: null }, { enforced: true, now: NOW }), { limit: null, source: 'plan', applied: false })
})

test('seat refusal: only when applied, only when adding, and a team over its cap keeps who it has', () => {
  const plan = { limit: 8, source: 'plan', applied: true }
  assert.equal(rules.seatRefusal(plan, 7, 1), null)
  assert.deepEqual(rules.seatRefusal(plan, 8, 1), { used: 8, limit: 8, source: 'plan' })
  assert.deepEqual(rules.seatRefusal(plan, 6, 3), { used: 6, limit: 8, source: 'plan' })
  assert.deepEqual(rules.seatRefusal(plan, 12, 1), { used: 12, limit: 8, source: 'plan' })
  assert.equal(rules.seatRefusal(plan, 12, 0), null)
  assert.equal(rules.seatRefusal({ limit: 8, source: 'plan', applied: false }, 100, 1), null)
  assert.equal(rules.seatRefusal({ limit: null, source: 'plan', applied: false }, 100, 1), null)
  assert.equal(rules.minSeats(0), 1)
  assert.equal(rules.minSeats(7), 7)
})

test('whole days left: a started day counts, a passed date is 0', () => {
  assert.equal(rules.wholeDaysLeft(days(30), NOW), 30)
  assert.equal(rules.wholeDaysLeft(new Date(NOW.getTime() + 1), NOW), 1)
  assert.equal(rules.wholeDaysLeft(new Date(NOW.getTime() + 86400000 + 1), NOW), 2)
  assert.equal(rules.wholeDaysLeft(NOW, NOW), 0)
  assert.equal(rules.wholeDaysLeft(days(-3), NOW), 0)
  assert.equal(rules.wholeDaysLeft('nonsense', NOW), 0)
})

test('adding seats: pro-rated by whole days, never more than the whole months, and it adds up', () => {
  // 73 days is exactly a fifth of a year: 2.4 months of the price.
  const a = rules.seatProration({ unitPrice: 14900, seats: 2, daysLeft: 73 })
  assert.equal(a.amount, Math.round(14900 * 2 * 2.4))
  assert.equal(a.months, 3)
  assert.equal(a.list_amount, 14900 * 2 * 3)
  assert.equal(a.list_amount - a.proration_credit, a.amount)
  // A whole year of days is exactly twelve months.
  const year = rules.seatProration({ unitPrice: 11900, seats: 3, daysLeft: 365 })
  assert.deepEqual([year.months, year.amount, year.proration_credit], [12, 11900 * 3 * 12, 0])
  // 366 days (a leap year's period) is capped at twelve... thirteen months are touched, the amount stays day-exact.
  const leap = rules.seatProration({ unitPrice: 11900, seats: 1, daysLeft: 366 })
  assert.equal(leap.months, 13)
  assert.equal(leap.amount, Math.round((11900 * 366 * 12) / 365))
  assert.ok(leap.amount <= leap.list_amount)
  // One day.
  const one = rules.seatProration({ unitPrice: 14900, seats: 1, daysLeft: 1 })
  assert.deepEqual([one.months, one.amount], [1, Math.round((14900 * 12) / 365)])
  // More seats or more days never cost less; every result keeps the invariant in whole paisa.
  let last = 0
  for (let d = 1; d <= 400; d += 1) {
    const p = rules.seatProration({ unitPrice: 14900, seats: 7, daysLeft: d })
    assert.ok(Number.isInteger(p.amount) && p.amount >= last, `day ${d}`)
    assert.ok(p.proration_credit >= 0 && p.list_amount - p.proration_credit === p.amount, `day ${d}`)
    assert.equal(p.list_amount, 14900 * 7 * p.months)
    last = p.amount
  }
  // Nothing to charge for.
  assert.equal(rules.seatProration({ unitPrice: 14900, seats: 1, daysLeft: 0 }), null)
  assert.equal(rules.seatProration({ unitPrice: 0, seats: 1, daysLeft: 10 }), null)
  assert.equal(rules.seatProration({ unitPrice: 14900, seats: 0, daysLeft: 10 }), null)
  assert.equal(rules.seatProration({ unitPrice: 14900, seats: 1, daysLeft: 1.5 }), null)
  assert.equal(rules.seatProration({ unitPrice: 1, seats: 1, daysLeft: 1 }), null)
})

test('the rate extra seats are charged at follows how the running period was bought', () => {
  assert.equal(rules.seatRate(PLAN, 'MONTHLY'), 14900)
  assert.equal(rules.seatRate(PLAN, 'YEARLY'), 11900)
  assert.equal(rules.seatRate(NO_YEARLY, 'YEARLY'), 14900)
  assert.equal(rules.seatRate({ ...PLAN, price_monthly: 0 }, 'MONTHLY'), null)
})

test('what buying a plan means for the team as it stands', () => {
  assert.equal(rules.teamRelation({ plan_id: null }, 'p1', NOW), 'new')
  assert.equal(rules.teamRelation({ plan_id: 'p1', plan_expires_at: days(-1) }, 'p1', NOW), 'new')
  assert.equal(rules.teamRelation({ plan_id: 'p9', plan_expires_at: days(-1) }, 'p1', NOW), 'new')
  assert.equal(rules.teamRelation({ plan_id: 'p1', plan_expires_at: days(5) }, 'p1', NOW), 'extend')
  assert.equal(rules.teamRelation({ plan_id: 'p1', plan_expires_at: null }, 'p1', NOW), 'indefinite')
  assert.equal(rules.teamRelation({ plan_id: 'p9', plan_expires_at: days(5) }, 'p1', NOW), 'other')
  assert.equal(rules.teamRelation({ plan_id: 'p9', plan_expires_at: null }, 'p1', NOW), 'other')
})

test('activation: a first period starts now and sets the seats', () => {
  const effect = rules.teamActivation({ plan_id: null, plan_expires_at: null, seat_limit: null }, { kind: 'NEW', plan_id: 'p1', seats: 8, months: 1 }, NOW)
  assert.equal(effect.starts_at.toISOString(), NOW.toISOString())
  assert.equal(effect.ends_at.toISOString(), '2026-12-23T06:00:00.000Z')
  assert.deepEqual(effect.team, { plan_id: 'p1', plan_expires_at: effect.ends_at, seat_limit: 8 })
})

test('activation: a lapsed plan starts again now, at the new seat count (fewer is allowed)', () => {
  const effect = rules.teamActivation({ plan_id: 'p1', plan_expires_at: days(-10), seat_limit: 20 }, { kind: 'NEW', plan_id: 'p1', seats: 6, months: 6 }, NOW)
  assert.equal(effect.starts_at.toISOString(), NOW.toISOString())
  assert.equal(effect.team.seat_limit, 6)
  assert.equal(effect.team.plan_expires_at.toISOString(), '2027-05-23T06:00:00.000Z')
})

test('activation: renewing a running period adds the months after it and never lowers the seats', () => {
  const ends = days(12)
  const effect = rules.teamActivation({ plan_id: 'p1', plan_expires_at: ends, seat_limit: 8 }, { kind: 'EXTEND', plan_id: 'p1', seats: 8, months: 12 }, NOW)
  assert.equal(effect.starts_at.toISOString(), ends.toISOString())
  assert.equal(effect.ends_at.toISOString(), '2027-12-05T06:00:00.000Z')
  assert.equal(effect.team.seat_limit, 8)
  // Seats were added between starting the renewal and paying it: they are kept.
  assert.equal(rules.teamActivation({ plan_id: 'p1', plan_expires_at: ends, seat_limit: 11 }, { kind: 'EXTEND', plan_id: 'p1', seats: 8, months: 1 }, NOW).team.seat_limit, 11)
  // A renewal paid after the period ran out is a new period from now.
  const late = rules.teamActivation({ plan_id: 'p1', plan_expires_at: days(-1), seat_limit: 8 }, { kind: 'EXTEND', plan_id: 'p1', seats: 8, months: 1 }, NOW)
  assert.equal(late.starts_at.toISOString(), NOW.toISOString())
  // A plan with no end date keeps none: a purchase never takes time away.
  assert.equal(rules.teamActivation({ plan_id: 'p1', plan_expires_at: null, seat_limit: 5 }, { kind: 'NEW', plan_id: 'p1', seats: 5, months: 1 }, NOW).team.plan_expires_at, null)
})

test('activation: extra seats raise the limit and leave the period alone', () => {
  const ends = days(40)
  const effect = rules.teamActivation({ plan_id: 'p1', plan_expires_at: ends, seat_limit: 8 }, { kind: 'SEATS', plan_id: 'p1', seats: 3, months: 2 }, NOW)
  assert.deepEqual(effect.team, { seat_limit: 11 })
  assert.equal(effect.ends_at.toISOString(), ends.toISOString())
  assert.equal(effect.lapsed, false)
  // No cap stays no cap.
  assert.deepEqual(rules.teamActivation({ plan_id: 'p1', plan_expires_at: ends, seat_limit: null }, { kind: 'SEATS', plan_id: 'p1', seats: 3, months: 2 }, NOW).team, {})
  // Paid after the period ended: recorded, flagged, and no plan is started by it.
  const late = rules.teamActivation({ plan_id: 'p1', plan_expires_at: days(-1), seat_limit: 8 }, { kind: 'SEATS', plan_id: 'p1', seats: 3, months: 2 }, NOW)
  assert.deepEqual([late.team, late.lapsed], [{ seat_limit: 11 }, true])
  assert.equal('plan_expires_at' in late.team, false)
})

test('a stored team purchase is charged only when its figures add up', () => {
  const buy = { team_id: 't1', kind: 'NEW', seats: 8, months: 6, unit_price: 14900, list_amount: 715200, proration_credit: 0, coupon_discount: 0, credit_used: 0, amount: 715200 }
  assert.equal(rules.teamPurchaseAmount(buy), 715200)
  assert.equal(rules.teamPurchaseAmount({ ...buy, kind: 'EXTEND' }), 715200)
  assert.equal(rules.teamPurchaseAmount({ ...buy, amount: 715100 }), null)
  assert.equal(rules.teamPurchaseAmount({ ...buy, seats: 9 }), null)
  assert.equal(rules.teamPurchaseAmount({ ...buy, list_amount: null }), null)
  assert.equal(rules.teamPurchaseAmount({ ...buy, team_id: null }), null)
  assert.equal(rules.teamPurchaseAmount({ ...buy, kind: 'CHANGE' }), null)
  // Only extra seats carry a proration.
  assert.equal(rules.teamPurchaseAmount({ ...buy, proration_credit: 100, amount: 715100 }), null)
  const seats = rules.seatProration({ unitPrice: 14900, seats: 2, daysLeft: 73 })
  const row = { team_id: 't1', kind: 'SEATS', seats: 2, months: seats.months, unit_price: 14900, list_amount: seats.list_amount, proration_credit: seats.proration_credit, amount: seats.amount }
  assert.equal(rules.teamPurchaseAmount(row), seats.amount)
  assert.equal(rules.teamPurchaseAmount({ ...row, proration_credit: seats.proration_credit - 1 }), null)
  assert.equal(rules.teamPurchaseAmount({ ...row, proration_credit: -1 }), null)
  assert.equal(rules.teamPurchaseAmount({ ...row, amount: 0, proration_credit: seats.list_amount }), null)
  assert.equal(rules.teamPurchaseAmount(null), null)
})

test('the words on a receipt and a list', () => {
  assert.equal(rules.teamPurchaseLine({ plan_name: 'Starter Team', kind: 'NEW', seats: 8, months: 6, billing_period: 'MONTHLY' }), 'Starter Team Plan - 8 seats, 6 months')
  assert.equal(rules.teamPurchaseLine({ plan_name: 'Starter Team', kind: 'EXTEND', seats: 1, months: 12, billing_period: 'YEARLY' }), 'Starter Team Plan - 1 seat, 1 year')
  assert.equal(rules.teamPurchaseLine({ plan_name: 'Starter Team', kind: 'SEATS', seats: 3, months: 2 }), 'Starter Team Plan - 3 seats added for the rest of the period')
})

test('what the routes accept', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const buy = { action: 'BUY', plan_id: id, seats: 5, billing_period: 'MONTHLY', months: 6 }
  assert.equal(rules.teamQuoteSchema.safeParse(buy).success, true)
  assert.equal(rules.teamQuoteSchema.safeParse({ action: 'ADD_SEATS', seats: 2 }).success, true)
  assert.equal(rules.teamPurchaseSchema.safeParse({ ...buy, payment_method: 'ESEWA' }).success, true)
  assert.equal(rules.teamPurchaseSchema.safeParse(buy).success, false)
  for (const bad of [
    { ...buy, seats: 0 }, { ...buy, seats: 501 }, { ...buy, seats: 2.5 }, { ...buy, seats: '5' }, { ...buy, months: 3 },
    { ...buy, billing_period: 'WEEKLY' }, { ...buy, plan_id: 'x' }, { ...buy, amount: 1 }, { ...buy, action: 'GIFT' },
    { action: 'ADD_SEATS', seats: 2, plan_id: id }, { action: 'ADD_SEATS' }, {},
  ]) assert.equal(rules.teamQuoteSchema.safeParse(bad).success, false, JSON.stringify(bad))
  const admin = { plan_id: id, expires_at: '2027-01-01T00:00:00.000Z', seat_limit: 40, note: 'Invoice 12', password: 'x' }
  assert.equal(rules.adminTeamPlanSchema.safeParse(admin).success, true)
  assert.equal(rules.adminTeamPlanSchema.safeParse({ plan_id: null, expires_at: null, seat_limit: null }).success, true)
  assert.equal(rules.adminTeamPlanSchema.safeParse({ ...admin, seat_limit: 0 }).success, false)
  assert.equal(rules.adminTeamPlanSchema.safeParse({ ...admin, expires_at: 'tomorrow' }).success, false)
  assert.equal(rules.adminTeamPlanSchema.safeParse({ ...admin, owner_id: id }).success, false)
  assert.equal(rules.adminTeamPlanSchema.safeParse({ expires_at: null, seat_limit: null }).success, false)
})

test('notices: honest, to the Teams page, and never a promise of automatic renewal', () => {
  const team = { id: 't1', name: 'Himal Traders' }
  const purchase = { id: 'pp1', plan_id: 'p1', plan_name: 'Starter Team', kind: 'NEW', seats: 8, months: 6, billing_period: 'MONTHLY', amount: 715200, payment_method: 'ESEWA' }
  const paid = notices.teamPlanActivated({ purchase, team, until: days(180), seatLimit: 8 })
  assert.equal(paid.type, 'TEAM')
  assert.equal(paid.link, '/team')
  assert.match(paid.title, /Himal Traders Is on the Starter Team Plan Until/)
  assert.match(paid.body, /Rs\. 7,152/)
  assert.match(paid.body, /8 seats for 6 months/)
  assert.match(paid.body, /no automatic renewal/i)
  assert.equal(paid.dedupeKey, 'plan_purchase:pp1:paid')

  const added = notices.teamSeatsAdded({ purchase: { ...purchase, kind: 'SEATS', seats: 1, amount: 9800 }, team, until: days(20), seatLimit: 9 })
  assert.match(added.title, /^1 Seat Added to Himal Traders$/)
  assert.match(added.body, /up to 9 members/)
  assert.match(notices.teamSeatsAdded({ purchase: { ...purchase, kind: 'SEATS', seats: 3 }, team, until: null, seatLimit: 11, lapsed: true }).body, /already ended/)

  const soon = notices.teamPlanExpiringSoon({ team, plan: PLAN, expiresAt: days(2), daysLeft: 2, canRenew: true })
  assert.match(soon.title, /Ends in 2 Days$/)
  assert.match(soon.body, /nobody is removed/)
  const ended = notices.teamPlanEnded({ team, plan: PLAN, expiresAt: days(-1), canRenew: false })
  assert.match(ended.body, /Contact QRCard/)
  for (const n of [paid, added, soon, ended]) assert.doesNotMatch(`${n.title} ${n.body}`, /auto-renew|renews automatically|will renew/i)

  const set = notices.teamPlanSetByAdmin({ team, plan: PLAN, expiresAt: null, seatLimit: null, note: 'Invoice 12', adminId: 'a1' })
  assert.match(set.body, /no end date, no limit on members/)
  assert.match(set.body, /Note from QRCard: Invoice 12/)
  assert.equal(set.data.set_by, 'a1')
  assert.match(notices.teamPlanSetByAdmin({ team, plan: null }).title, /No Longer Has a Team Plan/)
})

test('reminders: from five days before the last day, and for three days after it', () => {
  const team = (expires) => ({ id: 't1', name: 'Himal Traders', owner_id: 'u1', plan_id: 'p1', plan_expires_at: expires })
  assert.equal(teamReminderFor(team(days(20)), PLAN, NOW), null)
  assert.match(teamReminderFor(team(days(5)), PLAN, NOW).title, /Ends in 5 Days/)
  assert.match(teamReminderFor(team(days(1)), PLAN, NOW).title, /Ends Tomorrow/)
  assert.match(teamReminderFor(team(new Date(NOW.getTime() + 3600000)), PLAN, NOW).title, /Ends Today/)
  assert.match(teamReminderFor(team(days(-1)), PLAN, NOW).title, /Has Ended/)
  assert.equal(teamReminderFor(team(days(-10)), PLAN, NOW), null)
  // No end date, or a plan row that is gone: nothing to say.
  assert.equal(teamReminderFor(team(null), PLAN, NOW), null)
  assert.equal(teamReminderFor(team(days(2)), null, NOW), null)
  // One per team and expiry date.
  assert.equal(teamReminderFor(team(days(2)), PLAN, NOW).dedupeKey, teamReminderFor(team(days(2)), PLAN, days(1)).dedupeKey)
})
