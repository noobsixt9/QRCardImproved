/**
 * One-off clean-up of events recorded before visits were told apart by source.
 *
 * Until the scan address (/s/<username>) existed, every event was stored with source
 * "qr" unless its link said otherwise, so "qr" on an old row says nothing about where
 * the visitor came from. This relabels those rows to "unknown", which the Analytics
 * page shows as "Unclassified (Before Tracking Update)".
 *
 * Usage: node prisma/relabel-scan-sources.js              (relabels)
 *        node prisma/relabel-scan-sources.js --dry-run    (only counts)
 *        node prisma/relabel-scan-sources.js --recount-qr (also resets each online code's
 *                                                          scan count to its real QR scans)
 *
 * Which rows: source "qr", no visitor key, and not seeded demo data.
 *   - Every event recorded since the update carries a visitor key, so a real QR scan
 *     can never match. That is what makes this safe to run again at any time.
 *   - Rows with another source (nfc, link, email-sig) were labelled from their link
 *     and are left as they are.
 *   - Demo rows from prisma/seed-dev.js (user_agent "seed-dev") are left alone.
 *
 * --recount-qr is optional and off by default: the stored scan count of an online code
 * used to go up on every page load, so old totals are inflated. With the flag the count
 * becomes the number of visits recorded with source "qr". Decide before using it: the
 * totals owners see on the QR Codes page will drop.
 */
require('dotenv').config()
const { PrismaClient } = require('@prisma/client')

const prisma = new PrismaClient()
const SEED_MARK = 'seed-dev'
const dryRun = process.argv.includes('--dry-run')
const recountQr = process.argv.includes('--recount-qr')

const LEGACY = {
  source: 'qr',
  visitor_key: null,
  OR: [{ user_agent: null }, { user_agent: { not: SEED_MARK } }],
}

async function main() {
  const byType = await prisma.scanEvent.groupBy({ by: ['event_type'], where: LEGACY, _count: { _all: true } })
  const total = byType.reduce((n, row) => n + row._count._all, 0)
  for (const row of byType) console.log(`  ${row.event_type}: ${row._count._all}`)

  if (dryRun) {
    console.log(`Would relabel ${total} event(s) from "qr" to "unknown".`)
  } else {
    const result = await prisma.scanEvent.updateMany({ where: LEGACY, data: { source: 'unknown' } })
    console.log(`Relabelled ${result.count} event(s) from "qr" to "unknown".`)
  }

  if (recountQr) {
    const codes = await prisma.qRCode.findMany({ where: { type: 'ONLINE' }, select: { id: true, user_id: true, scan_count: true } })
    let changed = 0
    for (const code of codes) {
      const scans = await prisma.scanEvent.count({
        where: { user_id: code.user_id, event_type: 'SCAN', source: 'qr', ...(dryRun ? { NOT: LEGACY } : {}) },
      })
      if (scans === code.scan_count) continue
      if (!dryRun) await prisma.qRCode.update({ where: { id: code.id }, data: { scan_count: scans } })
      changed += 1
    }
    console.log(`${dryRun ? 'Would reset' : 'Reset'} the scan count of ${changed} online code(s).`)
  }
}

main()
  .catch((err) => { console.error('Relabel failed:', err.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
