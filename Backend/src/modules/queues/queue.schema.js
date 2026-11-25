const { z } = require('zod')
const { normalizePhone } = require('../appointments/appointment.rules')
const rules = require('./queue.rules')

const TOKEN = /^[a-f0-9]{32,128}$/

const queueName = z.string().trim().min(1, 'Give the queue a name').max(rules.NAME_MAX, `The name must be ${rules.NAME_MAX} characters or fewer`)
const note = z.string().trim().max(rules.NOTE_MAX, `The note must be ${rules.NOTE_MAX} characters or fewer`)
const minutes = z
  .number({ invalid_type_error: 'Minutes per person must be a number' })
  .int('Minutes per person must be a whole number')
  .min(rules.MINUTES_MIN, `Minutes per person must be at least ${rules.MINUTES_MIN}`)
  .max(rules.MINUTES_MAX, `Minutes per person must be ${rules.MINUTES_MAX} or fewer`)
const maxWaiting = z
  .number({ invalid_type_error: 'The limit must be a number' })
  .int('The limit must be a whole number')
  .min(rules.WAITING_MIN, `The limit must be at least ${rules.WAITING_MIN}`)
  .max(rules.WAITING_MAX, `The limit must be ${rules.WAITING_MAX} or fewer`)

const personName = z.string().trim().max(rules.PERSON_NAME_MAX, `Name must be ${rules.PERSON_NAME_MAX} characters or fewer`).optional().default('')
// Optional. When given it must read as a phone number; it is stored tidied.
const personPhone = z
  .string()
  .trim()
  .max(30, 'Enter a valid phone number')
  .optional()
  .default('')
  .transform((value, ctx) => {
    if (!value) return ''
    const phone = normalizePhone(value)
    if (!phone) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid phone number, or leave it empty' })
      return z.NEVER
    }
    return phone
  })

const queueCreateSchema = z
  .object({
    name: queueName,
    note: note.optional(),
    minutes_per_person: minutes.optional(),
    max_waiting: maxWaiting.optional(),
  })
  .strict()

const queueUpdateSchema = z
  .object({
    name: queueName.optional(),
    note: note.optional(),
    minutes_per_person: minutes.optional(),
    max_waiting: maxWaiting.optional(),
    is_open: z.boolean().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to change' })

/** A person the owner adds by hand, for someone without a phone. */
const walkInSchema = z.object({ name: personName, phone: personPhone }).strict()

const undoStep = z.object({ ticket_id: z.string().uuid(), from: z.enum(rules.STATUSES), to: z.enum(rules.STATUSES) }).strict()

const actionSchema = z
  .object({
    action: z.enum(rules.OWNER_ACTIONS),
    // The ticket the console showed as "now serving" when the button was pressed (null: none).
    current: z.string().uuid().nullable().optional(),
    ticket_id: z.string().uuid().optional(),
    steps: z.array(undoStep).min(1).max(2).optional(),
  })
  .strict()
  .superRefine((body, ctx) => {
    const need = (field, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message })
    if (['call_next', 'call_ticket'].includes(body.action) && body.current === undefined) {
      need('current', 'Send the ticket now being served (or null), so two taps cannot move the queue twice')
    }
    if (['call_ticket', 'requeue', 'remove'].includes(body.action) && !body.ticket_id) need('ticket_id', 'Say which ticket')
    if (body.action === 'undo' && !body.steps) need('steps', 'Nothing to undo')
  })

/** What a visitor sends to take a number. Everything is optional. */
const joinSchema = z
  .object({
    name: personName,
    phone: personPhone,
    // The token this browser already holds for this profile, if any: it gets its own ticket back.
    ticket: z.string().trim().regex(TOKEN, 'Invalid ticket').optional(),
  })
  .strict()

module.exports = { TOKEN, queueCreateSchema, queueUpdateSchema, walkInSchema, actionSchema, joinSchema }
