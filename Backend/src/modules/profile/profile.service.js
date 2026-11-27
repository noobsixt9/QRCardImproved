const crypto = require('crypto')
const { Prisma } = require('@prisma/client')
const prisma = require('../../config/db')
const cardStore = require('../cards/card.store')
const { applyCard } = require('../cards/card.rules')
const { calculateCompleteness } = require('../../utils/completeness')
const { uploadAvatar, uploadFile, deleteFile } = require('../../utils/storageService')
const { sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { readPrivacy } = require('./profile.privacy')
const { normalizeProfileInput, pruneDraft, mergeDraft, applyDraft } = require('./profile.draft')
const { publicBusiness } = require('./profile.bizinfo')
const { decideEvent, dedupeSince, DEFAULT_SOURCE } = require('../../utils/visitTracking')
const { notify } = require('../notifications/notification.service')
const { numberRequested, cvRequested } = require('../notifications/notification.content')
const { publicCareer, cvForViewer, takesCvRequests } = require('./profile.career')
const { publicBadges, matchDisplayed } = require('../verification/verification.rules')
const teamCards = require('../teams/team.public')
const { foreignMedia, cleanupMedia, isOwnUpload, isStoredUpload } = require('./profile.media')
const { dayKey, privateDetailsData } = require('./profile.private')

function httpError(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

// Item and gallery photos in `business` must be files this same account uploaded.
function assertOwnMedia(userId, business) {
  if (foreignMedia(userId, business).length) throw httpError(400, 'Item and gallery photos must be uploaded to your own profile')
}

/*
 * The profile photo's address is normally set by uploading (POST /api/profile/avatar). The
 * editor also sends the address back with every save, so a save may repeat what is stored,
 * clear it, or name a photo this same account uploaded. Anything else that points into this
 * server's own storage is refused: it would be someone else's file, which removing or
 * replacing the photo would then delete.
 */
function assertOwnAvatar(userId, existing, avatarUrl) {
  if (typeof avatarUrl !== 'string' || avatarUrl === '' || avatarUrl === existing?.avatar_url) return
  if (isOwnUpload(avatarUrl, 'avatars', userId)) return
  if (isStoredUpload(avatarUrl) || /\/(avatars|payment-qr|cv|print-files|payment-proofs|item-photos|gallery|brochure)\//.test(avatarUrl)) {
    throw httpError(400, 'Upload your photo with the photo button: a profile cannot use another account\'s file')
  }
  if (!/^https:\/\/[^\s"'<>]{1,490}$/.test(avatarUrl)) throw httpError(400, 'The photo address is not valid')
}

/**
 * Deletes one of this account's own stored files. A stored address that is not this account's
 * upload in that folder (a Google account picture, or a row written before addresses were
 * checked) is left alone: the profile simply stops pointing at it.
 */
async function deleteOwnFile(userId, folder, url) {
  if (isOwnUpload(url, folder, userId)) await deleteFile(url)
}

// The event object only while it is running, otherwise null.
function activeEvent(profile) {
  const e = profile?.event_mode
  if (!e || typeof e !== 'object' || !e.name || !e.ends_at) return null
  const ends = new Date(e.ends_at)
  if (Number.isNaN(ends.getTime()) || ends.getTime() <= Date.now()) return null
  return { name: e.name, label: e.label || '', url: e.url || '', ends_at: ends.toISOString() }
}

// Fields printed on a card. Kept on each order so a later change can be spotted.
const PRINTED_FIELDS = [
  ['full_name', 'Name'],
  ['job_title', 'Job Title'],
  ['company', 'Company'],
  ['phone', 'Phone'],
  ['public_email', 'Email'],
  ['website', 'Website'],
  ['full_name_ne', 'Name (Nepali)'],
  ['job_title_ne', 'Job Title (Nepali)'],
  ['company_ne', 'Company (Nepali)'],
]

function buildProfileSnapshot(profile) {
  const snapshot = {}
  for (const [field] of PRINTED_FIELDS) snapshot[field] = profile?.[field] ?? null
  return snapshot
}

const JSON_COLUMNS = ['privacy', 'business', 'student', 'event_mode', 'appearance', 'career']

// The owner's own view of the row: the draft is reduced to what still differs
// from live, and `has_draft` says whether anything is waiting to be published.
function withDraftInfo(profile) {
  if (!profile) return profile
  const draft = pruneDraft(profile, profile.draft)
  return {
    ...profile,
    // Private, for the owner only: a plain day ("1998-04-23"), never a moment in time.
    date_of_birth: dayKey(profile.date_of_birth),
    draft,
    draft_updated_at: draft ? profile.draft_updated_at || null : null,
    has_draft: Boolean(draft),
  }
}

async function findOwnProfile(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  if (!profile) throw httpError(404, 'Profile not found')
  return profile
}

async function getOwnProfile(userId) {
  return withDraftInfo(await findOwnProfile(userId))
}

// `clearDraft` empties the draft in the same write, so a publish is one step.
async function updateProfile(userId, data, { clearDraft = false } = {}) {
  const payload = normalizeProfileInput(data)

  const existing = await prisma.profile.findUnique({ where: { user_id: userId } })
  assertOwnMedia(userId, payload.business)
  assertOwnAvatar(userId, existing, payload.avatar_url)

  // Privacy is merged with what is stored, so sending one key never resets the others to public.
  if (payload.privacy && typeof payload.privacy === 'object') {
    payload.privacy = { ...readPrivacy(existing), ...payload.privacy }
  }

  const merged = { ...existing, ...payload }
  const { score } = calculateCompleteness(merged)

  // A JSON column is cleared with DbNull; Prisma rejects a plain null there.
  for (const key of JSON_COLUMNS) {
    if (payload[key] === null) payload[key] = Prisma.DbNull
  }

  if (clearDraft) {
    payload.draft = Prisma.DbNull
    payload.draft_updated_at = null
  }

  const profile = await prisma.profile.upsert({
    where: { user_id: userId },
    update: { ...payload, completeness_score: score },
    create: { user_id: userId, ...payload, completeness_score: score },
  })

  // Item and gallery photos this write stopped using are deleted from storage.
  await cleanupMedia(userId, existing, profile)

  return profile
}

// ── Private details ──────────────────────────────────────────────

// Date of birth and gender (profile.private.js). Saved at once and on their own: nothing
// public changes, so they are no part of the draft, the publish step or the completeness score.
async function savePrivateDetails(userId, body) {
  const profile = await findOwnProfile(userId)
  const saved = await prisma.profile.update({ where: { id: profile.id }, data: privateDetailsData(body) })
  return withDraftInfo(saved)
}

// ── First-run "Get started" guide ────────────────────────────────

// The only things kept server-side: whether the first-run tour has been seen or dismissed, and
// the one step that cannot be read from the profile, codes or contacts ("shared"). Everything
// else is derived in the dashboard. Unknown fields are ignored so a crafted body cannot write
// arbitrary JSON.
function normalizeOnboarding(existing, patch) {
  const prev = existing && typeof existing === 'object' ? existing : {}
  const prevSteps = prev.steps && typeof prev.steps === 'object' ? prev.steps : {}
  const body = patch && typeof patch === 'object' ? patch : {}
  const steps = { ...prevSteps }
  if (body.steps && typeof body.steps === 'object' && 'shared' in body.steps) {
    steps.shared = Boolean(body.steps.shared)
  }
  let dismissed_at = typeof prev.dismissed_at === 'string' ? prev.dismissed_at : null
  if ('dismissed' in body) dismissed_at = body.dismissed ? new Date().toISOString() : null
  // The welcome tour is shown once; this marks it finished or skipped so it never runs again.
  let tour_done = Boolean(prev.tour_done)
  if ('tour' in body) tour_done = Boolean(body.tour)
  // Legacy accounts see a "your online code was updated" notice once; this hides it for good.
  let qr_notice_dismissed = Boolean(prev.qr_notice_dismissed)
  if ('qr_notice_dismissed' in body) qr_notice_dismissed = Boolean(body.qr_notice_dismissed)
  return { dismissed_at, tour_done, steps, qr_notice_dismissed }
}

async function saveOnboarding(userId, patch) {
  const profile = await findOwnProfile(userId)
  const onboarding = normalizeOnboarding(profile.onboarding, patch)
  await prisma.profile.update({ where: { id: profile.id }, data: { onboarding } })
  return onboarding
}

// ── Draft and publish ────────────────────────────────────────────

async function writeDraft(profile, draft) {
  return prisma.profile.update({
    where: { id: profile.id },
    data: { draft: draft || Prisma.DbNull, draft_updated_at: draft ? new Date() : null },
  })
}

// Merges already-validated fields into the draft. Nothing here touches the live columns.
async function saveDraft(userId, data) {
  const profile = await findOwnProfile(userId)
  assertOwnMedia(userId, data.business)
  const draft = mergeDraft(profile, data)
  const saved = await writeDraft(profile, draft)
  await cleanupMedia(userId, profile, saved)
  return withDraftInfo(saved)
}

async function discardDraft(userId) {
  const profile = await findOwnProfile(userId)
  const saved = await writeDraft(profile, null)
  await cleanupMedia(userId, profile, saved)
  return withDraftInfo(saved)
}

// Applies the draft through the normal update path, so the same normalisation
// and completeness scoring run as for a direct save.
async function publishDraft(userId) {
  const profile = await findOwnProfile(userId)
  const draft = pruneDraft(profile, profile.draft)
  if (!draft) throw httpError(400, 'There are no unpublished changes to publish')

  const published = await updateProfile(userId, draft, { clearDraft: true })
  return { ...withDraftInfo(published), published_fields: Object.keys(draft) }
}

async function uploadUserAvatar(userId, file) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  const oldUrl = profile?.avatar_url

  const { url } = await uploadAvatar(userId, file)

  if (oldUrl) {
    await deleteOwnFile(userId, 'avatars', oldUrl)
  }

  const merged = { ...profile, avatar_url: url }
  const { score } = calculateCompleteness(merged)

  return prisma.profile.upsert({
    where: { user_id: userId },
    update: { avatar_url: url, completeness_score: score },
    create: { user_id: userId, avatar_url: url, completeness_score: score },
  })
}

async function deleteUserAvatar(userId) {
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })

  if (profile?.avatar_url) {
    await deleteOwnFile(userId, 'avatars', profile.avatar_url)
  }

  const merged = { ...profile, avatar_url: null }
  const { score } = calculateCompleteness(merged)

  return prisma.profile.upsert({
    where: { user_id: userId },
    update: { avatar_url: null, completeness_score: score },
    create: { user_id: userId, avatar_url: null, completeness_score: score },
  })
}

// Finds the owner of a public page, or throws the same 404 for every reason it is unavailable.
// The name is matched in any letter case (/u/Aarav, /u/AARAV and /u/aarav are one page), and a
// value that cannot be a username is a 404 without a query (utils/identityStore.js).
//
// The address may also be an additional card's (modules/cards/card.store.js: an account's
// username first, then a card's). The account is then the card's owner and `user.card` is the
// card, so every public route works at a card's address for that same account. A card that is
// switched off is a 404 like an unknown name: never the account's main profile in its place.
async function findPublicUser(username, include) {
  const { user, card } = await cardStore.resolvePublicAddress(username, { include: { profile: true, ...(include || {}) } })
  if (!user || !user.is_active || !user.profile || user.profile.is_public === false) {
    const err = httpError(404, 'Profile not found')
    // Told apart only by getPublicProfile, which then looks for a team's card at that address.
    err.noAccount = !user && !card
    throw err
  }
  user.card = card || null
  // A team can brand a member's card or switch it off (modules/teams/team.public.js). A card that
  // is switched off is refused here, so no public route reads it or records anything for it.
  user.membership = await teamCards.loadMembership(user.id)
  if (teamCards.membershipEffect(user.membership) === 'inactive') {
    const err = httpError(410, 'This card is no longer active')
    err.inactiveCard = teamCards.inactiveCardPayload(user.membership.team)
    throw err
  }
  return user
}

const TOKEN_PATTERN = /^[a-f0-9]{32,128}$/

async function findAccessRequestByToken(userId, token) {
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null
  // Scoped to the owner, so a token from one profile is worthless on another.
  return prisma.accessRequest.findFirst({ where: { token, user_id: userId } })
}

const PUBLIC_LINKS = {
  where: { active: true },
  orderBy: { position: 'asc' },
  select: { id: true, title: true, url: true, icon: true, position: true, active: true, clicks: true },
}

// A pure read: loading the page records nothing. A visit is recorded by recordView below,
// which the site calls once per page load.
async function getPublicProfile(username, accessToken) {
  let user
  try {
    user = await findPublicUser(username, { links: PUBLIC_LINKS })
  } catch (err) {
    // Switched off by the team: said plainly ({ inactive, team: { name } }), nothing about the person.
    if (err.inactiveCard) return err.inactiveCard
    if (!err.noAccount) throw err
    // No account has that name. It may be the card address a team gave an invited member:
    // their own page once they have joined, otherwise the reduced company card.
    const card = await teamCards.findCardBySlug(username)
    if (card?.user?.username) return getPublicProfile(card.user.username, accessToken)
    const companyCard = teamCards.unclaimedCardPayload(card, card?.team)
    if (companyCard) return companyCard
    throw err
  }

  // Live columns only: the draft is never read on this path.
  // An additional card shows the same profile with its own name, look and overrides
  // (modules/cards/card.rules.js), applied before the team's lock so the lock still wins.
  const data = applyCard(await buildPublicProfile(user, user.profile, user.links, accessToken), user.card)
  // A locked company changes what is shown, so the verifications are matched against it afterwards.
  const shown = matchDisplayed(teamCards.applyTeamBrand(data, user.membership?.team), user.profile)
  // "Verified Staff of …" with the public check's code, on the account's own card only and
  // only while the team has the check switched on (modules/teams/team.verify.rules.js).
  const staff = user.card ? null : require('../teams/team.verify.rules').staffLine(user.membership, user.membership?.team)
  return staff ? { ...shown, staff_check: staff } : shown
}

// The owner's page exactly as a visitor would get it, with the draft applied on
// top of live. Records no scan and bypasses nothing: privacy hides the same values.
async function getPreviewProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: true, links: PUBLIC_LINKS },
  })
  if (!user || !user.profile) throw httpError(404, 'Profile not found')

  const draft = pruneDraft(user.profile, user.profile.draft)
  // The team's locked branding shows here too. A card the team switched off still previews
  // for its owner, marked `card_inactive`, since visitors see none of it.
  const membership = await teamCards.loadMembership(user.id)
  const shown = applyDraft(user.profile, draft)
  const built = await buildPublicProfile(user, shown, user.links)
  const data = matchDisplayed(teamCards.applyTeamBrand(built, membership?.team), shown)
  if (teamCards.membershipEffect(membership) === 'inactive') data.card_inactive = true
  return { ...data, preview: true, has_draft: Boolean(draft) }
}

