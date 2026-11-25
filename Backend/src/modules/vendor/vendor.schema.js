const { z } = require('zod')

// Optional text: trimmed, and a blank value clears the field.
const optionalText = (max, label) => z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : value),
  z.union([
    z.literal('').transform(() => null),
    z.string().max(max, `${label} can be at most ${max} characters`),
    z.null(),
  ]).optional(),
)

const name = z.string({ required_error: 'Name is required' }).trim().min(1, 'Name is required').max(120, 'Name can be at most 120 characters')
const email = z.string({ required_error: 'Email is required' }).trim().toLowerCase().max(254, 'Email is too long').email('Invalid email address')
const phone = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() : value),
  z.union([
    z.literal('').transform(() => null),
    z.string().max(30, 'Phone can be at most 30 characters').regex(/^\+?[0-9][0-9 ()-]{5,}$/, 'Enter a phone number using digits only, such as 9800000000'),
    z.null(),
  ]).optional(),
)

const fields = {
  name,
  email,
  phone,
  address: optionalText(255, 'Address'),
  notes: optionalText(500, 'Notes'),
}

const createVendorSchema = z.object(fields)

// Any of the details, and `is_active` to block a vendor or make them active again.
const updateVendorSchema = z.object({
  name: name.optional(),
  email: email.optional(),
  phone: fields.phone,
  address: fields.address,
  notes: fields.notes,
  is_active: z.boolean({ invalid_type_error: 'is_active must be true or false' }).optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), { message: 'Nothing to update' })

const assignVendorSchema = z.object({
  vendor_id: z.string({ required_error: 'vendor_id is required' }).uuid('Invalid vendor_id'),
  // When the order is moved from another vendor: also email that vendor a short notice
  // that the job is no longer theirs. Nobody is told unless this is true.
  notify_previous_vendor: z.boolean().optional().default(false),
})

module.exports = { createVendorSchema, updateVendorSchema, assignVendorSchema }
