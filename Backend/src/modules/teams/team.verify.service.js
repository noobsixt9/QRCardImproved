/*
 * The public ID check: the database side. The rules, and what the answer may hold, are in
 * team.verify.rules.js.
 */
const prisma = require('../../config/db')
const rules = require('./team.verify.rules')
const { urlFor } = require('../../config/surfaces')
const { qrDataUrl } = require('../../utils/qrImage')
const { matchDisplayed } = require('../verification/verification.rules')

// Members who can hold a code: everyone who joined, including those since switched off.
const CODE_STATUSES = ['ACTIVE', 'DEACTIVATED']

const lock = (tx, key) => tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:${key}`}))::text AS locked`

function httpError(status, message, code) {
  const err = new Error(message)
  err.status = status
  if (code) err.code = code
  return err
}

/** The page a code opens: always on the site address, where public pages live. */
const checkUrl = (code) => urlFor('site', `/verify-id/${code}`)

/**
 * Gives a member a code, or a new one when `replace` is set (the old one stops working at
 * once). Each candidate is checked and written under a lock on that code, so no two members
 * can ever be given the same one; the member's own lock stops two requests giving one
 * member two codes. → the member's code.
 */
async function assignCode(memberId, { replace = false } = {}) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = rules.generateCode()
    const code = await prisma.$transaction(async (tx) => {
      await lock(tx, `verify-member:${memberId}`)
      const member = await tx.teamMember.findUnique({ where: { id: memberId }, select: { id: true, verify_code: true } })
      if (!member) throw httpError(404, 'Member not found')
      if (!replace && member.verify_code && rules.CODE_PATTERN.test(member.verify_code)) return member.verify_code
      await lock(tx, `verify-code:${candidate}`)
      const clash = await tx.teamMember.findFirst({ where: { verify_code: candidate }, select: { id: true } })
      if (clash) return null
      await tx.teamMember.update({ where: { id: memberId }, data: { verify_code: candidate } })
      return candidate
    })
    if (code) return code
  }
  throw httpError(503, 'Could not make a code just now. Please try again')
}

/** Every joined member of the team has a code afterwards. Used when the check is switched on or its list is read. */
async function ensureCodes(teamId) {
  const missing = await prisma.teamMember.findMany({
    where: { team_id: teamId, status: { in: CODE_STATUSES }, verify_code: null },
    select: { id: true },
    take: 2000,
  })
  for (const member of missing) await assignCode(member.id)
  return missing.length
}

/** After someone joins a team that has the check on. Never throws: joining must not fail over it. */
async function ensureCodeForJoined(memberId) {
  try {
    const member = await prisma.teamMember.findUnique({ where: { id: memberId }, select: { status: true, verify_code: true, team: { select: { public_verify: true } } } })
    if (member && member.team.public_verify && CODE_STATUSES.includes(member.status) && !member.verify_code) await assignCode(memberId)
  } catch (err) {
    console.error('ID check code not made:', err.message)
  }
}

/** Whether the team's owner holds a workplace verification for the team's own name. */
async function isTeamVerified(team) {
  const profile = await prisma.profile.findUnique({ where: { user_id: team.owner_id } })
  if (!profile) return false
  return Boolean(matchDisplayed({ company: team.name }, profile).verification?.work)
}

/**
 * The public answer for a typed or scanned code: the record, or null. A value that cannot be
 * a code still makes the same query (with a value no member can hold), so the two cases take
 * the same road.
 */
async function lookup(input, now = new Date()) {
  const code = rules.normalizeCode(input)
  const member = await prisma.teamMember.findFirst({
    where: { verify_code: code || '-' },
    include: { team: true, user: { select: { is_active: true, profile: { select: { is_public: true, avatar_url: true, appearance: true } } } } },
    orderBy: { created_at: 'asc' },
  })
  if (!code || !member) return null
  const record = rules.publicRecord(member, { now })
  if (!record) return null
  record.company.verified = await isTeamVerified(member.team)
  return record
}

/* ── What the owner sees ─────────────────────────────────────────────────── */

function presentSettings(team) {
  const options = rules.verifyOptions(team)
  return { kind: rules.teamKind(team), public_verify: team.public_verify === true, show_member_no: options.showNumber, hide_former: options.hideFormer }
}

function presentMember(member, team, now = new Date()) {
  const code = rules.CODE_PATTERN.test(String(member.verify_code || '')) ? member.verify_code : null
  return {
    id: member.id,
    name: member.name,
    job_title: member.job_title || '',
    status: member.status,
    member_no: member.member_no || '',
    valid_until: rules.dayOf(member.valid_until),
    record_status: rules.recordStatus(member, now),
    code,
    code_text: rules.formatCode(code),
    url: code && team.public_verify ? checkUrl(code) : null,
  }
}

