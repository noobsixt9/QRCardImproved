/*
 * Signing up, signing in and resetting a password with a mobile number and an SMS code, and
 * adding, changing or removing the number on an account that is already signed in.
 *
 * The codes and their limits are auth.phone.codes.js; the messages go out through
 * utils/smsService.js; numbers are normalised once, by the request schemas
 * (auth.phone.schema.js → utils/phone.js), so everything here receives +9779XXXXXXXXX.
 *
 * What is decided here:
 *   - A number belongs to at most one account. The column has no unique constraint, so the
 *     check and the write happen together, in a transaction that holds a lock on the number.
 *   - A password is OPTIONAL for an account made with a number: it can sign in with a code
 *     every time. If one is given it follows the same 8-character rule as everywhere else.
 *   - Asking for a sign-in or reset code answers the same way whether or not the number has
 *     an account. A code is only sent when it does.
 *   - Sessions are issued exactly as for an email sign-in: signToken with the account's
 *     token version and the surface of the request. The admin address signs in ADMIN
 *     accounts only, and never creates an account.
 *   - A deactivated account is told so only after it has proved the code, never before.
 *   - Adding a number does not end other sessions. Changing or removing one tells the
 *     account (in the app, and by email when it has an address): it is a classic step of
 *     taking an account over.
 *   - With SMS unusable (production without a provider) every request for a code fails with
 *     503 "SMS is not set up" before anything is stored.
 */
const bcrypt = require('bcrypt')
const crypto = require('crypto')
const prisma = require('../../config/db')
const { sanitizeUser } = require('../../utils/user')
const { signToken } = require('../../utils/jwt')
const { maskPhone } = require('../../utils/phone')
const sms = require('../../utils/smsService')
const codes = require('./auth.phone.codes')
const notices = require('./auth.phone.notices')
const identityStore = require('../../utils/identityStore')

const CODE_MINUTES = Math.round(codes.LIMITS.CODE_TTL_MS / 60000)

