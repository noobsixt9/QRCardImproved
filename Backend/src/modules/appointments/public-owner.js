/*
 * Finds the owner of a public page for the visitor-facing routes of this module, under the
 * same rules as the other public write routes: an unknown, deactivated or private profile is
 * a 404, and a card its team switched off is a 410 that records nothing.
 */
const { findUserByUsername } = require('../../utils/identityStore')
const { loadMembership, membershipEffect } = require('../teams/team.public')
const { ruleError } = require('./appointment.rules')

async function findPublicOwner(username) {
  // In any letter case, like the public page itself (utils/identityStore.js).
  // An account's username, or the address of one of its additional cards (cards/card.store.js).
  const { user } = await require('../cards/card.store').resolvePublicAddress(username, { include: { profile: true } })
  if (!user || !user.is_active || !user.profile || user.profile.is_public === false) {
    throw ruleError(404, 'not_found', 'Profile not found')
  }
  if (membershipEffect(await loadMembership(user.id)) === 'inactive') {
    throw ruleError(410, 'inactive_card', 'This card is no longer active')
  }
  return user
}

/** The name a visitor knows the business by. */
function businessName(user) {
  return String(user?.profile?.company || user?.profile?.full_name || user?.username || '').trim()
}

module.exports = { findPublicOwner, businessName }