async function ownerView(team) {
  if (team.public_verify) await ensureCodes(team.id)
  const members = await prisma.teamMember.findMany({
    where: { team_id: team.id, status: { in: ['INVITED', ...CODE_STATUSES] } },
    orderBy: { created_at: 'asc' },
    take: 2000,
  })
  const now = new Date()
  return { ...presentSettings(team), verified: await isTeamVerified(team), members: members.map((member) => presentMember(member, team, now)) }
}

async function updateSettings(team, body) {
  const options = rules.storedOptions(team)
  const data = {}
  if (body.kind !== undefined) data.kind = body.kind
  if (body.public_verify !== undefined) data.public_verify = body.public_verify
  if (body.show_member_no !== undefined) options.verifyShowNumber = body.show_member_no
  if (body.hide_former !== undefined) options.verifyHideFormer = body.hide_former
  if (body.show_member_no !== undefined || body.hide_former !== undefined) {
    const stored = team.template_config && typeof team.template_config === 'object' && !Array.isArray(team.template_config) ? team.template_config : {}
    data.template_config = { ...stored, ...options }
  }
  // Scoped to the owner again in the write itself.
  await prisma.team.updateMany({ where: { id: team.id, owner_id: team.owner_id }, data })
  return ownerView(await prisma.team.findUnique({ where: { id: team.id } }))
}

/** The columns a staff number / valid-until change sets, from a validated body. */
function memberData(body) {
  const data = {}
  if (body.member_no !== undefined) data.member_no = body.member_no || null
  if (body.valid_until !== undefined) data.valid_until = rules.dayEnd(body.valid_until)
  return data
}

async function updateMember(team, memberId, body) {
  const changed = await prisma.teamMember.updateMany({ where: { id: memberId, team_id: team.id }, data: memberData(body) })
  if (!changed.count) throw httpError(404, 'Member not found')
  return presentMember(await prisma.teamMember.findUnique({ where: { id: memberId } }), team)
}

async function regenerate(team, memberId) {
  const member = await prisma.teamMember.findFirst({ where: { id: memberId, team_id: team.id } })
  if (!member) throw httpError(404, 'Member not found')
  if (!CODE_STATUSES.includes(member.status)) throw httpError(400, 'Only a member who has joined has a code', 'NOT_JOINED')
  await assignCode(member.id, { replace: true })
  return presentMember(await prisma.teamMember.findUnique({ where: { id: member.id } }), team)
}

/** One last valid day (or none) for every joined member of the team. → how many rows changed. */
async function setValidityForAll(team, validUntil) {
  const changed = await prisma.teamMember.updateMany({
    where: { team_id: team.id, status: { in: ['INVITED', ...CODE_STATUSES] } },
    data: { valid_until: rules.dayEnd(validUntil) },
  })
  return changed.count
}

/** A member's ID as a card shows it: what the public check would answer, plus the code and its QR. */
async function idCard(member, team, now = new Date()) {
  const full = await prisma.teamMember.findUnique({
    where: { id: member.id },
    include: { team: true, user: { select: { is_active: true, profile: { select: { is_public: true, avatar_url: true, appearance: true } } } } },
  })
  const enabled = team.public_verify === true
  const code = enabled && rules.CODE_PATTERN.test(String(full.verify_code || '')) ? full.verify_code : null
  const record = code ? rules.publicRecord(full, { teamVerified: await isTeamVerified(team), now }) : null
  const url = code ? checkUrl(code) : null
  return {
    enabled,
    kind: rules.teamKind(team),
    team: { name: team.name, logo_url: team.logo_url || null, brand_color: team.brand_color || null },
    name: full.name,
    job_title: full.job_title || '',
    // The holder and the owner always see the number; whether the public does is the owner's switch.
    member_no: full.member_no || '',
    valid_until: rules.dayOf(full.valid_until),
    status: rules.recordStatus(full, now),
    photo_url: record?.photo_url || null,
    code,
    code_text: rules.formatCode(code),
    url,
    qr_data_url: url ? await qrDataUrl(url) : null,
  }
}

module.exports = {
  CODE_STATUSES,
  checkUrl,
  assignCode,
  ensureCodes,
  ensureCodeForJoined,
  isTeamVerified,
  lookup,
  presentSettings,
  presentMember,
  ownerView,
  updateSettings,
  memberData,
  updateMember,
  regenerate,
  setValidityForAll,
  idCard,
}
