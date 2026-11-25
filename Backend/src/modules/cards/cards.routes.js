/*
 * The signed-in account's cards. The rules for what a card shows are card.rules.js, the
 * address lookups and the claim under a lock are card.store.js.
 *
 * Every route is the caller's own data: a card is found by { id, user_id: caller }, and
 * someone else's card is a 404 like one that does not exist.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const prisma = require('../../config/db')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const uuidParam = require('../../middleware/uuidParam')
const { urlFor } = require('../../config/surfaces')
const { qrDataUrl } = require('../../utils/qrImage')
const { buildVCard } = require('../../utils/vcard')
const rules = require('./card.rules')
const store = require('./card.store')

const router = express.Router()
router.use(auth, requireRole('USER', 'ADMIN'))
// An id that is not a UUID is nobody's record: the same 404 as a record of someone else's.
router.param('id', uuidParam('Card not found'))

// Creating, renaming and previewing: per signed-in account, so one account cannot use these
// to hold names or to hammer the profile builder.
const writeLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many changes to your cards. Please try again in a few minutes' },
})
const previewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many previews. Please wait a moment' },
})

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    if (err?.status && err.status < 500) {
      return res.status(err.status).json({
        success: false,
        message: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.reason ? { reason: err.reason } : {}),
      })
    }
    next(err)
  }
}

const ORDER = [{ is_primary: 'desc' }, { created_at: 'asc' }]
const sameName = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase()

/**
 * The account's cards, the primary first. The primary card is the account's own profile: it
 * is made on first use, and its row is kept in step with the account's username (which the
 * account may change in Settings). Exactly one row is primary.
 */
async function loadCards(userId) {
  const [user, profile, existing] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { username: true } }),
    prisma.profile.findUnique({ where: { user_id: userId } }),
    prisma.userCard.findMany({ where: { user_id: userId }, orderBy: ORDER, take: 500 }),
  ])
  if (!user) throw store.refuse(404, 'Account not found')

  // Deleted cards whose rows still hold their address are not cards (card.rules.js isTombstone).
  let cards = existing.filter((card) => !rules.isTombstone(card))
  const own = cards.find((card) => sameName(card.username, user.username)) || cards.find((card) => card.is_primary)
  if (!own) {
    // Under the account's card lock, so two first visits at once make one primary card.
    await prisma.$transaction(async (tx) => {
      await store.lockCards(tx, userId)
      if (await tx.userCard.count({ where: { user_id: userId, is_primary: true } })) return
      await tx.userCard.create({
        data: {
          user_id: userId,
          label: 'Primary',
          username: user.username,
          name: profile?.full_name || user.username,
          title: profile?.job_title || '',
          company: profile?.company || '',
          is_primary: true,
          is_active: true,
        },
      })
    })
    cards = (await prisma.userCard.findMany({ where: { user_id: userId }, orderBy: ORDER, take: 500 })).filter((card) => !rules.isTombstone(card))
  } else {
    const stray = cards.filter((card) => card.id !== own.id && card.is_primary)
    if (!own.is_primary || own.username !== user.username || stray.length) {
      await prisma.$transaction([
        prisma.userCard.updateMany({ where: { user_id: userId, id: { not: own.id }, is_primary: true }, data: { is_primary: false } }),
        prisma.userCard.update({ where: { id: own.id }, data: { is_primary: true, is_active: true, username: user.username } }),
      ])
      cards = (await prisma.userCard.findMany({ where: { user_id: userId }, orderBy: ORDER, take: 500 })).filter((card) => !rules.isTombstone(card))
    }
  }
  return { user, profile, cards }
}

/** A card as the app shows it. The primary card reads from the profile it stands for. */
function present(card, { user, profile, totals }) {
  const primary = Boolean(card.is_primary)
  const appearance = profile?.appearance && typeof profile.appearance === 'object' ? profile.appearance : {}
  const live = primary ? Boolean(profile) && profile.is_public !== false : rules.isLiveCard(card) && Boolean(profile) && profile.is_public !== false
  const address = primary ? user.username : card.username
  return {
    id: card.id,
    label: card.label,
    username: address,
    name: primary ? profile?.full_name || card.name : card.name,
    title: primary ? profile?.job_title || '' : card.title || '',
    company: primary ? profile?.company || '' : card.company || '',
    theme: primary ? appearance.themeId || card.theme || 'graphite' : card.theme || 'graphite',
    accent: primary ? appearance.accent || card.accent || null : card.accent || null,
    primary,
    // Whether the card's own page is switched on. The primary card is the profile itself.
    enabled: primary ? true : Boolean(card.is_active),
    // Whether the address opens right now: switched on, a usable name, and a public profile.
    live,
    // False for an address kept from before additional cards had pages, which no longer passes the username rules.
    address_ok: primary || require('../../utils/identity').usernameProblem(String(card.username || '')) === null,
    url: urlFor('site', `/u/${address}`),
    // The primary card's numbers are the whole account's (Analytics counts by account); an
    // additional card's are the visits and contacts that came through its own address.
    scans: primary ? totals.scans : card.scans || 0,
    contacts: primary ? totals.contacts : card.contacts || 0,
    content: primary ? null : rules.readContent(card.content),
    created_at: card.created_at,
  }
}

