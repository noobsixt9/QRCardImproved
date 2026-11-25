/*
 * The signed-in account's own security and identity: two-step sign-in, changing the email
 * address, downloading its data, and the language it is written to in. A username is
 * permanent: no route here (or anywhere) changes it (username.permanent.test.js).
 * Mounted inside the auth router, so every address here starts /api/auth (which the admin
 * panel may also use in split mode: an administrator turns two-step sign-in on from there).
 *
 * Every route is declared in src/access/policy.js. The three public ones are the code step of
 * a sign-in and the two steps of the emailed confirmation link; everything else needs a
 * session, and every change also asks for the current password (and the code when two-step
 * sign-in is on) in the same request.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const { z } = require('zod')
const auth = require('../../middleware/auth')
const requireUser = require('../../middleware/requireUser')
const requireRole = require('../../middleware/requireRole')
const { signInLimiter } = require('../../middleware/rateLimiter')
const { validated } = require('../admin/admin.http')
const { emailField } = require('../../utils/identityFields')
const { surfaceBaseUrl } = require('../../config/origins')
const { signInSurface } = require('../../config/surfaces')
const { LANGUAGES } = require('../../utils/language')
const prisma = require('../../config/db')
const twoStep = require('./twostep.service')
const emailChange = require('./email.service')
const exporter = require('./export.service')

const router = express.Router()

/* ── Limits ──────────────────────────────────────────────────────────────── */

const limiter = (extra) => rateLimit({ standardHeaders: true, legacyHeaders: false, ...extra })
const TOO_MANY = { success: false, code: 'RATE_LIMIT', message: 'Too many requests. Please wait a few minutes and try again.' }

// Reading the settings page: generous, per network address.
const readLimiter = limiter({ windowMs: 60 * 1000, max: 60, message: TOO_MANY })
// A change that asks for the password: per network address (before the sign-in check, so a
// stolen token cannot be used to guess here without limit) ...
const changeLimiter = limiter({ windowMs: 15 * 60 * 1000, max: 30, message: TOO_MANY })
// ... and per ACCOUNT wherever the requests come from (after the sign-in check). Wrong answers
// are also counted per account in the database, with a growing wait (account.attempts.js).
const accountLimiter = limiter({ windowMs: 60 * 60 * 1000, max: 40, keyGenerator: (req) => `account:${req.user?.id || req.ip}`, message: TOO_MANY })
// Each of these sends an email: five an hour per account.
const emailLinkLimiter = limiter({
  windowMs: 60 * 60 * 1000,
  max: 5,
  skipFailedRequests: true,
  keyGenerator: (req) => `email-change:${req.user?.id || req.ip}`,
  message: { success: false, code: 'TOO_MANY_LINKS', message: 'Too many confirmation links requested. Please wait an hour and try again.' },
})

const signedIn = [auth, requireUser, requireRole('USER', 'ADMIN')]
const reading = [readLimiter, ...signedIn]
const changing = [changeLimiter, ...signedIn, accountLimiter]

/* ── What may be sent ────────────────────────────────────────────────────── */

const password = z.string({ required_error: 'Enter your current password.', invalid_type_error: 'Enter your current password.' }).min(1, 'Enter your current password.').max(200, 'Password is too long')
// Six digits from the app, or a recovery code; spaces and a dash are forgiven. Checked by the service.
const code = z.string({ invalid_type_error: 'Enter the code.' }).max(40, 'That is not a code.')
const LINK_INVALID = 'This confirmation link is not valid any more. It may have been used already, cancelled, or replaced by a newer one.'
const linkToken = z.string({ required_error: LINK_INVALID, invalid_type_error: LINK_INVALID }).regex(/^[A-Za-z0-9_-]{43}$/, LINK_INVALID)
const CHALLENGE_INVALID = 'This sign-in took too long or is no longer valid. Sign in again.'

const schemas = {
  none: z.object({}).strict(),
  verify: z.object({
    challenge: z.string({ required_error: CHALLENGE_INVALID, invalid_type_error: CHALLENGE_INVALID }).regex(/^[A-Za-z0-9_-]{43}$/, CHALLENGE_INVALID),
    code: code.min(1, 'Enter the code.'),
  }).strict(),
  setup: z.object({ password }).strict(),
  enable: z.object({ code: code.min(1, 'Enter the code.') }).strict(),
  proof: z.object({ password, code: code.optional() }).strict(),
  emailChange: z.object({ new_email: emailField, password, code: code.optional() }).strict(),
  linkToken: z.object({ token: linkToken }).strict(),
  language: z.object({ language: z.enum(LANGUAGES, { errorMap: () => ({ message: 'Choose English or Nepali.' }) }) }).strict(),
}

/* ── Answers ─────────────────────────────────────────────────────────────── */

function answerRefusal(err, res, next) {
  if (!(err.status && err.code)) return next(err)
  if (err.retry_after) res.set('Retry-After', String(err.retry_after))
  return res.status(err.status).json({
    success: false,
    code: err.code,
    message: err.message,
    ...(err.retry_after ? { retry_after: err.retry_after } : {}),
    ...(err.reason ? { reason: err.reason } : {}),
  })
}