// The public response. `profile` is the row to show: the live one for visitors,
// or live with the draft applied for the owner's preview.
async function buildPublicProfile(user, profile, links, accessToken) {
  const privacy = readPrivacy(profile)

  // Phone: sent only when public, or on request with an approved token.
  let phone = null
  let phoneAccess = privacy.phone
  if (privacy.phone === 'public') {
    phone = profile.phone
  } else if (privacy.phone === 'request' && accessToken) {
    const request = await findAccessRequestByToken(user.id, accessToken)
    // A request for the CV never opens the number.
    if (request && request.status === 'APPROVED' && request.kind !== 'CV') {
      phone = profile.phone
      phoneAccess = 'granted'
    }
  }

  const isBusiness = profile.profile_type === 'BUSINESS'
  const isStudent = profile.profile_type === 'STUDENT'
  // The CV link is in this response only when it is public. A visitor whose request was
  // approved gets it from their own request's status (getAccessRequestStatus), not from here.
  const cv = cvForViewer(profile)

  return {
    username: user.username,
    full_name: profile.full_name,
    job_title: profile.job_title,
    company: profile.company,
    bio: profile.bio,
    phone,
    phone_access: phoneAccess,
    // Separate numbers the owner chose to add: the phone's privacy setting does not hide them.
    whatsapp: profile.whatsapp || null,
    viber: profile.viber || null,
    public_email: privacy.public_email === 'hidden' ? null : profile.public_email,
    website: privacy.website === 'hidden' ? null : profile.website,
    address: privacy.address === 'hidden' ? null : profile.address,
    avatar_url: profile.avatar_url,
    social_links: profile.social_links,
    appearance: profile.appearance || null,
    // The QR style, so the public page's own QR popup matches the owner's chosen look.
    qr_design: require('../qrcode/qr.design').normalizeDesign(profile.qr_design, user.id),
    lead_capture_enabled: profile.lead_capture_enabled !== false,
    links: links || [],
    full_name_ne: profile.full_name_ne || null,
    job_title_ne: profile.job_title_ne || null,
    company_ne: profile.company_ne || null,
    profile_type: profile.profile_type || 'PERSONAL',
    // Ended notices, notices not started yet and past closures are left out (Nepal time).
    business: isBusiness ? publicBusiness(profile.business) : null,
    // Feedback the customer allowed and the owner chose to show; null unless switched on (appointments/feedback.service.js).
    testimonials: isBusiness ? await require('../appointments/feedback.service').publicTestimonials(user.id, profile) : null,
    payment_qr_url: isBusiness ? profile.payment_qr_url || null : null,
    brochure_url: isBusiness ? profile.brochure_url || null : null,
    student: isStudent ? profile.student || null : null,
    cv_url: cv.cv_url,
    cv_access: cv.cv_access,
    // Open to Work: Personal and Student profiles only, and only while it is switched on.
    career: publicCareer(profile),
    event: activeEvent(profile),
    // Email verifications that still match the company or institution shown above: domain, date and that text.
    verification: publicBadges(profile),
  }
}

