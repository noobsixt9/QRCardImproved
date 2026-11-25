const prisma = require('../../config/db')
const bcrypt = require('bcrypt')
const crypto = require('crypto')
const { Prisma } = require('@prisma/client')
const { sanitizeUser } = require('../../utils/user')
const identity = require('../../utils/identity')
const identityStore = require('../../utils/identityStore')
const { signToken } = require('../../utils/jwt')
const { deriveKey } = require('../../config/secrets')
const { identityFromTokenInfo, looksLikeIdToken } = require('./google.identity')
const twoStep = require('../account/twostep.service')
const {
  sendSignupOtpEmail,
  SIGNUP_OTP_EXPIRY_MINUTES,
} = require('../../utils/mailService')

// The inviter behind a referral code (null for none or an unusable one). Never throws.
const resolveReferrer = (code, who) => (code ? require('../rewards/rewards.service').resolveReferrer(code, who) : null)

const OTP_EXPIRY_MINUTES = SIGNUP_OTP_EXPIRY_MINUTES

function generateOtp() {
  return String(crypto.randomInt(100000, 1000000))
}

/**
 * What is stored for an emailed sign-in or password-reset code: a keyed hash bound to the
 * address and the purpose, never the code itself. Someone who can read the table cannot
 * read a working code out of it, and a code for one purpose is useless for another.
 */
function hashOtp(email, purpose, code) {
  return crypto
    .createHmac('sha256', deriveKey('otp-code'))
    .update(`${purpose}|${String(email).trim().toLowerCase()}|${String(code).trim()}`)
    .digest('hex')
}

/** Only this hash of a password-reset token is stored; the token itself goes to the person once. */
function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex')
}

function sameHash(a, b) {
  const left = Buffer.from(String(a || ''), 'hex')
  const right = Buffer.from(String(b || ''), 'hex')
  return left.length > 0 && left.length === right.length && crypto.timingSafeEqual(left, right)
}

function getOtpExpiry(minutes = OTP_EXPIRY_MINUTES) {
  return new Date(Date.now() + 1000 * 60 * minutes)
}

function refuse(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

/**
 * Refuses a username that cannot be taken, with the rule that refused it: 409 when it is
 * someone's already (or a team member's card address), 400 for a name nobody may take.
 * The one check for every way an account is made (utils/identityStore.js). → the stored name.
 */
async function assertUsernameAvailable(username, client = prisma) {
  const answer = await identityStore.usernameAvailability(username, client)
  if (answer.available) return answer.username
  throw refuse(answer.reason === 'taken' ? 409 : 400, answer.message, answer.reason === 'taken' ? 'USERNAME_TAKEN' : 'USERNAME_INVALID')
}

/**
 * Refuses an address that already has an account. "Already" is by mailbox, not by spelling:
 * another letter case, or for Gmail another placing of dots or a "+tag", is the same account.
 */
async function assertEmailFree(email, client = prisma) {
  if (await identityStore.findUserByEmail(email, client)) throw refuse(409, 'Email already taken', 'EMAIL_TAKEN')
}

/**
 * A free username made from a person's name, for accounts that never typed one (Google
 * sign-in). It passes exactly the checks a typed name passes: lower case, never reserved,
 * never digits only, never someone's already.
 */
async function generateUniqueUsername(baseName, { random = () => Math.floor(Math.random() * 10000) } = {}) {
  let base = identity.usernameBase(baseName, 15)
  if (base.length > 0 && base.length < 3) base = `${base}_user`
  // Nothing usable in the name (another script, a reserved word, only digits): a plain base.
  if (identity.usernameProblem(base)) base = 'member'

  const free = async (name) => (await identityStore.usernameAvailability(name)).available
  if (await free(base)) return base
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = `_${random()}`
    const candidate = `${base.slice(0, identity.USERNAME_MAX - suffix.length).replace(/_+$/, '')}${suffix}`
    if (await free(candidate)) return candidate
  }
  return `member_${Date.now()}`
}

