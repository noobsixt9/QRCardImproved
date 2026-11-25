/*
 * Two-step sign-in (TOTP): turning it on and off, the code step of a sign-in, recovery codes,
 * and proving it is the owner before a sensitive change. Codes are utils/totp.js; what is
 * stored is twostep.codes.js; wrong answers are counted in account.attempts.js.
 *
 * Turning it on
 *   startEnrolment      the password is typed again; a new secret is made, stored encrypted and
 *                       NOT yet active, and returned to the signed-in owner once, in the body
 *                       of that answer (never in an address, never in a log).
 *   confirmEnrolment    a code from the app proves the secret arrived: two-step sign-in is on,
 *                       ten recovery codes are returned once, and every other session ends.
 *
 * Signing in
 *   sessionOrChallenge  what every way of signing in calls in place of signToken: an account
 *                       with two-step sign-in gets a challenge, not a session.
 *   completeChallenge   the challenge and a code (or a recovery code) give the session.
 *
 * A code works once: the step of the last accepted code is kept (User.totp_last_step) and is
 * moved forward in the same statement that accepts a code, so two requests with one code
 * cannot both pass. A recovery code is removed in the transaction that accepts it.
 *
 * An account with no password (Google only, or a mobile number only) sets one first with
 * "Forgot password": every one of these changes asks for the current password.
 */
const bcrypt = require('bcrypt')
const prisma = require('../../config/db')
const totp = require('../../utils/totp')
const codes = require('./twostep.codes')
const attempts = require('./account.attempts')
const notices = require('./account.notices')
const { signToken } = require('../../utils/jwt')
const { sanitizeUser } = require('../../utils/user')

const CHALLENGE_KIND = 'TWO_STEP_CHALLENGE'
/** At most this many sign-ins of one account can be waiting at their code step. */
const MAX_OPEN_CHALLENGES = 5

function refuse(status, code, message, extra = {}) {
  const err = new Error(message)
  err.status = status
  err.code = code
  Object.assign(err, extra)
  return err
}

const CODE_INVALID = () => refuse(403, 'TWO_STEP_INVALID', 'That code is not correct, or it has already been used. Wait for a new code and try again.')
const CHALLENGE_INVALID = () => refuse(401, 'TWO_STEP_CHALLENGE_INVALID', 'This sign-in took too long or is no longer valid. Sign in again.')

const isEnabled = (user) => Boolean(user?.totp_enabled_at && user.totp_secret_enc)

/** REQUIRE_ADMIN_2FA=1: an administrator without two-step sign-in is kept out of /api/admin. */
const adminTwoStepRequired = (env = process.env) => ['1', 'true', 'yes', 'on'].includes(String(env.REQUIRE_ADMIN_2FA || '').trim().toLowerCase())
const mustEnrol = (user, env = process.env) => user?.role === 'ADMIN' && adminTwoStepRequired(env) && !user.totp_enabled_at

const surfaceFor = (user, surface) => (surface === 'admin' ? (user.role === 'ADMIN' ? 'admin' : 'app') : surface || null)

/* ── Checking a code ─────────────────────────────────────────────────────── */

/**
 * Is `input` a working code for this account right now? Uses it up when it is.
 * → { ok: true, method: 'totp' | 'recovery', recovery_left? } or { ok: false }.
 */
async function useCode(user, input, { now = Date.now() } = {}) {
  if (!isEnabled(user)) return { ok: false }
  const kind = codes.codeKind(input)
  if (kind === 'totp') {
    const secret = codes.decryptSecret(user.totp_secret_enc, user.id)
    if (!secret) return { ok: false }
    const verdict = totp.verifyTotp(secret, input, { now, lastStep: user.totp_last_step })
    if (!verdict.ok) return { ok: false }
    // The step moves forward only if nobody used this code (or a later one) meanwhile.
    const moved = await prisma.$executeRaw`
      UPDATE "User" SET totp_last_step = ${verdict.step}
      WHERE id = ${user.id}::uuid AND totp_enabled_at IS NOT NULL AND (totp_last_step IS NULL OR totp_last_step < ${verdict.step})`
    return moved === 1 ? { ok: true, method: 'totp' } : { ok: false }
  }
  if (kind === 'recovery') {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw`SELECT totp_recovery_hashes FROM "User" WHERE id = ${user.id}::uuid AND totp_enabled_at IS NOT NULL FOR UPDATE`
      const stored = Array.isArray(rows[0]?.totp_recovery_hashes) ? rows[0].totp_recovery_hashes : []
      const index = codes.findRecoveryCode(user.id, stored, input)
      if (index === -1) return { ok: false }
      const left = stored.filter((_, i) => i !== index)
      await tx.user.update({ where: { id: user.id }, data: { totp_recovery_hashes: left } })
      return { ok: true, method: 'recovery', recovery_left: left.length }
    })
  }
  return { ok: false }
}

