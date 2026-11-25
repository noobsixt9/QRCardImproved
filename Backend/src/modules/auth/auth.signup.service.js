/*
 * Signing up with an email address: the account is made by pressing "Confirm Account" on the
 * page that an emailed link opens, and by nothing else.
 *
 *   requestSignupLink   the Register form. Checks the name and the mailbox, keeps the request
 *                       as a pending row (SignupVerification) and emails the link.
 *   resendSignupLink    "Resend" and the "send a new link" form. Answers the same whether or
 *                       not anything is pending for the address.
 *   previewSignupLink   the confirmation page asks what the link would create (the username
 *                       and the address), so the person can see it before pressing the button.
 *   confirmSignupLink   the button. Creates the account and issues NO session: the person
 *                       signs in afterwards, with the password they chose.
 *
 * What holds (tokens and times are signup.link.js):
 *   - Only a hash of the token is stored. The token is never logged and never returned by
 *     the API. The one exception is local development: with LOG_SIGNUP_LINKS=1 and NODE_ENV
 *     other than "production" the link is written to the server log.
 *   - One pending row per address. A new request or a resend replaces the token, so the link
 *     sent before stops working. A new request also replaces the username and the password:
 *     whoever confirms gets the LATEST request's password. Only the mailbox's owner ever has
 *     the link, and the confirmation page names the username it is about to create.
 *   - A pending row reserves nothing. The username and the mailbox are checked again, under
 *     the same locks every other sign-up takes, in the transaction that creates the account;
 *     the row is deleted in that transaction, so a link works once.
 *   - Rows whose link ran out a week ago are removed whenever a new request comes in.
 */
const bcrypt = require('bcrypt')
const prisma = require('../../config/db')
const identityStore = require('../../utils/identityStore')
const { sendSignupConfirmEmail } = require('../../utils/mailService')
const link = require('./signup.link')
const { assertEmailFree, assertUsernameAvailable } = require('./auth.service')

const resolveReferrer = (code, who) => (code ? require('../rewards/rewards.service').resolveReferrer(code, who) : null)