// ── Uploaded files: payment QR image and CV ───────────────────────

const PROFILE_FILES = {
  'payment-qr': { column: 'payment_qr_url', types: IMAGE_TYPES, wrongType: 'That file is not a valid JPEG, PNG or WebP image' },
  cv: { column: 'cv_url', types: ['application/pdf'], wrongType: 'That file is not a valid PDF' },
  brochure: { column: 'brochure_url', types: ['application/pdf'], wrongType: 'That file is not a valid PDF' },
}

async function setProfileFile(userId, kind, file) {
  const spec = PROFILE_FILES[kind]
  // The declared type was checked by multer; this checks what the bytes really are.
  const realType = sniffType(file.buffer)
  if (!realType || !spec.types.includes(realType)) throw httpError(400, spec.wrongType)

  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  const oldUrl = profile?.[spec.column]

  const { url } = await uploadFile(kind, userId, { buffer: file.buffer, mimetype: realType })
  if (oldUrl) await deleteOwnFile(userId, kind, oldUrl)

  return prisma.profile.upsert({
    where: { user_id: userId },
    update: { [spec.column]: url },
    create: { user_id: userId, [spec.column]: url },
  })
}

async function removeProfileFile(userId, kind) {
  const spec = PROFILE_FILES[kind]
  const profile = await prisma.profile.findUnique({ where: { user_id: userId } })
  if (profile?.[spec.column]) await deleteOwnFile(userId, kind, profile[spec.column])

  return prisma.profile.upsert({
    where: { user_id: userId },
    update: { [spec.column]: null },
    create: { user_id: userId, [spec.column]: null },
  })
}

