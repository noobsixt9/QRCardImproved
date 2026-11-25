/*
 * Request bodies of the mobile-number routes. Every one is strict, and every `phone` field
 * leaves here already normalised (+9779XXXXXXXXX): a landline, a foreign number or anything
 * else is refused with the sentence from utils/phone.js.
 */
const { z } = require('zod')
const { normalisePhone } = require('../../utils/phone')

const phoneField = z.any().transform((value, ctx) => {
  const result = normalisePhone(value)
  if (!result.ok) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: result.message, params: { reason: result.reason } })
    return z.NEVER
  }
  return result.phone
})

const codeField = z.string().regex(/^\d{6}$/, 'The code is 6 digits')
const recaptchaTokenField = { recaptchaToken: z.string().min(1).max(4000).optional() }
// Same rule as the email sign-up (auth.schema.js): never a reason to refuse a sign-up.
const referralField = {
  ref: z.preprocess((value) => (typeof value === 'string' && value.length <= 40 ? value : undefined), z.string().optional()),
}

// The username rules are the ones of the email sign-up: utils/identity.js, through this field.
const { newUsernameField: usernameField } = require('../../utils/identityFields')

// Optional: an account made with a number can sign in with a code every time.
const optionalPassword = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long').optional(),
)

const phoneSignupRequestSchema = z.object({ phone: phoneField, username: usernameField, password: optionalPassword, ...recaptchaTokenField }).strict()
const phoneSignupVerifySchema = z.object({ phone: phoneField, otp: codeField, ...referralField, ...recaptchaTokenField }).strict()
const phoneLoginRequestSchema = z.object({ phone: phoneField, ...recaptchaTokenField }).strict()
const phoneLoginVerifySchema = z.object({ phone: phoneField, otp: codeField, ...recaptchaTokenField }).strict()
const phoneLinkRequestSchema = z.object({ phone: phoneField }).strict()
const phoneLinkVerifySchema = z.object({ phone: phoneField, otp: codeField }).strict()

module.exports = {
  phoneField,
  codeField,
  phoneSignupRequestSchema,
  phoneSignupVerifySchema,
  phoneLoginRequestSchema,
  phoneLoginVerifySchema,
  phoneLinkRequestSchema,
  phoneLinkVerifySchema,
}
