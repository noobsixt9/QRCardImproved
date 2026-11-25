/*
 * Run with: node --test src/modules/teams/team.public.test.js
 * No database is touched: these cover what a team membership does to a public card.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const cards = require('./team.public')
const content = require('../notifications/notification.content')

const TEAM = {
  id: 'team-1',
  owner_id: 'owner-1',
  name: 'Himal Traders',
  brand_color: '#4f46e5',
  logo_url: '/uploads/avatars/team-logo.png',
  locked_fields: { company: true, theme: true, logo: true, disclaimer: true },
  template_config: { themeId: 'paper', disclaimer: 'Authorised representative.', showInviteeEmail: false },
}
const team = (extra = {}) => ({ ...TEAM, ...extra })
const locks = (extra) => team({ locked_fields: { company: false, theme: false, logo: false, disclaimer: false, ...extra } })

const PAYLOAD = {
  username: 'sita',
  full_name: 'Sita Gurung',
  job_title: 'Account Executive',
  company: 'Sita Freelance',
  company_ne: 'सीता फ्रिल्यान्स',
  appearance: { themeId: 'rose', accent: '#e11d48', button: 'outline', showAvatar: false, showBio: true },
  verification: { work: { domain: 'sita.example' } },
  phone: '9800000000',
}

/* ── Brand lock ──────────────────────────────────────────────────────────── */

test('no team: the payload comes back untouched', () => {
  assert.equal(cards.applyTeamBrand(PAYLOAD, null), PAYLOAD)
  assert.equal(cards.applyTeamBrand(PAYLOAD, undefined), PAYLOAD)
})

test('every lock off: nothing is overridden, the team name is still exposed', () => {
  const out = cards.applyTeamBrand(PAYLOAD, locks())
  assert.equal(out.company, 'Sita Freelance')
  assert.equal(out.company_ne, 'सीता फ्रिल्यान्स')
  assert.deepEqual(out.appearance, PAYLOAD.appearance)
  assert.deepEqual(out.team, { name: 'Himal Traders' })
})

test('company lock: the team name replaces the member\'s own company, in both languages', () => {
  const out = cards.applyTeamBrand(PAYLOAD, locks({ company: true }))
  assert.equal(out.company, 'Himal Traders')
  assert.equal(out.company_ne, null)
  assert.deepEqual(out.appearance, PAYLOAD.appearance)
  assert.deepEqual(out.team, { name: 'Himal Traders' })
})

test('theme lock: the team theme and colour replace the member\'s, show/hide choices stay', () => {
  const out = cards.applyTeamBrand(PAYLOAD, locks({ theme: true }))
  assert.deepEqual(out.appearance, { themeId: 'paper', accent: '#4f46e5', button: null, showAvatar: false, showBio: true })
  assert.equal(out.company, 'Sita Freelance')
})

test('theme lock with no appearance of their own and no theme chosen: the default theme', () => {
  const out = cards.applyTeamBrand({ ...PAYLOAD, appearance: null }, locks({ theme: true, }))
  assert.deepEqual(out.appearance, { themeId: 'paper', accent: '#4f46e5', button: null })
  const bare = cards.applyTeamBrand({ ...PAYLOAD, appearance: null }, { ...locks({ theme: true }), template_config: null, brand_color: 'red' })
  assert.deepEqual(bare.appearance, { themeId: 'graphite', accent: null, button: null })
})

test('logo lock: the logo is exposed only while locked and present', () => {
  assert.equal(cards.applyTeamBrand(PAYLOAD, locks({ logo: true })).team.logo_url, '/uploads/avatars/team-logo.png')
  assert.equal('logo_url' in cards.applyTeamBrand(PAYLOAD, locks({ logo: false })).team, false)
  assert.equal('logo_url' in cards.applyTeamBrand(PAYLOAD, { ...locks({ logo: true }), logo_url: null }).team, false)
  assert.equal('logo_url' in cards.applyTeamBrand(PAYLOAD, { ...locks({ logo: true }), logo_url: '  ' }).team, false)
})

test('disclaimer lock: the small print is exposed only while locked and not empty', () => {
  assert.equal(cards.applyTeamBrand(PAYLOAD, locks({ disclaimer: true })).team.disclaimer, 'Authorised representative.')
  assert.equal('disclaimer' in cards.applyTeamBrand(PAYLOAD, locks({ disclaimer: false })).team, false)
  const empty = { ...locks({ disclaimer: true }), template_config: { themeId: 'paper', disclaimer: '   ' } }
  assert.equal('disclaimer' in cards.applyTeamBrand(PAYLOAD, empty).team, false)
})

test('the override never touches the badge, the phone or the input object', () => {
  const before = JSON.stringify(PAYLOAD)
  const out = cards.applyTeamBrand(PAYLOAD, team())
  assert.equal(JSON.stringify(PAYLOAD), before)
  assert.deepEqual(out.verification, PAYLOAD.verification)
  assert.equal(out.phone, '9800000000')
  assert.deepEqual(Object.keys(out.team).sort(), ['disclaimer', 'logo_url', 'name'])
})