// ── Access requests (phone number on request) ────────────────────

const MAX_PENDING_REQUESTS = 100

function serializeAccessRequest(r) {
  // The token stays with the visitor; the owner never needs it.
  return {
    id: r.id,
    name: r.name,
    contact: r.contact,
    message: r.message || '',
    status: r.status,
    kind: r.kind === 'CV' ? 'CV' : 'PHONE',
    created_at: r.created_at,
    decided_at: r.decided_at,
  }
}

async function createAccessRequest(username, data) {
  const user = await findPublicUser(username)
  const kind = data.kind === 'CV' ? 'CV' : 'PHONE'
  if (kind === 'CV' && !takesCvRequests(user.profile)) {
    throw httpError(400, 'This profile does not take CV requests')
  }
  if (kind === 'PHONE' && readPrivacy(user.profile).phone !== 'request') {
    throw httpError(400, 'This profile does not take phone number requests')
  }

  const pending = await prisma.accessRequest.count({ where: { user_id: user.id, status: 'PENDING' } })
  if (pending >= MAX_PENDING_REQUESTS) {
    throw httpError(429, 'This profile has too many open requests. Please try again later')
  }

  const token = crypto.randomBytes(24).toString('hex')
  const request = await prisma.accessRequest.create({
    data: {
      user_id: user.id,
      name: data.name,
      contact: data.contact,
      message: data.message || null,
      token,
      kind,
    },
  })
  // Tells the owner (bell, and email if they have it on). Never throws and is not waited for.
  notify(user.id, kind === 'CV' ? cvRequested(request) : numberRequested(request))
  return { token, status: 'PENDING', kind }
}

