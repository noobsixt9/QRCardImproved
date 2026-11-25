/*
 * Teams: a company owner's workspace, its members and their invitations.
 *
 * Nobody is put under a team without agreeing: adding a member always creates an
 * invitation, and the invited person's account joins only when they accept it.
 * What a membership does to a public card is in team.public.js.
 */
const express = require('express')
const rateLimit = require('express-rate-limit')
const { z } = require('zod')
const prisma = require('../../config/db')
const auth = require('../../middleware/auth')
const requireRole = require('../../middleware/requireRole')
const validate = require('../../middleware/validate')
const upload = require('../../middleware/upload')
const { singleFile, sniffType, IMAGE_TYPES } = require('../../middleware/upload')
const { publicLimiter } = require('../../middleware/rateLimiter')
// Invitation links open /team-invite/:token, a public page: the site address.
const { clientBaseUrl } = require('../../config/origins')
const { optionalUserId } = require('../../utils/session')
const { sendEmail } = require('../../utils/mailService')
const { teamInviteEmail } = require('../../utils/emailTemplates')
const { languageOf, currentRequestLanguage } = require('../../utils/language')
const { uploadFile, deleteFile } = require('../../utils/storageService')
const { notify } = require('../notifications/notification.service')
const content = require('../notifications/notification.content')
const teamCards = require('./team.public')
// The public ID check (Verified Staff / student ID): its own files, mounted below.
const teamVerify = require('./team.verify.service')
const teamVerifyRules = require('./team.verify.rules')
const teamVerifyRoutes = require('./team.verify.routes')
// The team's plan and its seats (plans/plan.team.service.js): the seat check before a person is added.
const teamPlans = require('../plans/plan.team.service')
const identityStore = require('../../utils/identityStore')
const { sameMailbox } = require('../../utils/identity')
const { emailField } = require('../../utils/identityFields')
const { TIMEZONE, readRange, groupCounts } = require('../analytics/analytics.queries')

const router = express.Router()
const signedIn = [auth, requireRole('USER', 'ADMIN')]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BULK_LIMIT = 100
// Invitations one team may send in a day. A full bulk import fits twice.
const DAILY_INVITE_CAP = 200
// How soon the same person can be sent their invitation again.
const RESEND_COOLDOWN_MS = 60 * 1000

function httpError(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

// Errors made here carry a short `code` the site can show its own wording for.
function fail(res, next, err) {
  if (err?.status && err.status < 500) {
    // `details` are plain figures the site can put into its own wording (a seat limit: used, limit, source).
    return res.status(err.status).json({ success: false, message: err.message, ...(err.code ? { code: err.code } : {}), ...(err.details || {}) })
  }
  return next(err)
}

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    fail(res, next, err)
  }
}

// Adding, importing and re-sending invitations: counted per signed-in owner.
const inviteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { success: false, message: 'Too many invitations sent. Please try again in a few minutes' },
})

// Answering an invitation: a person does it once.
const answerLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts, please try again in a few minutes' },
})

/* ── Schemas ─────────────────────────────────────────────────────────────── */

const hexColour = z.string().regex(/^#[0-9A-Fa-f]{6}$/)

const createTeamSchema = z.object({
  name: z.string().trim().min(2).max(80),
  plan: z.enum(['STARTER', 'GROWTH', 'ENTERPRISE']).optional().default('STARTER'),
  brand_color: hexColour.optional().default('#2e8b65'),
  // A company with staff, or a school with students (team.verify.rules.js). Changed later on the ID check tab.
  kind: z.enum(teamVerifyRules.KINDS).optional().default('BUSINESS'),
})

const updateTeamSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  plan: z.enum(['STARTER', 'GROWTH', 'ENTERPRISE']).optional(),
  brand_color: hexColour.optional(),
  // The logo is set by uploading it (POST /:id/logo); here it can only be removed.
  logo_url: z.null().optional(),
  locked_fields: z.object(Object.fromEntries(teamCards.LOCK_KEYS.map((key) => [key, z.boolean().optional()]))).optional(),
  template_config: z
    .object({
      themeId: z.string().trim().regex(/^[a-z0-9-]{1,40}$/).optional(),
      disclaimer: z.string().trim().max(300).optional(),
      showInviteeEmail: z.boolean().optional(),
    })
    .optional(),
})