test('only a lock that is exactly true counts', () => {
  const config = cards.readTeamConfig({ ...TEAM, locked_fields: { company: 'yes', theme: 1, logo: null } })
  assert.deepEqual(config.locked, { company: false, theme: false, logo: false, disclaimer: false })
  assert.deepEqual(cards.readTeamConfig({ locked_fields: 'x', template_config: [] }).locked, { company: false, theme: false, logo: false, disclaimer: false })
})

/* ── Switched off ────────────────────────────────────────────────────────── */

test('membership effect: branded when active, off when deactivated, nothing otherwise', () => {
  assert.equal(cards.membershipEffect({ user_id: 'u', status: 'ACTIVE' }), 'brand')
  assert.equal(cards.membershipEffect({ user_id: 'u', status: 'DEACTIVATED' }), 'inactive')
  for (const status of ['INVITED', 'DECLINED', 'LEFT']) assert.equal(cards.membershipEffect({ user_id: 'u', status }), 'none')
  // No linked account: there is no card to brand or switch off.
  assert.equal(cards.membershipEffect({ user_id: null, status: 'DEACTIVATED' }), 'none')
  assert.equal(cards.membershipEffect({ user_id: null, status: 'ACTIVE' }), 'none')
  assert.equal(cards.membershipEffect(null), 'none')
})

test('an inactive card says whose it was and nothing about the person', () => {
  assert.deepEqual(cards.inactiveCardPayload(team()), { inactive: true, team: { name: 'Himal Traders' } })
})

/* ── The company card of an invited member ───────────────────────────────── */

const INVITED = { id: 'm1', status: 'INVITED', user_id: null, card_slug: 'nabin_tamang', name: 'Nabin Tamang', email: 'nabin@himal.example', job_title: 'Sales Lead' }

test('unclaimed card: only what the company entered, email hidden by default', () => {
  const card = cards.unclaimedCardPayload(INVITED, team())
  assert.deepEqual(card, {
    unclaimed: true,
    username: 'nabin_tamang',
    full_name: 'Nabin Tamang',
    job_title: 'Sales Lead',
    company: 'Himal Traders',
    public_email: null,
    appearance: { themeId: 'paper', accent: '#4f46e5', button: null },
    team: { name: 'Himal Traders', logo_url: '/uploads/avatars/team-logo.png', disclaimer: 'Authorised representative.' },
  })
})

test('unclaimed card: the email shows only when the owner switched it on', () => {
  const on = team({ template_config: { ...TEAM.template_config, showInviteeEmail: true } })
  assert.equal(cards.unclaimedCardPayload(INVITED, on).public_email, 'nabin@himal.example')
  const truthy = team({ template_config: { ...TEAM.template_config, showInviteeEmail: 'true' } })
  assert.equal(cards.unclaimedCardPayload(INVITED, truthy).public_email, null)
})

test('unclaimed card: nothing for anyone who is not a pending invitation', () => {
  assert.equal(cards.unclaimedCardPayload({ ...INVITED, status: 'DECLINED' }, team()), null)
  assert.equal(cards.unclaimedCardPayload({ ...INVITED, status: 'LEFT' }, team()), null)
  assert.equal(cards.unclaimedCardPayload({ ...INVITED, status: 'ACTIVE', user_id: 'u' }, team()), null)
  assert.equal(cards.unclaimedCardPayload({ ...INVITED, card_slug: null }, team()), null)
  assert.equal(cards.unclaimedCardPayload(null, team()), null)
  assert.equal(cards.unclaimedCardPayload(INVITED, null), null)
})

/* ── Card addresses ──────────────────────────────────────────────────────── */

test('slug base: a username-shaped address from a name', () => {
  assert.equal(cards.slugBase('Nabin Tamang'), 'nabin_tamang')
  assert.equal(cards.slugBase('  Dr. Sita-Maya  Gurung-Shrestha '), 'dr_sita_maya_gur')
  assert.equal(cards.slugBase('सीता'), 'card')
  assert.equal(cards.slugBase('Al'), 'al_card')
  for (const name of ['Nabin Tamang', 'X', '', 'A very long name indeed for a card']) {
    assert.match(cards.slugBase(name), /^[a-z0-9_]{3,20}$/)
  }
})

test('slug generation avoids usernames and other members\' addresses', async () => {
  const taken = new Set(['nabin_tamang', 'nabin_tamang_2'])
  assert.equal(await cards.pickCardSlug('Nabin Tamang', (slug) => taken.has(slug)), 'nabin_tamang_3')
  assert.equal(await cards.pickCardSlug('Nabin Tamang', async () => false), 'nabin_tamang')
})

