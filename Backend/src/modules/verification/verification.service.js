/*
 * The "verified email" badge: request a code, confirm it, read the state, remove a badge.
 * The rules themselves (which domains, expiry, attempts, matching) are in verification.rules.js.
 *
 * Only the domain is ever written to the profile. The full address lives in the pending
 * request for at most 15 minutes and is deleted on success, expiry or replacement.
 */
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const mailService = require('../../utils/mailService')
const { emailBadgeCodeEmail } = require('../../utils/emailTemplates')
const { languageOf, currentRequestLanguage } = require('../../utils/language')
const rules = require('./verification.rules')
const teamCards = require('../teams/team.public')

const MESSAGES = {
  INVALID_EMAIL: 'Enter a valid email address',
  FREE_MAILBOX: 'Use an address your workplace or college gave you. Public mailboxes such as Gmail, Yahoo or Outlook cannot be used.',
  DISPOSABLE: 'Temporary email addresses cannot be used',
  NOT_ACADEMIC: 'For the student badge, use a college address ending in .edu.np, .edu, .ac or .edu followed by a country code',
  NOT_STUDENT_PROFILE: 'The student badge is for student profiles. Change your profile type to Student and publish first.',
  SUBJECT_MISSING_WORK: 'Add your company to your profile and publish it first. The badge is shown next to it.',
  SUBJECT_MISSING_STUDENT: 'Add your institution to your profile and publish it first. The badge is shown next to it.',
  COOLDOWN: 'A code was just sent. Wait a moment before asking for another.',
  EMAIL_UNAVAILABLE: 'Email cannot be sent from this site right now. Try again later.',
  SEND_FAILED: 'The email could not be sent. Check the address and try again.',
  NO_PENDING: 'There is no code waiting. Send a new one.',
  EXPIRED: 'That code has expired. Send a new one.',
  WRONG_CODE: 'That code is not right. Check the email and try again.',
  TOO_MANY_ATTEMPTS: 'Too many wrong codes. Send a new one.',
  NOT_VERIFIED: 'There is no verified email to remove',
}

/** An error the routes answer with `{ success: false, message, code, ...extra }`. */
function fail(status, code, extra = {}, messageKey = code) {
  const err = new Error(MESSAGES[messageKey] || 'Request failed')
  err.status = status
  err.verificationCode = code
  err.extra = extra
  return err
}

/**
 * The owner's profile row with the company as their public card shows it. A team that locks
 * the company puts its own name there, and a workplace verification is for that name: it is
 * what visitors read beside the icon. `lockedBy` is the team's name while that lock is on.
 */
async function findProfile(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  if (!profile) {
    const err = new Error('Profile not found')
    err.status = 404
    throw err
  }
  const membership = await teamCards.loadMembership(userId)
  const team = membership?.team
  if (!team || !teamCards.readTeamConfig(team).locked.company) return profile
  const shown = teamCards.applyTeamBrand({ company: profile.company }, team)
  return Object.assign(rules.asDisplayed(profile, shown.company), { lockedBy: shown.team.name })
}

/** The published company or institution a badge of `kind` attaches to, or the error explaining what is missing. */
function requireSubject(profile, kind) {
  if (kind === 'STUDENT' && profile.profile_type !== 'STUDENT') throw fail(400, 'NOT_STUDENT_PROFILE')
  const subject = rules.subjectFor(profile, kind)
  if (!subject) throw fail(400, 'SUBJECT_MISSING', {}, kind === 'STUDENT' ? 'SUBJECT_MISSING_STUDENT' : 'SUBJECT_MISSING_WORK')
  return subject
}

const findPending = (userId, kind) =>
  prisma.emailVerification.findFirst({ where: { user_id: userId, kind }, orderBy: { created_at: 'desc' } })

function serializePending(pending) {
  return {
    email_masked: rules.maskEmail(pending.email),
    domain: rules.emailDomain(pending.email),
    expires_at: new Date(pending.expires_at).toISOString(),
    resend_at: rules.resendAt(pending).toISOString(),
    attempts_left: rules.attemptsLeft(pending),
  }
}

// ── Request a code ────────────────────────────────────────────────

async function requestCode(user, { email, kind }) {
  const checked = rules.checkEmail(email, kind)
  if (!checked.ok) throw fail(400, checked.code)

  const profile = await findProfile(user.id)
  requireSubject(profile, kind)

  const now = new Date()
  const earlier = await findPending(user.id, kind)
  const wait = rules.cooldownRemaining(earlier, now)
  if (wait > 0) throw fail(429, 'COOLDOWN', { retry_after: wait, resend_at: rules.resendAt(earlier).toISOString() })

  const code = rules.generateCode()
  const context = { userId: user.id, kind, email: checked.email }

  // One pending request per kind: an earlier code stops working the moment a new one is asked for.
  const [, pending] = await prisma.$transaction([
    prisma.emailVerification.deleteMany({ where: { user_id: user.id, kind } }),
    prisma.emailVerification.create({
      data: {
        user_id: user.id,
        email: checked.email,
        kind,
        code_hash: rules.hashCode(code, context),
        expires_at: rules.expiryFrom(now),
      },
    }),
  ])

  const mail = emailBadgeCodeEmail({
    code,
    domain: checked.domain,
    username: user.username,
    expiresMinutes: rules.CODE_TTL_MINUTES,
    // The person asking is the person written to: their account's language, else the page's.
    lang: languageOf(user, currentRequestLanguage()),
  })
  let result
  try {
    result = await mailService.sendEmail({ to: checked.email, subject: mail.subject, html: mail.html })
  } catch (err) {
    result = { sent: false, reason: err.message }
  }

  if (!result.sent) {
    const notConfigured = result.reason === 'not_configured'
    if (notConfigured && process.env.NODE_ENV === 'development') {
      // Local development has no mail provider: the code is written to the server log
      // instead, the same way the signup code is.
      console.warn(`Resend not configured — email verification code for ${checked.email}: ${code}`)
    } else {
      // Nobody can complete a request whose code never left, so it is not kept.
      await prisma.emailVerification.deleteMany({ where: { id: pending.id } })
      throw fail(notConfigured ? 503 : 502, notConfigured ? 'EMAIL_UNAVAILABLE' : 'SEND_FAILED')
    }
  }

  return { kind, pending: serializePending(pending), email_sent: result.sent === true }
}