const addMemberSchema = z.object({
  name: z.string().trim().min(1).max(100),
  // Stored and matched in its canonical form: an invitation to A@x.com is one to a@x.com.
  email: emailField.refine((value) => value.length <= 120, 'This email address is too long'),
  job_title: z.string().trim().max(100).optional().default(''),
  role: z.enum(['ADMIN', 'MEMBER']).optional().default('MEMBER'),
  // Optional staff or student number and last valid day, for the ID check (team.verify.routes.js).
  ...teamVerifyRoutes.memberSchema.shape,
})

const bulkMembersSchema = z.object({
  members: z.array(addMemberSchema).min(1).max(BULK_LIMIT),
})

const updateMemberSchema = z.object({
  role: z.enum(['ADMIN', 'MEMBER']).optional(),
  status: z.enum(['ACTIVE', 'DEACTIVATED']).optional(),
  job_title: z.string().trim().max(100).optional(),
  name: z.string().trim().min(1).max(100).optional(),
})

const acceptSchema = z.object({
  // Needed when the signed-in account's email is not the address that was invited.
  confirm_different_email: z.boolean().optional(),
})

/* ── What the owner sees ─────────────────────────────────────────────────── */

const MEMBER_INCLUDE = { user: { select: { username: true } } }

function presentMember(member, now = new Date()) {
  const invited = member.status === 'INVITED'
  return {
    id: member.id,
    name: member.name,
    email: member.email,
    job_title: member.job_title || '',
    role: member.role,
    status: member.status,
    has_account: Boolean(member.user_id),
    // The address that works today: their own username once joined, the company card before that.
    card_username: member.user?.username || (invited ? member.card_slug || null : null),
    invited_at: member.invited_at,
    invite_expires: invited ? member.invite_expires : null,
    invite_expired: invited && teamCards.inviteState(member, now) !== 'pending',
    joined_at: member.joined_at,
    created_at: member.created_at,
    member_no: member.member_no || '',
    valid_until: teamVerifyRules.dayOf(member.valid_until),
  }
}

function presentTeam(team) {
  const config = teamCards.readTeamConfig(team)
  const now = new Date()
  const members = [...(team.members || [])].sort((a, b) =>
    (a.role === 'OWNER' ? 0 : 1) - (b.role === 'OWNER' ? 0 : 1) || new Date(a.created_at) - new Date(b.created_at))
  return {
    id: team.id,
    name: team.name,
    plan: team.plan,
    brand_color: team.brand_color,
    logo_url: team.logo_url || null,
    locked_fields: config.locked,
    template_config: { themeId: config.themeId, disclaimer: config.disclaimer, showInviteeEmail: config.showInviteeEmail },
    members: members.map((member) => presentMember(member, now)),
    created_at: team.created_at,
    ...teamVerify.presentSettings(team),
  }
}

const loadTeam = (id) => prisma.team.findUnique({ where: { id }, include: { members: { include: MEMBER_INCLUDE } } })

/** The team in the address, only when the signed-in user owns it. */
async function ownedTeam(req) {
  const team = UUID.test(req.params.id)
    ? await prisma.team.findFirst({ where: { id: req.params.id, owner_id: req.user.id } })
    : null
  if (!team) throw httpError(404, 'Team workspace not found')
  return team
}

async function ownedMember(req, team) {
  const member = UUID.test(req.params.memberId)
    ? await prisma.teamMember.findFirst({ where: { id: req.params.memberId, team_id: team.id }, include: MEMBER_INCLUDE })
    : null
  if (!member) throw httpError(404, 'Member not found')
  return member
}

function makeTeamSlug(name) {
  const base = String(name || 'team')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28) || 'team'
  return `${base}-${Math.random().toString(36).slice(2, 6)}`
}

/* ── Invitations ─────────────────────────────────────────────────────────── */

