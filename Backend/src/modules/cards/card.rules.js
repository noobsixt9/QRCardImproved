/*
 * Additional cards: what a second (third, …) card of one account shows on its own public page.
 * Pure (no database, no environment), covered by card.rules.test.js. The lookups are
 * card.store.js; the routes are cards.routes.js.
 *
 * One account, several cards.
 *   The PRIMARY card is the account's own profile at /u/<account username>. Its row only
 *   carries the label the owner gave it; everything it shows is the profile itself.
 *   An ADDITIONAL card is a real public page at /u/<card username>. It belongs to the same
 *   account and shows the same profile, except for what the card itself sets:
 *     - its own name, job title and company (columns on the card; an empty title or company
 *       means the card shows none, it does not borrow the profile's)
 *     - its own theme and accent colour
 *     - `content`, the overrides below. Whatever is not overridden falls back to the profile,
 *       under the profile's own privacy settings.
 *
 * `content` (always stored through normalizeContent, never as the client sent it):
 *   bio        text shown instead of the profile's bio
 *   phone      a number shown on this card instead of the profile's (the owner typed it for
 *              this card, so it is public here whatever the profile's phone privacy says)
 *   email, website, address   the same, for those three
 *   show       { phone, email, website, address, whatsapp, viber, social, links, avatar,
 *              details }: false hides that part on this card. `details` is everything below
 *              the contact block: business information, testimonials, student and career
 *              sections, CV, payment QR, brochure and the event banner.
 *   link_ids   the custom links this card lists (ids of the account's own links); absent
 *              means all of them.
 * A card can only ever hide or replace: it can never show something the profile's privacy
 * settings keep back (a hidden phone stays hidden unless the card carries its own number).
 */
const { z } = require('zod')
const identity = require('../../utils/identity')

// The most cards one account may keep, the primary included. There is no plan limit key for
// cards yet (modules/plans/plan.config.js), so this is the product's own ceiling.
const MAX_CARDS = 10
const MAX_LINK_IDS = 60
const SHOW_KEYS = ['phone', 'email', 'website', 'address', 'whatsapp', 'viber', 'social', 'links', 'avatar', 'details']
const TEXT_KEYS = ['bio', 'phone', 'email', 'website', 'address']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
// No control characters in anything a card stores: they have no place on a card, and a line
// break is how a vCard or an NDEF record is given an extra field.
const noControl = (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
const oneLine = (max) => z.string().trim().max(max).refine((v) => noControl(v) && !/[\r\n]/.test(v), 'Remove the line breaks and control characters')

const emailOverride = z.string().trim().max(254).transform((value, ctx) => {
  if (value === '') return ''
  const parsed = identity.normalizeEmail(value)
  if (parsed.ok) return parsed.email
  ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message })
  return z.NEVER
})

const websiteOverride = z.string().trim().max(200).refine((value) => {
  if (value === '') return true
  if (!noControl(value) || /\s/.test(value)) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}, 'Enter a full web address starting with https://')

const phoneOverride = z.string().trim().max(30).refine((value) => value === '' || /^\+?[0-9][0-9 ()-]{4,28}$/.test(value), 'Enter a phone number using digits, spaces, + and -')

const contentSchema = z
  .object({
    bio: z.string().trim().max(500).refine(noControl, 'Remove the control characters').nullable().optional(),
    phone: phoneOverride.nullable().optional(),
    email: emailOverride.nullable().optional(),
    website: websiteOverride.nullable().optional(),
    address: oneLine(200).nullable().optional(),
    show: z.object(Object.fromEntries(SHOW_KEYS.map((key) => [key, z.boolean().optional()]))).strict().optional(),
    link_ids: z.array(z.string().regex(UUID)).max(MAX_LINK_IDS).nullable().optional(),
  })
  .strict()

const cardFields = {
  label: oneLine(30).refine((v) => v.length >= 1, 'Give the card a label'),
  name: oneLine(100).refine((v) => v.length >= 1, 'Enter the name to show on this card'),
  title: oneLine(100).optional(),
  company: oneLine(100).optional(),
  theme: z.string().trim().regex(/^[a-z0-9-]{1,40}$/).optional(),
  accent: z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/).nullable().optional(),
  content: contentSchema.optional(),
}

/**
 * The username is validated in the handler, not here: it follows every rule of a new
 * username (utils/identity.js) and the refusal carries that rule's reason.
 */
const createSchema = z.object({ ...cardFields, username: z.string().max(60) }).strict()
const updateSchema = z.object({ ...cardFields, username: z.string().max(60) }).partial().strict()
const previewSchema = z.object({ ...cardFields, username: z.string().max(60) }).partial().strict()
const activateSchema = z.object({ active: z.boolean().optional() }).strict()

/**
 * `content` as it is stored and read: known keys only, nothing that only repeats the default.
 * Accepts what the schema produced or what an older row holds; never throws.
 */
