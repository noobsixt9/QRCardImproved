/*
 * The database side of utils/identity.js: finding an account by its username or email
 * address, and keeping both unique while accounts are being created.
 *
 * Every lookup by a name or an address in the product goes through here, so there is one
 * answer to "which account is this":
 *
 *   username   compared in lower case. Accounts are stored in lower case, so the usual lookup
 *              is one read on the unique index. Rows written before that rule (mixed case)
 *              are still found, by `lower(username)`.
 *   email      compared by mailbox (identity.emailIdentityKey): the same address in any letter
 *              case, and for Gmail any spelling with dots or a "+tag". When more than one
 *              account matches (possible only for rows older than these rules) the one stored
 *              with exactly that address comes first, then the oldest.
 *
 * Uniqueness. `User.email` has no unique rule in the database and `User.username`'s is
 * case-sensitive, so everything that creates an account takes lockEmail / lockUsername inside
 * its transaction and checks again under the lock: two sign-ups for one mailbox, in any
 * spelling, cannot both get through.
 */
const { Prisma } = require('@prisma/client')
const identity = require('./identity')

const db = () => require('../config/db')

/** Held until the transaction ends. ::text because the function itself returns nothing. */
const lock = (tx, what, value) => tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:${what}:${value}`}))::text AS locked`

/** One account-creating transaction at a time for each mailbox, in whatever spelling it was typed. */
async function lockEmail(tx, email) {
  const key = identity.emailIdentityKey(email)
  if (key) await lock(tx, 'email', key)
}

/** One at a time for each name, so a username and a team's card address cannot be taken together. */
async function lockUsername(tx, username) {
  await lock(tx, 'username', String(username || '').toLowerCase())
}

/* ── Usernames ───────────────────────────────────────────────────────────── */

/**
 * The account a typed or linked name belongs to, in any letter case, or null. `args` are
 * Prisma's `select` / `include`. A value that cannot be a username never reaches the database.
 */
async function findUserByUsername(raw, args = {}, client = db()) {
  const name = identity.normalizeUsername(raw)
  if (!name.ok) return null
  // An older account stored with capitals, opened at exactly its own spelling, is itself even
  // if another account holds the lower-case form.
  if (raw !== name.username) {
    const exact = await client.user.findUnique({ where: { username: raw }, ...args })
    if (exact) return exact
  }
  const user = await client.user.findUnique({ where: { username: name.username }, ...args })
  if (user) return user
  const rows = await client.$queryRaw`SELECT id FROM "User" WHERE lower(username) = ${name.username} ORDER BY created_at ASC LIMIT 1`
  return rows.length ? client.user.findUnique({ where: { id: rows[0].id }, ...args }) : null
}

/** True when some account has this name in any letter case. */
async function usernameExists(username, client = db()) {
  const name = String(username || '').toLowerCase()
  if (!name) return false
  const rows = await client.$queryRaw`SELECT 1 AS found FROM "User" WHERE username = ${name} OR lower(username) = ${name} LIMIT 1`
  return rows.length > 0
}

/** Statuses in which a team member's card address is kept for them (modules/teams/team.public.js). */
const SLUG_HOLDING_STATUSES = ['INVITED', 'ACTIVE', 'DEACTIVATED']

/** Ids of the team members whose card address is this name, in any letter case. */
async function cardSlugHolderIds(slug, client = db()) {
  const value = String(slug || '').trim().toLowerCase()
  if (!value || value.length > 60) return []
  const rows = await client.$queryRaw`
    SELECT id FROM "TeamMember"
    WHERE (card_slug = ${value} OR lower(card_slug) = ${value})
      AND status::text IN (${Prisma.join(SLUG_HOLDING_STATUSES)})`
  return rows.map((row) => row.id)
}

/** True when the name is some member's card address, so it cannot be registered as a username. */
const isCardSlugHeld = async (username, client = db()) => (await cardSlugHolderIds(username, client)).length > 0

// How long a deleted card's address stays its owner's: the same as a changed username's.
const CARD_HOLD_DAYS = 90

/**
 * Ids of the additional cards (modules/cards) whose own address is this name, in any letter
 * case, switched on or off. A primary card is not counted: it only mirrors its account's
 * username, which usernameExists already answers for. A DELETED card keeps its address for
 * CARD_HOLD_DAYS (its row stays, marked with content.deleted_at: cards/card.rules.js), so a
 * QR code or NFC tag made for it cannot be pointed at a stranger's card the next day; after
 * that the row no longer counts.
 */
