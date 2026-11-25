const { z } = require('zod')
const { classifyLoginIdentifier } = require('../../utils/identity')
// Usernames and email addresses are refused and put in their stored (lower-case) form by the
// one set of rules in utils/identity.js.
const { newUsernameField, emailField } = require('../../utils/identityFields')
const { phoneField } = require('./auth.phone.schema')

const recaptchaTokenField = {
  recaptchaToken: z.string().min(1, 'reCAPTCHA verification is required').optional(),
}

// A referral code from a "/register?ref=CODE" link. Never a reason to refuse a sign-up:
// anything that is not a short string is dropped, and an unknown code is ignored later.
const referralField = {
  ref: z.preprocess((value) => (typeof value === 'string' && value.length <= 40 ? value : undefined), z.string().optional()),
}

// The Register form. The account itself is made later, from the emailed link.
const registerSchema = z.object({
  email: emailField,
  username: newUsernameField,
  password: z.string().min(8, 'Password must be at least 8 characters').max(200, 'Password is too long'),
  ...referralField,
  ...recaptchaTokenField,
}).strict()

// "Resend" and "send a new link": only the address (and the referral code to put in the link).
const resendSignupLinkSchema = z.object({ email: emailField, ...referralField }).strict()

// The token from an emailed link: 32 random bytes in base64url. Anything else is refused
// with the same words as a link that is not valid any more, before the database is asked.
const LINK_INVALID = 'This confirmation link is not valid any more. It may have been used already, or replaced by a newer one.'
const signupTokenField = z.string({ required_error: LINK_INVALID, invalid_type_error: LINK_INVALID }).regex(/^[A-Za-z0-9_-]{43}$/, LINK_INVALID)
const previewSignupLinkSchema = z.object({ token: signupTokenField }).strict()
const confirmSignupLinkSchema = z.object({ token: signupTokenField, ...referralField }).strict()

// The plan chooser was answered: nothing to send.
const planPromptDoneSchema = z.object({}).strict()

// Signing in with a password: the `email` field takes the account's email address, its mobile
// number (for an account that has one and a password) or its username, read in that order
// (identity.classifyLoginIdentifier; looked up in auth.service.js).
const loginSchema = z.object({
  email: z.string().max(254, 'Invalid email address').refine(
    (value) => classifyLoginIdentifier(value).kind !== 'invalid',
    'Enter your email address, mobile number or username',
  ),
  password: z.string().min(1, 'Password is required'),
  ...recaptchaTokenField,
})

// Exactly one of the two: the address the reset code is emailed to, or the mobile number it is
// sent to by SMS.
const ONE_OF = 'Give an email address or a mobile number'
const exactlyOne = (body) => (body.email === undefined) !== (body.phone === undefined)
const forgotPasswordSchema = z.object({
  email: emailField.optional(),
  phone: phoneField.optional(),
  ...recaptchaTokenField,
}).refine(exactlyOne, { message: ONE_OF })

const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Reset token is required').max(200, 'Invalid or expired reset token'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
})

const syncSchema = z.object({
  username: newUsernameField,
  ...referralField,
})

// With `phone` in place of `email` this checks a password-reset code that was sent by SMS.
const verifyOtpSchema = z.object({
  email: emailField.optional(),
  phone: phoneField.optional(),
  code: z.string().length(6, 'OTP code must be exactly 6 digits'),
  purpose: z.enum(['REGISTRATION', 'PASSWORD_RESET']),
  recaptchaToken: z.string().min(1, 'reCAPTCHA verification is required'),
})
  .refine(exactlyOne, { message: ONE_OF })
  .refine((body) => body.phone === undefined || (body.purpose === 'PASSWORD_RESET' && /^\d{6}$/.test(body.code)), { message: 'Invalid or expired code' })

const resendOtpSchema = z.object({
  email: emailField,
  purpose: z.enum(['REGISTRATION', 'PASSWORD_RESET']),
})

// The public "does this address have an account" check used by the sign-in pages.
const googleCheckSchema = z.object({
  email: emailField,
})

// "Is this username free?" for the sign-up pages. Any string is taken: the answer says why not.
const usernameAvailableSchema = z.object({ username: z.string().max(100).optional().default('') })

// Both spellings of each field are accepted, as the two settings pages send them.
const CHANGE_PASSWORD_HELP = 'Provide current password and a new password of at least 8 characters.'
const passwordField = () => z.string({ required_error: CHANGE_PASSWORD_HELP, invalid_type_error: CHANGE_PASSWORD_HELP }).max(200, 'Password is too long').optional()
const changePasswordSchema = z
  .object({
    current_password: passwordField(),
    currentPassword: passwordField(),
    new_password: passwordField(),
    newPassword: passwordField(),
  })
  .transform((body) => ({
    current_password: body.current_password || body.currentPassword || '',
    new_password: body.new_password || body.newPassword || '',
  }))
  .refine((body) => body.current_password && body.new_password.length >= 8, { message: CHANGE_PASSWORD_HELP })

// "Sign out everywhere": nothing is needed; the one option ends this device's session too.
const logoutAllSchema = z.object({ include_this_device: z.boolean().optional() }).strict()

module.exports = {
  usernameAvailableSchema,
  logoutAllSchema,
  googleCheckSchema,
  changePasswordSchema,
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
}
