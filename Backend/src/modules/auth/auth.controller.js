const authService = require('./auth.service')
const phoneService = require('./auth.phone.service')
const signupService = require('./auth.signup.service')
const { surfaceBaseUrl } = require('../../config/origins')
const { signInSurface } = require('../../config/surfaces')
const identityStore = require('../../utils/identityStore')
const { recordAdminSignIn } = require('../admin/admin.audit')

// Split mode: which of the product's addresses this sign-in comes from ("app" | "admin"), read
// from the request's Origin; null in single-address mode and for requests with no Origin.
const surfaceOf = (req) => signInSurface(req.headers.origin)

/* ── Signing up with an email address: a confirmation link (auth.signup.service.js) ── */

// The link opens a page of the app, on the address this request came from when that is the app's.
const appBase = (req) => surfaceBaseUrl('app', req)

// A refusal with a code keeps it, so the pages can say it in the reader's language.
const signupRoute = (status, message, run) => async (req, res, next) => {
  try {
    // Nothing here is ever worth keeping in a cache or a history entry.
    res.set('Cache-Control', 'no-store')
    res.status(status).json({ success: true, message, data: await run(req) })
  } catch (err) {
    if (err.status && err.code) return res.status(err.status).json({ success: false, code: err.code, message: err.message })
    next(err)
  }
}

const requestSignupLink = signupRoute(200, 'Confirmation link sent. Check your email to finish signing up.', (req) => signupService.requestSignupLink(req.body, { baseUrl: appBase(req) }))
// The same words whether or not a sign-up is waiting for the address.
const resendSignupLink = signupRoute(200, 'If a sign-up is waiting for this address, a new confirmation link has been sent.', (req) => signupService.resendSignupLink(req.body, { baseUrl: appBase(req) }))
const previewSignupLink = signupRoute(200, 'This link is ready to be confirmed.', (req) => signupService.previewSignupLink(req.body))
// Creates the account. The answer carries the address only: no token, no session.
const confirmSignupLink = signupRoute(201, 'Your account is confirmed. Log in to continue.', (req) => signupService.confirmSignupLink(req.body, { surface: surfaceOf(req) }))
const planPromptDone = signupRoute(200, 'Saved', (req) => signupService.markPlanPrompted(req.user.id))

async function login(req, res, next) {
  try {
    const result = await authService.login(req.body, { surface: surfaceOf(req) })
    // Admin sign-ins go in the audit log (admin.audit.js). Not awaited: it never delays or fails a sign-in.
    recordAdminSignIn(req, { ok: true, user: result.user, method: 'password', surface: surfaceOf(req) })
    res.status(200).json({
      success: true,
      message: 'Login successful',
      data: result,
    })
  } catch (err) {
    // Never the password: only what was typed as the address or name, and only if it names an account.
    recordAdminSignIn(req, { ok: false, identifier: req.body?.email, method: 'password', surface: surfaceOf(req), reason: err?.message })
    next(err)
  }
}

async function forgotPassword(req, res, next) {
  try {
    // A mobile number instead of an address: the reset code goes by SMS. The answer is the
    // same whether or not the number has an account.
    if (req.body.phone) {
      const data = await phoneService.requestResetCode({ phone: req.body.phone })
      return res.status(200).json({ success: true, message: 'If this number has an account, a reset code has been sent by SMS', data })
    }
    const result = await authService.forgotPassword(req.body.email)
    res.status(200).json({
      success: true,
      message: 'If the email exists, a reset token has been generated',
      data: result,
    })
  } catch (err) {
    next(err)
  }
}

async function resetPassword(req, res, next) {
  try {
    await authService.resetPassword(req.body.token, req.body.password)
    res.status(200).json({
      success: true,
      message: 'Password reset successful',
    })
  } catch (err) {
    next(err)
  }
}

async function sync(req, res, next) {
  try {
    if (req.user) {
      const user = await authService.getMe(req.user.id)
      return res.status(200).json({
        success: true,
        message: 'Account already synced',
        data: { user, is_new: false },
      })
    }

    const result = await authService.syncUser(req.firebase, req.body)
    res.status(201).json({
      success: true,
      message: 'Account synced successfully',
      data: result,
    })
  } catch (err) {
    next(err)
  }
}