async function getAccessRequestStatus(username, token) {
  const user = await findPublicUser(username)
  const request = await findAccessRequestByToken(user.id, token)
  if (!request) throw httpError(404, 'Request not found')

  const result = { status: request.status, kind: request.kind === 'CV' ? 'CV' : 'PHONE' }
  if (result.kind === 'CV') {
    // The link goes to this token alone, and only while the owner still shares the CV.
    const { cv_url } = cvForViewer(user.profile, request)
    if (cv_url) result.cv_url = cv_url
    return result
  }
  // Approval only reveals the number while the owner still shares it on request (or publicly).
  if (request.status === 'APPROVED' && readPrivacy(user.profile).phone !== 'hidden') {
    result.phone = user.profile.phone || null
  }
  return result
}

async function listAccessRequests(userId) {
  const rows = await prisma.accessRequest.findMany({
    where: { user_id: userId },
    orderBy: { created_at: 'desc' },
    take: 500,
  })
  return rows.map(serializeAccessRequest)
}

async function decideAccessRequest(userId, id, status) {
  const existing = await prisma.accessRequest.findFirst({ where: { id, user_id: userId } })
  if (!existing) throw httpError(404, 'Request not found')

  const updated = await prisma.accessRequest.update({
    where: { id: existing.id },
    data: { status, decided_at: new Date() },
  })
  return serializeAccessRequest(updated)
}