test('slug generation falls back to random letters, and gives up rather than collide', async () => {
  const numbered = new Set(['sita', 'sita_2', 'sita_3', 'sita_4', 'sita_5'])
  const slug = await cards.pickCardSlug('Sita', (s) => numbered.has(s), () => 'abc123')
  assert.equal(slug, 'sita_abc123')
  assert.match(slug, /^[a-z0-9_]{3,20}$/)
  await assert.rejects(cards.pickCardSlug('Sita', () => true), /free card address/)
})

/* ── Invitations ─────────────────────────────────────────────────────────── */

test('a new invitation stores only the hash and lasts 14 days', () => {
  const now = new Date('2026-01-01T00:00:00Z')
  const invite = cards.newInvite(now)
  assert.match(invite.token, /^[a-f0-9]{64}$/)
  assert.equal(invite.invite_token_hash, cards.hashInviteToken(invite.token))
  assert.notEqual(invite.invite_token_hash, invite.token)
  assert.equal(invite.invite_expires.toISOString(), '2026-01-15T00:00:00.000Z')
  assert.equal(invite.invited_at, now)
  assert.notEqual(cards.newInvite(now).token, invite.token)
})

test('invite state: pending until the expiry, then expired', () => {
  const now = new Date('2026-01-10T00:00:00Z')
  const member = { status: 'INVITED', invite_token_hash: 'h', invite_expires: new Date('2026-01-10T00:00:01Z') }
  assert.equal(cards.inviteState(member, now), 'pending')
  assert.equal(cards.inviteState({ ...member, invite_expires: now }, now), 'expired')
  assert.equal(cards.inviteState({ ...member, invite_expires: new Date('2026-01-09T00:00:00Z') }, now), 'expired')
  assert.equal(cards.inviteState({ ...member, invite_expires: null }, now), 'expired')
})

test('invite state: closed once used, declined, or without a token', () => {
  const live = { invite_token_hash: 'h', invite_expires: new Date(Date.now() + 86400000) }
  for (const status of ['ACTIVE', 'DEACTIVATED', 'DECLINED', 'LEFT']) assert.equal(cards.inviteState({ ...live, status }), 'closed')
  assert.equal(cards.inviteState({ ...live, status: 'INVITED', invite_token_hash: null }), 'closed')
  assert.equal(cards.inviteState(null), 'closed')
})

test('only a well-formed token is looked up', () => {
  assert.equal(cards.isInviteToken('a'.repeat(64)), true)
  for (const bad of ['', 'a'.repeat(63), 'A'.repeat(64), `${'a'.repeat(63)}g`, null, 42]) assert.equal(cards.isInviteToken(bad), false)
})

test('masked email keeps the first letter and the domain', () => {
  assert.equal(cards.maskEmail('nabin@himal.example'), 'n•••@himal.example')
  assert.equal(cards.maskEmail('not-an-email'), '')
  assert.equal(cards.maskEmail(null), '')
})

/* ── The member's own view ───────────────────────────────────────────────── */

test('membership summary: what is locked and the brand values, nothing private', () => {
  const summary = cards.membershipSummary({ id: 'm1', user_id: 'u1', role: 'MEMBER', status: 'ACTIVE', joined_at: null }, team())
  assert.deepEqual(summary.locked, { company: true, theme: true, logo: true, disclaimer: true })
  assert.deepEqual(summary.team, {
    id: 'team-1', name: 'Himal Traders', brand_color: '#4f46e5', logo_url: '/uploads/avatars/team-logo.png', theme_id: 'paper', disclaimer: 'Authorised representative.',
  })
  assert.equal(summary.is_owner, false)
  assert.equal(cards.membershipSummary({ id: 'm0', user_id: 'owner-1', role: 'OWNER', status: 'ACTIVE' }, team()).is_owner, true)
  assert.equal(cards.membershipSummary(null, team()), null)
})

/* ── Notifications ───────────────────────────────────────────────────────── */

test('team notifications: a known type, an in-app link and one key per change and minute', () => {
  const member = { id: 'm1', team_id: 'team-1', name: 'Nabin Tamang' }
  const builders = ['teamInviteAccepted', 'teamInviteDeclined', 'teamMemberLeft', 'teamCardDeactivated', 'teamCardReactivated', 'teamMemberRemoved']
  const keys = new Set()
  for (const name of builders) {
    const payload = content[name](member, TEAM)
    assert.equal(payload.type, 'TEAM')
    assert.ok(content.TYPES.includes(payload.type))
    assert.ok(content.PREF_KEY[payload.type] in content.DEFAULT_PREFS)
    assert.equal(content.safeLink(payload.link), '/team')
    assert.ok(payload.title.length > 0 && payload.body.length > 0)
    assert.match(payload.dedupeKey, /^team:m1:[a-z]+:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    keys.add(payload.dedupeKey.split(':')[2])
  }
  assert.equal(keys.size, builders.length)
  assert.equal(content.teamInviteAccepted(member, TEAM).title, 'Nabin Tamang Joined Himal Traders')
  assert.equal(content.teamCardDeactivated(member, TEAM).title, 'Himal Traders Switched Your Card Off')
})