function refuse(status, code, message) {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

const LINK_INVALID = () => refuse(400, 'LINK_INVALID', 'This confirmation link is not valid any more. It may have been used already, or replaced by a newer one.')
const LINK_EXPIRED = () => refuse(400, 'LINK_EXPIRED', 'This confirmation link has expired. Ask for a new one.')

/** Local development only: never in production, and only when asked for by name. */
const linksAreLogged = (env = process.env) => env.NODE_ENV !== 'production' && env.LOG_SIGNUP_LINKS === '1'

/** Emails the link. Resolves the send result; the link itself goes nowhere else. */
async function deliver({ email, username, token, ref, baseUrl }) {
  const url = link.buildLink(baseUrl, token, ref)
  if (linksAreLogged()) console.log(`[signup-link] ${email} ${url}`)
  return sendSignupConfirmEmail(email, { url, username, expiresHours: link.LINK_TTL_HOURS })
}

/** Pending sign-ups by email whose link ran out long ago. Never an SMS sign-up's row. */
function forgetStalePending(now = Date.now()) {
  return prisma.signupVerification
    .deleteMany({ where: { email: { not: null }, otp_expires: { lt: new Date(now - link.PENDING_KEPT_AFTER_EXPIRY_MS) } } })
    .catch(() => {})
}

// `email` and `username` arrive in their stored form (auth.schema.js → utils/identityFields.js).
async function requestSignupLink({ email, username, password, ref }, { baseUrl }) {
  await assertEmailFree(email)
  await assertUsernameAvailable(username)

  const password_hash = await bcrypt.hash(password, 12)
  const token = link.newToken()
  const pending = { username, password_hash, otp_hash: link.hashToken(token), otp_expires: link.linkExpiry() }
  await prisma.signupVerification.upsert({ where: { email }, update: pending, create: { email, ...pending } })
  await forgetStalePending()

  const mail = await deliver({ email, username, token, ref, baseUrl })
  return {
    email,
    expires_at: pending.otp_expires.toISOString(),
    email_sent: mail.sent === true,
    resend_after: link.RESEND_COOLDOWN_SECONDS,
  }
}

/**
 * A new link for a sign-up that is waiting. Nothing in the answer, and nothing in how long it
 * takes, says whether one is: the email is sent after the answer has gone.
 */
async function resendSignupLink({ email, ref }, { baseUrl }) {
  const answer = { resend_after: link.RESEND_COOLDOWN_SECONDS }
  // Both are always read, so the work done does not depend on what is found.
  const [pending, account] = await Promise.all([
    prisma.signupVerification.findUnique({ where: { email } }),
    identityStore.findUserByEmail(email),
  ])
  // Nothing waiting, a link sent a moment ago, or the mailbox got an account in the meantime.
  if (!pending || account || link.secondsUntilResend(pending) > 0) return answer

  const token = link.newToken()
  // Guarded by the hash that was just read, so two requests at once send one link, not two.
  const changed = await prisma.signupVerification.updateMany({
    where: { id: pending.id, otp_hash: pending.otp_hash },
    data: { otp_hash: link.hashToken(token), otp_expires: link.linkExpiry() },
  })
  if (changed.count === 1) {
    deliver({ email, username: pending.username, token, ref, baseUrl }).catch((err) => console.error('[signup-link] email not sent:', err.message))
  }
  return answer
}

/** The pending sign-up a token opens. Refuses a wrong, used, replaced or expired one. */
async function pendingFor(token, client = prisma) {
  if (!link.isTokenShaped(token)) throw LINK_INVALID()
  const row = await client.signupVerification.findFirst({ where: { otp_hash: link.hashToken(token), email: { not: null } } })
  if (!link.tokenMatches(row, token)) throw LINK_INVALID()
  if (link.isExpired(row)) throw LINK_EXPIRED()
  return row
}

async function previewSignupLink({ token }) {
  const pending = await pendingFor(token)
  return { email: pending.email, username: pending.username, expires_at: pending.otp_expires.toISOString() }
}

async function confirmSignupLink({ token, ref }, { surface = null } = {}) {
  // Split mode: accounts are created on the app address, never on the admin panel's.
  if (surface === 'admin') throw LINK_INVALID()
  const found = await pendingFor(token)
  const referred_by_id = await resolveReferrer(ref, { email: found.email })

  try {
    // `User.email` has no unique rule in the database, so the checks and the write happen
    // together, in a transaction that holds a lock on the mailbox (and on the name).
    const user = await prisma.$transaction(async (tx) => {
      await identityStore.lockEmail(tx, found.email)
      await identityStore.lockUsername(tx, found.username)
      // Read again under the lock: a second press, or a newer link, has changed or removed the row.
      const pending = await tx.signupVerification.findUnique({ where: { id: found.id } })
      if (!link.tokenMatches(pending, token)) throw LINK_INVALID()
      if (link.isExpired(pending)) throw LINK_EXPIRED()

      await assertEmailFree(pending.email, tx)
      const username = await assertUsernameAvailable(pending.username, tx)
      const created = await tx.user.create({
        data: {
          email: pending.email,
          email_key: require('../../utils/identity').emailIdentityKey(pending.email),
          username,
          password_hash: pending.password_hash,
          password_changed_at: new Date(),
          role: 'USER',
          is_verified: true, // the link was opened from this mailbox
          is_active: true,
          // Who invited them, from a referral link. Set here, at sign-up, and never again.
          referred_by_id,
          profile: { create: {} },
        },
      })
      await tx.signupVerification.deleteMany({ where: { id: pending.id } })
      return created
    })
    // No token, no session: the person signs in next.
    return { email: user.email }
  } catch (err) {
    if (err.code === 'USERNAME_TAKEN' || err.code === 'EMAIL_TAKEN') {
      // This request can never be confirmed now: the link dies with it.
      await prisma.signupVerification.deleteMany({ where: { id: found.id, otp_hash: found.otp_hash } }).catch(() => {})
      throw err.code === 'USERNAME_TAKEN'
        ? refuse(409, 'USERNAME_TAKEN', `The username "${found.username}" was taken by someone else while this link was waiting. Sign up again with another username.`)
        : refuse(409, 'EMAIL_TAKEN', 'This email address already has an account. Log in instead.')
    }
    throw err
  }
}

/** The account has seen the plan chooser and chose, skipped or started paying. Once only. */
async function markPlanPrompted(userId) {
  await prisma.user.updateMany({ where: { id: userId, plan_prompted_at: null }, data: { plan_prompted_at: new Date() } })
  return { needs_plan_choice: false }
}

module.exports = {
  linksAreLogged,
  requestSignupLink,
  resendSignupLink,
  previewSignupLink,
  confirmSignupLink,
  markPlanPrompted,
}