async function presentAll(userId, loaded) {
  const { user, profile, cards } = loaded || await loadCards(userId)
  const [scans, contacts] = await Promise.all([
    prisma.scanEvent.count({ where: { user_id: userId, event_type: 'SCAN' } }),
    prisma.contact.count({ where: { user_id: userId } }),
  ])
  return cards.map((card) => present(card, { user, profile, totals: { scans, contacts } }))
}

const ownCard = async (req) => {
  const card = await prisma.userCard.findFirst({ where: { id: req.params.id, user_id: req.user.id } })
  if (!card || rules.isTombstone(card)) throw store.refuse(404, 'Card not found')
  return card
}

/** The columns a create or an update may set, from an already validated body. */
function columns(body) {
  const data = {}
  if (body.label !== undefined) data.label = body.label
  if (body.name !== undefined) data.name = body.name
  if (body.title !== undefined) data.title = body.title || null
  if (body.company !== undefined) data.company = body.company || null
  if (body.theme !== undefined) data.theme = body.theme
  if (body.accent !== undefined) data.accent = body.accent
  return data
}

/** Keeps only link ids that are the caller's own links. */
async function ownContent(userId, content) {
  const clean = rules.normalizeContent(content)
  if (clean.link_ids?.length) {
    const links = await prisma.profileLink.findMany({ where: { user_id: userId, id: { in: clean.link_ids } }, select: { id: true } })
    const mine = new Set(links.map((link) => link.id.toLowerCase()))
    clean.link_ids = clean.link_ids.filter((id) => mine.has(id))
  }
  return clean
}

/**
 * The public page of one of the caller's cards exactly as a visitor would get it, switched
 * on or not. `card` may carry unsaved values (the editor's live preview). Reads only.
 */
async function publicView(userId, card) {
  const profiles = require('../profile/profile.service')
  const teamCards = require('../teams/team.public')
  const { matchDisplayed } = require('../verification/verification.rules')
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true, links: { where: { active: true }, orderBy: { position: 'asc' }, select: { id: true, title: true, url: true, icon: true, position: true, active: true, clicks: true } } },
  })
  if (!user || !user.profile) throw store.refuse(404, 'Profile not found')
  const built = rules.applyCard(await profiles.buildPublicProfile(user, user.profile, user.links), card)
  const membership = await teamCards.loadMembership(userId)
  return matchDisplayed(teamCards.applyTeamBrand(built, membership?.team), user.profile)
}

router.get('/', handle(async (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json({ success: true, data: await presentAll(req.user.id), max_cards: rules.MAX_CARDS })
}))

router.post('/', writeLimiter, validate(rules.createSchema), handle(async (req, res) => {
  const loaded = await loadCards(req.user.id)
  const content = await ownContent(req.user.id, req.body.content)

  const created = await prisma.$transaction(async (tx) => {
    // The count and the name are both checked and written under their locks: two requests at
    // once cannot pass the limit together, and two accounts cannot take one address.
    await store.lockCards(tx, req.user.id)
    const rows = await tx.userCard.findMany({ where: { user_id: req.user.id }, select: { content: true }, take: 500 })
    if (rows.filter((row) => !rules.isTombstone(row)).length >= rules.MAX_CARDS) {
      throw store.refuse(400, `An account can keep ${rules.MAX_CARDS} cards. Delete one to add another`, 'CARD_LIMIT')
    }
    const username = await store.claimAddress(tx, req.body.username, req.user.id)
    return tx.userCard.create({
      data: {
        user_id: req.user.id,
        theme: 'graphite',
        ...columns(req.body),
        username,
        content,
        is_primary: false,
        // Off until the owner switches it on: a new address shows nothing by surprise.
        is_active: false,
      },
    })
  })
  const totals = { scans: 0, contacts: 0 }
  res.status(201).json({ success: true, data: present(created, { ...loaded, totals }) })
}))

// The editor's live preview: the page as it would be with these (unsaved) values. Nothing is stored.
router.post('/preview', previewLimiter, validate(rules.previewSchema), handle(async (req, res) => {
  const draft = {
    is_primary: false,
    username: typeof req.body.username === 'string' && req.body.username.trim() ? req.body.username.trim().toLowerCase().slice(0, 20) : 'preview',
    name: req.body.name || '',
    title: req.body.title || null,
    company: req.body.company || null,
    theme: req.body.theme || 'graphite',
    accent: req.body.accent || null,
    content: await ownContent(req.user.id, req.body.content),
  }
  res.set('Cache-Control', 'no-store')
  res.json({ success: true, data: { ...(await publicView(req.user.id, draft)), preview: true } })
}))

