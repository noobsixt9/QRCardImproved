/*
 * The database side of additional cards: finding the card an address belongs to, and taking
 * an address for a card without two people ever getting the same one.
 *
 * WHO AN ADDRESS /u/<name> BELONGS TO, in this order (one place: resolvePublicAddress below,
 * used by profile.service findPublicUser and by every public route that takes a username):
 *   1. an ACCOUNT whose username it is            → that account's own profile
 *   2. an ADDITIONAL CARD whose username it is    → that card (404 while it is switched off;
 *                                                   never the account's main profile instead)
 *   3. a TEAM CARD address (TeamMember.card_slug) → handled by profile.service getPublicProfile
 * The three can never collide for names taken under these rules: each is claimed under the
 * same advisory lock (identityStore.lockUsername) after checking the other two. The order
 * only decides what happens for rows older than the rules.
 */
const identity = require('../../utils/identity')
const identityStore = require('../../utils/identityStore')
const { isLiveCard, isTombstone } = require('./card.rules')

const db = () => require('../../config/db')

/** The additional card at an address (in any letter case), switched on or off, or null. */
async function findCardByAddress(raw, client = db()) {
  const name = identity.normalizeUsername(typeof raw === 'string' ? raw : '')
  if (!name.ok) return null
  const ids = await identityStore.cardUsernameHolderIds(name.username, client)
  if (!ids.length) return null
  // The oldest, should two rows from before the rules ever hold one name.
  const card = await client.userCard.findFirst({ where: { id: { in: ids } }, orderBy: { created_at: 'asc' } })
  // A deleted card's row only holds the address: there is no card to find.
  return card && !isTombstone(card) ? card : null
}

/**
 * The account behind a public address, with the card when the address is a card's.
 * `args` are Prisma's select / include for the account.
 *   { user, card: null }        an account's own username
 *   { user, card }              a switched-on additional card of that account
 *   { user: null, card, off }   a card that exists but is switched off (or whose stored name
 *                               no longer passes the rules): the caller answers 404
 *   { user: null, card: null }  nobody's
 */
async function resolvePublicAddress(raw, args = {}, client = db()) {
  const user = await identityStore.findUserByUsername(raw, args, client)
  if (user) return { user, card: null }
  const card = await findCardByAddress(raw, client)
  if (!card) return { user: null, card: null }
  if (!isLiveCard(card)) return { user: null, card, off: true }
  const owner = await client.user.findUnique({ where: { id: card.user_id }, ...args })
  return owner ? { user: owner, card } : { user: null, card: null }
}

/** One at a time per account: counting an account's cards and adding one happen together. */
const lockCards = (tx, userId) => tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:cards:${userId}`}))::text AS locked`

/**
 * Checks, inside `tx`, that `raw` may be the address of a card, and holds the name until the
 * transaction ends. → the stored (lower-case) name. Throws { status, code, reason, message }:
 * 400 for a name nobody may take, 409 for one that is a username, another card's address
 * or a team card's.
 */
async function claimAddress(tx, raw, userId) {
  const checked = identity.checkNewUsername(typeof raw === 'string' ? raw.trim() : '')
  if (!checked.ok) throw refuse(400, checked.message, 'USERNAME_INVALID', checked.reason)
  await identityStore.lockUsername(tx, checked.username)
  // The address of a card this same account deleted is still its own: taking it back ends
  // that hold. (Anyone else's held address stays "taken" until its hold runs out.)
  const held = await identityStore.cardUsernameHolderIds(checked.username, tx)
  if (held.length) {
    const own = await tx.userCard.findMany({ where: { id: { in: held }, user_id: userId }, select: { id: true, content: true } })
    const gone = own.filter(isTombstone).map((row) => row.id)
    if (gone.length) await tx.userCard.deleteMany({ where: { id: { in: gone }, user_id: userId } })
  }
  const answer = await identityStore.usernameAvailability(checked.username, tx)
  if (!answer.available) {
    throw refuse(answer.reason === 'taken' ? 409 : 400, answer.message, answer.reason === 'taken' ? 'USERNAME_TAKEN' : 'USERNAME_INVALID', answer.reason)
  }
  return answer.username
}

function refuse(status, message, code, reason) {
  const err = new Error(message)
  err.status = status
  err.code = code
  if (reason) err.reason = reason
  return err
}

/** Adds one to a card's own counter. Never throws: a counter must not fail a visitor's request. */
async function bump(cardId, column) {
  if (!cardId || !['scans', 'contacts'].includes(column)) return
  try {
    // SQL, so the row's updated_at stays put.
    if (column === 'scans') await db().$executeRaw`UPDATE "UserCard" SET scans = scans + 1 WHERE id = ${cardId}::uuid`
    else await db().$executeRaw`UPDATE "UserCard" SET contacts = contacts + 1 WHERE id = ${cardId}::uuid`
  } catch (err) {
    console.error('Card counter not updated:', err.message)
  }
}

module.exports = { findCardByAddress, resolvePublicAddress, lockCards, claimAddress, refuse, bump }