/** True for the database's "that username exists" answer to a create. */
const isUniqueViolation = (err) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'

async function syncUser(firebase, { username, ref }) {
  const { uid, email: providerEmail, name, picture } = firebase || {}
  if (!uid) {
    const err = new Error('A Firebase sign-in is required')
    err.status = 401
    throw err
  }

  if (!providerEmail) {
    const err = new Error('Firebase account must have an email address')
    err.status = 400
    throw err
  }
  // The provider's spelling is not ours: the address is matched and stored in its canonical form.
  const parsed = identity.normalizeEmail(providerEmail)
  if (!parsed.ok) throw refuse(400, parsed.message, 'EMAIL_INVALID')
  const email = parsed.email

  const existing = await prisma.user.findUnique({ where: { firebase_uid: uid } })
  if (existing) {
    return { user: sanitizeUser(existing), is_new: false }
  }
  const referred_by_id = await resolveReferrer(ref, { email })

  // One at a time for this mailbox and this name: the checks and the write happen together.
  return prisma.$transaction(async (tx) => {
    await identityStore.lockEmail(tx, email)
    await identityStore.lockUsername(tx, username)
    const emailTaken = await identityStore.findUserByEmail(email, tx)
    if (emailTaken) {
      // Joining this sign-in to an account that already exists hands over that account, so the
      // address must be one the provider has verified: typing someone's email is not owning it.
      if (firebase.email_verified !== true) {
        const err = new Error('Verify this email address with your sign-in provider first')
        err.status = 403
        err.code = 'EMAIL_UNVERIFIED'
        throw err
      }
      if (!emailTaken.is_active) {
        const err = new Error('Account has been deactivated')
        err.status = 403
        throw err
      }
      if (emailTaken.firebase_uid && emailTaken.firebase_uid !== uid) {
        const err = new Error('This email is already linked with another social account')
        err.status = 409
        throw err
      }

      const linked = await tx.user.update({
        where: { id: emailTaken.id },
        data: { firebase_uid: uid },
      })
      return { user: sanitizeUser(linked), is_new: false, linked: true }
    }

    const user = await tx.user.create({
      data: {
        firebase_uid: uid,
        email,
        email_key: identity.emailIdentityKey(email),
        username: await assertUsernameAvailable(username, tx),
        role: 'USER',
        referred_by_id,
        profile: {
          create: {
            full_name: name || null,
            avatar_url: picture || null,
          },
        },
      },
    })

    return { user: sanitizeUser(user), is_new: true }
  })
}

// Signing up with an email address is auth.signup.service.js: the account is made from the
// link that is emailed, never from a code typed into a page.

/**
 * The surface a new session is bound to (split mode; null otherwise). `surface` is what the
 * controller read from the sign-in request's Origin (config/surfaces.js signInSurface).
 */
const surfaceFor = (user, surface) => (surface === 'admin' ? (user.role === 'ADMIN' ? 'admin' : 'app') : surface || null)

// One message for every way a sign-in can fail on who the person is, so nothing is confirmed.
function invalidCredentials() {
  const err = new Error('Invalid email/username or password')
  err.status = 401
  return err
}

/**
 * The accounts a sign-in could mean. What was typed is read as exactly one thing, in this
 * order (identity.classifyLoginIdentifier): an email address when it has an "@", else a mobile
 * number when it is one, else a username. So a username can never be answered with the
 * account of someone's address or number. Addresses and names match in any letter case.
 */
async function accountsForLogin(typed) {
  const who = identity.classifyLoginIdentifier(typed)
  if (who.kind === 'email') return identityStore.findUsersByEmail(who.email)
  // The account that number belongs to, if it has a password.
  if (who.kind === 'phone') return prisma.user.findMany({ where: { phone: who.phone } })
  if (who.kind === 'username') {
    const user = await identityStore.findUserByUsername(String(typed).trim())
    return user ? [user] : []
  }
  // Without a real value a filter would match every account.
  return []
}