/** A card address that is no account's username, no pending sign-up's, and no other member's. */
function freeCardSlug(name, exceptMemberId = null) {
  return teamCards.pickCardSlug(name, async (slug) => {
    // Compared in lower case throughout: a card address is a username in all but its holder.
    const [user, pending, member] = await Promise.all([
      // An account's username, or the address of someone's additional card (modules/cards).
      (async () => (await identityStore.usernameExists(slug)) || identityStore.isCardUsernameHeld(slug))(),
      prisma.signupVerification.findFirst({ where: { username: { in: [slug, slug.toLowerCase()] } }, select: { id: true } }),
      prisma.$queryRaw`SELECT id FROM "TeamMember" WHERE lower(card_slug) = ${slug.toLowerCase()}`,
    ])
    return Boolean(user || pending || member.some((row) => row.id !== exceptMemberId))
  })
}

async function inviterName(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { username: true, profile: { select: { full_name: true } } },
  })
  return String(user?.profile?.full_name || '').trim() || user?.username || 'The team owner'
}

const inviteEmailConfigured = (req) => require('../../config/mailer').isEmailConfigured() && Boolean(clientBaseUrl(req))

/**
 * Emails one invitation. Never throws. Without a mail service the link is written to the
 * log outside production, as sign-up codes are, so invitations can be tried locally.
 */
async function sendInviteEmail({ siteUrl, team, inviter, member, token }) {
  try {
    if (!siteUrl) return { sent: false, reason: 'no_site_url' }
    const url = `${siteUrl}/team-invite/${token}`
    const email = teamInviteEmail({
      teamName: team.name,
      inviterName: inviter,
      inviteeName: member.name,
      url,
      expiresDays: teamCards.INVITE_TTL_DAYS,
      // The invited person's own language when the address already has an account; otherwise
      // the language the inviter is using the app in (utils/language.js); English when neither is known.
      lang: languageOf(await identityStore.findUserByEmail(member.email).catch(() => null), currentRequestLanguage()),
    })
    const result = await sendEmail({ to: member.email, subject: email.subject, html: email.html })
    if (!result.sent && result.reason === 'not_configured' && process.env.NODE_ENV !== 'production') {
      console.warn(`Resend not configured — team invitation for ${member.email}: ${url}`)
    }
    return result
  } catch (err) {
    console.error('Team invitation email failed:', err.message)
    return { sent: false, reason: 'error' }
  }
}

/** Refuses when `adding` more invitations would pass the team's daily limit. */
async function assertInviteRoom(teamId, adding) {
  const since = new Date(Date.now() - 86400000)
  const sent = await prisma.teamMember.count({ where: { team_id: teamId, invited_at: { gte: since } } })
  if (sent + adding > DAILY_INVITE_CAP) {
    throw httpError(429, `A team can send ${DAILY_INVITE_CAP} invitations a day. Please send the rest tomorrow`, 'INVITE_LIMIT')
  }
}

/**
 * Creates the invitation for one person, or renews it when they were invited before.
 * Resolves { member, token }, or { skipped: reason } when they have already joined or
 * (unless `renew`) already hold an invitation that still works.
 *
 * Someone who does not hold a seat yet (new, or declined or left before) needs a free one:
 * the check and the write share a transaction under the team's lock, so several invitations
 * sent at once cannot all take the last seat. Throws 409 SEAT_LIMIT when the team is full.
 */
