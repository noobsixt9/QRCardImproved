/**
 * Has this account still to see the plan chooser (/welcome)? True until it chose a plan,
 * skipped, or started paying there (User.plan_prompted_at). Never for an administrator.
 * False when the row was read without that column: nobody is sent there by accident.
 */
function needsPlanChoice(user) {
  return Boolean(user) && user.role !== 'ADMIN' && user.plan_prompted_at === null
}

function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    role: user.role,
    // Only for an account that has a mobile number, so the app can show it where there is no address.
    ...(user.phone ? { phone: user.phone } : {}),
    // The sign-in pages send such an account to the plan chooser first.
    needs_plan_choice: needsPlanChoice(user),
  }
}

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 15)
}

module.exports = { sanitizeUser, needsPlanChoice, slugify }
