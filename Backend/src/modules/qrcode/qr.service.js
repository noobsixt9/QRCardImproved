const prisma = require('../../config/db')
const { buildVCard } = require('../../utils/vcard')
const { qrDataUrl } = require('../../utils/qrImage')
const { urlFor } = require('../../config/surfaces')
const { deleteFile } = require('../../utils/storageService')
const { DEFAULT_DESIGN, normalizeDesign } = require('./qr.design')

/**
 * What the online code holds: the short scan address. The site opens the profile from
 * it and counts the visit as a scan of the printed code. Codes made before this address
 * existed hold /u/<username>; they keep working and count as a shared link.
 */
function onlineAddress(username) {
  // A printed code opens the public profile: always on the site address (config/surfaces.js).
  return urlFor('site', `/s/${username}`)
}

// The same address always gives the same image, so comparing images tells whether a
// stored code still holds the current address.
function onlineImage(username) {
  return qrDataUrl(onlineAddress(username))
}

async function generateOnlineQR(userId, username) {
  const qr_data_url = await onlineImage(username)

  const qr = await prisma.qRCode.upsert({
    where: { user_id_type: { user_id: userId, type: 'ONLINE' } },
    update: { qr_data_url, vcard_content: null },
    create: { user_id: userId, type: 'ONLINE', qr_data_url },
  })

  return {
    type: qr.type,
    qr_data_url: qr.qr_data_url,
    url: onlineAddress(username),
    scan_count: qr.scan_count,
    created_at: qr.created_at,
    updated_at: qr.updated_at,
  }
}

async function generateOfflineQR(userId, username) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  if (!profile) {
    const err = new Error('Profile not found')
    err.status = 404
    throw err
  }

  const vcard_content = buildVCard(profile, username)
  const qr_data_url = await qrDataUrl(vcard_content)

  const qr = await prisma.qRCode.upsert({
    where: { user_id_type: { user_id: userId, type: 'OFFLINE' } },
    update: { qr_data_url, vcard_content },
    create: { user_id: userId, type: 'OFFLINE', qr_data_url, vcard_content },
  })

  return {
    type: qr.type,
    qr_data_url: qr.qr_data_url,
    vcard_content: qr.vcard_content,
    created_at: qr.created_at,
    updated_at: qr.updated_at,
  }
}

/**
 * Brings a stored online code up to the current address (an older code holds /u/…, and
 * a code also goes stale if the site address changes). Returns the row to show.
 * The scan count and the creation date are kept.
 */
async function refreshOnlineQR(online, username) {
  if (!online || !username) return online
  const expected = await onlineImage(username)
  if (online.qr_data_url === expected) return online
  return prisma.qRCode.update({ where: { id: online.id }, data: { qr_data_url: expected } })
}

async function getUserQRCodes(userId) {
  const [user, profile, codes, legacyVisits] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { username: true } }),
    prisma.profile.findUnique({ where: { user_id: userId } }),
    prisma.qRCode.findMany({ where: { user_id: userId } }),
    // Visits from before sources were told apart (see prisma/relabel-scan-sources.js).
    prisma.scanEvent.count({ where: { user_id: userId, event_type: 'SCAN', source: 'unknown' } }),
  ])

  const online = await refreshOnlineQR(codes.find((c) => c.type === 'ONLINE') || null, user?.username)
  const offline = codes.find((c) => c.type === 'OFFLINE') || null

  return {
    profile_updated_at: profile?.updated_at || null,
    // The shared style both codes are drawn with in the browser (qr.design.js).
    design: normalizeDesign(profile?.qr_design, userId),
    // More than zero: this account was shared before the scan address existed, so codes
    // printed back then are still out there and count as a shared link.
    legacy_visits: legacyVisits,
    // The "your online code was updated" notice is shown to legacy accounts until dismissed.
    notice_dismissed: Boolean(profile?.onboarding?.qr_notice_dismissed),
    online: online
      ? {
          qr_data_url: online.qr_data_url,
          url: onlineAddress(user.username),
          scan_count: online.scan_count,
          created_at: online.created_at,
          updated_at: online.updated_at,
        }
      : null,
    offline: offline
      ? {
          qr_data_url: offline.qr_data_url,
          vcard_content: offline.vcard_content,
          created_at: offline.created_at,
          updated_at: offline.updated_at,
        }
      : null,
  }
}

/** The account's saved QR style, or the default when none has been set. */
async function getDesign(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId }, select: { qr_design: true } })
  return normalizeDesign(profile?.qr_design, userId)
}

/**
 * Saves the QR style. The design is cleaned to a safe subset (qr.design.js) first. When the
 * logo changes, the old uploaded file is removed so unused logos do not pile up in storage.
 */
async function saveDesign(userId, input) {
  const existing = await prisma.profile.findUnique({ where: { user_id: userId }, select: { qr_design: true } })
  if (!existing) {
    const err = new Error('Profile not found')
    err.status = 404
    throw err
  }

  const previousLogo = normalizeDesign(existing.qr_design, userId).logo_url
  const design = normalizeDesign(input, userId)

  await prisma.profile.update({ where: { user_id: userId }, data: { qr_design: design } })

  if (previousLogo && previousLogo !== design.logo_url) {
    await deleteFile(previousLogo).catch(() => {})
  }

  return design
}

async function deleteQR(userId, type) {
  const existing = await prisma.qRCode.findUnique({
    where: { user_id_type: { user_id: userId, type } },
  })

  if (!existing) {
    const err = new Error('QR code not found')
    err.status = 404
    throw err
  }

  await prisma.qRCode.delete({
    where: { user_id_type: { user_id: userId, type } },
  })

  return { message: 'QR code deleted successfully' }
}

module.exports = {
  onlineAddress,
  generateOnlineQR,
  generateOfflineQR,
  refreshOnlineQR,
  getUserQRCodes,
  getDesign,
  saveDesign,
  deleteQR,
}
