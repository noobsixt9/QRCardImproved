/*
 * Request fields for usernames and email addresses: the zod side of utils/identity.js, so
 * every schema refuses and normalises with the same rules and none keeps a copy of them.
 * Each field leaves validation already in its stored form (lower case).
 */
const { z } = require('zod')
const identity = require('./identity')

const refuse = (ctx, result) => {
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: result.message, params: { reason: result.reason } })
  return z.NEVER
}

const REQUIRED = { username: 'Username is required', email: 'Email is required' }
const text = (kind) => z.string({ required_error: REQUIRED[kind], invalid_type_error: identity[kind === 'email' ? 'EMAIL_MESSAGES' : 'USERNAME_MESSAGES'].empty })

/** A username someone is choosing now: shape, underscores, digits-only and reserved names. */
const newUsernameField = text('username').transform((value, ctx) => {
  const result = identity.checkNewUsername(value)
  return result.ok ? result.username : refuse(ctx, result)
})

/** An account's email address (sign-up, sign-in, invitations): refused or in its stored form. */
const emailField = text('email').transform((value, ctx) => {
  const result = identity.normalizeEmail(value)
  return result.ok ? result.email : refuse(ctx, result)
})

module.exports = { newUsernameField, emailField }