function normalizeContent(input) {
  const raw = plainObject(input)
  const out = {}
  for (const key of TEXT_KEYS) {
    const value = typeof raw[key] === 'string' ? raw[key].trim() : ''
    if (value) out[key] = value.slice(0, key === 'bio' ? 500 : 254)
  }
  const show = {}
  for (const key of SHOW_KEYS) if (plainObject(raw.show)[key] === false) show[key] = false
  if (Object.keys(show).length) out.show = show
  if (Array.isArray(raw.link_ids)) {
    out.link_ids = [...new Set(raw.link_ids.filter((id) => typeof id === 'string' && UUID.test(id)).map((id) => id.toLowerCase()))].slice(0, MAX_LINK_IDS)
  }
  return out
}

/** The content with every `show` key present, for the editor. */
function readContent(input) {
  const content = normalizeContent(input)
  return {
    bio: content.bio || '',
    phone: content.phone || '',
    email: content.email || '',
    website: content.website || '',
    address: content.address || '',
    show: Object.fromEntries(SHOW_KEYS.map((key) => [key, content.show?.[key] !== false])),
    link_ids: content.link_ids || null,
  }
}

/**
 * A deleted card. Its row stays for a while, emptied and switched off, only to keep its
 * address from being taken by someone else (utils/identityStore.js CARD_HOLD_DAYS): a QR code
 * or an NFC tag made for the card must not open a stranger's page the day after. It is no
 * card any more: it is listed nowhere, counts towards no limit and answers 404.
 */
const isTombstone = (card) => Boolean(card) && typeof plainObject(card.content).deleted_at === 'string'

/** What a deleted card's row is reduced to. Nothing of the card's content is kept. */
function tombstone(now = new Date()) {
  return { label: 'Deleted', name: '', title: null, company: null, accent: null, is_active: false, content: { deleted_at: new Date(now).toISOString() } }
}

/** True when a row is an additional card that may answer at its own address. */
function isLiveCard(card) {
  return Boolean(card) && !isTombstone(card) && card.is_primary !== true && card.is_active === true && identity.usernameProblem(String(card.username || '')) === null
}

/**
 * A public profile payload as this card shows it. `payload` is what buildPublicProfile
 * returned for the account (already limited by the profile's privacy); it is not changed.
 * Apply it BEFORE the team's brand lock, so a locked company or theme still wins.
 */
function applyCard(payload, card) {
  if (!payload || !card || card.is_primary || isTombstone(card)) return payload
  const content = normalizeContent(card.content)
  const shown = (key) => content.show?.[key] !== false
  const out = { ...payload }

  out.username = card.username
  out.full_name = card.name
  out.job_title = card.title || null
  out.company = card.company || null
  // The profile's Nepali spellings are of the profile's own name and company: beside a
  // different name they would be someone else's.
  if (card.name !== payload.full_name) out.full_name_ne = null
  if ((card.title || null) !== (payload.job_title || null)) out.job_title_ne = null
  if ((card.company || null) !== (payload.company || null)) out.company_ne = null

  out.appearance = { ...plainObject(payload.appearance), themeId: card.theme || 'graphite', accent: card.accent || plainObject(payload.appearance).accent || null }
  if (content.bio) out.bio = content.bio

  if (!shown('phone')) {
    out.phone = null
    out.phone_access = 'hidden'
  } else if (content.phone) {
    out.phone = content.phone
    out.phone_access = 'public'
  }
  out.public_email = shown('email') ? content.email || payload.public_email : null
  out.website = shown('website') ? content.website || payload.website : null
  out.address = shown('address') ? content.address || payload.address : null
  if (!shown('whatsapp')) out.whatsapp = null
  if (!shown('viber')) out.viber = null
  if (!shown('social')) out.social_links = null
  if (!shown('avatar')) out.avatar_url = null

  const links = Array.isArray(payload.links) ? payload.links : []
  if (!shown('links')) out.links = []
  else if (content.link_ids) out.links = links.filter((link) => content.link_ids.includes(String(link.id).toLowerCase()))

  if (!shown('details')) {
    Object.assign(out, {
      business: null,
      testimonials: null,
      payment_qr_url: null,
      brochure_url: null,
      student: null,
      cv_url: null,
      cv_access: null,
      career: null,
      event: null,
    })
  }
  return out
}

/** What a vCard for a public payload is built from: exactly what that page shows, no more. */
function vcardSource(payload) {
  return {
    full_name: payload.full_name,
    company: payload.company,
    job_title: payload.job_title,
    phone: payload.phone,
    public_email: payload.public_email,
    website: payload.website,
    bio: payload.bio,
  }
}

module.exports = {
  MAX_CARDS,
  SHOW_KEYS,
  createSchema,
  updateSchema,
  previewSchema,
  activateSchema,
  contentSchema,
  normalizeContent,
  readContent,
  isTombstone,
  tombstone,
  isLiveCard,
  applyCard,
  vcardSource,
}