async function me(req, res, next) {
  try {
    if (!req.user) {
      return res.status(403).json({
        success: false,
        message: 'Account not synced. Call POST /api/auth/sync first.',
        needs_sync: true,
      })
    }

    const user = await authService.getMe(req.user.id)
    res.status(200).json({ success: true, data: user })
  } catch (err) {
    next(err)
  }
}

async function googleLogin(req, res, next) {
  try {
    const result = await authService.googleLogin(req.body.credential, req.body.ref, { surface: surfaceOf(req) })
    recordAdminSignIn(req, { ok: true, user: result.user, method: 'google', surface: surfaceOf(req) })
    res.status(200).json({ success: true, message: 'Google login successful', data: result })
  } catch (err) {
    recordAdminSignIn(req, { ok: false, method: 'google', surface: surfaceOf(req), reason: err?.message })
    next(err)
  }
}

async function googleCheck(req, res, next) {
  try {
    const { email } = req.body
    // By mailbox, in any spelling (utils/identityStore.js).
    const user = email ? await identityStore.findUserByEmail(email) : null
    res.status(200).json({ success: true, data: { exists: !!user, hasPassword: !!(user?.password_hash) } })
  } catch (err) { next(err) }
}

/**
 * "Is this username free?" for the sign-up pages: the same function sign-up itself asks
 * (identityStore.usernameAvailability), so the page and the server never disagree. Usernames
 * are public (every profile is at /u/<username>), so this says nothing that is not already
 * visible; it never looks at or mentions an email address.
 */
async function usernameAvailable(req, res, next) {
  try {
    const answer = await identityStore.usernameAvailability(req.query.username)
    res.set('Cache-Control', 'no-store')
    res.status(200).json({
      success: true,
      data: answer.available
        ? { available: true, username: answer.username }
        : { available: false, reason: answer.reason, message: answer.message },
    })
  } catch (err) { next(err) }
}

async function verifyOTP(req, res, next) {
  try {
    if (req.body.phone) {
      const data = await phoneService.verifyResetCode({ phone: req.body.phone, code: req.body.code }, { hashResetToken: authService.hashResetToken })
      return res.status(200).json({ success: true, message: 'OTP verified successfully', data })
    }
    const result = await authService.verifyOTP(req.body)
    // For PASSWORD_RESET, result contains { reset_token } — pass it back
    res.status(200).json({
      success: true,
      message: 'OTP verified successfully',
      data: result || {},
    })
  } catch (err) { next(err) }
}

async function resendOTP(req, res, next) {
  try {
    await authService.sendOTP(req.body.email, req.body.purpose || 'REGISTRATION')
    res.status(200).json({ success: true, message: 'OTP resent successfully' })
  } catch (err) { next(err) }
}

async function changePassword(req, res, next) {
  try {
    // Checked and normalised by changePasswordSchema (auth.schema.js) before this runs.
    const { current_password: currentPassword, new_password: newPassword } = req.body
    const result = await authService.changePassword(req.user.id, currentPassword, newPassword, { session: req.session })
    // `token` replaces the caller's own: every other session of the account has just ended.
    res.status(200).json({
      success: true,
      message: 'Password changed. Your other devices have been signed out.',
      data: result,
    })
  } catch (err) { next(err) }
}

// "Sign out everywhere". By default this device stays signed in with a replacement token;
// { include_this_device: true } ends this session too.
async function logoutAll(req, res, next) {
  try {
    const keepThisDevice = req.body.include_this_device !== true
    const result = await authService.signOutEverywhere(req.user.id, { keepThisDevice, session: req.session })
    res.status(200).json({
      success: true,
      message: result.kept_this_device ? 'Your other devices have been signed out.' : 'You have been signed out everywhere.',
      data: result,
    })
  } catch (err) { next(err) }
}

