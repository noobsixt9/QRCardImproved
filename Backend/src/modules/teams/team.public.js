/*
 * What a team does to a member's public card.
 *
 * The functions in the first half are pure (no database, no clock unless passed in) and are
 * covered by team.public.test.js. The loaders at the bottom are the only part that reads the
 * database; it is required lazily so the pure half and its tests never open a connection.
 *
 * Member statuses:
 *   INVITED      added by the owner, has not accepted. No account is linked. /u/<card_slug>
 *                shows a reduced company card.
 *   ACTIVE       accepted (or the owner's own row). The team's locked branding is applied.
 *   DEACTIVATED  switched off by the owner. The public card says "no longer active".
 *   DECLINED     the person said no. Nothing is shown anywhere.
 *   LEFT         the person left. Their account is detached and their card is personal again.
 */
const crypto = require('crypto')
const identity = require('../../utils/identity')
const identityStore = require('../../utils/identityStore')

const INVITE_TTL_DAYS = 14
const INVITE_TOKEN_PATTERN = /^[a-f0-9]{64}$/
const LOCK_KEYS = ['company', 'theme', 'logo', 'disclaimer']
const DEFAULT_THEME_ID = 'graphite'
const HEX_COLOUR = /^#[0-9a-f]{6}$/i
// Statuses in which an account is under a team: it counts as "in a team" for the one-team rule.
const JOINED_STATUSES = ['ACTIVE', 'DEACTIVATED']
// Statuses whose card address must stay theirs: nobody else may register it as a username.
const { SLUG_HOLDING_STATUSES } = identityStore

const text = (value) => (typeof value === 'string' ? value.trim() : '')
const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/* ── Invitation tokens ───────────────────────────────────────────────────── */

/** Only this hash of an invitation token is ever stored. */
function hashInviteToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex')
}

/** A fresh invitation: the token goes to the invited person, the rest is stored. */
function newInvite(now = new Date()) {
  const token = crypto.randomBytes(32).toString('hex')
  return {
    token,
    invite_token_hash: hashInviteToken(token),
    invite_expires: new Date(now.getTime() + INVITE_TTL_DAYS * 86400000),
    invited_at: now,
  }
}

const isInviteToken = (token) => typeof token === 'string' && INVITE_TOKEN_PATTERN.test(token)

/**
 * Where an invitation stands: 'pending' (can be accepted), 'expired', or 'closed' (already
 * accepted, declined, withdrawn, or never an invitation).
 */
function inviteState(member, now = new Date()) {
  if (!member || member.status !== 'INVITED' || !member.invite_token_hash) return 'closed'
  const expires = member.invite_expires ? new Date(member.invite_expires).getTime() : NaN
  if (Number.isNaN(expires) || expires <= now.getTime()) return 'expired'
  return 'pending'
}

/** "s•••@company.com": enough for the invited person to recognise their address, no more. */
function maskEmail(email) {
  const value = text(email)
  const at = value.lastIndexOf('@')
  if (at < 1) return ''
  return `${value[0]}•••${value.slice(at)}`
}

/* ── Card addresses for invited members ──────────────────────────────────── */

/**
 * A name as a card address. A card address is a username in everything but who holds it, so
 * it follows the rules of a new username (utils/identity.js): a name that would be a reserved
 * word or digits only ("Admin", "Support Team", "2024") gets the plain address "card".
 */
function slugBase(name) {
  const base = identity.usernameBase(name, 16)
  const slug = base.length >= 3 ? base : `${base ? `${base}_` : ''}card`
  return identity.usernameProblem(slug) ? 'card' : slug
}

/**
 * The first free address for `name`: the plain one, then numbered, then with random letters.
 * `isTaken(slug)` answers (or resolves) whether an address is already a username or another
 * member's card address.
 */
async function pickCardSlug(name, isTaken, random = () => crypto.randomBytes(3).toString('hex')) {
  const base = slugBase(name)
  const candidates = [base, ...[2, 3, 4, 5].map((n) => `${base}_${n}`)]
  const usable = (candidate) => !identity.usernameProblem(candidate)
  for (const candidate of candidates) {
    if (usable(candidate) && !(await isTaken(candidate))) return candidate
  }
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = `${base.slice(0, 13).replace(/_+$/, '')}_${random()}`
    if (usable(candidate) && !(await isTaken(candidate))) return candidate
  }
  throw new Error('Could not find a free card address')
}

/* ── Brand lock ──────────────────────────────────────────────────────────── */

/** The team's settings with every key present and nothing but known values. */
function readTeamConfig(team) {
  const locks = plainObject(team?.locked_fields)
  const template = plainObject(team?.template_config)
  return {
    locked: Object.fromEntries(LOCK_KEYS.map((key) => [key, locks[key] === true])),
    themeId: text(template.themeId) || DEFAULT_THEME_ID,
    disclaimer: text(template.disclaimer),
    showInviteeEmail: template.showInviteeEmail === true,
    brandColor: HEX_COLOUR.test(text(team?.brand_color)) ? text(team.brand_color) : null,
    logoUrl: text(team?.logo_url) || null,
  }
}

