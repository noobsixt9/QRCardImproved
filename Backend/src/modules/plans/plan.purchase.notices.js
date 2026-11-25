/*
 * What the notifications about a bought plan say. Pure, like notification.content.js: each
 * function returns a payload for notify(). They are PAYMENT notifications, so their emails
 * follow the owner's "Payments" switch; `email.kind: 'PLAN'` picks the plan email template
 * (utils/emailTemplates.js planUpdateEmail) and 'PLAN_RENEW' the one with a Renew button
 * (planRenewalEmail); the subject of both is the title below.
 */
const { clean, rupees } = require('../notifications/notification.content')
const { longDay, monthsWord, METHOD_WORDS } = require('./plan.purchase.rules')

const LINK = '/plans'
const planName = (name) => clean(name, 60) || 'Your'
const dayKey = (value) => new Date(value).toISOString().slice(0, 10)

/** The app path that opens the checkout for one plan, ready to buy more time. */
const renewLink = (plan) => (/^[A-Z][A-Z0-9_]{1,23}$/.test(String(plan?.key || '')) ? `/plans?plan=${plan.key}&renew=1` : LINK)

/** The rows of what came off the list price, for an email. Only the parts that apply. */
function breakdownRows(purchase) {
  const rows = []
  const off = (purchase.proration_credit || 0) + (purchase.coupon_discount || 0) + (purchase.credit_used || 0)
  if (off > 0 && Number.isInteger(purchase.list_amount)) rows.push(['List Price', rupees(purchase.list_amount)])
  if (purchase.proration_credit > 0) rows.push(['Credit for Your Previous Plan', `- ${rupees(purchase.proration_credit)}`])
  if (purchase.coupon_discount > 0) rows.push([`Coupon${purchase.coupon_code ? ` ${clean(purchase.coupon_code, 20)}` : ''}`, `- ${rupees(purchase.coupon_discount)}`])
  if (purchase.credit_used > 0) rows.push(['Store Credit Used', `- ${rupees(purchase.credit_used)}`])
  return rows
}

/**
 * A purchase was paid and the plan is on the account. `until` is the account's new expiry
 * (null: no end date); `changeRemainder` is unused value of the previous plan that went to
 * the buyer's store credit.
 */
function planActivated(purchase, { until = purchase.ends_at, changeRemainder = 0 } = {}) {
  const name = planName(purchase.plan_name)
  const method = METHOD_WORDS[purchase.payment_method] || 'online payment'
  const paid = purchase.amount > 0
    ? `${rupees(purchase.amount)} received through ${method} for ${monthsWord(purchase.months)} of ${name}.`
    : `${monthsWord(purchase.months).replace(/^./, (c) => c.toUpperCase())} of ${name} needed no payment: the amount was covered by credit or a coupon.`
  const remainder = changeRemainder > 0 ? ` ${rupees(changeRemainder)} of unused value from your previous plan was added to your store credit.` : ''
  return {
    type: 'PAYMENT',
    title: until ? `Your ${name} Plan Is Active Until ${longDay(until)}` : `Your ${name} Plan Is Active`,
    body: `${paid}${remainder} There is no automatic renewal: ${until ? `on ${longDay(until)} the account returns to the default plan unless you buy more time.` : 'nothing more will be charged.'}`,
    link: LINK,
    data: { plan_purchase_id: purchase.id, plan_id: purchase.plan_id, amount: purchase.amount, months: purchase.months },
    dedupeKey: `plan_purchase:${purchase.id}:paid`,
    email: {
      kind: 'PLAN',
      rows: [
        ['Plan', name],
        ['Period', `${longDay(purchase.starts_at)} to ${longDay(purchase.ends_at)}`],
        ...breakdownRows(purchase),
        ['Amount Paid', rupees(purchase.amount)],
        ['Payment Method', method.charAt(0).toUpperCase() + method.slice(1)],
      ],
    },
  }
}

/**
 * An admin recorded a refund. The money itself is returned outside the app; `creditReturned`
 * is store credit put back by this refund, `ended` says the plan was taken off the account.
 */
