/*
 * Is the product ready to sell plans and enforce their limits? Read-only.
 *
 *   selfCheckWarnings()  the configuration problems plan.rules.js selfCheck() finds in the plans
 *   logSelfCheck()       called once at start: with enforcement on, one warning line per problem.
 *                        It never throws and never stops the server.
 *   readiness()          GET /api/admin/plans/readiness: enforcement, payment methods, the plans
 *                        on sale and those marked Coming Soon, mail, and the warnings.
 *
 * Nothing here gives out a secret: payment methods and mail are reported as set up or not, with
 * the provider's name and mode. No key, code, account number or address is included.
 */
const prisma = require('../../config/db')
const { enforcing } = require('./plan.config')
const rules = require('./plan.rules')
const { isPurchasable } = require('./plan.purchase.rules')
const { esewaConfig, khaltiConfig, bankConfig } = require('../../config/payments')

const allPlans = () => prisma.plan.findMany({ orderBy: [{ sort_order: 'asc' }, { name: 'asc' }] })

/** Payment methods as booleans and names: { id, label, configured, mode, test_mode, reason }. */
function paymentMethods() {
  return [esewaConfig(), khaltiConfig(), bankConfig()].map((config) => ({
    id: config.id,
    label: config.label,
    configured: config.available === true,
    // test | live for an online provider; "manual" for a bank transfer, which an admin confirms.
    mode: config.mode,
    test_mode: config.testMode === true,
    // Why it is not set up, in words that name settings but never their values.
    reason: config.available ? null : config.reason || 'Not set up',
  }))
}

/** How mail leaves the server, without the key or any address. */
function mailStatus() {
  const mailer = require('../../config/mailer')
  const configured = mailer.isEmailConfigured()
  return {
    // SMTP wins when both are set (config/mailer.js).
    provider: mailer.smtpConfigured() ? 'SMTP' : 'Resend',
    configured,
    sender_set: Boolean(String(process.env.EMAIL_FROM || '').trim()),
    // Outside production every message can be sent to one test inbox instead of its real reader.
    redirected: process.env.NODE_ENV !== 'production' && Boolean(String(process.env.EMAIL_REDIRECT_TO || '').trim()),
  }
}

/** Warnings about the plans themselves, plus what selling needs that is missing. */
function warningsFor(plans, methods) {
  const warnings = rules.selfCheck(plans, isPurchasable)
  const onSale = plans.filter(isPurchasable)
  if (!onSale.length) {
    warnings.push({ code: 'NOTHING_ON_SALE', key: null, message: 'No account plan is on sale: an account that reaches a limit has nothing to upgrade to.' })
  } else if (!methods.some((method) => method.configured)) {
    warnings.push({ code: 'NO_PAYMENT_METHOD', key: null, message: 'Plans are on sale but no payment method is set up: nobody can pay for one.' })
  }
  return warnings
}

async function selfCheckWarnings() {
  return warningsFor(await allPlans(), paymentMethods())
}

/** At start. Quiet while enforcement is off; never throws. */
async function logSelfCheck(log = console.warn) {
  try {
    if (!enforcing()) return []
    const warnings = await selfCheckWarnings()
    for (const warning of warnings) log(`[plans] WARNING (ENFORCE_PLAN_LIMITS is on): ${warning.message}`)
    return warnings
  } catch (err) {
    try { log(`[plans] WARNING: the plan configuration could not be checked (${err.message}).`) } catch { /* nothing more to do */ }
    return []
  }
}

const brief = (plan) => ({ key: plan.key, name: plan.name, kind: plan.kind, billing: plan.billing, price_monthly: plan.price_monthly, is_active: plan.is_active })

async function readiness() {
  const plans = await allPlans()
  const methods = paymentMethods()
  const defaultPlan = plans.find((plan) => plan.is_default && rules.isAccountPlan(plan)) || null
  return {
    enforced: enforcing(),
    enforce_env: 'ENFORCE_PLAN_LIMITS',
    payment_methods: methods,
    payments_ready: methods.some((method) => method.configured),
    default_plan: defaultPlan ? brief(defaultPlan) : null,
    plans_on_sale: plans.filter(isPurchasable).map(brief),
    coming_soon: plans.filter((plan) => plan.badge === 'COMING_SOON').map(brief),
    mail: mailStatus(),
    warnings: warningsFor(plans, methods),
  }
}

module.exports = { paymentMethods, mailStatus, warningsFor, selfCheckWarnings, logSelfCheck, readiness }
