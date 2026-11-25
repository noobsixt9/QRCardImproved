/*
 * The public ID check ("Verified Staff" / student ID): the rules. Pure (no database, the
 * clock is passed in), covered by team.verify.test.js. The lookups are team.verify.service.js
 * and the routes team.verify.routes.js.
 *
 * What it is for. In Nepal a field agent, a collector or a salesperson arrives and says they
 * work for a company; a school gives its students an ID. The team's OWNER can switch on a
 * public check (Team.public_verify). Each member then has a short code, printed on their
 * card or ID as a QR. Anyone can open /verify-id/<code> and read whether QRCard holds a
 * record of that person at that company or school, and whether it is current.
 *
 * What it is NOT. It confirms a record at QRCard, entered by the team's owner. It says
 * nothing about the person's conduct, and QRCard has not met them. The page says so.
 *
 * THE CODE
 *   10 characters from a 32-symbol alphabet (Crockford base 32: the digits and the letters
 *   without I, L, O and U), drawn from the system's random source: 32^10 = 2^50, about
 *   1.1e15 codes. Typed codes are read forgivingly: any letter case, spaces and hyphens
 *   ignored, O read as 0 and I or L as 1, so a code copied by hand off a card still works
 *   and no two valid codes can be confused with one another.
 *   Guessing: a guess hits with probability (codes in use) / 2^50. With 100,000 members
 *   that is about 9e-11 a try. The lookup allows 30 tries per 10 minutes for one network
 *   address (4,320 a day), so one address expects a hit about once in 7,000 years, and
 *   10,000 addresses working together about once in 8 months, for ONE random member's
 *   name and employer, which that member already shows on their card. A code cannot be
 *   worked out from a staff number or from another code: it comes from the random source only.
 *   The code is an identifier printed on a card, not a secret, so it is stored as it is
 *   (the owner and the member must be able to read it again). It is unique: taken under an
 *   advisory lock (the service), because the database column has no unique rule.
 *
 * WHAT THE PUBLIC ANSWER HOLDS (publicRecord): the team's name and logo, whether the team's
 * owner holds a workplace verification for that name, the kind (BUSINESS or SCHOOL), the
 * member's name and job title (or programme), their photo only when their own profile is
 * public and shows one, the status, and the last valid day. The staff or student number only
 * when the owner switched that on. Never an email address, a phone number, a username or
 * an id.
 *
 * STATUS
 *   ACTIVE   the member is active in the team and the last valid day has not passed
 *   EXPIRED  active, but the last valid day has passed
 *   FORMER   switched off by the owner, or left: "no longer with this company". Only the
 *            name and the company are given. The owner can choose to hide former members
 *            entirely, and then their codes answer like unknown ones.
 * Everything else (an unknown or malformed code, a team with the check switched off, a
 * person who was invited but never joined or who declined, a hidden former member) gets one
 * and the same answer, NOT_FOUND below.
 */
const crypto = require('crypto')

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 10
const CODE_PATTERN = new RegExp(`^[${ALPHABET}]{${CODE_LENGTH}}$`)
const KINDS = ['BUSINESS', 'SCHOOL']
// Nepal is UTC+05:45 all year. A "valid until" day ends at midnight there.
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/
// A staff or student number: letters, digits and a few separators, starting with a letter or
// a digit, so it can never open a spreadsheet formula (= + - @) when a list is exported.
const MEMBER_NO = /^[A-Za-z0-9][A-Za-z0-9 ./_-]{0,39}$/

const NOT_FOUND = Object.freeze({ status: 404, body: Object.freeze({ success: false, code: 'NO_RECORD', message: 'No record was found for this code' }) })

const text = (value) => (typeof value === 'string' ? value.trim() : '')
const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})

/** A fresh code. 32 symbols divide a byte's 256 values evenly, so every symbol is equally likely. */
function generateCode(randomBytes = crypto.randomBytes) {
  const bytes = randomBytes(CODE_LENGTH)
  let out = ''
  for (let i = 0; i < CODE_LENGTH; i += 1) out += ALPHABET[bytes[i] & 31]
  return out
}