function planRefunded(purchase, { amount, creditReturned = 0, ended = false, at = new Date() }) {
  const name = planName(purchase.plan_name)
  const credit = creditReturned > 0 ? ` ${rupees(creditReturned)} of store credit used on it is back in your balance.` : ''
  const plan = ended ? ` The ${name} plan has been ended and the account is on the default plan.` : ''
  return {
    type: 'PAYMENT',
    title: `${rupees(amount)} Refunded for Your ${name} Plan`,
    body: `QRCard recorded a refund of ${rupees(amount)} for plan purchase #${String(purchase.id).slice(0, 8).toUpperCase()}. The money is returned to you directly, outside the app.${credit}${plan}`,
    link: LINK,
    data: { plan_purchase_id: purchase.id, change: 'refunded', amount, credit_returned: creditReturned, ended },
    dedupeKey: `plan_purchase:${purchase.id}:refunded:${new Date(at).toISOString()}`,
    email: { kind: 'PLAN', rows: [['Plan', name], ['Refunded', rupees(amount)], ...(creditReturned > 0 ? [['Store Credit Returned', rupees(creditReturned)]] : [])] },
  }
}

/** An admin checked the transfer slip of a plan purchase and asked for a new one. In the app only, like an order's. */
function planProofRejected({ purchase, note, adminId = null, at = new Date() }) {
  return {
    type: 'PAYMENT',
    title: `New Payment Slip Needed for Your ${planName(purchase.plan_name)} Plan`,
    body: `Note from QRCard: ${clean(note, 200)} Please open ${purchase.team_id ? 'the Team Plan tab of your Teams page' : 'Plans & Billing'} and upload a clear screenshot or photo of your transfer slip.`,
    link: purchase.team_id ? '/team' : LINK,
    data: { plan_purchase_id: purchase.id, change: 'proof_rejected', rejected_by: adminId },
    dedupeKey: `plan_purchase:${purchase.id}:proof_rejected:${new Date(at).toISOString().slice(0, 16)}`,
    email: false,
  }
}

/**
 * The plan's last day is near. Two per plan and expiry date: the first from REMINDER_DAYS
 * before the last day, the second (`last`) from the day before it. Buying more time moves the
 * date, so the next period gets its own reminders. `canRenew` says the plan can be bought
 * again: the notification and the email's button then open its checkout.
 */
function planExpiringSoon({ plan, expiresAt, daysLeft, canRenew, last = false }) {
  const name = planName(plan.name)
  const when = daysLeft <= 0 ? 'Today' : daysLeft === 1 ? 'Tomorrow' : `in ${daysLeft} Days`
  return {
    type: 'PAYMENT',
    title: `Your ${name} Plan Ends ${when}`,
    body: `It is active until ${longDay(expiresAt)}. There is no automatic renewal: after that the account returns to the default plan.${canRenew ? ' Buy more time from Plans & Billing to keep it; the new months are added after the current ones.' : ''}`,
    link: canRenew ? renewLink(plan) : LINK,
    data: { plan_id: plan.id, change: 'expiring', expires_at: new Date(expiresAt).toISOString() },
    dedupeKey: `plan:${plan.id}:expiring:${dayKey(expiresAt)}${last ? ':last' : ''}`,
    email: { kind: canRenew ? 'PLAN_RENEW' : 'PLAN', rows: [['Plan', name], ['Active Until', longDay(expiresAt)]] },
  }
}

/** The plan's period ran out. One per plan and expiry date. */
function planEnded({ plan, expiresAt, canRenew }) {
  const name = planName(plan.name)
  return {
    type: 'PAYMENT',
    title: `Your ${name} Plan Has Ended`,
    body: `It ended on ${longDay(expiresAt)} and the account is back on the default plan. Nothing was charged.${canRenew ? ' You can buy it again from Plans & Billing.' : ''}`,
    link: canRenew ? renewLink(plan) : LINK,
    data: { plan_id: plan.id, change: 'ended', expires_at: new Date(expiresAt).toISOString() },
    dedupeKey: `plan:${plan.id}:ended:${dayKey(expiresAt)}`,
    email: { kind: canRenew ? 'PLAN_RENEW' : 'PLAN', rows: [['Plan', name], ['Ended On', longDay(expiresAt)]] },
  }
}

module.exports = { planActivated, planRefunded, planProofRejected, planExpiringSoon, planEnded, renewLink, breakdownRows }
