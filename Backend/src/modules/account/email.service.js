/*
 * Changing the email address of a signed-in account.
 *
 *   requestEmailChange   the password (and the code, with two-step sign-in) is typed again. The
 *                        request is kept as ONE pending row per account (IdentityChange, kind
 *                        EMAIL) and a confirmation LINK goes to the NEW address. The address
 *                        on the account is told at once that a change was asked for.
 *   resend / cancel      from Settings, where the pending change is shown.
 *   previewEmailChange   the confirmation page asks what the link would do.
 *   confirmEmailChange   the button on that page (a POST, never a GET). Under the lock every
 *                        sign-up takes for that mailbox: the mailbox must still be free, the
 *                        address and its mailbox key are swapped, every session of the account
 *                        ends, and the OLD address is told again.
 *
 * What holds:
 *   - The token follows the sign-up link's pattern (auth/signup.link.js): 32 random bytes,
 *     only an HMAC stored, under a key of its own ("email-change"), single use, 24 hours.
 *     Never logged, except locally with LOG_SIGNUP_LINKS=1 outside production.
 *   - The answer to a request is the same whether or not the new address already has an
 *     account: the pending row is made either way, the link is simply not sent when it has
 *     (and could not be confirmed if it were). Nothing says which.
 *   - GOOGLE SIGN-IN. Google sign-in finds an account by the mailbox Google has verified, and a
 *     Firebase sign-in by its linked id (User.firebase_uid). After a change the account
 *     belongs to the new mailbox only: the Firebase link is removed, so the Google account of
 *     the OLD address no longer opens it, and the Google account of the NEW address does,
 *     which is the very mailbox that confirmed the link. While a change is only pending
 *     nothing about sign-in changes at all. Two-step sign-in, when on, still asks for its code.
 */
const crypto = require('crypto')
const prisma = require('../../config/db')
const identity = require('../../utils/identity')
const identityStore = require('../../utils/identityStore')
const { deriveKey } = require('../../config/secrets')
const link = require('../auth/signup.link')
const twoStep = require('./twostep.service')
const notices = require('./account.notices')

const KIND = 'EMAIL'
const CONFIRM_PATH = '/confirm-email'

function refuse(status, code, message, extra = {}) {
  const err = new Error(message)
  err.status = status
  err.code = code
  Object.assign(err, extra)
  return err
}

const LINK_INVALID = () => refuse(400, 'LINK_INVALID', 'This confirmation link is not valid any more. It may have been used already, cancelled, or replaced by a newer one.')
const LINK_EXPIRED = () => refuse(400, 'LINK_EXPIRED', 'This confirmation link has expired. Ask for the change again in Settings.')

const hashToken = (token) => crypto.createHmac('sha256', deriveKey('email-change')).update(String(token)).digest('hex')
const tokenMatches = (row, token) => Boolean(row) && row.kind === KIND && link.isTokenShaped(token) && link.sameHash(row.token_hash, hashToken(token))
const isExpired = (row, now = Date.now()) => new Date(row.expires_at).getTime() <= Number(now)

/** Seconds until another link may be sent for this row (60 s after the last one). */
function secondsUntilResend(row, now = Date.now()) {
  const sentAt = new Date(row.expires_at).getTime() - link.LINK_TTL_MS
  return Math.min(Math.max(Math.ceil((sentAt + link.RESEND_COOLDOWN_SECONDS * 1000 - Number(now)) / 1000), 0), link.RESEND_COOLDOWN_SECONDS)
}

function buildLink(base, token) {
  const url = new URL(CONFIRM_PATH, `${String(base).replace(/\/+$/, '')}/`)
  url.searchParams.set('token', token)
  return url.toString()
}

/** Local development only, the same switch as the sign-up link. */
const linksAreLogged = (env = process.env) => env.NODE_ENV !== 'production' && env.LOG_SIGNUP_LINKS === '1'

/** Emails the link to the new address. The link goes nowhere else. */
async function deliver({ to, username, token, baseUrl }) {
  const url = buildLink(baseUrl, token)
  if (linksAreLogged()) console.log(`[email-change-link] ${to} ${url}`)
  const { emailChangeConfirmEmail } = require('../../utils/emailTemplates')
  const mail = emailChangeConfirmEmail({ url, username, expiresHours: link.LINK_TTL_HOURS })
  return require('../../utils/mailService').sendEmail({ to, subject: mail.subject, html: mail.html })
}

const present = (row, now = Date.now()) => (row
  ? { new_email: row.new_value, expires_at: row.expires_at, expired: isExpired(row, now), resend_after: secondsUntilResend(row, now) }
  : null)

const pendingRow = (userId, client = prisma) => client.identityChange.findFirst({ where: { user_id: userId, kind: KIND }, orderBy: { created_at: 'desc' } })

/** Is this mailbox some OTHER account's? */
async function takenByAnother(email, userId, client = prisma) {
  const holders = await identityStore.findUsersByEmail(email, client)
  return holders.some((holder) => holder.id !== userId)
}

async function getPending(userId) {
  return { pending: present(await pendingRow(userId)) }
}

