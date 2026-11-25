/*
 * Step-up confirmation for the admin actions that hand out or take away power (changing an
 * account's role). Being signed in is not enough for those: the acting admin proves again
 * that it is them, so a session left open on a shared computer, or a stolen token, cannot
 * make a new admin.
 *
 *  - An admin with a password types it, and with two-step sign-in on also a code from their
 *    authenticator app (or a recovery code).
 *  - An admin who only ever signs in with Google has no password here, so they type their
 *    own username instead: weaker, but it still stops a single stray click or a scripted
 *    request that does not know who it is acting as.
 */
const bcrypt = require('bcrypt')
const rateLimit = require('express-rate-limit')
const prisma = require('../../config/db')
const { fail } = require('./admin.http')

// Wrong answers are counted per admin, not per address: five in fifteen minutes, then wait.
const reauthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `reauth:${req.user?.id || req.ip}`,
  message: { success: false, code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong attempts. Please wait 15 minutes and try again.' },
})

/**
 * Throws unless `given` ({ password?, username? }) proves the acting admin is who they are.
 * Codes: PASSWORD_REQUIRED, PASSWORD_INCORRECT, USERNAME_REQUIRED, USERNAME_INCORRECT.
 */
async function confirmActingAdmin(adminId, given = {}) {
  const admin = await prisma.user.findUnique({ where: { id: adminId } })
  if (!admin) throw fail(403, 'Your account could not be confirmed. Sign in again.', 'REAUTH_FAILED')

  if (admin.password_hash) {
    const password = typeof given.password === 'string' ? given.password : ''
    if (!password) throw fail(400, 'Enter your own password to confirm this change.', 'PASSWORD_REQUIRED')
    // An admin with two-step sign-in also gives a code (`given.code`: six digits from the app,
    // or a recovery code). Admins without it are asked for nothing new.
    const twoStep = require('../account/twostep.service')
    const wantsCode = twoStep.isEnabled(admin)
    if (wantsCode && (typeof given.code !== 'string' || !given.code.trim())) {
      throw fail(400, 'Enter the 6-digit code from your authenticator app as well.', 'TWO_STEP_CODE_REQUIRED')
    }
    if (!(await bcrypt.compare(password, admin.password_hash))) throw fail(403, 'That password is not correct.', 'PASSWORD_INCORRECT')
    if (wantsCode && !(await twoStep.useCode(admin, given.code)).ok) {
      throw fail(403, 'That code is not correct, or it has already been used. Wait for a new code and try again.', 'TWO_STEP_INVALID')
    }
    return
  }

  const username = typeof given.username === 'string' ? given.username.trim().toLowerCase() : ''
  if (!username) throw fail(400, 'Your account signs in with Google and has no password. Type your own username to confirm this change.', 'USERNAME_REQUIRED')
  if (username !== String(admin.username).toLowerCase()) throw fail(403, 'That is not your username.', 'USERNAME_INCORRECT')
}

module.exports = { confirmActingAdmin, reauthLimiter }
