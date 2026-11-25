const express = require('express')
const auth = require('../../middleware/auth')
const requireUser = require('../../middleware/requireUser')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const verifyRecaptcha = require('../../middleware/verifyRecaptcha')
const { authLimiter, signInLimiter, codeRequestLimiter, codeGuessLimiter, publicLimiter, signupLinkLimiter, signupResendLimiter } = require('../../middleware/rateLimiter')
const {
  registerSchema,
  resendSignupLinkSchema,
  previewSignupLinkSchema,
  confirmSignupLinkSchema,
  planPromptDoneSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  syncSchema,
  verifyOtpSchema,
  resendOtpSchema,
  googleCheckSchema,
  usernameAvailableSchema,
  changePasswordSchema,
  logoutAllSchema,
} = require('./auth.schema')
const authController = require('./auth.controller')
const phone = require('./auth.phone.schema')
const { smsRequestLimiter, smsDailyLimiter, phoneGuessLimiter } = require('./auth.phone.limits')
// Like validate(), but the 400's message is the problem itself, which the settings pages show as it is.
const { validated } = require('../admin/admin.http')

const router = express.Router()

// "Forgot password" with a mobile number sends an SMS, so that request also passes the SMS
// limiters; with an email address it is left exactly as it was.
const smsWhenPhone = (limiter) => (req, res, next) => (req.body?.phone ? limiter(req, res, next) : next())

// Public and read-only: whether a username can be taken, and if not which rule refuses it.
router.get('/username-available',    publicLimiter, validate(usernameAvailableSchema, 'query'), authController.usernameAvailable)
// Signing up with an email address (auth.signup.service.js). The Register form asks for a
// confirmation LINK to be emailed; the account is made only when "Confirm Account" is pressed
// on the page that link opens, and that press signs nobody in. There is no route that makes
// an account from a typed code any more, and none of these answers a GET: a mail scanner
// that opens the link cannot confirm anything.
// Asking for a link is limited per network address (codeRequestLimiter) and per mailbox.
router.post('/register/request-link', codeRequestLimiter, validate(registerSchema), signupLinkLimiter, verifyRecaptcha('SIGNUP'), authController.requestSignupLink)
router.post('/register/resend-link',  codeRequestLimiter, validate(resendSignupLinkSchema), signupResendLimiter, authController.resendSignupLink)
router.post('/register/link-preview', signInLimiter, validated(previewSignupLinkSchema), authController.previewSignupLink)
router.post('/register/confirm',      signInLimiter, validated(confirmSignupLinkSchema), authController.confirmSignupLink)
router.post('/login',                signInLimiter, validate(loginSchema), verifyRecaptcha('LOGIN'), authController.login)
router.post('/google',               signInLimiter, authController.googleLogin)
// Says whether an address has an account, so it is limited like the other sign-in steps.
router.post('/google-check',         authLimiter, validate(googleCheckSchema), authController.googleCheck)
router.post('/forgot-password',      codeRequestLimiter, validate(forgotPasswordSchema), verifyRecaptcha('FORGOT_PASSWORD'), smsWhenPhone(smsRequestLimiter), smsWhenPhone(smsDailyLimiter), authController.forgotPassword)
router.post('/reset-password',       signInLimiter, validate(resetPasswordSchema), authController.resetPassword)
router.post('/verify-otp',           signInLimiter, validate(verifyOtpSchema), codeGuessLimiter, authController.verifyOTP)
router.post('/resend-otp',           codeRequestLimiter, validate(resendOtpSchema), authController.resendOTP)

// Mobile number and SMS code (auth.phone.service.js). Asking for a code is limited per network
// address here (three limiters) and per number in the database; entering one is limited per
// address for failures and per number for wrong codes.
const smsLimits = [codeRequestLimiter, smsRequestLimiter, smsDailyLimiter]
router.post('/register/phone/request-otp', ...smsLimits, validated(phone.phoneSignupRequestSchema), verifyRecaptcha('SIGNUP'), authController.phoneSignupRequest)
router.post('/register/phone/verify-otp',  signInLimiter, validated(phone.phoneSignupVerifySchema), phoneGuessLimiter, authController.phoneSignupVerify)
router.post('/login/phone/request-otp',    ...smsLimits, validated(phone.phoneLoginRequestSchema), verifyRecaptcha('LOGIN'), authController.phoneLoginRequest)
router.post('/login/phone/verify-otp',     signInLimiter, validated(phone.phoneLoginVerifySchema), phoneGuessLimiter, authController.phoneLoginVerify)
// The number on the signed-in account: add or change it (proved by a code sent to the NEW
// number), or remove it. Rate limited first, so a stolen session cannot be used to send texts.
router.post('/phone/request-otp',          ...smsLimits, auth, requireUser, requireRole('USER', 'ADMIN'), validated(phone.phoneLinkRequestSchema), authController.phoneLinkRequest)
router.post('/phone/verify-otp',           authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), validated(phone.phoneLinkVerifySchema), phoneGuessLimiter, authController.phoneLinkVerify)
router.delete('/phone',                    authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), authController.phoneRemove)

router.post('/sync',                 auth, validate(syncSchema), authController.sync)
router.get( '/me',                   auth, requireUser, requireRole('USER', 'ADMIN'), authController.me)
// The account answered the plan chooser (/welcome): chose Free, skipped, or started paying.
router.post('/plan-prompt-done',     authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), validated(planPromptDoneSchema), authController.planPromptDone)
// Rate limited so a stolen session cannot be used to guess the password here.
router.post('/change-password',      authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), validated(changePasswordSchema), authController.changePassword)
// Ends every session of the account (raises its token version). There is deliberately no
// single-session "POST /logout": a stateless token cannot be un-issued without a denylist, so
// signing out of one device is done by that device forgetting its token, and this route is
// the server-side one that really revokes.
router.post('/logout-all',           authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), validated(logoutAllSchema), authController.logoutAll)
router.delete('/delete-account',     authLimiter, auth, requireUser, requireRole('USER', 'ADMIN'), authController.deleteAccount)

// Two-step sign-in, changing the email address or the username, downloading the account's
// data, and its language: modules/account/account.routes.js (all under /api/auth).
router.use(require('../account/account.routes'))

module.exports = router