async function inviteOne(team, input, { renew = false } = {}) {
  const where = { team_id_email: { team_id: team.id, email: input.email } }
  const skipReason = (row) => {
    if (row && teamCards.JOINED_STATUSES.includes(row.status)) return 'ALREADY_MEMBER'
    // Adding someone again must not quietly replace a link they may be about to use: that is "Resend Invite".
    if (row && !renew && teamCards.inviteState(row) === 'pending') return 'ALREADY_INVITED'
    return null
  }
  const seen = await prisma.teamMember.findUnique({ where })
  if (skipReason(seen)) return { skipped: skipReason(seen) }

  const invite = teamCards.newInvite()
  const { token, ...stored } = invite
  const details = { name: input.name, job_title: input.job_title || null, role: input.role || 'MEMBER', ...teamVerify.memberData(input) }
  // Found before the transaction, so no connection is held while other tables are searched.
  // A declined or departed member's old address may have been taken since.
  const keepsSlug = seen && seen.status === 'INVITED' && seen.card_slug
  const cardSlug = keepsSlug ? seen.card_slug : await freeCardSlug(input.name, seen?.id || null)

  return prisma.$transaction(async (tx) => {
    await teamPlans.lockTeam(tx, team.id)
    const existing = await tx.teamMember.findUnique({ where })
    if (skipReason(existing)) return { skipped: skipReason(existing) }
    // A person whose invitation is still open already holds their seat.
    if (!existing || existing.status !== 'INVITED') await teamPlans.assertSeatsFree(tx, team.id, 1)

    if (existing) {
      const member = await tx.teamMember.update({
        where: { id: existing.id },
        data: {
          ...details,
          ...stored,
          status: 'INVITED',
          user_id: null,
          joined_at: null,
          card_slug: existing.status === 'INVITED' && existing.card_slug ? existing.card_slug : cardSlug,
        },
        include: MEMBER_INCLUDE,
      })
      return { member, token }
    }

    const member = await tx.teamMember.create({
      data: {
        team_id: team.id,
        email: input.email,
        ...details,
        ...stored,
        // Always an invitation, even when an account with this email exists: joining is their choice.
        status: 'INVITED',
        card_slug: cardSlug,
      },
      include: MEMBER_INCLUDE,
    })
    return { member, token }
  }, { timeout: 15000, maxWait: 15000 })
}

async function findInvite(token) {
  if (!teamCards.isInviteToken(token)) return null
  return prisma.teamMember.findFirst({
    where: { invite_token_hash: teamCards.hashInviteToken(token) },
    include: { team: true },
  })
}

const INVITE_GONE = 'This invitation is no longer valid. It may have been accepted, declined or replaced by a newer one'

/** Why this account cannot join the member's team, or null when it can. */
async function joinBlock(userId, member) {
  const owned = await prisma.team.findFirst({ where: { owner_id: userId }, select: { id: true, name: true } })
  if (owned) {
    return { code: 'OWNS_TEAM', message: `This account owns the team ${owned.name}, so it cannot join another team` }
  }
  const current = await teamCards.loadMembership(userId)
  if (current && current.team_id === member.team_id) {
    return { code: 'ALREADY_MEMBER', message: 'This account is already a member of this team' }
  }
  if (current) {
    return {
      code: 'OTHER_TEAM',
      message: `This account is already in the team ${current.team.name}. An account can be in one team at a time: leave that team first`,
    }
  }
  return null
}

/* ── Invitation pages: no sign-in needed to read or decline ──────────────── */

router.get('/invites/:token', publicLimiter, handle(async (req, res) => {
  const member = await findInvite(req.params.token)
  const state = teamCards.inviteState(member)
  if (state === 'closed') throw httpError(404, INVITE_GONE, 'INVITE_GONE')

  const config = teamCards.readTeamConfig(member.team)
  const data = {
    state,
    team: { name: member.team.name, brand_color: config.brandColor, logo_url: config.logoUrl },
    inviter_name: await inviterName(member.team.owner_id),
    name: member.name,
    job_title: member.job_title || '',
    email_masked: teamCards.maskEmail(member.email),
    expires_at: member.invite_expires,
    locked: config.locked,
    viewer: null,
  }

  // Signed in: say now whether this account can accept, and whether it is the invited address.
  const viewerId = await optionalUserId(req)
  const viewer = viewerId ? await prisma.user.findUnique({ where: { id: viewerId }, select: { email: true, is_active: true } }) : null
  if (viewer?.is_active) {
    const block = await joinBlock(viewerId, member)
    data.viewer = {
      email_matches: sameMailbox(viewer.email, member.email),
      blocked: block ? block.code : null,
      blocked_message: block ? block.message : null,
    }
  }

  res.set('Cache-Control', 'no-store')
  res.json({ success: true, data })
}))