function fail(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

// The same answer a wrong code gets, for every way a code sign-in can fail on who the person is.
const invalidCode = () => fail(400, 'CODE_INVALID', 'Invalid or expired code')

/** Same rule as auth.service.js surfaceFor: an admin-surface session is only ever an ADMIN's. */
const surfaceFor = (user, surface) => (surface === 'admin' ? (user.role === 'ADMIN' ? 'admin' : 'app') : surface || null)

const resolveReferrer = (code, who) => (code ? require('../rewards/rewards.service').resolveReferrer(code, who) : null)

const findByPhone = (phone, db = prisma) => db.user.findFirst({ where: { phone }, orderBy: { created_at: 'asc' } })

async function assertPhoneFree(phone, db = prisma) {
  if (await db.user.findFirst({ where: { phone }, select: { id: true } })) {
    throw fail(409, 'PHONE_TAKEN', 'This mobile number already has an account. Sign in instead.')
  }
}

/**
 * The same check as the email sign-up (identityStore.usernameAvailability): a name in any
 * letter case that is someone's, a team member's card address, or one nobody may take.
 * → the stored (lower-case) name.
 */
async function assertUsernameFree(username, db = prisma) {
  const answer = await identityStore.usernameAvailability(username, db)
  if (answer.available) return answer.username
  throw answer.reason === 'taken' ? fail(409, 'USERNAME_TAKEN', answer.message) : fail(400, 'USERNAME_INVALID', answer.message)
}

/** What every "a code is on its way" answer carries. Never the code. */
function codeAnswer(phone, issued) {
  const data = {
    phone,
    expires_at: issued.expires_at.toISOString(),
    resend_after: issued.resend_after,
  }
  // Local development without a provider: the message is in the server log, and the page says so.
  if (sms.smsStatus().logged) data.dev_note = 'SMS is not set up on this server, so the code was written to the server log.'
  return data
}

/** Sends the code of `issued`. A message that never left takes its row with it. */
async function deliver(phone, issued, onFailure) {
  try {
    await sms.sendSms({ to: phone, text: sms.codeMessage(issued.code, CODE_MINUTES) })
  } catch (err) {
    await codes.discardCode(issued.id)
    if (onFailure) await onFailure().catch(() => {})
    throw err
  }
}

/* ── Sign up ─────────────────────────────────────────────────────────────── */

async function requestSignupCode({ phone, username, password }) {
  sms.assertSmsUsable()
  await assertPhoneFree(phone)
  await assertUsernameFree(username)

  // No password is a real choice for these accounts; the pending row marks it with "".
  const password_hash = password ? await bcrypt.hash(password, 12) : ''
  const issued = await codes.issueCode({ phone, purpose: 'PHONE_SIGNUP' })
  const [, pending] = await prisma.$transaction([
    prisma.signupVerification.deleteMany({ where: { phone } }),
    // The code itself lives in the OTP table (auth.phone.codes.js); "sms" says so.
    prisma.signupVerification.create({ data: { phone, username, password_hash, otp_hash: 'sms', otp_expires: issued.expires_at } }),
  ])
  await deliver(phone, issued, () => prisma.signupVerification.deleteMany({ where: { id: pending.id } }))
  return codeAnswer(phone, issued)
}

async function verifySignupCode({ phone, otp, ref }, { surface = null } = {}) {
  // Split mode: accounts are created on the app address, never on the admin panel's.
  if (surface === 'admin') throw invalidCode()
  await codes.consumeCode({ phone, purpose: 'PHONE_SIGNUP', code: otp })

  const pending = await prisma.signupVerification.findFirst({ where: { phone }, orderBy: { created_at: 'desc' } })
  if (!pending) throw invalidCode()
  const referred_by_id = await resolveReferrer(ref, { phone })

  const user = await prisma.$transaction(async (tx) => {
    await codes.lockPhone(tx, phone)
    await identityStore.lockUsername(tx, pending.username)
    await assertPhoneFree(phone, tx)
    const username = await assertUsernameFree(pending.username, tx)
    const created = await tx.user.create({
      data: {
        phone,
        phone_verified_at: new Date(),
        username,
        password_hash: pending.password_hash || null,
        password_changed_at: pending.password_hash ? new Date() : null,
        role: 'USER',
        // The number was just proved by the code: the account's contact is confirmed.
        is_verified: true,
        is_active: true,
        referred_by_id,
        profile: { create: {} },
      },
    })
    await tx.signupVerification.deleteMany({ where: { phone } })
    return created
  })

  const token = signToken(user, { surface: surfaceFor(user, surface) })
  return { token, user: sanitizeUser(user) }
}

/* ── Sign in ─────────────────────────────────────────────────────────────── */

async function requestLoginCode({ phone }, { surface = null } = {}) {
  sms.assertSmsUsable()
  const user = await findByPhone(phone)
  // No account, or (on the admin address) not an administrator: a decoy, and no message.
  const real = Boolean(user) && !(surface === 'admin' && user.role !== 'ADMIN')
  const issued = await codes.issueCode({ phone, purpose: 'PHONE_LOGIN', decoy: !real })
  if (real) await deliver(phone, issued)
  return codeAnswer(phone, issued)
}

async function verifyLoginCode({ phone, otp }, { surface = null } = {}) {
  await codes.consumeCode({ phone, purpose: 'PHONE_LOGIN', code: otp })
  const user = await findByPhone(phone)
  if (!user) throw invalidCode()
  if (surface === 'admin' && user.role !== 'ADMIN') throw invalidCode()
  // Said only after the code was proved, so it never reveals which numbers have accounts.
  if (!user.is_active) throw fail(403, 'ACCOUNT_DEACTIVATED', 'Account has been deactivated')
  // The SMS code is the first step only for an account with two-step sign-in.
  return require('../account/twostep.service').sessionOrChallenge(user, { surface })
}

/* ── Password reset ──────────────────────────────────────────────────────── */

async function requestResetCode({ phone }) {
  sms.assertSmsUsable()
  const user = await findByPhone(phone)
  const issued = await codes.issueCode({ phone, purpose: 'PHONE_RESET', decoy: !user })
  if (user) await deliver(phone, issued)
  return codeAnswer(phone, issued)
}

/** The code for a reset, exchanged for the same short-lived reset token the email flow gives. */
async function verifyResetCode({ phone, code }, { hashResetToken }) {
  await codes.consumeCode({ phone, purpose: 'PHONE_RESET', code })
  const user = await findByPhone(phone)
  if (!user) throw invalidCode()
  const reset_token = crypto.randomBytes(32).toString('hex')
  await prisma.user.update({
    where: { id: user.id },
    data: { reset_token: hashResetToken(reset_token), reset_expires: new Date(Date.now() + 15 * 60 * 1000) },
  })
  return { reset_token }
}

/* ── The number on a signed-in account ───────────────────────────────────── */

async function requestLinkCode(userId, { phone }) {
  sms.assertSmsUsable()
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, phone: true } })
  if (!user) throw fail(404, 'NOT_FOUND', 'Account not found')
  if (user.phone === phone) throw fail(400, 'SAME_NUMBER', 'This is already the mobile number on your account.')
  await assertPhoneFree(phone)
  // Bound to this account: the code is of no use to anyone else who asks for the same number.
  const issued = await codes.issueCode({ phone, purpose: 'PHONE_LINK', bind: user.id })
  await deliver(phone, issued)
  return codeAnswer(phone, issued)
}

