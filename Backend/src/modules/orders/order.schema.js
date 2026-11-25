const { z } = require('zod')
const { ZONE_IDS, TEAM_MAX_MEMBERS } = require('./order.pricing')

// Size budget for one order request (the JSON limit for /api/orders is 15 MB, see app.js):
//   two print images, at most 3.2 MB each, about 4.3 MB each once base64-encoded   8.6 MB
//   the editable design                                                         5.0 MB
//   two small previews, 500 KB each                                             1.0 MB
// which leaves room for everything else. The print images are checked byte by byte in
// utils/pdf.js; here they only need to be present as text.
const PREVIEW_MAX_CHARS = 500 * 1024
const DESIGN_MAX_CHARS = 5 * 1024 * 1024

const previewSchema = z
  .string()
  .max(PREVIEW_MAX_CHARS, 'Preview image is too large')
  .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Preview must be a JPEG, PNG or WebP image')

// The editor's own document: { v, corner, front, back }, kept so the design can be reopened.
const editableDesignSchema = z
  .object({ front: z.object({}).passthrough(), back: z.object({}).passthrough() })
  .passthrough()
  .refine((design) => JSON.stringify(design).length <= DESIGN_MAX_CHARS, 'The design is too large. Remove or shrink an image.')

const designConfigSchema = z
  .object({
    template: z.string().min(1).default('Minimal'),
    primary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color').default('#2e8b65'),
    secondary_color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Invalid hex color').default('#ffffff'),
    show_avatar: z.boolean().optional().default(true),
    font: z.string().optional().default('inter'),
    custom: z.boolean().optional(),
    corner: z.string().max(20).optional(),
    preview_front: previewSchema.optional(),
    preview_back: previewSchema.optional(),
    design: editableDesignSchema.optional(),
    paper_type: z.string().max(60).optional(),
    product_type: z.enum(['PAPER_PACK', 'NFC_PVC', 'NFC_BAMBOO', 'NFC_METAL']).optional(),
    payment_method: z.string().optional(),
  })
  .passthrough()

// One line of typed text: line breaks and control characters become spaces, and a blank
// value counts as not given.
const line = (max, label) =>
  z.preprocess(
    (value) => {
      if (value === null || value === undefined) return undefined
      if (typeof value !== 'string') return value
      // eslint-disable-next-line no-control-regex
      const text = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
      return text === '' ? undefined : text
    },
    z.string().max(max, `${label} is too long`).optional(),
  )

const deliveryZoneSchema = z.enum(ZONE_IDS, { errorMap: () => ({ message: 'Choose a delivery zone' }) })

// A coupon code as typed (checked and upper-cased in modules/coupons) and the "Use Credit" switch.
const discountFields = {
  coupon_code: z.preprocess(
    (value) => (value === null || value === undefined || (typeof value === 'string' && value.trim() === '') ? undefined : value),
    z.string().max(40, 'Coupon code is too long').optional(),
  ),
  use_credit: z.boolean().optional(),
}

const createOrderSchema = z.object({
  design_config: designConfigSchema,
  qr_type: z.enum(['ONLINE', 'OFFLINE']),
  quantity: z.number().int().min(1).max(2000),
  notes: z.string().max(1000).optional(),
  // Where it goes. The street address itself is still part of `notes`.
  delivery_zone: deliveryZoneSchema,
  delivery_city: line(60, 'City'),
  delivery_landmark: line(120, 'Landmark'),
  // For the payment receipt, when the buyer is a company.
  buyer_company: line(120, 'Company name'),
  buyer_pan: z.preprocess(
    (value) => (value === null || value === undefined || (typeof value === 'string' && value.trim() === '') ? undefined : typeof value === 'string' ? value.trim() : value),
    z.string().regex(/^\d{9}$/, 'PAN / VAT number must be exactly 9 digits').optional(),
  ),
  // Print renders of a custom design (PNG data URLs, 1122 x 672). Validated in the service.
  print_front: z.unknown().optional(),
  print_back: z.unknown().optional(),
  ...discountFields,
  // The price the checkout showed. Never used as a price: the order is refused when the server's own total differs.
  expected_total: z.number().int().min(0).optional(),
  // The earlier order this one repeats: its design and print file are taken from it on the server.
  reorder_of: z.string().uuid('Invalid order id').optional(),
}).superRefine((order, ctx) => {
  if (order.delivery_zone === 'OUTSIDE_VALLEY' && !order.delivery_city) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['delivery_city'], message: 'Choose the city for delivery outside the valley' })
  }
})