/* ── Proving it is the owner (the password, and the code when two-step sign-in is on) ── */

/**
 * Throws unless `given` ({ password, code }) proves the signed-in account's owner is asking.
 * Codes: PASSWORD_NOT_SET, PASSWORD_REQUIRED, TWO_STEP_CODE_REQUIRED (400); PASSWORD_INCORRECT,
 * TWO_STEP_INVALID (403); TOO_MANY_ATTEMPTS (429). → the account row.
 *   needCode   false: the password alone (starting enrolment, when there is no code yet)
 */
async function proveOwner(userId, given = {}, { needCode = true } = {}) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user || !user.is_active) throw refuse(404, 'NOT_FOUND', 'Account not found')
  if (!user.password_hash) {
    throw refuse(400, 'PASSWORD_NOT_SET', 'This account has no password yet. Set one with "Forgot Password" on the sign-in page, then try again.')
  }
  const password = typeof given.password === 'string' ? given.password : ''
  if (!password) throw refuse(400, 'PASSWORD_REQUIRED', 'Enter your current password to confirm this change.')
  const wantsCode = needCode && isEnabled(user)
  if (wantsCode && !codes.codeKind(given.code)) {
    throw refuse(400, 'TWO_STEP_CODE_REQUIRED', 'Enter the 6-digit code from your authenticator app, or a recovery code.')
  }

  await attempts.begin(user.id, 'STEPUP')
  if (!(await bcrypt.compare(password, user.password_hash))) throw refuse(403, 'PASSWORD_INCORRECT', 'That password is not correct.')
  let used = null
  if (wantsCode) {
    used = await useCode(user, given.code)
    if (!used.ok) throw CODE_INVALID()
    if (used.method === 'recovery') notices.tell(user, 'recovery_used', { left: used.recovery_left })
  }
  await attempts.succeed(user.id, 'STEPUP')
  return { user, used }
}

/* ── The settings page ───────────────────────────────────────────────────── */

async function status(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, password_hash: true, totp_enabled_at: true, totp_secret_enc: true, totp_recovery_hashes: true },
  })
  if (!user) throw refuse(404, 'NOT_FOUND', 'Account not found')
  const enabled = isEnabled(user)
  return {
    enabled,
    enabled_at: enabled ? user.totp_enabled_at : null,
    recovery_codes_left: enabled && Array.isArray(user.totp_recovery_hashes) ? user.totp_recovery_hashes.length : 0,
    has_password: Boolean(user.password_hash),
    is_admin: user.role === 'ADMIN',
    // An administrator is asked to turn it on; with REQUIRE_ADMIN_2FA the panel insists.
    recommended: user.role === 'ADMIN' && !enabled,
    required: mustEnrol(user),
  }
}

async function startEnrolment(userId, { password }) {
  const { user } = await proveOwner(userId, { password }, { needCode: false })
  if (isEnabled(user)) throw refuse(409, 'TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on for this account.')
  const secret = totp.newSecret()
  // Guarded: never over a secret that is in use.
  const stored = await prisma.user.updateMany({
    where: { id: user.id, totp_enabled_at: null },
    data: { totp_secret_enc: codes.encryptSecret(secret, user.id), totp_last_step: null, totp_recovery_hashes: [] },
  })
  if (stored.count === 0) throw refuse(409, 'TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on for this account.')
  const account = user.email || user.username
  return {
    secret: totp.base32Encode(secret),
    otpauth_uri: totp.otpauthUri({ secret, account }),
    account,
    digits: totp.DIGITS,
    period: totp.PERIOD_SECONDS,
  }
}

/** A fresh token for the device that made the change; every other session has just ended. */
const freshToken = (user, session) => signToken(user, { surface: surfaceFor(user, session?.surface) })

