const { z } = require('zod')
const { CODE_PATTERN, KINDS } = require('./coupon.rules')

// Amounts arrive in paisa, as whole numbers. Rs. 10,00,000 is far above any order.
const MAX_PAISA = 1_000_000_00
const paisa = (label) => z.number({ invalid_type_error: `${label} must be a number` }).int(`${label} must be a whole number of paisa`).min(1, `${label} must be more than zero`).max(MAX_PAISA, `${label} is too large`)
const blankToNull = (schema) => z.preprocess((value) => (value === '' || value === undefined ? null : value), schema.nullable())
const date = (label) => blankToNull(z.coerce.date({ errorMap: () => ({ message: `${label} is not a valid date` }) }))

const createCouponSchema = z.object({
  code: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toUpperCase() : value),
    z.string().regex(CODE_PATTERN, 'A code is 4 to 20 letters (A-Z) and digits (0-9), with no spaces'),
  ),
  kind: z.enum(KINDS, { errorMap: () => ({ message: 'Choose Percent or Fixed Amount' }) }),
  // Percent (1 to 100) for PERCENT, paisa for FIXED. The range is checked below.
  value: z.number({ invalid_type_error: 'The discount must be a number' }).int('The discount must be a whole number'),
  max_discount: blankToNull(paisa('Maximum discount')).optional(),
  min_amount: blankToNull(paisa('Minimum order amount')).optional(),
  max_uses: blankToNull(z.number().int().min(1, 'Total uses must be at least 1').max(1_000_000)).optional(),
  per_user_limit: z.number().int().min(1, 'Uses per customer must be at least 1').max(1000).optional().default(1),
  starts_at: date('Start date').optional(),
  expires_at: date('Expiry date').optional(),
  note: blankToNull(z.string().trim().max(200, 'The note is too long')).optional(),
  is_active: z.boolean().optional().default(true),
}).superRefine((coupon, ctx) => {
  if (coupon.kind === 'PERCENT' && (coupon.value < 1 || coupon.value > 100)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'A percent discount is between 1 and 100' })
  }
  if (coupon.kind === 'FIXED' && (coupon.value < 1 || coupon.value > MAX_PAISA)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'A fixed discount must be more than zero' })
  }
  if (coupon.kind === 'FIXED' && coupon.max_discount) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['max_discount'], message: 'A maximum discount only applies to percent codes' })
  }
  if (coupon.starts_at && coupon.expires_at && coupon.expires_at <= coupon.starts_at) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expires_at'], message: 'The expiry date must be after the start date' })
  }
})

// After creation only the switch and the note can change: the terms of a code that may
// already be in someone's hands stay as they were.
const updateCouponSchema = z.object({
  is_active: z.boolean().optional(),
  note: blankToNull(z.string().trim().max(200, 'The note is too long')).optional(),
}).refine((body) => body.is_active !== undefined || body.note !== undefined, 'Nothing to change')

module.exports = { createCouponSchema, updateCouponSchema }