// `new_email` arrives in its stored form (utils/identityFields.js emailField).
async function requestEmailChange(userId, { new_email: newEmail, password, code }, { baseUrl }) {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
  if (!current) throw refuse(404, 'NOT_FOUND', 'Account not found')
  if (current.email && String(current.email).toLowerCase() === newEmail) {
    throw refuse(400, 'SAME_EMAIL', 'This is already the email address on your account.')
  }
  const { user } = await twoStep.proveOwner(userId, { password, code })

  const token = link.newToken()
  const expires_at = link.linkExpiry()
  // One pending change per account: a new request replaces the one before, and its link.
  const row = await prisma.$transaction(async (tx) => {
    await tx.identityChange.deleteMany({ where: { user_id: user.id, kind: KIND } })
    return tx.identityChange.create({ data: { user_id: user.id, kind: KIND, new_value: newEmail, token_hash: hashToken(token), expires_at } })
  })

  // Read either way, so the work done does not depend on the answer; the mail goes after the reply.
  const taken = await takenByAnother(newEmail, user.id)
  if (!taken) {
    deliver({ to: newEmail, username: user.username, token, baseUrl }).catch((err) => console.error('[email-change] email not sent:', err.message))
  }
  // The address on the account hears about it now, not only when it is too late.
  if (user.email) notices.tell(user, 'email_change_requested', { to: newEmail })
  return { pending: present(row) }
}

async function resendEmailChange(userId, { baseUrl }) {
  const row = await pendingRow(userId)
  if (!row) throw refuse(404, 'NO_PENDING_CHANGE', 'There is no email change waiting to be confirmed.')
  const wait = secondsUntilResend(row)
  if (wait > 0) throw refuse(429, 'RESEND_COOLDOWN', `A link was sent a moment ago. Try again in ${wait} seconds.`, { retry_after: wait })
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, username: true } })
  const token = link.newToken()
  // Guarded by the hash that was just read: two presses send one link.
  const changed = await prisma.identityChange.updateMany({
    where: { id: row.id, token_hash: row.token_hash },
    data: { token_hash: hashToken(token), expires_at: link.linkExpiry() },
  })
  if (changed.count === 1 && !(await takenByAnother(row.new_value, userId))) {
    deliver({ to: row.new_value, username: user?.username, token, baseUrl }).catch((err) => console.error('[email-change] email not sent:', err.message))
  }
  return { pending: present(await pendingRow(userId)) }
}

async function cancelEmailChange(userId) {
  const removed = await prisma.identityChange.deleteMany({ where: { user_id: userId, kind: KIND } })
  return { pending: null, cancelled: removed.count > 0 }
}

/** The pending change a token opens. Refuses a wrong, used, cancelled, replaced or expired one. */
async function pendingFor(token, client = prisma) {
  if (!link.isTokenShaped(token)) throw LINK_INVALID()
  const row = await client.identityChange.findFirst({ where: { token_hash: hashToken(token), kind: KIND } })
  if (!tokenMatches(row, token)) throw LINK_INVALID()
  if (isExpired(row)) throw LINK_EXPIRED()
  return row
}

async function previewEmailChange({ token }) {
  const row = await pendingFor(token)
  const user = await prisma.user.findUnique({ where: { id: row.user_id }, select: { username: true, is_active: true } })
  if (!user || !user.is_active) throw LINK_INVALID()
  // Only the holder of the link (the new mailbox) reads this: the username and the new address.
  return { username: user.username, new_email: row.new_value, expires_at: row.expires_at }
}

async function confirmEmailChange({ token }) {
  const found = await pendingFor(token)
  try {
    const result = await prisma.$transaction(async (tx) => {
      // The same lock every sign-up for this mailbox takes: checked and written together.
      await identityStore.lockEmail(tx, found.new_value)
      const row = await tx.identityChange.findUnique({ where: { id: found.id } })
      if (!tokenMatches(row, token)) throw LINK_INVALID()
      if (isExpired(row)) throw LINK_EXPIRED()
      const user = await tx.user.findUnique({ where: { id: row.user_id } })
      if (!user || !user.is_active) throw LINK_INVALID()
      const parsed = identity.normalizeEmail(row.new_value)
      if (!parsed.ok) throw LINK_INVALID()
      if (await takenByAnother(parsed.email, user.id, tx)) throw refuse(409, 'EMAIL_TAKEN', 'This email address now belongs to another account, so the change cannot be made.')

      await tx.user.update({
        where: { id: user.id },
        data: {
          email: parsed.email,
          email_key: identity.emailIdentityKey(parsed.email),
          is_verified: true, // the link was opened from this mailbox
          // The Firebase / Google link belonged to the old mailbox (see the note at the top).
          firebase_uid: null,
          // A reset code sent to the old address must not outlive the change.
          reset_token: null,
          reset_expires: null,
          token_version: { increment: 1 },
        },
      })
      await tx.identityChange.deleteMany({ where: { user_id: user.id, kind: KIND } })
      await tx.oTP.deleteMany({ where: { email: { in: [user.email, parsed.email].filter(Boolean) } } })
      return { user, email: parsed.email }
    })
    const { user, email } = result
    // The old address is told (and the bell); the new one already knows.
    notices.tell({ id: user.id, email: user.email }, 'email_changed', { to: email }, { emailTo: user.email || null })
    // No token, no session: the person signs in next, with the new address.
    return { email, username: user.username, sessions_ended: true }
  } catch (err) {
    if (err.code === 'EMAIL_TAKEN') {
      // This request can never be confirmed now: the link dies with it.
      await prisma.identityChange.deleteMany({ where: { id: found.id, token_hash: found.token_hash } }).catch(() => {})
    }
    throw err
  }
}

module.exports = {
  KIND,
  CONFIRM_PATH,
  hashToken,
  buildLink,
  secondsUntilResend,
  linksAreLogged,
  getPending,
  requestEmailChange,
  resendEmailChange,
  cancelEmailChange,
  previewEmailChange,
  confirmEmailChange,
}