// ── Confirm the code ──────────────────────────────────────────────

async function confirmCode(user, { kind, code }) {
  const pending = await findPending(user.id, kind)
  const now = new Date()

  if (!pending) throw fail(400, 'NO_PENDING')
  if (rules.isExpired(pending, now)) {
    await prisma.emailVerification.deleteMany({ where: { id: pending.id } })
    throw fail(400, 'EXPIRED')
  }

  // The attempt is counted first, and only if one is left, so parallel guesses cannot
  // slip past the limit.
  const counted = await prisma.emailVerification.updateMany({
    where: { id: pending.id, attempts: { lt: rules.MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  })
  if (counted.count === 0) {
    await prisma.emailVerification.deleteMany({ where: { id: pending.id } })
    throw fail(400, 'TOO_MANY_ATTEMPTS', { attempts_left: 0 })
  }

  const verdict = rules.judgeAttempt(pending, code, { userId: user.id, kind, email: pending.email }, now)
  if (!verdict.ok) {
    // The last wrong guess voids the request.
    if (verdict.code === 'TOO_MANY_ATTEMPTS') await prisma.emailVerification.deleteMany({ where: { id: pending.id } })
    throw fail(400, verdict.code, { attempts_left: verdict.attempts_left ?? 0 })
  }

  const profile = await findProfile(user.id)
  const subject = requireSubject(profile, kind)
  const domain = rules.emailDomain(pending.email)

  // A new verification also clears a "removed by QRCard" mark for this kind.
  const verification = rules.withBadge(profile.verification, kind, { method: 'EMAIL', domain, for: subject, at: now.toISOString() })

  await prisma.$transaction([
    prisma.profile.update({ where: { id: profile.id }, data: { verification } }),
    prisma.emailVerification.deleteMany({ where: { user_id: user.id, kind } }),
  ])

  return getState(user.id)
}

// ── State for the editor ──────────────────────────────────────────

async function getState(userId) {
  const profile = await findProfile(userId)
  const rows = await prisma.emailVerification.findMany({ where: { user_id: userId }, orderBy: { created_at: 'desc' } })
  const now = new Date()

  const state = { email_configured: require('../../config/mailer').isEmailConfigured(), code_ttl_minutes: rules.CODE_TTL_MINUTES }
  for (const kind of rules.KINDS) {
    const badge = rules.readBadge(profile.verification, kind)
    const pending = rows.find((row) => row.kind === kind)
    state[rules.kindKey(kind)] = {
      // The team's name while it sets the company on this card; the workplace is then that company.
      ...(kind === 'WORK' ? { locked_by: profile.lockedBy || null } : {}),
      // The student badge exists only on a student profile.
      available: kind === 'WORK' || profile.profile_type === 'STUDENT',
      // The published company or institution the badge attaches to; null when there is none yet.
      subject: rules.subjectFor(profile, kind) || null,
      // `method` is EMAIL (with `domain`) or ADMIN (with `checked`: the kind of document QRCard looked at).
      verified: badge
        ? { method: badge.method, domain: badge.domain || null, checked: badge.checked || null, for: badge.for, at: badge.at, active: rules.badgeIsActive(profile, kind) }
        : null,
      // When QRCard removed this verification, until the owner verifies again.
      revoked_at: badge ? null : rules.revokedAt(profile.verification, kind),
      pending: rules.isUsable(pending, now) ? serializePending(pending) : null,
    }
  }

  // Requests nobody can finish any more are cleared as they are noticed.
  const dead = rows.filter((row) => !rules.isUsable(row, now)).map((row) => row.id)
  if (dead.length) await prisma.emailVerification.deleteMany({ where: { id: { in: dead } } })

  return state
}

// ── Remove a badge ────────────────────────────────────────────────

async function removeBadge(userId, kind) {
  const profile = await findProfile(userId)
  const stored = profile.verification && typeof profile.verification === 'object' ? { ...profile.verification } : {}
  const hadBadge = Boolean(stored[rules.kindKey(kind)])
  delete stored[rules.kindKey(kind)]

  const [, cancelled] = await prisma.$transaction([
    prisma.profile.update({
      where: { id: profile.id },
      data: { verification: Object.keys(stored).length ? stored : Prisma.DbNull },
    }),
    // A code still waiting for this kind is cancelled as well.
    prisma.emailVerification.deleteMany({ where: { user_id: userId, kind } }),
  ])
  if (!hadBadge && cancelled.count === 0) throw fail(404, 'NOT_VERIFIED')

  return getState(userId)
}

module.exports = { requestCode, confirmCode, getState, removeBadge, findProfile, requireSubject, MESSAGES }
