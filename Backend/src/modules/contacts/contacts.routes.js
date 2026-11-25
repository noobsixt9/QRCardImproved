const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const { findUserByUsername } = require('../../utils/identityStore')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const uuidParam = require('../../middleware/uuidParam')
const { extractRequestMeta } = require('../../utils/scanMeta')
const { viewerIdOf } = require('../profile/profile.owner')
const { exchangeLimiter, aiLimiter } = require('../../middleware/rateLimiter')
const { cardPhotoUpload, singleFile, sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { readPaperCard } = require('../ai/cardScan.service')
const { activeEvent, recordEvent } = require('../profile/profile.service')
const { notify } = require('../notifications/notification.service')
const { contactShared } = require('../notifications/notification.content')
const { loadMembership, membershipEffect } = require('../teams/team.public')
const { meter } = require('../plans/plan.guard')
const { saveCardSchema, saveCard, attachSavedUsernames } = require('./saveCard')

const router = express.Router()

const iso = (d) => (d ? new Date(d).toISOString() : null)

// The follow-up date for a contact added now, from the owner's setting (0 = reminders off).
function defaultFollowUp(followUpDays) {
  const days = Number.isInteger(followUpDays) ? followUpDays : 3
  return days > 0 ? new Date(Date.now() + days * 86400000) : null
}

function serializeContact(c) {
  const addedAt = new Date(c.created_at).getTime()
  const daysAgo = Math.max(0, Math.floor((Date.now() - addedAt) / 86400000))
  return {
    id: c.id,
    name: c.name,
    role: c.role || '',
    company: c.company || '',
    email: c.email || '',
    phone: c.phone || '',
    source: c.source || 'Shared link',
    tags: Array.isArray(c.tags) ? c.tags : [],
    note: c.note || '',
    isNew: Boolean(c.is_new),
    metAt: c.met_at || '',
    metOn: iso(c.met_on),
    followUpAt: iso(c.follow_up_at),
    followUpDone: Boolean(c.follow_up_done),
    followUpDue: Boolean(c.follow_up_at) && !c.follow_up_done && new Date(c.follow_up_at).getTime() <= Date.now(),
    // A card saved with "Save to My QRCard": the username its live card is at now ("" when it is gone).
    savedCard: Boolean(c.saved_user_id),
    savedUsername: c.saved_username || '',
    addedAt,
    daysAgo,
    created_at: c.created_at,
  }
}

const publicExchangeSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  email: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  role: z.string().trim().max(100).optional().default(''),
  company: z.string().trim().max(100).optional().default(''),
  note: z.string().trim().max(500).optional().default(''),
  source: z.string().trim().max(40).optional(),
  // The browser's anonymous visitor ID. Only ever hashed (utils/scanMeta.js), never stored.
  vid: z.string().max(64).optional(),
})

// An ISO date, or null / "" to clear it
const isoDateOrNull = z
  .union([z.string().trim().max(40), z.null()])
  .refine((v) => v === null || v === '' || !Number.isNaN(Date.parse(v)), { message: 'Invalid date' })
  .transform((v) => (v ? new Date(v) : null))
  .optional()

const createContactSchema = z.object({
  name: z.string().trim().min(1).max(100),
  role: z.string().trim().max(100).optional().default(''),
  company: z.string().trim().max(100).optional().default(''),
  email: z.string().trim().max(120).optional().default(''),
  phone: z.string().trim().max(40).optional().default(''),
  source: z.string().trim().max(40).optional().default('Shared link'),
  tags: z.array(z.string().max(30)).optional().default([]),
  note: z.string().trim().max(500).optional().default(''),
  isNew: z.boolean().optional().default(false),
  metAt: z.string().trim().max(120).optional(),
  metOn: isoDateOrNull,
  followUpAt: isoDateOrNull,
  followUpDone: z.boolean().optional(),
})

const updateContactSchema = createContactSchema.partial()

const bulkSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(1000),
  action: z.enum(['mark_seen', 'add_tag', 'clear_tags', 'delete', 'follow_up_done']),
  tag: z.string().max(30).optional(),
})

