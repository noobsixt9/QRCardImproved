/*
 * What the notifications about a TEAM's plan say. Pure: each function returns a payload for
 * notify(). They go to the team's owner as TEAM notifications (link: the Teams page), so their
 * emails follow the owner's "Team" switch and use the existing team email (teamUpdateEmail).
 */
const { clean, rupees } = require('../notifications/notification.content')
const { longDay, seatsWord, METHOD_WORDS, FREE_TEAM_SEATS } = require('./plan.team.rules')
const { monthsWord } = require('./plan.purchase.rules')

const LINK = '/team'
const teamName = (team) => clean(team?.name, 80) || 'Your Team'
const planName = (name) => clean(name, 60) || 'Team'
const dayKey = (value) => new Date(value).toISOString().slice(0, 10)
const NO_RENEWAL = 'There is no automatic renewal'

/** A team plan purchase was paid: the plan is on the team until `until` (null: no end date) with `seatLimit` seats. */
function teamPlanActivated({ purchase, team, until, seatLimit }) {
  const name = planName(purchase.plan_name)
  const method = METHOD_WORDS[purchase.payment_method] || 'online payment'
  const term = purchase.billing_period === 'YEARLY' ? '1 year' : monthsWord(purchase.months)
  return {
    type: 'TEAM',
    title: until ? `${teamName(team)} Is on the ${name} Plan Until ${longDay(until)}` : `${teamName(team)} Is on the ${name} Plan`,
    body: `${rupees(purchase.amount)} received through ${method} for ${seatsWord(purchase.seats)} for ${term}. The team can now have ${seatLimit ? `up to ${seatLimit} members` : 'any number of members'}. ${NO_RENEWAL}: ${until ? `after ${longDay(until)} nobody is removed, but no new members can be added beyond the free allowance unless you renew.` : 'nothing more will be charged.'}`,
    link: LINK,
    data: { team_id: team.id, plan_purchase_id: purchase.id, plan_id: purchase.plan_id, change: 'plan_paid', seats: purchase.seats },
    dedupeKey: `plan_purchase:${purchase.id}:paid`,
  }
}

/** Extra seats were paid for. `lapsed`: the period they were bought for had already ended when the payment arrived. */
function teamSeatsAdded({ purchase, team, until, seatLimit, lapsed = false }) {
  const method = METHOD_WORDS[purchase.payment_method] || 'online payment'
  return {
    type: 'TEAM',
    title: `${purchase.seats} ${purchase.seats === 1 ? 'Seat' : 'Seats'} Added to ${teamName(team)}`,
    body: lapsed
      ? `${rupees(purchase.amount)} received through ${method}. The team's plan had already ended when this payment arrived, so the seats are recorded on the team but no plan is running. Contact QRCard to have this payment put towards a new period or returned.`
      : `${rupees(purchase.amount)} received through ${method}. The team can now have ${seatLimit ? `up to ${seatLimit} members` : 'any number of members'}${until ? ` until ${longDay(until)}` : ''}.`,
    link: LINK,
    data: { team_id: team.id, plan_purchase_id: purchase.id, plan_id: purchase.plan_id, change: 'seats_added', seats: purchase.seats },
    dedupeKey: `plan_purchase:${purchase.id}:paid`,
  }
}

/** The team plan's last day is near. One per team and expiry date. `canRenew`: the plan can be bought again online. */
function teamPlanExpiringSoon({ team, plan, expiresAt, daysLeft, canRenew }) {
  const when = daysLeft <= 0 ? 'Today' : daysLeft === 1 ? 'Tomorrow' : `in ${daysLeft} Days`
  return {
    type: 'TEAM',
    title: `The ${planName(plan.name)} Plan of ${teamName(team)} Ends ${when}`,
    body: `It is active until ${longDay(expiresAt)}. ${NO_RENEWAL}: after that nobody is removed and no card is switched off, but the team cannot add members beyond the free allowance of ${FREE_TEAM_SEATS}.${canRenew ? ' Renew from the Teams page to keep your seats; the new months are added after the current ones.' : ' Contact QRCard to renew it.'}`,
    link: LINK,
    data: { team_id: team.id, plan_id: plan.id, change: 'plan_expiring', expires_at: new Date(expiresAt).toISOString() },
    dedupeKey: `team:${team.id}:plan_expiring:${dayKey(expiresAt)}`,
  }
}

/** The team plan's period ran out. One per team and expiry date. */
function teamPlanEnded({ team, plan, expiresAt, canRenew }) {
  return {
    type: 'TEAM',
    title: `The ${planName(plan.name)} Plan of ${teamName(team)} Has Ended`,
    body: `It ended on ${longDay(expiresAt)}. Nothing was charged, nobody was removed and no card was switched off. The team cannot add members beyond the free allowance of ${FREE_TEAM_SEATS} until it has a plan again.${canRenew ? ' You can buy it again from the Teams page.' : ' Contact QRCard to renew it.'}`,
    link: LINK,
    data: { team_id: team.id, plan_id: plan.id, change: 'plan_ended', expires_at: new Date(expiresAt).toISOString() },
    dedupeKey: `team:${team.id}:plan_ended:${dayKey(expiresAt)}`,
  }
}

/** An admin set (or removed) the team's plan by hand. The note is the admin's own words for the owner. */
function teamPlanSetByAdmin({ team, plan, expiresAt, seatLimit, note = '', adminId = null, at = new Date() }) {
  const words = clean(note, 200)
  const body = plan
    ? `QRCard set the plan: ${expiresAt ? `active until ${longDay(expiresAt)}` : 'no end date'}, ${seatLimit ? `up to ${seatLimit} members` : 'no limit on members'}. Nothing was charged through the site.`
    : `QRCard removed the team's plan. Nobody was removed; the team is on the free allowance of ${FREE_TEAM_SEATS} members.`
  return {
    type: 'TEAM',
    title: plan ? `${teamName(team)} Is Now on the ${planName(plan.name)} Plan` : `${teamName(team)} No Longer Has a Team Plan`,
    body: words ? `${body} Note from QRCard: ${words}` : body,
    link: LINK,
    data: { team_id: team.id, plan_id: plan?.id || null, change: 'plan_set', set_by: adminId, seat_limit: seatLimit ?? null, expires_at: expiresAt ? new Date(expiresAt).toISOString() : null, note: words },
    dedupeKey: `team:${team.id}:plan_set:${new Date(at).toISOString().slice(0, 19)}`,
  }
}

module.exports = { teamPlanActivated, teamSeatsAdded, teamPlanExpiringSoon, teamPlanEnded, teamPlanSetByAdmin }