async function confirmEnrolment(userId, { code }, { session = null, now = Date.now() } = {}) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) throw refuse(404, 'NOT_FOUND', 'Account not found')
  if (isEnabled(user)) throw refuse(409, 'TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on for this account.')
  const secret = codes.decryptSecret(user.totp_secret_enc, user.id)
  if (!secret) throw refuse(400, 'TWO_STEP_NOT_STARTED', 'Start again: enter your password to get a new QR code.')

  await attempts.begin(user.id, 'STEPUP')
  const verdict = totp.verifyTotp(secret, typeof code === 'string' ? code : '', { now })
  if (!verdict.ok) throw CODE_INVALID()

  const recovery = codes.newRecoveryCodes()
  // Guarded by the very secret that was just proved, so two confirmations cannot both win.
  const changed = await prisma.user.updateMany({
    where: { id: user.id, totp_enabled_at: null, totp_secret_enc: user.totp_secret_enc },
    data: {
      totp_enabled_at: new Date(now),
      totp_last_step: verdict.step,
      totp_recovery_hashes: recovery.map((value) => codes.hashRecoveryCode(user.id, value)),
      token_version: { increment: 1 },
    },
  })
  if (changed.count === 0) throw refuse(409, 'TWO_STEP_ALREADY_ON', 'Two-step sign-in is already on for this account.')
  await attempts.succeed(user.id, 'STEPUP')
  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  notices.tell(fresh, 'two_step_on')
  return { enabled: true, recovery_codes: recovery, token: freshToken(fresh, session), other_sessions_ended: true }
}

const CLEARED = { totp_secret_enc: null, totp_enabled_at: null, totp_recovery_hashes: [], totp_last_step: null }

async function disable(userId, given, { session = null } = {}) {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { totp_enabled_at: true, totp_secret_enc: true } })
  if (!isEnabled(current)) throw refuse(409, 'TWO_STEP_NOT_ON', 'Two-step sign-in is not on for this account.')
  const { user } = await proveOwner(userId, given)
  const changed = await prisma.user.updateMany({
    where: { id: user.id, totp_enabled_at: { not: null } },
    data: { ...CLEARED, token_version: { increment: 1 } },
  })
  if (changed.count === 0) throw refuse(409, 'TWO_STEP_NOT_ON', 'Two-step sign-in is not on for this account.')
  await prisma.identityChange.deleteMany({ where: { user_id: user.id, kind: CHALLENGE_KIND } })
  const fresh = await prisma.user.findUnique({ where: { id: user.id } })
  notices.tell(fresh, 'two_step_off')
  return { enabled: false, token: freshToken(fresh, session), other_sessions_ended: true }
}

async function regenerateRecoveryCodes(userId, given) {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { totp_enabled_at: true, totp_secret_enc: true } })
  if (!isEnabled(current)) throw refuse(409, 'TWO_STEP_NOT_ON', 'Two-step sign-in is not on for this account.')
  const { user } = await proveOwner(userId, given)
  const recovery = codes.newRecoveryCodes()
  const changed = await prisma.user.updateMany({
    where: { id: user.id, totp_enabled_at: { not: null } },
    data: { totp_recovery_hashes: recovery.map((value) => codes.hashRecoveryCode(user.id, value)) },
  })
  if (changed.count === 0) throw refuse(409, 'TWO_STEP_NOT_ON', 'Two-step sign-in is not on for this account.')
  notices.tell(user, 'recovery_regenerated')
  return { recovery_codes: recovery }
}

/**
 * An administrator turns two-step sign-in off for an account whose owner lost the device and
 * the recovery codes. Every session of the account ends and the owner is told by email.
 * (The acting admin's own password is checked by the route: admin.reauth.js.)
 */
async function adminReset(targetId) {
  const user = await prisma.user.findUnique({ where: { id: targetId } })
  if (!user) throw refuse(404, 'NOT_FOUND', 'User not found')
  const wasOn = isEnabled(user)
  const hadPending = Boolean(user.totp_secret_enc)
  if (!wasOn && !hadPending) return { changed: false, user: { id: user.id, username: user.username, email: user.email } }
  await prisma.user.update({ where: { id: user.id }, data: { ...CLEARED, ...(wasOn ? { token_version: { increment: 1 } } : {}) } })
  await prisma.identityChange.deleteMany({ where: { user_id: user.id, kind: { in: [CHALLENGE_KIND, attempts.KIND.LOGIN, attempts.KIND.STEPUP] } } })
  if (wasOn) notices.tell(user, 'two_step_reset')
  return { changed: wasOn, user: { id: user.id, username: user.username, email: user.email } }
}