// Declining needs only the link: someone who does not want an account should not have to make one.
router.post('/invites/:token/decline', answerLimiter, handle(async (req, res) => {
  const member = await findInvite(req.params.token)
  if (teamCards.inviteState(member) === 'closed') throw httpError(404, INVITE_GONE, 'INVITE_GONE')

  // The row stays so the owner sees "Declined"; the link stops working and the company card is no longer shown.
  const changed = await prisma.teamMember.updateMany({
    where: { id: member.id, status: 'INVITED', invite_token_hash: member.invite_token_hash },
    data: { status: 'DECLINED', invite_token_hash: null, invite_expires: null },
  })
  if (!changed.count) throw httpError(404, INVITE_GONE, 'INVITE_GONE')

  notify(member.team.owner_id, content.teamInviteDeclined(member, member.team))
  res.json({ success: true, message: 'Invitation declined' })
}))

/* ── Everything below is for a signed-in user ────────────────────────────── */

// The public ID check: GET /verify/:code, rate limited, before the sign-in wall.
router.use(teamVerifyRoutes.publicRouter)

router.use(signedIn)
// The owner's ID check settings and the member's own ID (team.verify.routes.js).
router.use(teamVerifyRoutes.signedInRouter)

// The team's plan for its owner: GET /:id/plan, POST /:id/plan/quote, GET|POST /:id/plan/purchases.
router.use(require('../plans/plan.team.routes'))

router.post('/invites/:token/accept', answerLimiter, validate(acceptSchema), handle(async (req, res) => {
  const member = await findInvite(req.params.token)
  const state = teamCards.inviteState(member)
  if (state === 'closed') throw httpError(404, INVITE_GONE, 'INVITE_GONE')
  if (state === 'expired') {
    throw httpError(410, 'This invitation has expired. Ask the team owner to send a new one', 'INVITE_EXPIRED')
  }

  const block = await joinBlock(req.user.id, member)
  if (block) throw httpError(409, block.message, block.code)

  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true } })
  const sameEmail = sameMailbox(user?.email, member.email)
  if (!sameEmail && req.body.confirm_different_email !== true) {
    throw httpError(409, 'This invitation was sent to a different email address. Confirm that you want to join with this account', 'EMAIL_MISMATCH')
  }

  // Guarded by the token and status, so a link used twice at once joins only once.
  const joined_at = new Date()
  const changed = await prisma.teamMember.updateMany({
    where: { id: member.id, status: 'INVITED', invite_token_hash: member.invite_token_hash },
    data: { user_id: req.user.id, status: 'ACTIVE', joined_at, invite_token_hash: null, invite_expires: null },
  })
  if (!changed.count) throw httpError(404, INVITE_GONE, 'INVITE_GONE')

  notify(member.team.owner_id, content.teamInviteAccepted(member, member.team))
  // Their ID check code, when the team has the check on. Never fails the join.
  await teamVerify.ensureCodeForJoined(member.id)
  const joined = { ...member, user_id: req.user.id, status: 'ACTIVE', joined_at }
  res.json({ success: true, message: `You joined ${member.team.name}`, data: teamCards.membershipSummary(joined, member.team) })
}))

// The signed-in user's own membership, or null. Used by the editor to show what the team has locked.
router.get('/membership', handle(async (req, res) => {
  const member = await teamCards.loadMembership(req.user.id)
  res.set('Cache-Control', 'no-store')
  const data = member ? teamCards.membershipSummary(member, member.team) : null
  // The team's plan and seats, read-only: its name, its date and how many seats are in use. Nothing about money.
  if (data) data.team_plan = await teamPlans.memberSummary(member.team)
  res.json({ success: true, data })
}))

router.post('/leave', handle(async (req, res) => {
  const member = await teamCards.loadMembership(req.user.id)
  if (!member) throw httpError(404, 'You are not a member of a team')
  if (member.role === 'OWNER' || member.team.owner_id === req.user.id) {
    throw httpError(400, 'The owner cannot leave their own team', 'OWNER_CANNOT_LEAVE')
  }

  // The account is detached, so every team effect on its card stops. The row stays as "Left" for the owner.
  await prisma.teamMember.update({
    where: { id: member.id },
    data: { status: 'LEFT', user_id: null, invite_token_hash: null, invite_expires: null },
  })
  notify(member.team.owner_id, content.teamMemberLeft(member, member.team))
  res.json({ success: true, message: `You left ${member.team.name}` })
}))