// Deleting is permanent, so a signed-in session is not enough: the person must prove it is
// them. An account with a password gives that password. An account that only signs in with
// Google, or only with a code sent to its mobile number, has none, so it types its own
// username instead (that covers the account with neither a password nor an email address).
async function deleteAccount(req, res, next) {
  try {
    const bcrypt = require('bcrypt')
    const db = require('../../config/db')
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const user = await db.user.findUnique({ where: { id: req.user.id } })
    if (!user) return res.status(404).json({ success: false, message: 'Account not found' })

    if (user.password_hash) {
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) {
        return res.status(400).json({ success: false, code: 'PASSWORD_REQUIRED', message: 'Enter your current password to delete your account.' })
      }
      const match = await bcrypt.compare(password, user.password_hash)
      if (!match) {
        return res.status(401).json({ success: false, code: 'PASSWORD_INCORRECT', message: 'Current password is incorrect.' })
      }
    } else {
      const typed = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
      if (!typed || typed !== String(user.username).toLowerCase()) {
        return res.status(400).json({ success: false, code: 'USERNAME_REQUIRED', message: user.email ? 'This account signs in with Google. Type your username to delete your account.' : 'This account has no password. Type your username to delete your account.' })
      }
    }

    // Two-step sign-in does not replace the password here, it is asked for as well.
    if (user.totp_enabled_at) {
      const twoStep = require('../account/twostep.service')
      if (typeof body.code !== 'string' || !body.code.trim()) {
        return res.status(400).json({ success: false, code: 'TWO_STEP_CODE_REQUIRED', message: 'Enter the 6-digit code from your authenticator app, or a recovery code.' })
      }
      if (!(await twoStep.useCode(user, body.code)).ok) {
        return res.status(403).json({ success: false, code: 'TWO_STEP_INVALID', message: 'That code is not correct, or it has already been used.' })
      }
    }

    await db.user.delete({ where: { id: req.user.id } })
    // Rows of the account that have no database link to it: a pending email change, open
    // sign-in challenges, counters.
    await db.identityChange.deleteMany({ where: { user_id: req.user.id } }).catch(() => {})
    // The account's orders went with it; their history lines have no foreign key (orders/order.events.js).
    await require('../orders/order.events').removeOrphanEvents().catch(() => {})
    res.status(200).json({ success: true, message: 'Account deleted permanently' })
  } catch (err) { next(err) }
}

/* ── Mobile number: sign up, sign in, and the number on a signed-in account ── */

const phoneRoute = (status, message, run) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, message, data: await run(req) })
  } catch (err) {
    // How long to wait, for the page's countdown and for well-behaved clients.
    if (err.status === 429 && err.retry_after) {
      res.set('Retry-After', String(err.retry_after))
      return res.status(429).json({ success: false, code: err.code, message: err.message, retry_after: err.retry_after })
    }
    if (err.status && err.code) return res.status(err.status).json({ success: false, code: err.code, message: err.message })
    next(err)
  }
}

const CODE_SENT = 'A code has been sent by SMS.'
const phoneSignupRequest = phoneRoute(200, CODE_SENT, (req) => phoneService.requestSignupCode(req.body))
const phoneSignupVerify = phoneRoute(201, 'Account created successfully', (req) => phoneService.verifySignupCode(req.body, { surface: surfaceOf(req) }))
// The same words whether or not the number has an account.
const phoneLoginRequest = phoneRoute(200, 'If this number has an account, a code has been sent by SMS.', (req) => phoneService.requestLoginCode(req.body, { surface: surfaceOf(req) }))
const phoneLoginVerify = phoneRoute(200, 'Login successful', (req) => phoneService.verifyLoginCode(req.body, { surface: surfaceOf(req) }))
const phoneLinkRequest = phoneRoute(200, CODE_SENT, (req) => phoneService.requestLinkCode(req.user.id, req.body))
const phoneLinkVerify = phoneRoute(200, 'Mobile number saved', (req) => phoneService.verifyLinkCode(req.user.id, req.body))
const phoneRemove = phoneRoute(200, 'Mobile number removed', (req) => phoneService.removePhone(req.user.id))

module.exports = {
  usernameAvailable,
  phoneSignupRequest,
  phoneSignupVerify,
  phoneLoginRequest,
  phoneLoginVerify,
  phoneLinkRequest,
  phoneLinkVerify,
  phoneRemove,
  requestSignupLink,
  resendSignupLink,
  previewSignupLink,
  confirmSignupLink,
  planPromptDone,
  login,
  forgotPassword,
  resetPassword,
  sync,
  me,
  googleLogin,
  googleCheck,
  verifyOTP,
  resendOTP,
  changePassword,
  logoutAll,
  deleteAccount,
}