// Public endpoint: visitor exchanges contact info on /u/:username
router.post('/public/:username', exchangeLimiter, validate(publicExchangeSchema), async (req, res, next) => {
  try {
    if (!req.body.email && !req.body.phone) {
      return res.status(400).json({ success: false, message: 'Provide an email or phone number.' })
    }

    // In any letter case, like the public page itself (utils/identityStore.js).
    // An account's username, or the address of one of its additional cards (cards/card.store.js).
    const { user, card } = await require('../cards/card.store').resolvePublicAddress(req.params.username, {
      include: { profile: { select: { is_public: true, lead_capture_enabled: true, event_mode: true, follow_up_days: true } } },
    })

    if (!user || !user.is_active || !user.profile || user.profile.is_public === false) {
      return res.status(404).json({ success: false, message: 'Profile not found' })
    }
    // A card its team switched off takes no contacts (modules/teams/team.public.js).
    if (membershipEffect(await loadMembership(user.id)) === 'inactive') {
      return res.status(410).json({ success: false, message: 'This card is no longer active' })
    }
    if (user.profile.lead_capture_enabled === false) {
      return res.status(403).json({ success: false, message: 'Contact exchange is disabled for this profile' })
    }

    const meta = extractRequestMeta(req)
    const sourceMap = { qr: 'Printed card', nfc: 'NFC tap', 'email-sig': 'Email signature', link: 'Shared link', vcard: 'Offline card link' }
    const sourceLabel = req.body.source || sourceMap[meta.source] || 'Shared link'

    const contact = await prisma.contact.create({
      data: {
        user_id: user.id,
        name: req.body.name,
        role: req.body.role || null,
        company: req.body.company || null,
        email: req.body.email || null,
        phone: req.body.phone || null,
        note: req.body.note || null,
        source: sourceLabel,
        tags: ['Lead'],
        is_new: true,
        met_at: activeEvent(user.profile)?.name || null,
        met_on: new Date(),
        follow_up_at: defaultFollowUp(user.profile.follow_up_days),
      },
    })

    // Counted by the same rules as every other event: not for bots, and not when the
    // owner is trying their own form. The contact itself is saved either way.
    viewerIdOf(req)
      .then((viewerId) => recordEvent(user.id, 'CONTACT_EXCHANGE', meta, { isOwner: viewerId === user.id }))
      .catch(() => {})

    // Left on an additional card's page: that card's own count goes up beside the account's.
    if (card) require('../cards/card.store').bump(card.id, 'contacts')

    // Tells the owner (bell, and email if they have it on). Never throws and is not waited for.
    notify(user.id, contactShared(contact))

    res.status(201).json({ success: true, message: 'Contact shared', data: serializeContact(contact) })
  } catch (err) {
    next(err)
  }
})

// Authenticated endpoints below
router.use(auth, requireRole('USER', 'ADMIN'))
// An id that is not a UUID is nobody's record: the same 404 as a record of someone else's.
router.param('id', uuidParam('Contact not found'))

// The most contacts one answer carries (the newest first).
const CONTACTS_MAX = 5000

router.get('/', async (req, res, next) => {
  try {
    const contacts = await prisma.contact.findMany({
      where: { user_id: req.user.id },
      orderBy: { created_at: 'desc' },
      take: CONTACTS_MAX,
    })
    res.json({ success: true, data: (await attachSavedUsernames(contacts)).map(serializeContact) })
  } catch (err) {
    next(err)
  }
})

router.post('/', validate(createContactSchema), async (req, res, next) => {
  try {
    // Not sent: fall back to the owner's reminder setting. Sent as null: no reminder.
    let followUpAt = req.body.followUpAt
    if (followUpAt === undefined) {
      const profile = await prisma.profile.findUnique({
        where: { user_id: req.user.id },
        select: { follow_up_days: true },
      })
      followUpAt = defaultFollowUp(profile?.follow_up_days)
    }

    const contact = await prisma.contact.create({
      data: {
        user_id: req.user.id,
        name: req.body.name,
        role: req.body.role || null,
        company: req.body.company || null,
        email: req.body.email || null,
        phone: req.body.phone || null,
        source: req.body.source || 'Shared link',
        tags: req.body.tags || [],
        note: req.body.note || null,
        is_new: Boolean(req.body.isNew),
        met_at: req.body.metAt || null,
        met_on: req.body.metOn === undefined ? new Date() : req.body.metOn,
        follow_up_at: followUpAt,
        follow_up_done: Boolean(req.body.followUpDone),
      },
    })
    res.status(201).json({ success: true, data: serializeContact(contact) })
  } catch (err) {
    next(err)
  }
})

// "Save to My QRCard": keeps someone's public card in the caller's own contacts. Built from the
// public profile only; saving it a second time changes nothing and answers `already: true`.
router.post('/save-card', validate(saveCardSchema), async (req, res, next) => {
  try {
    const result = await saveCard(req.user.id, req.body, extractRequestMeta(req))
    const contact = serializeContact({ ...result.row, saved_username: result.username })
    res.status(result.already ? 200 : 201).json({
      success: true,
      message: result.already ? 'Already saved' : 'Card saved',
      data: { already: result.already, contact },
    })
  } catch (err) {
    if (typeof err.code === 'string' && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ success: false, message: err.message, code: err.code })
    }
    // getPublicProfile's own refusal for an unknown or private profile.
    if (err.status === 404) return res.status(404).json({ success: false, message: 'Profile not found', code: 'not_found' })
    next(err)
  }
})

