/**
 * Brings every stored QR code up to the current addresses:
 *   online code   <site>/s/<username>   (scans count as "Printed Card QR")
 *   offline code  the vCard, whose profile link is <site>/v/<username>
 *
 * Usage: node prisma/regenerate-qr.js            (changes what needs changing)
 *        node prisma/regenerate-qr.js --dry-run  (only reports)
 *
 * Safe to run again: a code that already holds the current address is left alone,
 * so a second run changes nothing. Scan counts and creation dates are kept.
 * Codes people printed earlier hold <site>/u/<username>; that address keeps working.
 *
 * Offline codes are rebuilt from the profile as it is now, exactly as the Regenerate
 * button does, and redrawn sharp (see src/utils/qrImage.js). The online code is also brought up to date the next time its owner
 * opens the QR Codes page (modules/qrcode/qr.service.js), so this script is for
 * doing everyone at once.
 */
require('dotenv').config()
const { PrismaClient } = require('@prisma/client')
const { buildVCard } = require('../src/utils/vcard')
const { qrDataUrl } = require('../src/utils/qrImage')

const prisma = new PrismaClient()
const dryRun = process.argv.includes('--dry-run')

async function main() {
  // Public profiles live on the site address: SITE_URL, or the older CLIENT_BASE_URL (src/config/surfaces.js).
  const siteBase = require('../src/config/surfaces').surfaceUrl('site')
  if (!siteBase) throw new Error('SITE_URL (or CLIENT_BASE_URL) is not set, so the codes would hold a broken address.')

  const codes = await prisma.qRCode.findMany({
    include: { user: { select: { username: true, profile: true } } },
    orderBy: { created_at: 'asc' },
  })

  const done = { online: 0, offline: 0, current: 0, skipped: 0 }
  for (const code of codes) {
    const { username, profile } = code.user

    if (code.type === 'ONLINE') {
      const image = await qrDataUrl(`${siteBase}/s/${username}`)
      if (image === code.qr_data_url) { done.current += 1; continue }
      if (!dryRun) await prisma.qRCode.update({ where: { id: code.id }, data: { qr_data_url: image } })
      done.online += 1
      continue
    }

    if (!profile) { done.skipped += 1; continue }
    const vcard = buildVCard(profile, username)
    const image = await qrDataUrl(vcard)
    if (vcard === code.vcard_content && image === code.qr_data_url) { done.current += 1; continue }
    if (!dryRun) await prisma.qRCode.update({ where: { id: code.id }, data: { qr_data_url: image, vcard_content: vcard } })
    console.log(`  offline code of ${username}: ${(code.vcard_content || '').length} -> ${vcard.length} characters`)
    done.offline += 1
  }

  console.log(`${dryRun ? 'Would regenerate' : 'Regenerated'} ${done.online} online and ${done.offline} offline code(s).`)
  console.log(`Already current: ${done.current}. Skipped (no profile): ${done.skipped}.`)
}

main()
  .catch((err) => { console.error('Regeneration failed:', err.message); process.exitCode = 1 })
  .finally(() => prisma.$disconnect())
