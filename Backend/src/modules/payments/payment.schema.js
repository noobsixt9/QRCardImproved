const { z } = require('zod')

// Our own references: QRC-<time>-<random>, letters, digits and hyphens.
const referenceSchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/, 'Invalid payment reference')

// Exactly one of the two: a payment is for a print order or for a plan purchase, never both.
const onlyOne = (...keys) => (body) => keys.filter((key) => Boolean(body[key])).length === 1

const initiateSchema = z
  .object({
    order_id: z.string().uuid('Invalid order id').optional(),
    plan_purchase_id: z.string().uuid('Invalid plan purchase id').optional(),
    provider: z.enum(['ESEWA', 'KHALTI']),
  })
  .strict()
  .refine(onlyOne('order_id', 'plan_purchase_id'), 'Send either order_id or plan_purchase_id, not both')

const esewaVerifySchema = z.object({
  reference: referenceSchema.optional(),
  // The Base64 value eSewa adds to the success address
  data: z.string().min(1).max(4096),
})

const khaltiVerifySchema = z.object({
  reference: referenceSchema,
  pidx: z.string().regex(/^[A-Za-z0-9_-]{6,100}$/, 'Invalid pidx'),
})

const recheckSchema = z
  .object({
    order_id: z.string().uuid('Invalid order id').optional(),
    plan_purchase_id: z.string().uuid('Invalid plan purchase id').optional(),
    reference: referenceSchema.optional(),
    abandoned: z.boolean().optional(),
  })
  .strict()
  .refine(onlyOne('order_id', 'plan_purchase_id', 'reference'), 'Send exactly one of order_id, plan_purchase_id or reference')

module.exports = { initiateSchema, esewaVerifySchema, khaltiVerifySchema, recheckSchema }