/* ── The owner's workspace ───────────────────────────────────────────────── */

router.get('/', handle(async (req, res) => {
  const team = await prisma.team.findFirst({
    where: { owner_id: req.user.id },
    include: { members: { include: MEMBER_INCLUDE } },
    orderBy: { created_at: 'asc' },
  })
  res.json({ success: true, data: team ? presentTeam(team) : null })
}))

router.post('/', validate(createTeamSchema), handle(async (req, res) => {
  const [user, profile, owned, current] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.user.id }, select: { email: true, username: true } }),
    prisma.profile.findUnique({ where: { user_id: req.user.id } }),
    prisma.team.findFirst({ where: { owner_id: req.user.id }, select: { id: true } }),
    teamCards.loadMembership(req.user.id),
  ])
  if (owned) throw httpError(409, 'You already have a team workspace', 'OWNS_TEAM')
  if (current) {
    throw httpError(409, `You are a member of ${current.team.name}. Leave that team before creating your own`, 'OTHER_TEAM')
  }

  const team = await prisma.team.create({
    data: {
      name: req.body.name,
      slug: makeTeamSlug(req.body.name),
      owner_id: req.user.id,
      // The old label. A team's real plan is bought afterwards (plan_id, set when a team plan purchase is paid).
      plan: 'STARTER',
      kind: req.body.kind || 'BUSINESS',
      brand_color: req.body.brand_color || '#2e8b65',
      members: {
        create: {
          user_id: req.user.id,
          name: profile?.full_name || user?.username || 'Workspace Owner',
          // An owner whose account has no address (made with a mobile number) gets one that can
          // never receive mail: the column is required, and ".invalid" is reserved for exactly this.
          email: String(user?.email || `${user?.username || 'owner'}@no-email.invalid`).toLowerCase(),
          job_title: profile?.job_title || 'Owner',
          role: 'OWNER',
          status: 'ACTIVE',
          card_slug: user?.username || null,
          joined_at: new Date(),
        },
      },
    },
    include: { members: { include: MEMBER_INCLUDE } },
  })

  res.status(201).json({ success: true, data: presentTeam(team) })
}))

router.patch('/:id', validate(updateTeamSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)

  // The old label is not the owner's to set. A team plan is bought: POST /:id/plan/purchases.
  if (req.body.plan && req.body.plan !== team.plan) throw httpError(400, 'A team plan is bought from the Team Plan card, not set here.')

  const config = teamCards.readTeamConfig(team)
  const data = {}
  if (req.body.name !== undefined) data.name = req.body.name
  if (req.body.brand_color !== undefined) data.brand_color = req.body.brand_color
  if (req.body.locked_fields) data.locked_fields = { ...config.locked, ...req.body.locked_fields }
  if (req.body.template_config) {
    data.template_config = {
      themeId: config.themeId,
      disclaimer: config.disclaimer,
      showInviteeEmail: config.showInviteeEmail,
      // The ID check's two choices live in the same column and are kept as they are.
      ...teamVerifyRules.storedOptions(team),
      ...req.body.template_config,
    }
  }
  if (req.body.logo_url === null && team.logo_url) {
    await deleteFile(team.logo_url).catch(() => {})
    data.logo_url = null
  }

  await prisma.team.update({ where: { id: team.id }, data })
  res.json({ success: true, data: presentTeam(await loadTeam(team.id)) })
}))

// The team's logo: one image, shown on members' cards while the logo lock is on.
router.post('/:id/logo', singleFile(upload, 'file', 2), handle(async (req, res) => {
  const team = await ownedTeam(req)
  if (!req.file) throw httpError(400, 'No file uploaded')
  // Judged by the file's own bytes, not the type the browser claimed.
  const type = sniffType(req.file.buffer)
  if (!IMAGE_TYPES.includes(type)) throw httpError(400, 'That file is not a valid JPEG, PNG or WebP image')

  const { url } = await uploadFile('avatars', `team-${team.id}`, { buffer: req.file.buffer, mimetype: type })
  if (team.logo_url) await deleteFile(team.logo_url).catch(() => {})
  await prisma.team.update({ where: { id: team.id }, data: { logo_url: url } })
  res.json({ success: true, message: 'Logo uploaded', data: presentTeam(await loadTeam(team.id)) })
}))