async function deleteAccessRequest(userId, id) {
  const deleted = await prisma.accessRequest.deleteMany({ where: { id, user_id: userId } })
  if (!deleted.count) throw httpError(404, 'Request not found')
}

// ── Outdated printed card ────────────────────────────────────────

async function getPrintedCard(userId) {
  const [profile, order] = await Promise.all([
    prisma.profile.findUnique({ where: { user_id: userId } }),
    prisma.printingOrder.findFirst({
      where: {
        user_id: userId,
        status: { not: 'CANCELLED' },
        profile_snapshot: { not: Prisma.AnyNull },
      },
      orderBy: { created_at: 'desc' },
      select: { id: true, created_at: true, status: true, profile_snapshot: true },
    }),
  ])

  const snapshot = order?.profile_snapshot
  if (!order || !snapshot || typeof snapshot !== 'object') {
    return { has_order: false, order_id: null, ordered_at: null, status: null, outdated: false, changed: [] }
  }

  // null and "" both mean "nothing there"
  const clean = (v) => (v === null || v === undefined ? '' : String(v).trim())
  const changed = []
  for (const [field, label] of PRINTED_FIELDS) {
    const printed = clean(snapshot[field])
    const current = clean(profile?.[field])
    if (printed !== current) changed.push({ field, label, printed, current })
  }

  return {
    has_order: true,
    order_id: order.id,
    ordered_at: order.created_at,
    status: order.status,
    outdated: changed.length > 0,
    changed,
  }
}

// ── Visits and what visitors do (the Analytics numbers) ───────────
// The rules (who is ignored, what counts as a repeat) are in utils/visitTracking.js.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Writes one event row unless the rules say it should not count. `meta` comes from
 * extractRequestMeta. Resolves { counted, reason }.
 */