// A print file made straight from the editor, without an order.
const printFileSchema = z.object({
  print_front: z.unknown().optional(),
  print_back: z.unknown().optional(),
  corner: z.string().max(20).optional(),
})

// What an order would cost, before it is placed.
const quoteSchema = z.object({
  product_type: z.enum(['PAPER_PACK', 'NFC_PVC', 'NFC_BAMBOO', 'NFC_METAL']).optional(),
  quantity: z.number().int().min(1).max(2000),
  delivery_zone: deliveryZoneSchema.optional(),
  ...discountFields,
})

/* ── Team orders: cards for several members of the owner's team at once ──── */

const productSchema = z.enum(['PAPER_PACK', 'NFC_PVC', 'NFC_BAMBOO', 'NFC_METAL'])

const teamLinesSchema = z
  .array(z.object({ member_id: z.string().uuid('Invalid member id'), quantity: z.number().int().min(1).max(2000) }))
  .min(1, 'Choose at least one team member')
  .max(TEAM_MAX_MEMBERS, `A team order can have at most ${TEAM_MAX_MEMBERS} members`)
  .refine((lines) => new Set(lines.map((line) => line.member_id)).size === lines.length, 'A member is listed twice')

const teamQuoteSchema = z.object({
  team_id: z.string().uuid('Invalid team id'),
  members: teamLinesSchema,
  product_type: productSchema.optional(),
  delivery_zone: deliveryZoneSchema.optional(),
  ...discountFields,
})

const required = (max, label) => z.preprocess(
  // eslint-disable-next-line no-control-regex
  (value) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : value),
  z.string({ required_error: `${label} is required` }).min(1, `${label} is required`).max(max, `${label} is too long`),
)

const teamOrderSchema = z.object({
  team_id: z.string().uuid('Invalid team id'),
  members: teamLinesSchema,
  product_type: productSchema.optional(),
  paper_type: line(60, 'Paper'),
  payment_method: z.string().max(20).optional(),
  // One address for the whole order.
  delivery_name: required(100, 'Name'),
  delivery_phone: z.preprocess((value) => (typeof value === 'string' ? value.replace(/\D/g, '') : value), z.string().min(7, 'Enter a phone number').max(15, 'Phone number is too long')),
  delivery_address: required(300, 'Address'),
  delivery_notes: line(500, 'Notes'),
  delivery_zone: deliveryZoneSchema,
  delivery_city: line(60, 'City'),
  delivery_landmark: line(120, 'Landmark'),
  buyer_company: line(120, 'Company name'),
  buyer_pan: z.preprocess(
    (value) => (value === null || value === undefined || (typeof value === 'string' && value.trim() === '') ? undefined : typeof value === 'string' ? value.trim() : value),
    z.string().regex(/^\d{9}$/, 'PAN / VAT number must be exactly 9 digits').optional(),
  ),
  ...discountFields,
  expected_total: z.number().int().min(0).optional(),
}).superRefine((order, ctx) => {
  if (order.delivery_zone === 'OUTSIDE_VALLEY' && !order.delivery_city) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['delivery_city'], message: 'Choose the city for delivery outside the valley' })
  }
})

// The courier and tracking number an admin types in. Blank values clear them.
const trackingSchema = z.object({
  courier_name: line(60, 'Courier name'),
  tracking_number: z.preprocess(
    (value) => (value === null || value === undefined || (typeof value === 'string' && value.trim() === '') ? undefined : typeof value === 'string' ? value.trim() : value),
    z.string().max(60, 'Tracking number is too long').regex(/^[A-Za-z0-9][A-Za-z0-9 ._/#-]*$/, 'Tracking number may only have letters, digits, spaces and . _ / # -').optional(),
  ),
}).superRefine((body, ctx) => {
  if (body.tracking_number && !body.courier_name) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['courier_name'], message: 'Choose the courier for this tracking number' })
  }
})

const orderQuerySchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  status: z.enum(['PENDING', 'CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED', 'CANCELLED']).optional(),
})

// The status an admin moves an order to. Which moves are allowed is decided in order.service.js.
const orderStatusSchema = z
  .object({
    status: z.enum(['PENDING', 'CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED', 'CANCELLED'], {
      required_error: 'Choose the new status',
      invalid_type_error: 'Choose the new status',
      message: 'That is not an order status',
    }),
  })
  .strict()

module.exports = {
  orderStatusSchema, createOrderSchema, printFileSchema, quoteSchema, teamQuoteSchema, teamOrderSchema, trackingSchema, orderQuerySchema }
