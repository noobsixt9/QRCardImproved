/*
 * The admin panel's own rules, as pure functions (no database), covered by admin.rules.test.js:
 * who may lose admin access, and what a hand-made credit adjustment may be.
 */
const { ADMIN_ADJUSTMENT } = require('../rewards/rewards.config')
const { rupees } = require('../notifications/notification.content')

function refusal(status, message, code) {
  return { ok: false, status, message, code }
}

/**
 * Whether an admin may change another account's role or active state.
 *
 *   target            the account as it is now: { id, role, is_active }
 *   change            { role?: 'USER' | 'ADMIN', is_active?: boolean }
 *   actingAdminId     who is asking
 *   activeAdminCount  how many accounts are ADMIN and active right now, counted in the
 *                     same transaction that will write the change
 *
 * Two things can never happen: an admin taking away their own access (demoting or
 * deactivating themselves), and the last active admin losing theirs. Anything that does
 * not take admin access away from an active admin is allowed.
 * Returns { ok: true } or { ok: false, status, message, code }.
 */
function guardAdminChange({ target, change, actingAdminId, activeAdminCount }) {
  const demotes = change.role !== undefined && change.role !== 'ADMIN' && target.role === 'ADMIN'
  const deactivates = change.is_active === false && target.is_active !== false

  if (target.id === actingAdminId) {
    if (deactivates) return refusal(400, 'You cannot deactivate your own account.', 'SELF')
    if (demotes) return refusal(400, 'You cannot remove your own admin access. Ask another admin to do it.', 'SELF')
  }

  // Only an active admin counts towards "the admins who can still sign in".
  const losesAnActiveAdmin = target.role === 'ADMIN' && target.is_active !== false && (demotes || deactivates)
  if (losesAnActiveAdmin && activeAdminCount <= 1) {
    return refusal(409, deactivates
      ? 'This is the only active admin account, so it cannot be deactivated. Make another account an admin first.'
      : 'This is the only active admin account, so it must stay an admin. Make another account an admin first.', 'LAST_ADMIN')
  }
  return { ok: true }
}

/**
 * Whether a credit adjustment may be written.
 *   type     'ADD' or 'DEDUCT'
 *   amount   a positive whole number of paisa
 *   balance  the user's balance in paisa, read under the same lock that the write uses
 * Returns { ok: true, delta } (the signed amount of the ledger row) or a refusal.
 */
function creditAdjustment({ type, amount, balance }) {
  if (type !== 'ADD' && type !== 'DEDUCT') return refusal(400, 'Choose whether to add or deduct credit.', 'TYPE')
  if (!Number.isInteger(amount) || amount <= 0) return refusal(400, 'Enter an amount greater than zero.', 'AMOUNT')
  if (amount > ADMIN_ADJUSTMENT.MAX_PAISA) {
    return refusal(400, `One adjustment can be at most ${rupees(ADMIN_ADJUSTMENT.MAX_PAISA)}.`, 'TOO_LARGE')
  }
  if (type === 'ADD') return { ok: true, delta: amount }
  const current = Number.isInteger(balance) ? balance : 0
  if (amount > current) {
    return refusal(409, current > 0
      ? `The balance is ${rupees(current)}, so ${rupees(amount)} cannot be deducted. The balance can never go below zero.`
      : 'There is no credit to deduct. The balance can never go below zero.', 'BELOW_ZERO')
  }
  return { ok: true, delta: -amount }
}

module.exports = { guardAdminChange, creditAdjustment }
