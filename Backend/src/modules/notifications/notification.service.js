/*
 * The owner's notification list (the bell) and the one way anything gets into it: notify().
 *
 * Rules kept here:
 *   - notify() never throws and never rejects, so a failed notification cannot break the
 *     action that caused it;
 *   - a `dedupeKey` is unique per user: asking again for the same one changes nothing;
 *   - every read and write is scoped to the signed-in owner;
 *   - a deleted notification that has a dedupe key leaves an empty marker behind, so the
 *     hourly job and the list do not bring it back;
 *   - there are two lists. The owner's bell in the app ("user") never shows type ADMIN, and
 *     the admin panel's bell ("admin", under /api/admin/notifications) shows nothing else.
 *     An id from the other list is answered like one that does not exist.
 */
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const { TYPES, ADMIN_TYPE, readPrefs, clean, safeLink, storedTranslations, textIn } = require('./notification.content')
const { asLanguage } = require('../../utils/language')
const email = require('./notification.email')

// The marker left by a deleted notification that had a dedupe key. Never listed or counted.
const DISMISSED = 'DISMISSED'
const SCOPES = {
  user: { type: { notIn: [DISMISSED, ADMIN_TYPE] } },
  admin: { type: ADMIN_TYPE },
}
/** The rows one of the two lists shows. Anything but "admin" is the owner's own list. */
const visibleIn = (scope) => (scope === 'admin' ? SCOPES.admin : SCOPES.user)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function notFound() {
  const err = new Error('Notification not found')
  err.status = 404
  return err
}

/**
 * Adds one notification for `userId` and, when that kind is switched on and the site can
 * send email, emails it afterwards without making the caller wait.
 *
 * Resolves the new row, or null when nothing was added (a repeat of a dedupe key, a
 * payload of null, or any failure). `email: false` keeps it in the app only; an `email`
 * object carries extra details for the email that are not stored.
 */
async function notify(userId, payload) {
  try {
    if (!userId || !payload) return null
    const { type, title, body, link, data, dedupeKey } = payload
    if (!TYPES.includes(type)) throw new Error(`unknown type "${type}"`)
    const cleanTitle = clean(title, 200)
    if (!cleanTitle) throw new Error('a title is required')
    // The Nepali wording, when the payload has one, is kept beside the English under
    // data.i18n: the list and the email then answer in the reader's language. It is our own
    // field: whatever a caller put under that name in `data` is replaced or removed.
    const translations = storedTranslations(payload)
    const stored = data && typeof data === 'object' && !Array.isArray(data) ? { ...data } : null
    if (stored) delete stored.i18n
    const storedData = translations ? { ...(stored || {}), i18n: translations } : stored

    const [created] = await prisma.notification.createManyAndReturn({
      data: [{
        user_id: userId,
        type,
        title: cleanTitle,
        body: clean(body, 500) || null,
        link: safeLink(link),
        data: storedData || undefined,
        dedupe_key: dedupeKey ? String(dedupeKey).slice(0, 200) : null,
      }],
      // A repeat of (user_id, dedupe_key) is passed over without an error.
      skipDuplicates: true,
    })
    if (!created) return null

    if (payload.email !== false) {
      // The email-only extras, with the Nepali details panel when the builder wrote one.
      const details = { ...(payload.email || {}), i18n: payload.i18n }
      setImmediate(() => { email.deliver(created, details).catch(() => {}) })
    }
    return created
  } catch (err) {
    console.error(`[notifications] could not notify (${payload?.type || 'unknown'}):`, err.message)
    return null
  }
}

/** A notification as the API returns it, worded in `lang` when it was stored in that language too. */
function present(row, lang) {
  const text = textIn(row, asLanguage(lang))
  return {
    id: row.id,
    type: row.type,
    title: text.title,
    body: text.body || '',
    link: safeLink(row.link),
    read: Boolean(row.read_at),
    read_at: row.read_at,
    created_at: row.created_at,
  }
}

/** Newest first, one page at a time (30 by default, 50 at most), with the unread count. */
async function listNotifications(userId, query = {}, lang, scope = 'user') {
  const { page, limit, skip } = parsePagination(query, 30, 50)
  const where = { user_id: userId, ...visibleIn(scope) }
  const [rows, total, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip, take: limit }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { ...where, read_at: null } }),
  ])
  return { items: rows.map((row) => present(row, lang)), unread_count: unread, meta: paginationMeta(total, page, limit) }
}

async function findOwn(userId, id, scope = 'user') {
  // Anything that is not an id, is not theirs, is on the other list or was deleted gets the same answer.
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound()
  const row = await prisma.notification.findFirst({ where: { id, user_id: userId, ...visibleIn(scope) } })
  if (!row) throw notFound()
  return row
}

async function markRead(userId, id, lang, scope = 'user') {
  const row = await findOwn(userId, id, scope)
  if (row.read_at) return present(row, lang)
  const read_at = new Date()
  await prisma.notification.updateMany({ where: { id: row.id, user_id: userId, read_at: null }, data: { read_at } })
  return present({ ...row, read_at }, lang)
}

async function markAllRead(userId, scope = 'user') {
  const result = await prisma.notification.updateMany({
    where: { user_id: userId, read_at: null, ...visibleIn(scope) },
    data: { read_at: new Date() },
  })
  return { updated: result.count }
}

const EMPTIED = { type: DISMISSED, title: '', body: null, link: null, data: Prisma.DbNull }

async function removeNotification(userId, id, scope = 'user') {
  const row = await findOwn(userId, id, scope)
  if (row.dedupe_key) {
    await prisma.notification.updateMany({
      where: { id: row.id, user_id: userId },
      data: { ...EMPTIED, read_at: row.read_at || new Date() },
    })
  } else {
    await prisma.notification.deleteMany({ where: { id: row.id, user_id: userId } })
  }
}

/** Removes every notification the owner has already read. */
async function clearRead(userId, scope = 'user') {
  const read = { user_id: userId, read_at: { not: null }, ...visibleIn(scope) }
  const [kept, deleted] = await prisma.$transaction([
    prisma.notification.updateMany({ where: { ...read, dedupe_key: { not: null } }, data: EMPTIED }),
    prisma.notification.deleteMany({ where: { ...read, dedupe_key: null } }),
  ])
  return { removed: kept.count + deleted.count }
}

/* ── Email preferences ───────────────────────────────────────────────────── */

async function getPreferences(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId }, select: { notification_prefs: true } })
  return { preferences: readPrefs(profile?.notification_prefs), email_configured: email.emailConfigured() }
}

/**
 * What to store when the email switches change: the stored JSON with those switches replaced.
 * Keys that are not email switches (the admin panel's own, under `admin`: admin/admin.alerts.js)
 * are kept exactly as they were. Pure.
 */
function mergeStoredPrefs(stored, preferences) {
  const kept = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  return { ...kept, ...preferences }
}

/** Changes only the switches that were sent; the rest keep their value. */
async function updatePreferences(userId, changes) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId }, select: { notification_prefs: true } })
  const preferences = { ...readPrefs(profile?.notification_prefs), ...changes }
  const stored = mergeStoredPrefs(profile?.notification_prefs, preferences)
  await prisma.profile.upsert({
    where: { user_id: userId },
    update: { notification_prefs: stored },
    create: { user_id: userId, notification_prefs: stored },
  })
  return { preferences, email_configured: email.emailConfigured() }
}

module.exports = {
  notify,
  listNotifications,
  markRead,
  markAllRead,
  removeNotification,
  clearRead,
  getPreferences,
  updatePreferences,
  mergeStoredPrefs,
  DISMISSED,
  present,
}