/*
 * The owner's dashboard: how the team's cards are doing. For every member whose account has
 * joined, the same four counts their own Analytics page shows for the range (the queries are
 * shared: modules/analytics/analytics.queries.js), plus the team together and day by day.
 * Counts only: no contact a member received, and nothing about any visitor, is read here.
 * People who have not accepted yet are listed with where their invitation stands and no numbers.
 */
router.get('/:id/dashboard', handle(async (req, res) => {
  const team = await ownedTeam(req)
  const range = readRange(req.query.range)
  const now = new Date()
  const members = await prisma.teamMember.findMany({
    where: { team_id: team.id, status: { in: ['INVITED', ...teamCards.JOINED_STATUSES] } },
    include: MEMBER_INCLUDE,
    orderBy: { created_at: 'asc' },
  })
  const joined = members.filter((m) => m.user_id && teamCards.JOINED_STATUSES.includes(m.status))
  const { byUser, totals, series } = await groupCounts([...new Set(joined.map((m) => m.user_id))], range, now)

  const rows = members.map((member) => {
    const stats = joined.includes(member) ? byUser.get(member.user_id) : null
    return {
      id: member.id,
      name: member.name,
      job_title: member.job_title || '',
      role: member.role,
      status: member.status,
      joined: Boolean(stats),
      invite_expired: member.status === 'INVITED' && teamCards.inviteState(member, now) !== 'pending',
      card_username: member.user?.username || (member.status === 'INVITED' ? member.card_slug || null : null),
      visits: stats ? stats.scans : null,
      unique: stats ? stats.unique : null,
      contacts: stats ? stats.saves : null,
      clicks: stats ? stats.clicks : null,
      last_activity: stats ? stats.last_activity : null,
    }
  })

  res.set('Cache-Control', 'no-store')
  res.json({
    success: true,
    data: {
      range,
      timezone: TIMEZONE,
      joined_count: joined.length,
      totals: { visits: totals.scans, unique: totals.unique, contacts: totals.saves, clicks: totals.clicks },
      series: series.map((day) => ({ date: day.date, visits: day.scans, unique: day.unique, contacts: day.saves, clicks: day.clicks })),
      members: rows,
    },
  })
}))

router.post('/:id/members', inviteLimiter, validate(addMemberSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)
  await assertInviteRoom(team.id, 1)

  const result = await inviteOne(team, req.body)
  if (result.skipped === 'ALREADY_INVITED') {
    throw httpError(409, 'That person already has an invitation. Use Resend Invite to send a new link', 'ALREADY_INVITED')
  }
  if (result.skipped) throw httpError(409, 'That person is already a member of this team', 'ALREADY_MEMBER')

  const sent = await sendInviteEmail({
    siteUrl: clientBaseUrl(req),
    team,
    inviter: await inviterName(req.user.id),
    member: result.member,
    token: result.token,
  })
  // The token is returned this once, so the owner can pass the link on themselves.
  res.status(201).json({
    success: true,
    data: { member: presentMember(result.member), invite_token: result.token, email_sent: sent.sent === true },
  })
}))

router.post('/:id/members/bulk', inviteLimiter, validate(bulkMembersSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)

  // One invitation per address, whatever the list repeats.
  const unique = [...new Map(req.body.members.map((m) => [m.email, m])).values()]
  await assertInviteRoom(team.id, unique.length)

  const invites = []
  const skipped = []
  // Once the team is full, the rest of the list is left out and the answer says so.
  let full = null
  for (const input of unique) {
    try {
      const result = await inviteOne(team, input)
      if (result.skipped) skipped.push({ email: input.email, reason: result.skipped })
      else invites.push(result)
    } catch (err) {
      if (err?.code !== 'SEAT_LIMIT') throw err
      full = err
      skipped.push({ email: input.email, reason: 'SEAT_LIMIT' })
    }
  }
  // Nobody fitted: the same refusal a single invitation gets.
  if (full && invites.length === 0) throw full

  // Emails go out after the answer, one at a time, so a long list does not hold the request open.
  const siteUrl = clientBaseUrl(req)
  const inviter = await inviterName(req.user.id)
  setImmediate(async () => {
    for (const { member, token } of invites) await sendInviteEmail({ siteUrl, team, inviter, member, token })
  })

  res.status(201).json({
    success: true,
    data: {
      team: presentTeam(await loadTeam(team.id)),
      invited: invites.map(({ member, token }) => ({ member_id: member.id, name: member.name, email: member.email, invite_token: token })),
      skipped,
      seat_limit: full ? full.details : null,
      email_configured: inviteEmailConfigured(req),
    },
  })
}))

