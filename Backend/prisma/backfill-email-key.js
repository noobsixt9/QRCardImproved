/**
 * Fills in User.email_key, the mailbox key of each account's email address
 * (src/utils/identity.js emailIdentityKey: lower case, and for Gmail without dots or "+tag").
 * The app writes the key wherever an address is set; this is for accounts made before that,
 * and for rows written by a script that does not know about the key.
 *
 * Usage: node prisma/backfill-email-key.js            DRY RUN: only counts what it would change
 *        node prisma/backfill-email-key.js --apply    writes the keys
 *
 * With NODE_ENV=production it refuses to run at all unless --i-understand-production is given.
 *
 * It prints COUNTS ONLY: never an address. It never touches `email` itself, and never merges,
 * deletes or deactivates an account. Safe to run again: a second run finds nothing to change.
 *
 * "Mailboxes shared by more than one account" counts keys that two or more accounts end up
 * with (possible only for rows older than the one-account-per-mailbox rule; see
 * prisma/normalize-identities.js, which lists them for a person to decide). Each of those
 * accounts still gets its key, so lookups keep finding all of them exactly as before. While
 * that count is above zero a UNIQUE index on email_key cannot be created.
 */
require('dotenv').config()
const identity = require('../src/utils/identity')

const KNOWN = ['--apply', '--i-understand-production']

/**
 * Pure: what to do with these rows ({ id, email, email_key }). Exported for the test.
 * → { changes: [{ id, email_key }], current, unusable, shared: [{ key, accounts }] }
 */
function plan(rows) {
  const changes = []
  const counts = new Map()
  let current = 0
  let unusable = 0
  for (const row of rows) {
    const hasEmail = row.email !== null && row.email !== undefined
    const key = hasEmail ? identity.emailIdentityKey(row.email) : ''
    // An address the rules cannot read gets no key; it is still found by its spelling.
    if (hasEmail && !key) unusable += 1
    const wanted = key || null
    if (wanted) counts.set(wanted, (counts.get(wanted) || 0) + 1)
    if ((row.email_key ?? null) === wanted) { if (wanted) current += 1; continue }
    changes.push({ id: row.id, email_key: wanted })
  }
  const shared = [...counts].filter(([, accounts]) => accounts > 1).map(([key, accounts]) => ({ key, accounts }))
  return { changes, current, unusable, shared }
}

async function main() {
  const args = new Set(process.argv.slice(2))
  const unknown = [...args].filter((arg) => !KNOWN.includes(arg))
  if (unknown.length) throw new Error(`Unknown option ${unknown.join(', ')}. Options: ${KNOWN.join(' ')}`)
  if (process.env.NODE_ENV === 'production' && !args.has('--i-understand-production')) {
    throw new Error('NODE_ENV is "production". Take a backup, then run again with --i-understand-production (a dry run needs it too).')
  }
  const apply = args.has('--apply')

  const { PrismaClient } = require('@prisma/client')
  const prisma = new PrismaClient()
  try {
    const rows = await prisma.user.findMany({ select: { id: true, email: true, email_key: true } })
    const { changes, current, unusable, shared } = plan(rows)
    console.log(apply ? 'APPLYING changes.' : 'DRY RUN: nothing is written. Run again with --apply to write.')
    console.log(`Accounts read: ${rows.length} (${rows.filter((row) => row.email).length} with an email address).`)
    console.log(`Keys already right: ${current}.`)
    console.log(`Keys to ${apply ? 'write' : 'be written'}: ${changes.filter((change) => change.email_key).length}; to clear (no address any more): ${changes.filter((change) => !change.email_key).length}.`)
    console.log(`Addresses the rules cannot read (left without a key): ${unusable}.`)
    console.log(`Mailboxes shared by more than one account: ${shared.length} (${shared.reduce((sum, item) => sum + item.accounts, 0)} accounts).`)

    if (apply) {
      let written = 0
      for (const change of changes) {
        // Guarded by the id only: the key is derived from the address, which this never changes.
        await prisma.user.update({ where: { id: change.id }, data: { email_key: change.email_key } })
        written += 1
      }
      console.log(`Written: ${written}.`)
    }
  } finally {
    await prisma.$disconnect()
  }
}

if (require.main === module) {
  main().catch((err) => { console.error('Backfill failed:', err.message); process.exitCode = 1 })
}

module.exports = { plan }