async function verifyLinkCode(userId, { phone, otp }) {
  await codes.consumeCode({ phone, purpose: 'PHONE_LINK', code: otp, bind: userId })
  const result = await prisma.$transaction(async (tx) => {
    await codes.lockPhone(tx, phone)
    const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, phone: true, email: true, username: true } })
    if (!user) throw fail(404, 'NOT_FOUND', 'Account not found')
    const other = await tx.user.findFirst({ where: { phone, id: { not: userId } }, select: { id: true } })
    if (other) throw fail(409, 'PHONE_TAKEN', 'This mobile number is already used by another account.')
    const phone_verified_at = new Date()
    await tx.user.update({ where: { id: userId }, data: { phone, phone_verified_at } })
    return { user, previous: user.phone, phone_verified_at }
  })

  const change = result.previous ? 'changed' : 'added'
  notices.tell(result.user, change, { phone, previous: result.previous, at: result.phone_verified_at })
  return { phone, phone_masked: maskPhone(phone), phone_verified_at: result.phone_verified_at, change }
}

async function removePhone(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, phone: true, email: true, username: true } })
  if (!user) throw fail(404, 'NOT_FOUND', 'Account not found')
  if (!user.phone) throw fail(400, 'NO_PHONE', 'There is no mobile number on this account.')
  // An account always keeps an email address or a number: without either nobody could sign in.
  if (!user.email) {
    throw fail(409, 'LAST_SIGN_IN_METHOD', 'This mobile number is the only way to sign in to this account, so it cannot be removed. You can change it to another number instead.')
  }
  // Guarded by the number that was just read, so a change made at the same moment is not undone.
  const changed = await prisma.user.updateMany({
    where: { id: userId, phone: user.phone, email: { not: null } },
    data: { phone: null, phone_verified_at: null },
  })
  if (changed.count === 0) throw fail(409, 'CHANGED', 'Your account changed a moment ago. Reload and try again.')
  notices.tell(user, 'removed', { previous: user.phone, at: new Date() })
  return { phone: null }
}

module.exports = {
  requestSignupCode,
  verifySignupCode,
  requestLoginCode,
  verifyLoginCode,
  requestResetCode,
  verifyResetCode,
  requestLinkCode,
  verifyLinkCode,
  removePhone,
  findByPhone,
}