/** A typed or scanned code in its stored form, or null when it cannot be one. */
function normalizeCode(input) {
  if (typeof input !== 'string' || input.length > 40) return null
  const code = input.toUpperCase().replace(/[\s-]+/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE_PATTERN.test(code) ? code : null
}

/** "ABCDE-FGHJK": easier to read and to type. */
const formatCode = (code) => (CODE_PATTERN.test(String(code || '')) ? `${code.slice(0, 5)}-${code.slice(5)}` : '')

const teamKind = (team) => (KINDS.includes(team?.kind) ? team.kind : 'BUSINESS')

/** The owner's two choices, kept in the team's template_config beside the card settings. */
function verifyOptions(team) {
  const config = plainObject(team?.template_config)
  return { showNumber: config.verifyShowNumber === true, hideFormer: config.verifyHideFormer === true }
}

/** The two keys as they are stored, for a write that rebuilds template_config from known keys. */
function storedOptions(team) {
  const options = verifyOptions(team)
  return { verifyShowNumber: options.showNumber, verifyHideFormer: options.hideFormer }
}

/** "2026-04-13" (a day in Nepal) → the last instant of that day, or null. Invalid → undefined. */
function dayEnd(value) {
  if (value === null || value === '') return null
  const match = DAY.exec(text(value))
  if (!match) return undefined
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const start = Date.UTC(year, month - 1, day)
  const check = new Date(start)
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return undefined
  if (year < 2000 || year > 2100) return undefined
  return new Date(start + 86400000 - 1 - NEPAL_OFFSET_MS)
}

/** A stored moment as the day it falls on in Nepal ("2026-04-13"), or null. */
function dayOf(value) {
  if (!value) return null
  const time = new Date(value).getTime()
  return Number.isNaN(time) ? null : new Date(time + NEPAL_OFFSET_MS).toISOString().slice(0, 10)
}

/** 'ACTIVE' | 'EXPIRED' | 'FORMER', or null for a member the check never shows. */
function recordStatus(member, now = new Date()) {
  if (!member) return null
  if (member.status === 'DEACTIVATED' || member.status === 'LEFT') return 'FORMER'
  if (member.status !== 'ACTIVE') return null
  const until = member.valid_until ? new Date(member.valid_until).getTime() : null
  return until !== null && !Number.isNaN(until) && until < now.getTime() ? 'EXPIRED' : 'ACTIVE'
}

/** True when the member's own profile may lend its photo to the check. */
function photoOf(member) {
  const user = member?.user
  const profile = user?.profile
  if (!user || user.is_active === false || !profile || profile.is_public === false) return null
  if (plainObject(profile.appearance).showAvatar === false) return null
  return text(profile.avatar_url) || null
}

const PUBLIC_KEYS = ['kind', 'status', 'name', 'job_title', 'photo_url', 'member_no', 'valid_until', 'company']
const COMPANY_KEYS = ['name', 'logo_url', 'verified']

/**
 * What the public check answers for a member row, or null when the answer is NOT_FOUND.
 * `member` carries `team` and, when joined, `user: { is_active, profile }`; `teamVerified`
 * is whether the owner holds a workplace verification for the team's name.
 */
function publicRecord(member, { teamVerified = false, now = new Date() } = {}) {
  const team = member?.team
  if (!member || !team || team.public_verify !== true || !CODE_PATTERN.test(String(member.verify_code || ''))) return null
  const status = recordStatus(member, now)
  if (!status) return null
  const options = verifyOptions(team)
  if (status === 'FORMER' && options.hideFormer) return null
  const former = status === 'FORMER'
  return {
    kind: teamKind(team),
    status,
    name: text(member.name),
    // A former member: only that the record exists and has ended.
    job_title: former ? null : text(member.job_title) || null,
    photo_url: former ? null : photoOf(member),
    member_no: !former && options.showNumber ? text(member.member_no) || null : null,
    valid_until: former ? null : dayOf(member.valid_until),
    company: { name: text(team.name), logo_url: text(team.logo_url) || null, verified: teamVerified === true },
  }
}

/**
 * The "Verified Staff of …" line for a member's own public card: { company, code, kind },
 * or null. Only for an active, unexpired member of a team with the check switched on.
 */
function staffLine(member, team, now = new Date()) {
  if (!member || !team || team.public_verify !== true || !member.user_id) return null
  if (recordStatus(member, now) !== 'ACTIVE' || !CODE_PATTERN.test(String(member.verify_code || ''))) return null
  return { company: text(team.name), code: member.verify_code, kind: teamKind(team) }
}

module.exports = {
  ALPHABET,
  CODE_LENGTH,
  CODE_PATTERN,
  KINDS,
  MEMBER_NO,
  NOT_FOUND,
  PUBLIC_KEYS,
  COMPANY_KEYS,
  generateCode,
  normalizeCode,
  formatCode,
  teamKind,
  verifyOptions,
  storedOptions,
  dayEnd,
  dayOf,
  recordStatus,
  publicRecord,
  staffLine,
}