const route = (message, run, status = 200) => async (req, res, next) => {
  try {
    // Nothing here is ever worth keeping in a cache or a history entry.
    res.set('Cache-Control', 'no-store')
    res.status(status).json({ success: true, message, data: await run(req) })
  } catch (err) {
    answerRefusal(err, res, next)
  }
}

const surfaceOf = (req) => signInSurface(req.headers.origin)
const appBase = (req) => surfaceBaseUrl('app', req)

/* ── Two-step sign-in ────────────────────────────────────────────────────── */

// The code step of a sign-in. Wrong codes are limited per network address here (only failures
// count) and per account in the database.
router.post('/2fa/verify', signInLimiter, validated(schemas.verify), route('Login successful', async (req) => {
  // An admin's completed (or, at the admin address, failed) sign-in goes in the audit log
  // (admin/admin.audit.js). Never awaited, never the code: it cannot delay or fail a sign-in.
  const { recordAdminSignIn } = require('../admin/admin.audit')
  const surface = surfaceOf(req)
  const result = await twoStep.completeChallenge(req.body, { surface }).catch((err) => {
    recordAdminSignIn(req, { ok: false, method: 'two-step', surface, reason: err?.code || 'refused' })
    throw err
  })
  recordAdminSignIn(req, { ok: true, user: result.user, method: 'two-step', surface })
  return result
}))

router.get('/2fa', ...reading, route('Two-step sign-in', (req) => twoStep.status(req.user.id)))
router.post('/2fa/setup', ...changing, validated(schemas.setup), route('Scan the QR code with your authenticator app, then enter a code to finish.', (req) => twoStep.startEnrolment(req.user.id, req.body)))
router.post('/2fa/enable', ...changing, validated(schemas.enable), route('Two-step sign-in is on. Your other devices have been signed out.', (req) => twoStep.confirmEnrolment(req.user.id, req.body, { session: req.session })))
router.post('/2fa/disable', ...changing, validated(schemas.proof), route('Two-step sign-in is off. Your other devices have been signed out.', (req) => twoStep.disable(req.user.id, req.body, { session: req.session })))
router.post('/2fa/recovery-codes', ...changing, validated(schemas.proof), route('New recovery codes made. The earlier ones no longer work.', (req) => twoStep.regenerateRecoveryCodes(req.user.id, req.body)))

/* ── Email address ───────────────────────────────────────────────────────── */

// The emailed link: the page it opens asks what it would do, then POSTs to confirm. No GET
// changes anything, so a mail scanner that opens the link confirms nothing.
router.post('/email-change/preview', signInLimiter, validated(schemas.linkToken), route('This link is ready to be confirmed.', (req) => emailChange.previewEmailChange(req.body)))
router.post('/email-change/confirm', signInLimiter, validated(schemas.linkToken), route('Your email address has been changed. Log in with the new address.', (req) => emailChange.confirmEmailChange(req.body)))

router.get('/email-change', ...reading, route('Email change', (req) => emailChange.getPending(req.user.id)))
// The same words whether or not the new address already has an account.
router.post('/email-change', ...changing, validated(schemas.emailChange), emailLinkLimiter, route('If this address can be used, a confirmation link has been sent to it. Your email changes when that link is confirmed.', (req) => emailChange.requestEmailChange(req.user.id, req.body, { baseUrl: appBase(req) })))
router.post('/email-change/resend', ...changing, validated(schemas.none), emailLinkLimiter, route('If this address can be used, a new confirmation link has been sent to it.', (req) => emailChange.resendEmailChange(req.user.id, { baseUrl: appBase(req) })))
router.delete('/email-change', ...changing, route('The email change was cancelled.', (req) => emailChange.cancelEmailChange(req.user.id)))

/* ── Download my data ────────────────────────────────────────────────────── */

router.post('/export', ...changing, validated(schemas.proof), async (req, res, next) => {
  let user
  try {
    // The password (and the code), then the two-a-day limit: all before a byte is written.
    user = await exporter.authorizeExport(req.user.id, req.body)
  } catch (err) {
    res.set('Cache-Control', 'no-store')
    return answerRefusal(err, res, next)
  }
  res.status(200)
  res.set({
    'Content-Type': 'application/json; charset=utf-8',
    // A fixed-shape name: nothing the account typed is ever in a header.
    'Content-Disposition': `attachment; filename="${exporter.exportFilename()}"`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  })
  try {
    await exporter.writeExport(res, user.id)
    res.end()
    exporter.tellExported(user)
  } catch (err) {
    // Part of the file is already on its way: cut the connection so it cannot pass for a whole one.
    console.error('[export] failed while writing:', err.message)
    res.destroy(err)
  }
})

/* ── Language ────────────────────────────────────────────────────────────── */

// The language switch of the app calls this when someone is signed in, so emails, SMS and
// receipts can be written in the language the person reads (utils/language.js languageOf).
router.put('/language', ...reading, validated(schemas.language), route('Saved', async (req) => {
  await prisma.user.update({ where: { id: req.user.id }, data: { language: req.body.language } })
  return { language: req.body.language }
}))

module.exports = router
module.exports.schemas = schemas
