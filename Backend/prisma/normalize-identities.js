/**
 * Brings stored usernames and email addresses to the one form the product now uses
 * (src/utils/identity.js): lower case. Accounts made before that rule may hold capitals.
 *
 * Usage: node prisma/normalize-identities.js                  DRY RUN: only reports what it would change
 *        node prisma/normalize-identities.js --apply          writes the changes
 *        node prisma/normalize-identities.js --summary        counts only (no names or addresses printed)
 *
 * With NODE_ENV=production it refuses to run at all unless --i-understand-production is given.
 * Take a database backup before --apply there.
 *
 * What it changes, each only where the new value collides with nothing:
 *   User.username, User.email
 *   TeamMember.email, TeamMember.card_slug      (invitations and team card addresses)
 *   SignupVerification.email / .username        (sign-ups waiting for their code)
 *   OTP.email                                   (codes waiting to be entered; a code stays valid,
 *                                                it is bound to the lower-case address already)
 *   UserCard.username                           (a card's copy of its owner's own username)
 *
 * What it NEVER does: merge, delete or deactivate an account. Where two accounts would become
 * the same after normalisation (the same username in lower case, or the same mailbox by
 * identity.emailIdentityKey: letter case, and for Gmail dots and "+tags") it changes NEITHER
 * and prints both, for a person to decide. Until then both keep working exactly as before:
 * each still signs in, and each page still opens at its own spelling.
 *
 * Safe to run again: a second run finds nothing left to change.
 *
 * Afterwards: an account whose username changed has QR codes that hold the old spelling.
 * They keep working (addresses are matched in any letter case), and
 *   node prisma/regenerate-qr.js
 * rewrites the stored ones to the new spelling.
 */
require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const identity = require('../src/utils/identity')

const args = new Set(process.argv.slice(2))
const apply = args.has('--apply')
const summaryOnly = args.has('--summary')
const KNOWN = ['--apply', '--summary', '--i-understand-production']

function groupBy(rows, keyOf) {
  const groups = new Map()
  for (const row of rows) {
    const key = keyOf(row)
    if (!key) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(row)
  }
  return groups
}

/**
 * Pure: what to do with these rows. Exported for the test.
 * → { changes: [{ table, id, field, from, to }], collisions: [{ kind, key, rows }], unusable: [{ table, id, field, value }] }
 */
function plan({ users = [], members = [], pending = [], codes = [], cards = [] }) {
  const changes = []
  const collisions = []
  const unusable = []
  const change = (table, id, field, from, to) => { if (from !== to) changes.push({ table, id, field, from, to }) }

  /* Usernames: one account per lower-case name. */
  const byName = groupBy(users, (u) => String(u.username || '').toLowerCase())
  const renamed = new Map() // user id → new username
  const heldSlugs = groupBy(members.filter((m) => m.card_slug), (m) => m.card_slug.toLowerCase())
  for (const [key, group] of byName) {
    if (group.length > 1) { collisions.push({ kind: 'username', key, rows: group.map((u) => ({ id: u.id, username: u.username })) }); continue }
    const [user] = group
    if (identity.normalizeUsername(user.username).ok === false) { unusable.push({ table: 'User', id: user.id, field: 'username', value: user.username }); continue }
    // A team's card address held for somebody else under the same letters: left for a person.
    const others = (heldSlugs.get(key) || []).filter((m) => m.user_id !== user.id)
    if (others.length && user.username !== key) {
      collisions.push({ kind: 'username-vs-card-address', key, rows: [{ id: user.id, username: user.username }, ...others.map((m) => ({ id: m.id, card_slug: m.card_slug }))] })
      continue
    }
    if (user.username !== key) renamed.set(user.id, key)
    change('User', user.id, 'username', user.username, key)
  }

  /* Email addresses: one account per mailbox. */
  const withEmail = users.filter((u) => u.email !== null && u.email !== undefined)
  for (const user of withEmail) {
    if (!identity.normalizeEmail(user.email).ok) unusable.push({ table: 'User', id: user.id, field: 'email', value: user.email })
  }
  const byMailbox = groupBy(withEmail, (u) => identity.emailIdentityKey(u.email))
  for (const [key, group] of byMailbox) {
    if (group.length > 1) { collisions.push({ kind: 'email', key, rows: group.map((u) => ({ id: u.id, username: u.username, email: u.email })) }); continue }
    change('User', group[0].id, 'email', group[0].email, identity.normalizeEmail(group[0].email).email)
  }

  /* Team members: the invited address (unique within a team) and the card address. */
  const byTeamEmail = groupBy(members, (m) => {
    const parsed = identity.normalizeEmail(m.email)
    return parsed.ok ? `${m.team_id}|${parsed.email}` : ''
  })
  for (const [key, group] of byTeamEmail) {
    if (group.length > 1) { collisions.push({ kind: 'team-member-email', key: key.split('|')[1], rows: group.map((m) => ({ id: m.id, email: m.email })) }); continue }
    change('TeamMember', group[0].id, 'email', group[0].email, key.split('|')[1])
  }
  for (const [key, group] of heldSlugs) {
    // The same address on more than one row is normal only for one person's own rows.
    const owners = new Set(group.map((m) => m.user_id || m.id))
    const nameOwner = (byName.get(key) || []).filter((u) => !group.some((m) => m.user_id === u.id))
    if (owners.size > 1 || nameOwner.length) {
      if (group.some((m) => m.card_slug !== key)) collisions.push({ kind: 'card-address', key, rows: group.map((m) => ({ id: m.id, card_slug: m.card_slug })) })
      continue
    }
    for (const member of group) change('TeamMember', member.id, 'card_slug', member.card_slug, key)
  }

  /* Sign-ups waiting for a code (email is unique there). */
  const byPendingEmail = groupBy(pending.filter((p) => p.email), (p) => {
    const parsed = identity.normalizeEmail(p.email)
    return parsed.ok ? parsed.email : ''
  })
  for (const [key, group] of byPendingEmail) {
    if (group.length > 1) { collisions.push({ kind: 'pending-signup-email', key, rows: group.map((p) => ({ id: p.id, email: p.email })) }); continue }
    change('SignupVerification', group[0].id, 'email', group[0].email, key)
  }
  for (const row of pending) {
    if (identity.normalizeUsername(row.username).ok) change('SignupVerification', row.id, 'username', row.username, row.username.toLowerCase())
  }

  /* Codes waiting to be entered. */
  for (const row of codes) {
    const parsed = row.email ? identity.normalizeEmail(row.email) : null
    if (parsed?.ok) change('OTP', row.id, 'email', row.email, parsed.email)
  }

  /* A card's copy of its owner's username follows the owner's. */
  for (const card of cards) {
    const next = renamed.get(card.user_id)
    if (next && String(card.username || '').toLowerCase() === next) change('UserCard', card.id, 'username', card.username, next)
  }

  return { changes, collisions, unusable }
}