async function recordEvent(userId, eventType, meta, { linkId = null, isOwner = false } = {}) {
  const request = { method: meta.method, userAgent: meta.user_agent, isOwner, eventType }
  const early = decideEvent(request)
  if (!early.record) return { counted: false, reason: early.reason }

  return prisma.$transaction(async (tx) => {
    // The same visitor sending the same event twice at once waits here, so only one passes the check below.
    const lockKey = `${userId}:${meta.visitor_key}:${eventType}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`

    const since = dedupeSince(eventType)
    const last = since
      ? await tx.scanEvent.findFirst({
          where: {
            user_id: userId,
            visitor_key: meta.visitor_key,
            event_type: eventType,
            created_at: { gte: since },
            ...(eventType === 'LINK_CLICK' ? { link_id: linkId } : {}),
          },
          orderBy: { created_at: 'desc' },
          select: { created_at: true },
        })
      : null

    const verdict = decideEvent({ ...request, lastAt: last?.created_at || null })
    if (!verdict.record) return { counted: false, reason: verdict.reason }

    await tx.scanEvent.create({
      data: {
        user_id: userId,
        event_type: eventType,
        link_id: linkId,
        source: meta.source || DEFAULT_SOURCE,
        device: meta.device || 'Desktop',
        city: meta.city || null,
        visitor_key: meta.visitor_key,
        user_agent: meta.user_agent || null,
      },
    })

    // The printed code's own counter: only a scan of that code moves it. Written as SQL so
    // the row's updated_at stays put: that column is shown as when the code was last generated.
    if (eventType === 'SCAN' && meta.source === 'qr') {
      await tx.$executeRaw`
        UPDATE "QRCode" SET scan_count = scan_count + 1
        WHERE user_id = ${userId}::uuid AND type = 'ONLINE'::"QRType"`
    }
    if (eventType === 'LINK_CLICK' && linkId) {
      await tx.profileLink.updateMany({
        where: { id: linkId, user_id: userId },
        data: { clicks: { increment: 1 } },
      })
    }
    return { counted: true, reason: verdict.reason }
  })
}

// One visit to a public profile. `viewerId` is the signed-in user, when there is one.
async function recordView(username, meta = {}, viewerId = null) {
  const user = await findPublicUser(username)
  const result = await recordEvent(user.id, 'SCAN', meta, { isOwner: Boolean(viewerId) && viewerId === user.id })
  // The visit is the account's (Analytics has no per-card column); a card keeps its own count beside it.
  if (result.counted && user.card) await cardStore.bump(user.card.id, 'scans')
  return result
}

async function trackPublicEvent(username, { event_type, link_id }, meta = {}, viewerId = null) {
  const allowed = ['LINK_CLICK', 'CONTACT_SAVE']
  if (!allowed.includes(event_type)) throw httpError(400, 'Invalid event_type')

  const user = await findPublicUser(username)

  // A link id is only kept when it is one of this profile's links.
  let linkId = null
  if (event_type === 'LINK_CLICK' && typeof link_id === 'string' && UUID_PATTERN.test(link_id)) {
    const link = await prisma.profileLink.findFirst({ where: { id: link_id, user_id: user.id }, select: { id: true } })
    linkId = link?.id || null
  }

  const result = await recordEvent(user.id, event_type, meta, {
    linkId,
    isOwner: Boolean(viewerId) && viewerId === user.id,
  })
  return { tracked: result.counted, reason: result.reason }
}

module.exports = {
  getOwnProfile,
  updateProfile,
  withDraftInfo,
  savePrivateDetails,
  saveOnboarding,
  saveDraft,
  discardDraft,
  publishDraft,
  getPreviewProfile,
  buildPublicProfile,
  uploadUserAvatar,
  deleteUserAvatar,
  getPublicProfile,
  recordView,
  recordEvent,
  trackPublicEvent,
  setProfileFile,
  removeProfileFile,
  createAccessRequest,
  getAccessRequestStatus,
  listAccessRequests,
  decideAccessRequest,
  deleteAccessRequest,
  getPrintedCard,
  buildProfileSnapshot,
  readPrivacy,
  activeEvent,
}