router.patch('/:id', writeLimiter, validate(rules.updateSchema), handle(async (req, res) => {
  const existing = await ownCard(req)
  const data = existing.is_primary
    // The primary card is the profile itself: only its label is the card's own.
    ? (req.body.label !== undefined ? { label: req.body.label } : {})
    : columns(req.body)
  if (existing.is_primary && Object.keys(req.body).some((key) => key !== 'label')) {
    throw store.refuse(400, 'The primary card shows your profile. Edit it on the Digital Profile page; here only its label can change', 'PRIMARY_CARD')
  }
  if (!existing.is_primary && req.body.content !== undefined) data.content = await ownContent(req.user.id, req.body.content)

  const renamed = !existing.is_primary && req.body.username !== undefined && !sameName(req.body.username.trim(), existing.username)
  const updated = await prisma.$transaction(async (tx) => {
    // The address it leaves is free at once: only a DELETED card's address is held.
    if (renamed) data.username = await store.claimAddress(tx, req.body.username, req.user.id)
    // Scoped to the caller again in the write itself.
    if (Object.keys(data).length) {
      const changed = await tx.userCard.updateMany({ where: { id: existing.id, user_id: req.user.id }, data })
      if (!changed.count) throw store.refuse(404, 'Card not found')
    }
    return tx.userCard.findUnique({ where: { id: existing.id } })
  })
  const all = await presentAll(req.user.id)
  res.json({ success: true, data: all.find((card) => card.id === updated.id) })
}))

// Switches a card's own page on or off ({ active: false } switches it off). Off means its
// address answers 404, exactly like a name nobody has.
router.post('/:id/activate', writeLimiter, validate(rules.activateSchema), handle(async (req, res) => {
  const existing = await ownCard(req)
  const active = req.body.active !== false
  if (existing.is_primary) {
    if (!active) throw store.refuse(400, 'The primary card is your profile. Make the profile private in Settings to hide it', 'PRIMARY_CARD')
  } else {
    if (active && !rules.isLiveCard({ ...existing, is_active: true })) {
      throw store.refuse(400, 'This card\'s address no longer follows the username rules. Give it a new address first', 'USERNAME_INVALID')
    }
    await prisma.userCard.updateMany({ where: { id: existing.id, user_id: req.user.id }, data: { is_active: active } })
  }
  res.json({ success: true, data: await presentAll(req.user.id) })
}))

/*
 * A card's two codes, made when asked for (nothing is stored): the online code holds the
 * card's scan address on the site, the offline code holds a vCard of exactly what the card's
 * public page shows (never a detail the page keeps back).
 */
router.get('/:id/qr', previewLimiter, handle(async (req, res) => {
  const card = await ownCard(req)
  const { user } = await loadCards(req.user.id)
  const address = card.is_primary ? user.username : card.username
  const view = await publicView(req.user.id, card)
  const vcard = buildVCard(rules.vcardSource(view), address)
  const [online, offline] = await Promise.all([qrDataUrl(urlFor('site', `/s/${address}`)), qrDataUrl(vcard)])
  res.set('Cache-Control', 'no-store')
  res.json({
    success: true,
    data: {
      username: address,
      url: urlFor('site', `/u/${address}`),
      nfc_url: urlFor('site', `/n/${address}`),
      online: { qr_data_url: online, url: urlFor('site', `/s/${address}`) },
      offline: { qr_data_url: offline, vcard_content: vcard },
    },
  })
}))

/*
 * Deleting a card. Its page is gone at once (404) and nothing of its content is kept, but its
 * address is not given to anyone else for the same 90 days a changed username is held
 * (utils/identityStore.js CARD_HOLD_DAYS): the emptied row stays as the holder. The owner
 * may make a new card at that address at any time.
 */
router.delete('/:id', handle(async (req, res) => {
  const existing = await ownCard(req)
  if (existing.is_primary) {
    throw store.refuse(400, 'The primary card is your profile and cannot be deleted', 'PRIMARY_CARD')
  }
  // A name that could not be taken today is not worth holding: that row is simply removed.
  if (require('../../utils/identity').usernameProblem(String(existing.username || '')) !== null) {
    await prisma.userCard.deleteMany({ where: { id: existing.id, user_id: req.user.id } })
  } else {
    await prisma.userCard.updateMany({ where: { id: existing.id, user_id: req.user.id }, data: rules.tombstone() })
    // Housekeeping: this account's own holds that have run out.
    const cutoff = new Date(Date.now() - require('../../utils/identityStore').CARD_HOLD_DAYS * 86400000).toISOString()
    const old = (await prisma.userCard.findMany({ where: { user_id: req.user.id, is_primary: false }, select: { id: true, content: true }, take: 500 }))
      .filter((row) => rules.isTombstone(row) && row.content.deleted_at < cutoff).map((row) => row.id)
    if (old.length) await prisma.userCard.deleteMany({ where: { id: { in: old }, user_id: req.user.id } })
  }
  res.json({ success: true, message: 'Card deleted', held_days: require('../../utils/identityStore').CARD_HOLD_DAYS })
}))

module.exports = router