// "Resend Invite": a new link replaces the old one, which stops working.
router.post('/:id/members/:memberId/invite', inviteLimiter, handle(async (req, res) => {
  const team = await ownedTeam(req)
  const member = await ownedMember(req, team)
  if (teamCards.JOINED_STATUSES.includes(member.status)) {
    throw httpError(409, 'That person has already joined this team', 'ALREADY_MEMBER')
  }
  if (member.status === 'INVITED' && member.invited_at && Date.now() - new Date(member.invited_at).getTime() < RESEND_COOLDOWN_MS) {
    throw httpError(429, 'This invitation was sent a moment ago. Please wait a minute before sending it again', 'INVITE_COOLDOWN')
  }
  await assertInviteRoom(team.id, 1)

  const result = await inviteOne(team, { name: member.name, email: member.email, job_title: member.job_title, role: member.role }, { renew: true })
  const sent = await sendInviteEmail({
    siteUrl: clientBaseUrl(req),
    team,
    inviter: await inviterName(req.user.id),
    member: result.member,
    token: result.token,
  })
  res.json({
    success: true,
    data: { member: presentMember(result.member), invite_token: result.token, email_sent: sent.sent === true },
  })
}))

router.patch('/:id/members/:memberId', validate(updateMemberSchema), handle(async (req, res) => {
  const team = await ownedTeam(req)
  const member = await ownedMember(req, team)
  const { status, ...details } = req.body

  if (member.role === 'OWNER' && (status || details.role)) {
    throw httpError(400, 'The owner\'s own role and card cannot be changed here')
  }
  const statusChanges = status && status !== member.status
  // Only a card that someone has claimed can be switched off or on.
  if (statusChanges && (!member.user_id || !teamCards.JOINED_STATUSES.includes(member.status))) {
    throw httpError(400, 'Only a member who has joined can be switched off or on', 'NOT_JOINED')
  }

  // Switching a card back on takes a seat again: checked and written under the team's lock.
  const updated = await prisma.$transaction(async (tx) => {
    if (statusChanges && status === 'ACTIVE') {
      await teamPlans.assertSeatsFree(tx, team.id, 1)
      const still = await tx.teamMember.findFirst({ where: { id: member.id, team_id: team.id }, select: { status: true } })
      if (still?.status !== 'DEACTIVATED') throw httpError(409, 'This member changed just now. Refresh and check again', 'MEMBER_CHANGED')
    }
    return tx.teamMember.update({
      where: { id: member.id },
      data: { ...details, ...(statusChanges ? { status } : {}) },
      include: MEMBER_INCLUDE,
    })
  }, { timeout: 15000, maxWait: 15000 })
  if (statusChanges) {
    notify(member.user_id, status === 'DEACTIVATED' ? content.teamCardDeactivated(member, team) : content.teamCardReactivated(member, team))
  }
  res.json({ success: true, data: presentMember(updated) })
}))

router.delete('/:id/members/:memberId', handle(async (req, res) => {
  const team = await ownedTeam(req)
  const member = await ownedMember(req, team)
  if (member.role === 'OWNER') throw httpError(400, 'Workspace owner cannot be removed.')

  await prisma.teamMember.delete({ where: { id: member.id } })
  // Someone who had joined is told; their card is personal again from this moment.
  if (member.user_id) notify(member.user_id, content.teamMemberRemoved(member, team))
  res.json({ success: true, message: 'Member removed' })
}))

module.exports = router
