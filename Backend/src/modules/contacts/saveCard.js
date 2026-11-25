/*
 * "Save to My QRCard": a signed-in person keeps someone else's card in their own contacts.
 *
 * The contact is built from the PUBLIC profile only: exactly what any visitor to that page is
 * sent (profile.service getPublicProfile, with no access token). A phone number kept "on
 * request" or hidden, a hidden email or website, and every private field are therefore never
 * copied, whoever the saver is. The card's owner sees one more "contact saved" in their
 * analytics, and never who it was.
 */
const crypto = require('crypto')
const { z } = require('zod')
const prisma = require('../../config/db')
const { findUserByUsername } = require('../../utils/identityStore')
const { getPublicProfile, recordEvent } = require('../profile/profile.service')

const SAVED_SOURCE = 'Saved card'

const saveCardSchema = z
  .object({
    username: z.string().trim().min(1, 'Say whose card to save').max(60),
    met_at: z.string().trim().max(120, 'Keep it to 120 characters or fewer').optional().default(''),
    note: z.string().trim().max(500, 'Note must be 500 characters or fewer').optional().default(''),
  })
  .strict()

const refuse = (status, code, message) => Object.assign(new Error(message), { status, code })
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** The contact fields a public profile payload gives. Pure: tested without a database. */
function contactFromPublicProfile(card) {
  return {
    name: text(card.full_name, 100) || text(card.username, 100),
    role: text(card.job_title, 100) || null,
    company: text(card.company, 100) || null,
    // Null in the payload unless the owner shows them to everyone.
    email: text(card.public_email, 120) || null,
    phone: text(card.phone, 40) || null,
  }
}

/**
 * The public card at `username`, as a visitor gets it, with the account it belongs to.
 * 404 for an unknown, deactivated or private profile; 410 for a card its team switched off.
 */
async function findPublicCard(username) {
  // No access token is ever passed: an approved phone request of the saver's is not used here.
  const card = await getPublicProfile(username)
  if (card?.inactive) throw refuse(410, 'inactive_card', 'This card is no longer active')
  // A team's card for someone who has not joined yet is not a person's card to save.
  if (!card || card.unclaimed || !card.username) throw refuse(404, 'not_found', 'Profile not found')
  // `card.username` is the address that was opened: an account's, or one of its additional cards'.
  const { user: owner, card: ownCard } = await require('../cards/card.store').resolvePublicAddress(card.username, { select: { id: true, username: true } })
  if (!owner) throw refuse(404, 'not_found', 'Profile not found')
  return { card, owner, viaCard: Boolean(ownCard) }
}

/**
 * A stand-in visitor for the analytics row: stable per saver and card owner pair, so a repeat
 * is one event, and a keyed hash by the time it is stored (utils/visitTracking.js), so the
 * row does not say who saved the card.
 */
const saverVisitorId = (saverId, ownerId) => crypto.createHash('sha256').update(`save-card:${saverId}:${ownerId}`).digest('hex').slice(0, 32)

/**
 * Saves the card at `username` into `saverId`'s contacts.
 * Resolves { saved, already, contact_row }: `already` is true (and nothing is written) when
 * this account saved that card before. `meta` is extractRequestMeta(req), for the event.
 */
async function saveCard(saverId, data, meta) {
  const { card, owner, viaCard } = await findPublicCard(data.username)
  // An additional card does not say which account it belongs to, and neither does a contact
  // saved from it: no account link is stored (it would lead to the person's main profile),
  // and "saved before" is judged by the name on the card among this saver's saved cards.
  const link = viaCard ? { saved_user_id: null } : { saved_user_id: owner.id }
  if (owner.id === saverId) throw refuse(400, 'own_card', 'This is your own card')

  const result = await prisma.$transaction(async (tx) => {
    // Two taps on Save are judged one after the other, so the card is stored once.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`save-card:${saverId}`}, 0))`
    const existing = await tx.contact.findFirst({
      where: viaCard
        ? { user_id: saverId, saved_user_id: null, source: SAVED_SOURCE, name: contactFromPublicProfile(card).name }
        : { user_id: saverId, saved_user_id: owner.id },
    })
    if (existing) return { already: true, row: existing }
    const row = await tx.contact.create({
      data: {
        user_id: saverId,
        ...contactFromPublicProfile(card),
        source: SAVED_SOURCE,
        ...link,
        tags: [],
        is_new: false,
        note: data.note || null,
        met_at: data.met_at || null,
        met_on: new Date(),
      },
    })
    return { already: false, row }
  })

  if (!result.already && meta) {
    // Counted for the card's owner like a downloaded contact file. A failure here never undoes the save.
    const { deriveVisitorKey } = require('../../utils/visitTracking')
    const visitor_key = deriveVisitorKey({ vid: saverVisitorId(saverId, owner.id) })
    await recordEvent(owner.id, 'CONTACT_SAVE', { ...meta, visitor_key }, { isOwner: false }).catch(() => {})
  }
  return { ...result, username: viaCard ? card.username : owner.username }
}

/** Sets `saved_username` on contact rows that are saved cards, so they can link to the live card. */
async function attachSavedUsernames(rows) {
  const ids = [...new Set(rows.map((row) => row.saved_user_id).filter(Boolean))]
  if (!ids.length) return rows
  const users = await prisma.user.findMany({ where: { id: { in: ids }, is_active: true }, select: { id: true, username: true } })
  const names = new Map(users.map((user) => [user.id, user.username]))
  return rows.map((row) => (row.saved_user_id ? { ...row, saved_username: names.get(row.saved_user_id) || '' } : row))
}

module.exports = { SAVED_SOURCE, saveCardSchema, contactFromPublicProfile, findPublicCard, saveCard, attachSavedUsernames }