// Reads a photo of a paper visiting card and returns the fields it found. Nothing is
// saved here: the app shows them in the add-contact form for the user to check first.
// The photo stays in memory for the length of this request and is never written anywhere.
router.post('/scan-card', aiLimiter, meter('card_scan'), singleFile(cardPhotoUpload, 'image', 5), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Send a photo of the card in the "image" field' })
    }
    // Judged by the file's own bytes, not the type the browser claimed.
    const type = sniffType(req.file.buffer)
    if (!IMAGE_TYPES.includes(type)) {
      return res.status(400).json({ success: false, message: 'Invalid file type. Only JPEG, PNG, and WebP are allowed' })
    }
    const fields = await readPaperCard(req.file.buffer, type)
    res.json({ success: true, data: fields })
  } catch (err) {
    if (err.code) return res.status(err.status || 502).json({ success: false, code: err.code, message: err.message })
    next(err)
  }
})

router.post('/bulk', validate(bulkSchema), async (req, res, next) => {
  try {
    const { ids, action, tag } = req.body
    if (action === 'mark_seen') {
      await prisma.contact.updateMany({
        where: { id: { in: ids }, user_id: req.user.id },
        data: { is_new: false },
      })
    } else if (action === 'follow_up_done') {
      await prisma.contact.updateMany({
        where: { id: { in: ids }, user_id: req.user.id },
        data: { follow_up_done: true },
      })
    } else if (action === 'clear_tags') {
      await prisma.contact.updateMany({
        where: { id: { in: ids }, user_id: req.user.id },
        data: { tags: [] },
      })
    } else if (action === 'delete') {
      await prisma.contact.deleteMany({
        where: { id: { in: ids }, user_id: req.user.id },
      })
    } else if (action === 'add_tag' && tag) {
      const items = await prisma.contact.findMany({
        where: { id: { in: ids }, user_id: req.user.id },
      })
      await prisma.$transaction(
        items.map((item) => {
          const current = Array.isArray(item.tags) ? item.tags : []
          const nextTags = current.includes(tag) ? current : [...current, tag]
          return prisma.contact.update({
            where: { id: item.id },
            data: { tags: nextTags },
          })
        })
      )
    }

    const contacts = await prisma.contact.findMany({
      where: { user_id: req.user.id },
      orderBy: { created_at: 'desc' },
      take: CONTACTS_MAX,
    })
    res.json({ success: true, data: (await attachSavedUsernames(contacts)).map(serializeContact) })
  } catch (err) {
    next(err)
  }
})

router.patch('/:id', validate(updateContactSchema), async (req, res, next) => {
  try {
    const existing = await prisma.contact.findFirst({
      where: { id: req.params.id, user_id: req.user.id },
    })
    if (!existing) return res.status(404).json({ success: false, message: 'Contact not found' })

    const data = {}
    if ('name' in req.body) data.name = req.body.name
    if ('role' in req.body) data.role = req.body.role || null
    if ('company' in req.body) data.company = req.body.company || null
    if ('email' in req.body) data.email = req.body.email || null
    if ('phone' in req.body) data.phone = req.body.phone || null
    if ('source' in req.body) data.source = req.body.source
    if ('tags' in req.body) data.tags = req.body.tags
    if ('note' in req.body) data.note = req.body.note || null
    if ('isNew' in req.body) data.is_new = Boolean(req.body.isNew)
    if ('metAt' in req.body) data.met_at = req.body.metAt || null
    if ('metOn' in req.body) data.met_on = req.body.metOn
    if ('followUpAt' in req.body) data.follow_up_at = req.body.followUpAt
    if ('followUpDone' in req.body) data.follow_up_done = Boolean(req.body.followUpDone)

    const updated = await prisma.contact.update({
      where: { id: existing.id },
      data,
    })
    res.json({ success: true, data: serializeContact((await attachSavedUsernames([updated]))[0]) })
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await prisma.contact.deleteMany({
      where: { id: req.params.id, user_id: req.user.id },
    })
    if (!deleted.count) return res.status(404).json({ success: false, message: 'Contact not found' })
    res.json({ success: true, message: 'Contact deleted' })
  } catch (err) {
    next(err)
  }
})

module.exports = router
