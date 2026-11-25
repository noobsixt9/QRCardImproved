const { z } = require('zod')
const { normalizePhone, MAX_NOTE_LENGTH, MAX_SERVICE_LENGTH, OWNER_ACTIONS } = require('./appointment.rules')

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const optionalEmail = z
  .string()
  .trim()
  .max(120, 'Email must be 120 characters or fewer')
  .optional()
  .default('')
  .refine((v) => v === '' || EMAIL.test(v), { message: 'Enter a valid email address, or leave it empty' })

// A date and time with its offset ("2026-11-22T14:30:00+05:45") or in UTC. Whether it is
// too early or too far ahead is decided by checkTime() in the rules, against the clock.
const dateTime = z
  .string()
  .trim()
  .max(40)
  .refine((v) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v)), {
    message: 'Enter a valid date and time',
  })

/** What a visitor sends to ask for an appointment. */
const appointmentCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name must be 80 characters or fewer'),
  phone: z
    .string()
    .trim()
    .min(1, 'Phone number is required')
    .max(30, 'Enter a valid phone number')
    .transform((value, ctx) => {
      const phone = normalizePhone(value)
      if (!phone) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid phone number, for example 98XXXXXXXX or 01-4XXXXXX' })
        return z.NEVER
      }
      return phone
    }),
  email: optionalEmail,
  service: z.string().trim().max(MAX_SERVICE_LENGTH).optional().default(''),
  preferred_at: dateTime,
  note: z.string().trim().max(300, 'Note must be 300 characters or fewer').optional().default(''),
})

/** The owner's answer: confirm, decline (optional note), or propose another time (with a note). */
const appointmentDecisionSchema = z
  .object({
    action: z.enum(OWNER_ACTIONS),
    proposed_at: dateTime.optional(),
    note: z.string().trim().max(MAX_NOTE_LENGTH, `Note must be ${MAX_NOTE_LENGTH} characters or fewer`).optional().default(''),
  })
  .refine((body) => body.action !== 'propose' || Boolean(body.proposed_at), {
    message: 'Choose the date and time to suggest',
    path: ['proposed_at'],
  })

/** Private feedback from a customer. Only the rating is required. */
const feedbackCreateSchema = z.object({
  rating: z.number({ invalid_type_error: 'Choose a rating from 1 to 5', required_error: 'Choose a rating from 1 to 5' })
    .int('Choose a rating from 1 to 5')
    .min(1, 'Choose a rating from 1 to 5')
    .max(5, 'Choose a rating from 1 to 5'),
  comment: z.string().trim().max(500, 'Comment must be 500 characters or fewer').optional().default(''),
  name: z.string().trim().max(80, 'Name must be 80 characters or fewer').optional().default(''),
  contact: z.string().trim().max(120, 'Contact must be 120 characters or fewer').optional().default(''),
  // Testimonials: the customer's own choice, off unless they tick it (feedback.testimonials.js).
  may_publish: z.boolean({ invalid_type_error: 'may_publish must be true or false' }).optional(),
  display_name: z.string().trim().max(40, 'The name to show must be 40 characters or fewer').optional(),
})

/** The owner shows a piece of feedback on the public card, or hides it. Nothing else can be sent. */
const feedbackPublishSchema = z.object({ published: z.boolean({ required_error: 'published must be true or false', invalid_type_error: 'published must be true or false' }) }).strict()

module.exports = { appointmentCreateSchema, appointmentDecisionSchema, feedbackCreateSchema, feedbackPublishSchema }
