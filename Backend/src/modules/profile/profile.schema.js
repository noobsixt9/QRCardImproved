const { z } = require('zod')
const { formsShape, storeForms } = require('../inquiries/inquiry.form')
const { DRAFT_FIELDS, normalizeMessengerNumber } = require('./profile.draft')
const { isItemPhotoUrl, isGalleryUrl, MAX_ITEM_PHOTOS, MAX_GALLERY, MAX_CAPTION } = require('./profile.media')
const { careerSchema, REQUEST_KINDS } = require('./profile.career')
const { bizInfoShape, storeBizInfo } = require('./profile.bizinfo')

// Accepts a full URL, partial URL (no scheme), or empty string
const optionalUrl = z
  .string()
  .max(500)
  .refine(
    (v) => {
      if (!v || v === '') return true
      try {
        new URL(v.startsWith('http://') || v.startsWith('https://') ? v : `https://${v}`)
        return true
      } catch { return false }
    },
    { message: 'Invalid URL' }
  )
  .optional()
  .nullable()

// Accepts a valid email or empty string
const optionalEmail = z
  .string()
  .refine((v) => !v || v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    message: 'Invalid email address',
  })
  .optional()
  .nullable()

const socialLinksSchema = z
  .object({
    linkedin:  optionalUrl,
    github:    optionalUrl,
    twitter:   optionalUrl,
    instagram: optionalUrl,
    facebook:  optionalUrl,
  })
  .optional()

const appearanceSchema = z
  .object({
    themeId: z.string().max(40).optional(),
    accent: z.string().max(20).nullable().optional(),
    button: z.enum(['filled', 'outline', 'soft']).nullable().optional(),
    showAvatar: z.boolean().optional(),
    showBio: z.boolean().optional(),
  })
  .optional()
  .nullable()

// ── New profile sections ─────────────────────────────────────────
// Objects are plain z.object(), so keys that are not listed are dropped.

// Same rule as optionalUrl, then stored with a scheme. "" when left empty.
function withScheme(v) {
  const t = (v || '').trim()
  if (!t) return ''
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}

const normalizedUrl = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((v) => withScheme(v))
  .refine(
    (v) => {
      if (v === '') return true
      try {
        const u = new URL(v)
        return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.')
      } catch { return false }
    },
    { message: 'Invalid URL' }
  )

const text = (max) => z.string().trim().max(max).optional().default('')

// Google's own hosts for a place: Maps share links and the "write a review" links.
// Keep in step with googlePlaceUrl() in Frontend/src/components/app/public/helpers.js.
const GOOGLE_DOMAIN = /^google\.(com|[a-z]{2}|com?\.[a-z]{2})$/

function isGooglePlaceUrl(value) {
  let url
  try { url = new URL(value) } catch { return false }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (url.username || url.password) return false
  const host = url.hostname.toLowerCase().replace(/^www\./, '')
  const path = url.pathname
  if (host === 'g.page' || host === 'maps.app.goo.gl') return path.length > 1
  if (host === 'g.co') return path.startsWith('/kgs/')
  if (host === 'goo.gl') return path.startsWith('/maps/')
  if (host === 'search.google.com') return path.startsWith('/local/writereview') || path.startsWith('/local/reviews')
  if (host.startsWith('maps.') && GOOGLE_DOMAIN.test(host.slice(5))) return true
  if (!GOOGLE_DOMAIN.test(host)) return false
  if (path === '/maps' || path.startsWith('/maps/')) return true
  // A search result only counts when it names something to find.
  return path === '/search' && ['q', 'kgmid', 'ludocid'].some((key) => url.searchParams.get(key))
}

const REVIEW_URL_MESSAGE =
  'Review link must be a Google link, for example https://g.page/r/.../review or the Share link of your place in Google Maps'

const reviewUrl = z
  .string()
  .trim()
  .max(500, 'Review link must be 500 characters or fewer')
  .nullable()
  .optional()
  .transform((v) => withScheme(v))
  .refine((v) => v === '' || isGooglePlaceUrl(v), { message: REVIEW_URL_MESSAGE })

// Guest Wi-Fi shown on the public page. 32 and 63 are the limits of a network name and a WPA password.
const wifiSchema = z
  .object({
    ssid: z.string().trim().max(32, 'Wi-Fi name must be 32 characters or fewer').nullable().optional(),
    password: z.string().trim().max(63, 'Wi-Fi password must be 63 characters or fewer').nullable().optional(),
  })
  .nullable()
  .optional()

// Nepali fields: empty string is stored as null
const nepaliText = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null))

const privacySchema = z
  .object({
    phone: z.enum(['public', 'request', 'hidden']).optional(),
    public_email: z.enum(['public', 'hidden']).optional(),
    website: z.enum(['public', 'hidden']).optional(),
    address: z.enum(['public', 'hidden']).optional(),
    cv: z.enum(['public', 'request', 'hidden']).optional(),
  })
  .nullable()
  .optional()

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const timeOfDay = z
  .string()
  .trim()
  .refine((v) => v === '' || HHMM.test(v), { message: 'Time must be HH:MM (24 hour)' })
  .optional()
  .default('')