async function login({ email, password }, { surface = null } = {}) {
  const users = await accountsForLogin(email)

  if (users.length === 0) {
    const err = new Error('Invalid email/username or password')
    err.status = 401
    throw err
  }

  // Find the matched user account by comparing passwords
  let matchedUser = null
  for (const user of users) {
    if (user.password_hash) {
      const isMatch = await bcrypt.compare(password, user.password_hash)
      if (isMatch) {
        matchedUser = user
        break
      }
    }
  }

  if (!matchedUser) {
    const err = new Error('Invalid email/username or password')
    err.status = 401
    throw err
  }

  // Split mode: the admin address signs in administrators only. Anyone else gets the same
  // answer as a wrong password, before anything else about the account is said.
  if (surface === 'admin' && matchedUser.role !== 'ADMIN') throw invalidCredentials()

  // Checked only after the password matched, so it never reveals which accounts exist.
  if (!matchedUser.is_active) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    throw err
  }

  // An account without an address has nothing to confirm by email: its number was proved by SMS.
  if (!matchedUser.is_verified && matchedUser.email) {
    // Send registration OTP
    await sendOTP(matchedUser.email, 'REGISTRATION')
    const err = new Error('Email not verified. A verification OTP has been sent to your email.')
    err.status = 403
    throw err
  }

  // A session, or for an account with two-step sign-in a challenge for its code step
  // (modules/account/twostep.service.js). Never a session without the second step.
  return twoStep.sessionOrChallenge(matchedUser, { surface })
}

async function forgotPassword(email) {
  if (typeof email !== 'string' || !email) return { email: null }
  const user = await identityStore.findUserByEmail(email)
  if (!user) {
    // Silent return for security to prevent email enumeration
    return { email }
  }

  // Send reset OTP: always to the address on the account, whatever spelling was typed.
  await sendOTP(user.email, 'PASSWORD_RESET')
  return { email }
}

async function resetPassword(token, password) {
  const invalid = () => {
    const err = new Error('Invalid or expired reset token')
    err.status = 400
    return err
  }
  const stored = hashResetToken(token)
  const user = await prisma.user.findFirst({
    where: {
      reset_token: stored,
      reset_expires: { gt: new Date() },
    },
  })
  if (!user) throw invalid()

  const password_hash = await bcrypt.hash(password, 12)
  // One statement: the token is used up, the password is set and every session of the
  // account ends together. The expiry is checked again here, so a token can be used once.
  const changed = await prisma.user.updateMany({
    where: { reset_token: stored, reset_expires: { gt: new Date() } },
    data: {
      password_hash,
      password_changed_at: new Date(),
      token_version: { increment: 1 },
      reset_token: null,
      reset_expires: null,
    },
  })
  if (changed.count === 0) throw invalid()
}

/**
 * Changes the password of a signed-in account that proves the current one. Every other
 * session of the account ends (the token version goes up in the same statement as the new
 * password); the caller gets a fresh token and stays signed in on this device.
 */
async function changePassword(userId, currentPassword, newPassword, { session = null } = {}) {
  const refuse = (message) => {
    const err = new Error(message)
    err.status = 400
    return err
  }
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user?.password_hash) {
    // No password yet: an account made with a mobile number sets one through "Forgot password".
    throw refuse(user && !user.email ? 'This account has no password yet. Use "Forgot Password" on the sign-in page to set one.' : 'This account uses Google login.')
  }
  if (!(await bcrypt.compare(currentPassword, user.password_hash))) throw refuse('Current password is incorrect.')

  const password_hash = await bcrypt.hash(newPassword, 12)
  const password_changed_at = new Date()
  // Guarded by the hash that was just checked: two changes at once cannot both go through.
  const changed = await prisma.user.updateMany({
    where: { id: userId, password_hash: user.password_hash },
    data: { password_hash, password_changed_at, token_version: { increment: 1 }, reset_token: null, reset_expires: null },
  })
  if (changed.count === 0) throw refuse('Your password was changed a moment ago. Sign in again.')
  const fresh = await prisma.user.findUnique({ where: { id: userId } })
  // The replacement stays on the surface of the session that asked for the change.
  return { token: signToken(fresh, { surface: surfaceFor(fresh, session?.surface) }), password_changed_at, other_sessions_ended: true }
}