async function cardUsernameHolderIds(username, client = db(), { now = new Date() } = {}) {
  const value = String(username || '').trim().toLowerCase()
  if (!value || value.length > 60) return []
  // ISO dates compare as text, so no stored value is ever cast.
  const cutoff = new Date(now.getTime() - CARD_HOLD_DAYS * 86400000).toISOString()
  const rows = await client.$queryRaw`
    SELECT id FROM "UserCard"
    WHERE (username = ${value} OR lower(username) = ${value}) AND is_primary = false
      AND NOT (content ? 'deleted_at' AND (content->>'deleted_at') < ${cutoff})`
  return rows.map((row) => row.id)
}

/** True when the name is the address of someone's additional card, so nobody else may take it. */
const isCardUsernameHeld = async (username, client = db()) => (await cardUsernameHolderIds(username, client)).length > 0

/**
 * May this value be taken as a new username? The one answer for sign-up, the admin panel and
 * the "is it free" check: { available: true, username } or { available: false, reason, message }
 * with reason one of identity.usernameProblem's, or 'taken'.
 */
async function usernameAvailability(input, client = db()) {
  const checked = identity.checkNewUsername(input)
  if (!checked.ok) return { available: false, reason: checked.reason, message: checked.message }
  // The card address a team has given one of its members (/u/<address>) is taken too.
  // So is the address of an additional card (/u/<card username>, modules/cards).
  if (await usernameExists(checked.username, client) || await isCardSlugHeld(checked.username, client) || await isCardUsernameHeld(checked.username, client)) {
    return { available: false, reason: 'taken', message: 'Username already taken' }
  }
  return { available: true, username: checked.username }
}

/* ── Email addresses ─────────────────────────────────────────────────────── */

/**
 * Every account whose address is the same mailbox as `email`: the exact address first, then
 * the oldest. [] for a value that is not a usable address.
 */
async function findUsersByEmail(email, client = db()) {
  const parsed = identity.normalizeEmail(email)
  if (!parsed.ok) return []
  const key = identity.emailIdentityKey(parsed.email)
  const gmailLocal = identity.GMAIL_DOMAINS.includes(parsed.domain) ? key.slice(0, key.lastIndexOf('@')) : null
  // By the stored mailbox key (User.email_key, written wherever an address is set and filled
  // in for older rows by prisma/backfill-email-key.js): one equality lookup. A row that has an
  // address but no key yet (made by a script or a fixture that does not write the key) is
  // still found the old way, by its spelling; once every row has a key that branch matches
  // nothing. emailIdentityKey below is what decides in both cases.
  const rows = gmailLocal === null
    ? await client.$queryRaw`
        SELECT id, email FROM "User"
        WHERE email_key = ${key}
           OR (email_key IS NULL AND email IS NOT NULL AND (email = ${parsed.email} OR lower(email) = ${parsed.email}))`
    : await client.$queryRaw`
        SELECT id, email FROM "User"
        WHERE email_key = ${key}
           OR (email_key IS NULL AND email IS NOT NULL AND (
                email = ${parsed.email} OR lower(email) = ${parsed.email}
                OR (split_part(lower(email), '@', 2) IN (${Prisma.join(identity.GMAIL_DOMAINS)})
                    AND replace(split_part(split_part(lower(email), '@', 1), '+', 1), '.', '') = ${gmailLocal})))`
  const ids = rows.filter((row) => identity.emailIdentityKey(row.email) === key).map((row) => row.id)
  if (!ids.length) return []
  const users = await client.user.findMany({ where: { id: { in: ids } }, orderBy: { created_at: 'asc' } })
  const exact = (user) => (String(user.email).toLowerCase() === parsed.email ? 0 : 1)
  return users.sort((a, b) => exact(a) - exact(b))
}

/** The account an address signs in to, or null. */
const findUserByEmail = async (email, client = db()) => (await findUsersByEmail(email, client))[0] || null

module.exports = {
  SLUG_HOLDING_STATUSES,
  lockEmail,
  lockUsername,
  findUserByUsername,
  usernameExists,
  cardSlugHolderIds,
  isCardSlugHeld,
  CARD_HOLD_DAYS,
  cardUsernameHolderIds,
  isCardUsernameHeld,
  usernameAvailability,
  findUsersByEmail,
  findUserByEmail,
}