const businessHourSchema = z
  .object({
    day: z.number().int().min(0).max(6),
    closed: z.boolean().optional().default(false),
    open: timeOfDay,
    close: timeOfDay,
  })
  .refine((h) => h.closed || (h.open !== '' && h.close !== ''), {
    message: 'Opening and closing times are required unless the day is closed',
  })

// Pictures inside `business`. Only an address this server gave out for an upload is
// accepted, never a link to somewhere else; whose upload it is, is checked when saving.
const uploadedPhoto = (isOurs, message) =>
  z
    .string()
    .trim()
    .max(500)
    .nullable()
    .optional()
    .transform((v) => v || '')
    .refine((v) => v === '' || isOurs(v), { message })

const gallerySchema = z
  .array(
    z.object({
      url: z.string().trim().max(500).refine(isGalleryUrl, { message: 'Gallery photos must be uploaded to your profile' }),
      caption: z.string().trim().max(MAX_CAPTION, `Caption must be ${MAX_CAPTION} characters or fewer`).nullable().optional(),
    })
  )
  .max(MAX_GALLERY, `The gallery holds up to ${MAX_GALLERY} photos`)
  .refine((list) => new Set(list.map((photo) => photo.url)).size === list.length, {
    message: 'Each gallery photo can only be listed once',
  })
  .nullable()
  .optional()

// Item photos, the gallery, the order switch and the brochure label are stored only when used.
function tidyBusinessMedia({ items, gallery, order_on_whatsapp, brochure_label, ...rest }) {
  const out = {
    ...rest,
    items: items.map(({ image_url, ...item }) => (image_url ? { ...item, image_url } : item)),
  }
  if (order_on_whatsapp) out.order_on_whatsapp = true
  if (brochure_label) out.brochure_label = brochure_label
  if (gallery?.length) out.gallery = gallery.map(({ url, caption }) => (caption ? { url, caption } : { url }))
  return out
}

// Appointment requests and private feedback (modules/appointments). Both are stored only
// when switched on or filled in, so a business that uses neither keeps the JSON it had.
const appointmentsSchema = z
  .object({
    enabled: z.boolean().optional().default(false),
    services: z.array(z.string().trim().min(1).max(60, 'A service name must be 60 characters or fewer')).max(8, 'List up to 8 services').optional().default([]),
    note: text(160),
  })
  .nullable()
  .optional()

function storeRequestSettings({ appointments, feedback_enabled, ...rest }) {
  const out = { ...rest }
  if (appointments && (appointments.enabled || appointments.services.length || appointments.note)) out.appointments = appointments
  if (feedback_enabled === true) out.feedback_enabled = true
  return out
}

// Table QR codes for restaurants and cafes: each table's printed QR opens the profile with
// ?t=<id>, and its label ("Table 4") goes into the WhatsApp order message. Stored only when
// there is at least one table, so a business that uses none keeps the JSON it had.
const MAX_TABLES = 60
const tablesSchema = z
  .array(
    z
      .object({
        id: z.string().trim().min(1).max(24).regex(/^[A-Za-z0-9_-]+$/, 'Invalid table id'),
        label: z.string().trim().min(1, 'Give the table a label').max(20, 'A table label must be 20 characters or fewer'),
      })
      .strict(),
  )
  .max(MAX_TABLES, `List up to ${MAX_TABLES} tables`)
  .refine((list) => new Set(list.map((table) => table.id)).size === list.length, { message: 'Each table needs its own id' })
  .nullable()
  .optional()

function storeTables({ tables, ...rest }) {
  return tables && tables.length ? { ...rest, tables } : rest
}

