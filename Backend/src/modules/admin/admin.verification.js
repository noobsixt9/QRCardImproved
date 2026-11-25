/*
 * Admin: a user's verifications. Seeing them, revoking one, and granting one by hand for a
 * company or student that has no email address at its own domain (the admin looked at a
 * registration or PAN certificate, or a student ID). Mounted at
 * /api/admin/users/:id/verification (admin.users.js).
 *
 * A manual verification lives in the same Profile.verification JSON as an email one:
 *   { method: 'ADMIN', for, at, checked: 'PAN' | 'REGISTRATION' | 'STUDENT_ID' | 'OTHER', note, by }
 * and follows the same rule: it is shown only while the published company or institution
 * still reads the same. `note` (the document reference) and `by` (the admin) are internal:
 * verification.rules.js never reads them, so they cannot reach the public profile or the
 * owner's own editor.
 */
const express = require('express')
const { z } = require('zod')
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const rules = require('../verification/verification.rules')
const verification = require('../verification/verification.service')
const { notify } = require('../notifications/notification.service')
const notices = require('./admin.notices')
const { validated, handle, fail } = require('./admin.http')

const router = express.Router({ mergeParams: true })

const NOTE_MIN = 3
const NOTE_MAX = 300

const plain = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** The user's profile row with the company as their public card shows it (a team may set it). */
async function loadProfile(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) throw fail(404, 'User not found', 'NOT_FOUND')
  try {
    return await verification.findProfile(userId)
  } catch (err) {
    if (err.status === 404) throw fail(404, 'This account has no profile yet.', 'NO_PROFILE')
    throw err
  }
}

/** Both kinds as the admin sees them, including the internal note and who granted a manual one. */
async function getVerifications(userId) {
  const profile = await loadProfile(userId)
  const stored = plain(profile.verification)
  const now = new Date()
  const pending = await prisma.emailVerification.findMany({ where: { user_id: userId }, select: { kind: true, expires_at: true, attempts: true, created_at: true } })

  const grantedBy = rules.KINDS.map((kind) => plain(stored[rules.kindKey(kind)]).by).filter((id) => typeof id === 'string')
  const admins = grantedBy.length ? await prisma.user.findMany({ where: { id: { in: grantedBy } }, select: { id: true, username: true } }) : []
  const adminName = new Map(admins.map((admin) => [admin.id, admin.username]))

  const items = rules.KINDS.map((kind) => {
    const badge = rules.readBadge(stored, kind)
    const raw = plain(stored[rules.kindKey(kind)])
    const subject = rules.subjectFor(profile, kind) || null
    return {
      kind,
      // The student kind exists only on a student profile.
      available: kind === 'WORK' || profile.profile_type === 'STUDENT',
      // The published company or institution a verification of this kind attaches to.
      subject,
      locked_by: kind === 'WORK' ? profile.lockedBy || null : null,
      verified: badge
        ? {
          method: badge.method,
          domain: badge.domain || null,
          checked: badge.checked || null,
          for: badge.for,
          at: badge.at,
          // Shown to visitors only while the card still says what was verified.
          shown: rules.badgeIsActive(profile, kind),
          ...(badge.method === 'ADMIN'
            ? { note: typeof raw.note === 'string' ? raw.note : null, granted_by: adminName.get(raw.by) || null }
            : {}),
        }
        : null,
      // An email code the owner asked for and can still enter.
      pending_code: pending.some((row) => row.kind === kind && rules.isUsable(row, now)),
      revoked_at: badge ? null : rules.revokedAt(stored, kind),
    }
  })
  return { items, checked_options: rules.CHECKED_DOCUMENTS, note_min: NOTE_MIN, note_max: NOTE_MAX }
}

/**
 * Grants a manual verification of `kind` for the company or institution the profile
 * publishes right now. Refused when there is none: there would be nothing to show it beside.
 */