/** The team as the public page may show it: its name, and the logo and small print only while locked on. */
function publicTeam(team) {
  const config = readTeamConfig(team)
  const out = { name: text(team?.name) }
  if (config.locked.logo && config.logoUrl) out.logo_url = config.logoUrl
  if (config.locked.disclaimer && config.disclaimer) out.disclaimer = config.disclaimer
  return out
}

/** The appearance a theme lock forces: the team's theme and colour, keeping only the member's show/hide choices. */
function lockedAppearance(appearance, config) {
  const own = plainObject(appearance)
  const out = { themeId: config.themeId, accent: config.brandColor, button: null }
  if (typeof own.showAvatar === 'boolean') out.showAvatar = own.showAvatar
  if (typeof own.showBio === 'boolean') out.showBio = own.showBio
  return out
}

/**
 * A public profile payload with the team's locked branding applied. `payload` is what
 * buildPublicProfile returned; it is not changed. Without a team the payload comes back as it is.
 */
function applyTeamBrand(payload, team) {
  if (!payload || !team) return payload
  const config = readTeamConfig(team)
  const out = { ...payload, team: publicTeam(team) }
  if (config.locked.company) {
    out.company = out.team.name
    // The member's own Nepali company text would name a different company beside it.
    out.company_ne = null
  }
  if (config.locked.theme) out.appearance = lockedAppearance(payload.appearance, config)
  return out
}

/**
 * What a membership does to the account's public card:
 *   'brand'     the team's locked branding is applied
 *   'inactive'  the card is switched off
 *   'none'      nothing (no team, or not joined)
 */
function membershipEffect(member) {
  if (!member || !member.user_id) return 'none'
  if (member.status === 'ACTIVE') return 'brand'
  if (member.status === 'DEACTIVATED') return 'inactive'
  return 'none'
}

/** All a visitor learns about a switched-off card: that it is off, and whose it was. Nothing about the person. */
function inactiveCardPayload(team) {
  return { inactive: true, team: { name: text(team?.name) } }
}

/**
 * The reduced company card for someone who was invited but has not accepted: only what the
 * company itself entered. Their email is included only when the owner switched that on,
 * because the person has not agreed to anything yet. Null when there is nothing to show.
 */
function unclaimedCardPayload(member, team) {
  if (!member || !team || member.status !== 'INVITED' || member.user_id || !text(member.card_slug)) return null
  const config = readTeamConfig(team)
  return {
    unclaimed: true,
    username: text(member.card_slug),
    full_name: text(member.name),
    job_title: text(member.job_title) || null,
    company: text(team.name),
    public_email: config.showInviteeEmail ? text(member.email) || null : null,
    // Always the team's look: there is no personal one to fall back on.
    appearance: lockedAppearance(null, config),
    team: publicTeam(team),
  }
}

/** The signed-in member's own view of their membership (GET /api/teams/membership). */
function membershipSummary(member, team) {
  if (!member || !team) return null
  const config = readTeamConfig(team)
  return {
    member_id: member.id,
    role: member.role,
    status: member.status,
    is_owner: member.role === 'OWNER' || team.owner_id === member.user_id,
    joined_at: member.joined_at || null,
    locked: config.locked,
    team: {
      id: team.id,
      name: text(team.name),
      brand_color: config.brandColor,
      logo_url: config.logoUrl,
      theme_id: config.themeId,
      disclaimer: config.disclaimer,
    },
  }
}

/* ── Database lookups ────────────────────────────────────────────────────── */

const db = () => require('../../config/db')

/** The team an account is under (joined, or switched off), with the team row. Null when there is none. */
async function loadMembership(userId) {
  if (!userId) return null
  return db().teamMember.findFirst({
    where: { user_id: userId, status: { in: JOINED_STATUSES } },
    include: { team: true },
    orderBy: { created_at: 'asc' },
  })
}

/** The member a card address belongs to, when it is not an account's username. */
async function findCardBySlug(slug) {
  // Compared in lower case, like a username: /u/Sita_Rai and /u/sita_rai are one card.
  // A value that cannot be a username cannot be a card address: no query is made for it.
  const name = identity.normalizeUsername(text(slug))
  const ids = name.ok ? await identityStore.cardSlugHolderIds(name.username) : []
  if (!ids.length) return null
  return db().teamMember.findFirst({
    where: { id: { in: ids } },
    include: { team: true, user: { select: { username: true } } },
    // A joined member before a pending one, should two rows ever hold the same address.
    orderBy: [{ joined_at: { sort: 'asc', nulls: 'last' } }, { created_at: 'asc' }],
  })
}

/** True when the name is some member's card address (in any letter case), so it cannot be registered as a username. */
const isCardSlugHeld = (username) => identityStore.isCardSlugHeld(username)

module.exports = {
  INVITE_TTL_DAYS,
  LOCK_KEYS,
  DEFAULT_THEME_ID,
  JOINED_STATUSES,
  SLUG_HOLDING_STATUSES,
  hashInviteToken,
  newInvite,
  isInviteToken,
  inviteState,
  maskEmail,
  slugBase,
  pickCardSlug,
  readTeamConfig,
  publicTeam,
  lockedAppearance,
  applyTeamBrand,
  membershipEffect,
  inactiveCardPayload,
  unclaimedCardPayload,
  membershipSummary,
  loadMembership,
  findCardBySlug,
  isCardSlugHeld,
}