const businessSchema = z
  .object({
    hours: z
      .array(businessHourSchema)
      .max(7)
      .refine((list) => new Set(list.map((h) => h.day)).size === list.length, {
        message: 'Each day can only be listed once',
      })
      .optional()
      .default([]),
    map_url: normalizedUrl,
    review_url: reviewUrl,
    wifi: wifiSchema,
    items_title: z.enum(['Menu', 'Price List', 'Services']).optional().default('Menu'),
    items: z
      .array(
        z.object({
          name: z.string().trim().min(1).max(80),
          price: z
            .union([z.string().trim().max(30), z.number().finite().nonnegative()])
            .optional()
            .default('')
            .transform((v) => String(v)),
          note: text(160),
          image_url: uploadedPhoto(isItemPhotoUrl, 'Item photos must be uploaded to your profile'),
        })
      )
      .max(40)
      .refine((list) => list.filter((item) => item.image_url).length <= MAX_ITEM_PHOTOS, {
        message: `Up to ${MAX_ITEM_PHOTOS} items can have a photo`,
      })
      .optional()
      .default([]),
    payment_label: text(60),
    order_on_whatsapp: z.boolean().nullable().optional(),
    brochure_label: text(40),
    gallery: gallerySchema,
    appointments: appointmentsSchema,
    feedback_enabled: z.boolean().nullable().optional(),
    // Table QR codes (the Table QR tab of QR & Share).
    tables: tablesSchema,
    // Testimonials and the custom inquiry form (inquiries/inquiry.form.js).
    ...formsShape,
    // Offers and notices, holiday closures, branches and the date style (profile.bizinfo.js).
    ...bizInfoShape({
      hoursSchema: z.array(businessHourSchema).max(7).refine((list) => new Set(list.map((h) => h.day)).size === list.length, {
        message: 'Each day can only be listed once',
      }),
      isGooglePlaceUrl,
      withScheme,
    }),
  })
  // The optional extras are stored only when filled in, and a password never without its network.
  .transform(({ review_url, wifi, ...rest }) => {
    const out = { ...rest }
    if (review_url) out.review_url = review_url
    const ssid = wifi?.ssid || ''
    if (ssid) out.wifi = wifi.password ? { ssid, password: wifi.password } : { ssid }
    return out
  })
  .transform(tidyBusinessMedia)
  .transform(storeBizInfo)
  .transform(storeRequestSettings)
  .transform(storeTables)
  .transform(storeForms)
  .nullable()
  .optional()

const graduationYear = z
  .union([z.number(), z.string().trim()])
  .nullable()
  .optional()
  .transform((v) => (v === undefined || v === null || v === '' ? null : Number(v)))
  .refine((v) => v === null || (Number.isInteger(v) && v >= 1950 && v <= 2100), {
    message: 'Graduation year must be a year between 1950 and 2100',
  })

const studentSchema = z
  .object({
    institution: text(120),
    program: text(120),
    graduation_year: graduationYear,
    skills: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    projects: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(100),
          url: normalizedUrl,
          description: text(300),
        })
      )
      .max(8)
      .optional()
      .default([]),
  })
  .nullable()
  .optional()

const eventModeSchema = z
  .object({
    name: z.string().trim().min(1, 'Event name is required').max(80),
    label: text(40),
    url: normalizedUrl,
    ends_at: z
      .string()
      .trim()
      .max(40)
      .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'ends_at must be a valid date' })
      .transform((v) => new Date(v).toISOString()),
  })
  .nullable()
  .optional()

// WhatsApp and Viber numbers: optional, 7 to 15 digits with an optional leading +.
const messengerNumber = (label) =>
  z
    .string()
    .max(30)
    .nullable()
    .optional()
    .transform((v, ctx) => {
      if (v === undefined) return undefined
      const number = normalizeMessengerNumber(v)
      // undefined means it does not read as a phone number.
      if (number === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be 7 to 15 digits, with the country code (for example +977 9800000000)` })
        return z.NEVER
      }
      return number
    })

const updateProfileSchema = z.object({
  full_name:            z.string().min(1).max(100).optional(),
  job_title:            z.string().max(100).optional(),
  company:              z.string().max(100).optional(),
  bio:                  z.string().max(1000).optional(),
  phone:                z.string().max(30).optional(),
  whatsapp:             messengerNumber('WhatsApp number'),
  viber:                messengerNumber('Viber number'),
  public_email:         optionalEmail,
  website:              optionalUrl,
  address:              z.string().max(255).optional(),
  avatar_url:           z.string().optional().nullable(),
  social_links:         socialLinksSchema,
  appearance:           appearanceSchema,
  lead_capture_enabled: z.boolean().optional(),
  is_public:            z.boolean().optional(),

  full_name_ne:         nepaliText,
  job_title_ne:         nepaliText,
  company_ne:           nepaliText,
  profile_type:         z.enum(['PERSONAL', 'BUSINESS', 'STUDENT']).optional(),
  privacy:              privacySchema,
  business:             businessSchema,
  student:              studentSchema,
  career:               careerSchema,
  event_mode:           eventModeSchema,
  follow_up_days:       z.number().int().min(0).max(30).optional(),
})

// A draft takes the profile's content only, under the same rules as a live save.
const draftProfileSchema = updateProfileSchema.pick(Object.fromEntries(DRAFT_FIELDS.map((key) => [key, true])))

const accessRequestCreateSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  contact: z.string().trim().min(3, 'Enter your phone number or email').max(120),
  message: z.string().trim().max(500).optional().default(''),
  // What is being asked for. Left out, it is the phone number, as before.
  kind: z.enum(REQUEST_KINDS).optional().default('PHONE'),
})

const accessRequestDecisionSchema = z.object({
  status: z.enum(['APPROVED', 'DENIED']),
})

module.exports = { isGooglePlaceUrl, updateProfileSchema, draftProfileSchema, accessRequestCreateSchema, accessRequestDecisionSchema }