/**
 * "Sign out everywhere": ends every session of the account. With `keepThisDevice` the caller
 * gets a replacement token for the session it is using; it carries the same sign-in time, so
 * it expires when the old one would have (no password was asked for, so nothing is extended).
 */
async function signOutEverywhere(userId, { keepThisDevice = true, session = null } = {}) {
  const user = await prisma.user.update({ where: { id: userId }, data: { token_version: { increment: 1 } } })
  const token = keepThisDevice && session ? signToken(user, { authTime: session.authTime, surface: surfaceFor(user, session.surface) }) : null
  return { token, kept_this_device: Boolean(token) }
}

async function getMe(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      phone: true,
      phone_verified_at: true,
      plan_prompted_at: true,
      username: true,
      role: true,
      is_active: true,
      password_hash: true,
      password_changed_at: true,
      totp_enabled_at: true,
      language: true,
    },
  })

  if (!user || !user.is_active) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    throw err
  }

  // For the Security section of the settings pages. Never the hash itself.
  // `phone` is the full number (it is the caller's own); `email` is null for an account made with a number.
  return {
    ...sanitizeUser(user),
    phone: user.phone || null,
    phone_verified_at: user.phone ? user.phone_verified_at : null,
    has_password: Boolean(user.password_hash),
    password_changed_at: user.password_changed_at,
    two_step_enabled: Boolean(user.totp_enabled_at),
    // With REQUIRE_ADMIN_2FA: an administrator who must turn two-step sign-in on first.
    two_step_setup_required: twoStep.mustEnrol(user),
    language: user.language || null,
  }
}

/**
 * The address a code for `typed` is kept under and sent to: the one on the account that
 * mailbox signs in to, otherwise the typed address in its stored form. Null for a value that
 * is not an address. So asking with another spelling of a Gmail address never sends a code
 * anywhere but the account's own address, and the same code is found whichever spelling is
 * used to enter it.
 */
async function otpAddress(typed) {
  const parsed = identity.normalizeEmail(typed)
  if (!parsed.ok) return null
  const account = await identityStore.findUserByEmail(parsed.email)
  const onAccount = account ? identity.normalizeEmail(account.email) : null
  return onAccount?.ok ? onAccount.email : parsed.email
}

async function sendOTP(typed, purpose) {
  // Never for an account with no address (and never with an empty filter, which would match every row).
  const email = await otpAddress(typed)
  if (!email) return
  const otp = generateOtp()
  const expires_at = getOtpExpiry()

  // Delete any previous OTP for this email+purpose before creating a new one
  await prisma.oTP.deleteMany({ where: { email, purpose } })

  await prisma.oTP.create({
    data: { email, code: hashOtp(email, purpose, otp), purpose, expires_at },
  })

  await sendSignupOtpEmail(email, otp, purpose)
}