const MODELS = { User: 'user', TeamMember: 'teamMember', SignupVerification: 'signupVerification', OTP: 'oTP', UserCard: 'userCard' }

async function main() {
  const unknown = [...args].filter((arg) => !KNOWN.includes(arg))
  if (unknown.length) throw new Error(`Unknown option ${unknown.join(', ')}. Options: ${KNOWN.join(' ')}`)
  if (process.env.NODE_ENV === 'production' && !args.has('--i-understand-production')) {
    throw new Error('NODE_ENV is "production". Take a backup, then run again with --i-understand-production (a dry run needs it too).')
  }

  const prisma = new PrismaClient()
  try {
    const [users, members, pending, codes, cards, qrOwners] = await Promise.all([
      prisma.user.findMany({ select: { id: true, username: true, email: true }, orderBy: { created_at: 'asc' } }),
      prisma.teamMember.findMany({ select: { id: true, team_id: true, user_id: true, email: true, card_slug: true } }),
      prisma.signupVerification.findMany({ select: { id: true, email: true, username: true } }),
      prisma.oTP.findMany({ where: { email: { not: null } }, select: { id: true, email: true } }),
      prisma.userCard.findMany({ select: { id: true, user_id: true, username: true } }),
      prisma.qRCode.findMany({ select: { user_id: true } }),
    ])
    const { changes, collisions, unusable } = plan({ users, members, pending, codes, cards })

    const count = (table, field) => changes.filter((c) => c.table === table && c.field === field).length
    console.log(apply ? 'APPLYING changes.' : 'DRY RUN: nothing is written. Run again with --apply to write.')
    console.log(`Read ${users.length} account(s), ${members.length} team member row(s), ${pending.length} pending sign-up(s), ${codes.length} emailed code(s), ${cards.length} card(s).`)

    if (!summaryOnly) {
      for (const c of changes) console.log(`  ${c.table}.${c.field}  ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}  (${c.id})`)
      for (const c of collisions) {
        console.log(`  COLLISION (${c.kind}) "${c.key}": left as they are, for a person to resolve`)
        for (const row of c.rows) console.log(`      ${JSON.stringify(row)}`)
      }
      for (const u of unusable) console.log(`  NOT A VALID ${u.field.toUpperCase()} under the current rules, left as it is: ${u.table} ${u.id} ${JSON.stringify(u.value)}`)
    }

    if (apply && changes.length) {
      // All or nothing. A unique rule the plan did not foresee stops everything, unchanged.
      await prisma.$transaction(changes.map((c) => prisma[MODELS[c.table]].update({ where: { id: c.id }, data: { [c.field]: c.to } })))
    }

    const verb = apply ? 'Changed' : 'Would change'
    console.log(`${verb}: ${count('User', 'username')} username(s), ${count('User', 'email')} account email(s), ${count('TeamMember', 'email')} invitation email(s), ${count('TeamMember', 'card_slug')} team card address(es), ${count('SignupVerification', 'email') + count('SignupVerification', 'username')} pending sign-up value(s), ${count('OTP', 'email')} emailed code row(s), ${count('UserCard', 'username')} card username(s).`)
    const of = (kind) => collisions.filter((c) => c.kind === kind).length
    console.log(`Collisions left untouched: ${of('username')} username, ${of('email')} mailbox, ${of('username-vs-card-address') + of('card-address')} card address, ${of('team-member-email')} invitation, ${of('pending-signup-email')} pending sign-up.`)
    console.log(`Values the current rules would refuse, left untouched: ${unusable.length}.`)

    const renamedIds = new Set(changes.filter((c) => c.table === 'User' && c.field === 'username').map((c) => c.id))
    const staleCodes = qrOwners.filter((q) => renamedIds.has(q.user_id)).length
    if (staleCodes) console.log(`${staleCodes} stored QR code(s) hold a username in its old spelling. They keep working; "node prisma/regenerate-qr.js" rewrites them.`)
    if (collisions.length) process.exitCode = 2
  } finally {
    await prisma.$disconnect()
  }
}

module.exports = { plan }

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message || err)
    process.exit(1)
  })
}