/* ── Signing in ──────────────────────────────────────────────────────────── */

/**
 * The end of every sign-in. An account without two-step sign-in gets its session; one with it
 * gets a challenge that is good for five minutes, on the surface it was asked on, and for
 * nothing but POST /api/auth/2fa/verify.
 */
async function sessionOrChallenge(user, { surface = null, now = Date.now() } = {}) {
  const boundSurface = surfaceFor(user, surface)
  if (!isEnabled(user)) {
    return {
      token: signToken(user, { surface: boundSurface }),
      user: sanitizeUser(user),
      // The admin panel sends such an administrator to its Security page first.
      ...(mustEnrol(user) ? { two_step_setup_required: true } : {}),
    }
  }
  const challenge = codes.newChallenge()
  const open = await prisma.identityChange.findMany({ where: { user_id: user.id, kind: CHALLENGE_KIND }, orderBy: { created_at: 'desc' }, select: { id: true, expires_at: true } })
  const stale = open.filter((row, index) => row.expires_at.getTime() <= now || index >= MAX_OPEN_CHALLENGES - 1).map((row) => row.id)
  if (stale.length) await prisma.identityChange.deleteMany({ where: { id: { in: stale } } })
  await prisma.identityChange.create({
    data: {
      user_id: user.id,
      kind: CHALLENGE_KIND,
      // What the challenge is bound to: the surface it was asked on and the account's token
      // version (a password change or reset in between ends it).
      new_value: JSON.stringify({ surface: boundSurface, ver: user.token_version ?? 0 }),
      token_hash: codes.hashChallenge(challenge),
      expires_at: new Date(now + codes.CHALLENGE_TTL_SECONDS * 1000),
    },
  })
  return { two_step_required: true, challenge, expires_in: codes.CHALLENGE_TTL_SECONDS }
}

async function completeChallenge({ challenge, code }, { surface = null, now = Date.now() } = {}) {
  if (!codes.isChallengeShaped(challenge)) throw CHALLENGE_INVALID()
  const hash = codes.hashChallenge(challenge)
  const row = await prisma.identityChange.findFirst({ where: { token_hash: hash, kind: CHALLENGE_KIND } })
  if (!row || !codes.sameHash(row.token_hash, hash) || row.expires_at.getTime() <= now) throw CHALLENGE_INVALID()
  let bound
  try { bound = JSON.parse(row.new_value) } catch { throw CHALLENGE_INVALID() }

  const user = await prisma.user.findUnique({ where: { id: row.user_id } })
  if (!user || !user.is_active || !isEnabled(user) || (user.token_version ?? 0) !== bound.ver) throw CHALLENGE_INVALID()
  // Asked on one address of the product, answered on the same one.
  if ((bound.surface || null) !== surfaceFor(user, surface)) throw CHALLENGE_INVALID()

  await attempts.begin(user.id, 'LOGIN', { now })
  const used = await useCode(user, typeof code === 'string' ? code : '', { now })
  if (!used.ok) throw CODE_INVALID()
  // Single use: only the request that removes the row gets the session.
  const taken = await prisma.identityChange.deleteMany({ where: { id: row.id, token_hash: hash } })
  if (taken.count !== 1) throw CHALLENGE_INVALID()
  await attempts.succeed(user.id, 'LOGIN')
  if (used.method === 'recovery') notices.tell(user, 'recovery_used', { left: used.recovery_left })
  return {
    token: signToken(user, { surface: bound.surface || null }),
    user: sanitizeUser(user),
    ...(used.method === 'recovery' ? { used_recovery_code: true, recovery_codes_left: used.recovery_left } : {}),
  }
}

module.exports = {
  CHALLENGE_KIND,
  isEnabled,
  adminTwoStepRequired,
  mustEnrol,
  useCode,
  proveOwner,
  status,
  startEnrolment,
  confirmEnrolment,
  disable,
  regenerateRecoveryCodes,
  adminReset,
  sessionOrChallenge,
  completeChallenge,
}