async function grant(userId, { kind, checked, note }, adminId) {
  const profile = await loadProfile(userId)
  let subject
  try {
    subject = verification.requireSubject(profile, kind)
  } catch (err) {
    if (!err.verificationCode) throw err
    throw fail(400, err.verificationCode === 'NOT_STUDENT_PROFILE'
      ? 'This is not a student profile, so there is no institution to verify. The owner must set the profile type to Student and publish first.'
      : kind === 'STUDENT'
        ? 'This profile has no published institution. The owner must add it and publish first; the verification is shown beside it.'
        : 'This profile has no published company. The owner must add it and publish first; the verification is shown beside it.',
    err.verificationCode)
  }

  const at = new Date()
  const entry = rules.adminBadge({ subject, checked, note, by: adminId, at })
  await prisma.$transaction([
    prisma.profile.update({ where: { id: profile.id }, data: { verification: rules.withBadge(profile.verification, kind, entry) } }),
    // An email code still waiting for this kind would otherwise replace the manual verification.
    prisma.emailVerification.deleteMany({ where: { user_id: userId, kind } }),
  ])
  await notify(userId, notices.verificationGranted({ kind, subject, checked: entry.checked, at }))
  return getVerifications(userId)
}

/** Removes the verification of `kind` (however it was earned) and any email code still waiting for it. */
async function revoke(userId, kind) {
  const profile = await loadProfile(userId)
  const stored = plain(profile.verification)
  const hadBadge = Boolean(stored[rules.kindKey(kind)])
  const at = new Date()
  // The owner is told it was removed by QRCard only when there was a verification to remove.
  const next = hadBadge ? rules.withRevoked(stored, kind, at) : stored

  const [, cancelled] = await prisma.$transaction([
    prisma.profile.update({ where: { id: profile.id }, data: { verification: Object.keys(next).length ? next : Prisma.DbNull } }),
    prisma.emailVerification.deleteMany({ where: { user_id: userId, kind } }),
  ])
  if (!hadBadge && cancelled.count === 0) throw fail(404, 'There is no verification of this kind to revoke.', 'NOT_VERIFIED')
  if (hadBadge) await notify(userId, notices.verificationRevoked({ kind, at }))
  return getVerifications(userId)
}

const kindSchema = z.preprocess((v) => (typeof v === 'string' ? v.trim().toUpperCase() : v), z.enum(rules.KINDS, { errorMap: () => ({ message: 'Kind must be WORK or STUDENT' }) }))

const grantSchema = z.object({
  kind: kindSchema,
  checked: z.enum(rules.CHECKED_DOCUMENTS, { errorMap: () => ({ message: 'Choose what was checked.' }) }),
  note: z.string({ required_error: 'An internal note is required.', invalid_type_error: 'An internal note is required.' })
    .trim()
    .min(NOTE_MIN, 'Write an internal note, such as the document reference. It is never shown publicly.')
    .max(NOTE_MAX, `The note can be at most ${NOTE_MAX} characters.`),
}).strict()

router.get('/', handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  res.json({ success: true, data: await getVerifications(userId) })
}))

router.post('/grant', validated(grantSchema), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  const data = await grant(userId, req.body, req.user.id)
  req.audit?.set({ summary: `Verification granted: ${req.body.kind || ''}`.trim(), detail: { decision: 'GRANTED', ...req.body } })
  res.status(201).json({ success: true, message: 'Verification granted', data })
}))

router.delete('/:kind', handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  const kind = kindSchema.safeParse(req.params.kind)
  if (!kind.success) throw fail(400, 'Kind must be WORK or STUDENT', 'KIND')
  const data = await revoke(userId, kind.data)
  req.audit?.set({ summary: `Verification revoked: ${kind.data}`, detail: { decision: 'REVOKED', kind: kind.data } })
  res.json({ success: true, message: 'Verification revoked', data })
}))

module.exports = router
module.exports.getVerifications = getVerifications
module.exports.grant = grant
module.exports.revoke = revoke