async function verifyOTP({ email: typed, code, purpose }) {
  const email = await otpAddress(typed)
  if (!email) {
    const err = new Error('Invalid OTP code')
    err.status = 400
    throw err
  }
  const record = await prisma.oTP.findFirst({
    where: { email, purpose },
    orderBy: { created_at: 'desc' },
  })

  if (!record) {
    const err = new Error('No pending verification found for this email')
    err.status = 400
    throw err
  }
  if (record.expires_at < new Date()) {
    await prisma.oTP.deleteMany({ where: { email, purpose } })
    const err = new Error('OTP has expired. Please request a new one.')
    err.status = 400
    throw err
  }
  if (!sameHash(record.code, hashOtp(email, purpose, code))) {
    const err = new Error('Invalid OTP code')
    err.status = 400
    throw err
  }

  // Consume the OTP
  await prisma.oTP.deleteMany({ where: { email, purpose } })

  // For PASSWORD_RESET: generate a short-lived reset_token so the
  // reset-password endpoint can verify the user without re-sending the OTP
  if (purpose === 'PASSWORD_RESET') {
    const crypto = require('crypto')
    const reset_token = crypto.randomBytes(32).toString('hex')
    const reset_expires = new Date(Date.now() + 15 * 60 * 1000) // 15 minutes

    // ONE account: the one this mailbox signs in to. (Rows older than the one-account-per-
    // mailbox rule could share an address; a reset must never change them all at once.)
    const account = await identityStore.findUserByEmail(email)
    if (account) {
      await prisma.user.update({
        where: { id: account.id },
        data: { reset_token: hashResetToken(reset_token), reset_expires },
      })
    }

    return { reset_token }
  }

  // Nothing of the stored row goes back to the caller.
  return { verified: true }
}

module.exports = {
  assertUsernameAvailable,
  assertEmailFree,
  otpAddress,
  login,
  forgotPassword,
  resetPassword,
  changePassword,
  signOutEverywhere,
  hashOtp,
  hashResetToken,
  syncUser,
  getMe,
  generateUniqueUsername,
  verifyOTP,
  sendOTP,
  googleLogin,
}

async function googleLogin(credential, ref, { surface = null } = {}) {
  let name, picture, googleEmail

  // Only something shaped like an ID token is sent on, so nothing else can be slipped into the address.
  if (!looksLikeIdToken(credential)) {
    const err = new Error('Invalid Google credential token')
    err.status = 400
    throw err
  }
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`)
  if (!response.ok) {
    const err = new Error('Invalid Google credential token')
    err.status = 400
    throw err
  }

  // The token must have been issued to this site's own Google client, for a verified address.
  ;({ email: googleEmail, name, picture } = identityFromTokenInfo(await response.json()))

  if (!googleEmail) {
    const err = new Error('Google account must have an email address')
    err.status = 400
    throw err
  }
  // Google returns the address as its owner once typed it ("Ram.Thapa@Gmail.com"). It is
  // matched by mailbox and stored in the canonical form, like every other address.
  const parsed = identity.normalizeEmail(googleEmail)
  if (!parsed.ok) throw refuse(400, parsed.message, 'EMAIL_INVALID')
  const email = parsed.email

  let user = await identityStore.findUserByEmail(email)

  // Split mode, on the admin address: administrators only, and no account is ever created
  // there. The same answer as a wrong password.
  if (surface === 'admin' && user?.role !== 'ADMIN') throw invalidCredentials()

  if (!user) {
    const baseName = name || email.split('@')[0]
    // Only for an account made right now: signing in to an existing one never sets a referrer.
    const referred_by_id = await resolveReferrer(ref, { email })
    const createOnce = async () => {
      const username = await generateUniqueUsername(baseName)
      return prisma.$transaction(async (tx) => {
        // Two first sign-ins for one mailbox at the same moment: the second finds the first's account.
        await identityStore.lockEmail(tx, email)
        const already = await identityStore.findUserByEmail(email, tx)
        if (already) return already
        return tx.user.create({
          data: {
            email,
            email_key: identity.emailIdentityKey(email),
            username,
            role: 'USER',
            is_verified: true,
            referred_by_id,
            profile: {
              create: {
                full_name: name || null,
                avatar_url: picture || null,
              },
            },
          },
        })
      })
    }
    // The generated name was free a moment ago; if someone took it since, pick another.
    user = await createOnce().catch((err) => (isUniqueViolation(err) ? createOnce() : Promise.reject(err)))
  }

  if (!user.is_active) {
    const err = new Error('Account has been deactivated')
    err.status = 403
    throw err
  }

  // Google proved the mailbox; an account with two-step sign-in still owes its code.
  return twoStep.sessionOrChallenge(user, { surface })
}

