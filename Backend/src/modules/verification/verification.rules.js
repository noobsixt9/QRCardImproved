/*
 * The rules of the verification badge, as pure functions: no database, no mail.
 *
 * What the badge means, and all it means, depends on how it was earned:
 *   EMAIL  the owner received a code at an address on that domain, so they control an inbox
 *          there. It says nothing about who they are, their role, or whether the company or
 *          college on the card is real.
 *   ADMIN  a QRCard admin looked at a document the owner provided for that organisation
 *          (a registration or PAN certificate, a student ID). It says nothing about who
 *          they are, their role, or anything else on the profile.
 * Nothing here may be used to show "Verified person" or "Verified business".
 *
 * Student badge limit: the domain must look academic (.edu, .edu.<cc>, .ac.<cc>, which
 * covers .edu.np). Nepali colleges that use a plain .com.np or .org.np domain cannot get
 * the student badge yet.
 */
const crypto = require('crypto')
const { deriveKey } = require('../../config/secrets')
const identity = require('../../utils/identity')

const KINDS = ['WORK', 'STUDENT']

const CODE_TTL_MINUTES = 15
const MAX_ATTEMPTS = 5
const RESEND_COOLDOWN_SECONDS = 60

/**
 * Mailbox providers anyone can sign up to, so an address there proves nothing about a
 * workplace or college. An entry also covers its subdomains.
 */
const FREE_MAILBOX_DOMAINS = [
  // Google
  'gmail.com', 'googlemail.com',
  // Microsoft
  'outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'windowslive.com', 'passport.com',
  // Yahoo and AOL
  'yahoo.com', 'ymail.com', 'rocketmail.com', 'aol.com', 'aim.com',
  // Apple
  'icloud.com', 'me.com', 'mac.com',
  // Proton and other privacy mailboxes
  'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me', 'tutanota.com', 'tutanota.de', 'tutamail.com',
  'tuta.io', 'tuta.com', 'keemail.me', 'mailfence.com', 'hushmail.com', 'posteo.de', 'posteo.net',
  'mailbox.org', 'startmail.com', 'runbox.com', 'disroot.org', 'riseup.net', 'cock.li',
  // GMX, mail.com, web.de
  'gmx.com', 'gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch', 'gmx.us', 'gmx.co.uk', 'gmx.fr',
  'mail.com', 'email.com', 'usa.com', 'web.de', 'freenet.de', 't-online.de',
  // Yandex, Mail.ru
  'yandex.com', 'yandex.ru', 'ya.ru', 'mail.ru', 'inbox.ru', 'list.ru', 'bk.ru', 'rambler.ru',
  // Zoho
  'zoho.com', 'zohomail.com', 'zohomail.in', 'zohomail.eu', 'zoho.in', 'zoho.eu',
  // Fastmail and similar paid personal mailboxes
  'fastmail.com', 'fastmail.fm', 'hey.com', 'duck.com',
  // Others in common use
  'rediffmail.com', 'rediff.com', 'qq.com', 'foxmail.com', '163.com', '126.com', 'sina.com', 'yeah.net',
  'naver.com', 'daum.net', 'hanmail.net', 'seznam.cz', 'wp.pl', 'o2.pl', 'libero.it', 'laposte.net',
  'orange.fr', 'free.fr', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net', 'btinternet.com',
  // Mailboxes Nepali internet providers give their customers
  'wlink.com.np', 'ntc.net.np', 'mos.com.np',
]

/**
 * Providers that run the same public mailbox under many country endings
 * (yahoo.co.uk, outlook.in, hotmail.fr, live.com.au, yandex.kz ...).
 */
const FREE_MAILBOX_BRANDS = ['yahoo', 'ymail', 'outlook', 'hotmail', 'live', 'msn', 'gmx', 'yandex', 'zoho', 'aol', 'protonmail', 'icloud']

/** Throwaway inboxes: anyone can read or create one in seconds. An entry also covers its subdomains. */
const DISPOSABLE_DOMAINS = [
  'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', 'guerrillamail.org', 'guerrillamail.info',
  'sharklasers.com', 'grr.la', '10minutemail.com', '10minutemail.net', 'tempmail.com', 'temp-mail.org',
  'temp-mail.io', 'tempmail.net', 'tempmailo.com', 'tempail.com', 'throwawaymail.com', 'yopmail.com',
  'yopmail.fr', 'yopmail.net', 'trashmail.com', 'trashmail.net', 'trashmail.de', 'getnada.com', 'nada.email',
  'dispostable.com', 'maildrop.cc', 'mailnesia.com', 'mintemail.com', 'mohmal.com', 'fakeinbox.com',
  'fakemail.net', 'emailondeck.com', 'moakt.com', 'mytemp.email', 'tempr.email', 'discard.email',
  'spamgourmet.com', 'mailcatch.com', 'inboxkitten.com', 'burnermail.io', 'mailsac.com', 'tmpmail.org',
  'tmpmail.net', 'tmail.ws', 'harakirimail.com', 'spam4.me', 'getairmail.com', 'anonaddy.com', 'simplelogin.io',
  'simplelogin.com', 'mail.tm', 'internxt.com', 'emailfake.com', 'luxusmail.org', '33mail.com',
  'example.com', 'example.org', 'example.net',
]

// Endings no real mail goes to: reserved for tests, documentation and local networks.
const RESERVED_ENDINGS = ['.test', '.example', '.invalid', '.localhost', '.local', '.internal', '.lan']

const clean = (value) => (typeof value === 'string' ? value.trim() : '')

const matchesList = (domain, list) => list.some((entry) => domain === entry || domain.endsWith(`.${entry}`))

/**
 * The address in its stored form, by the product's one set of email rules (utils/identity.js).
 * A value those rules refuse comes back trimmed and lower-cased, and emailDomain() below then
 * answers null for it, so it is never accepted for a badge.
 */
function normalizeEmail(email) {
  const parsed = identity.normalizeEmail(email)
  return parsed.ok ? parsed.email : clean(email).toLowerCase()
}

/**
 * The part after the @, or null when the address is not one we can work with.
 * Only plain ASCII host names are taken: a badge with look-alike letters from another
 * script could pass for a different organisation's domain.
 */
function emailDomain(email) {
  const parsed = identity.normalizeEmail(email)
  return parsed.ok ? parsed.domain : null
}

function isFreeMailbox(domain) {
  if (matchesList(domain, FREE_MAILBOX_DOMAINS)) return true
  // brand.tld and brand.co.tld / brand.com.tld, e.g. yahoo.co.uk, outlook.in, live.com.au
  const labels = domain.split('.')
  for (let i = 0; i < labels.length - 1; i += 1) {
    if (!FREE_MAILBOX_BRANDS.includes(labels[i])) continue
    const rest = labels.slice(i + 1)
    if (rest.length === 1) return true
    if (rest.length === 2 && ['co', 'com'].includes(rest[0]) && rest[1].length === 2) return true
  }
  return false
}

function isDisposable(domain) {
  return matchesList(domain, DISPOSABLE_DOMAINS) || RESERVED_ENDINGS.some((ending) => domain.endsWith(ending))
}

/** .edu, .edu.<cc> and .ac.<cc> (so ku.edu.np, student.ku.edu.np, mit.edu, ox.ac.uk). */
function isAcademicDomain(domain) {
  return /[a-z0-9]\.edu$/.test(domain) || /[a-z0-9]\.(edu|ac)\.[a-z]{2}$/.test(domain)
}

/**
 * Whether `email` may be used for a badge of `kind`.
 * Returns { ok: true, email, domain } or { ok: false, code } with one of:
 * INVALID_EMAIL, FREE_MAILBOX, DISPOSABLE, NOT_ACADEMIC.
 */
function checkEmail(email, kind) {
  const domain = emailDomain(email)
  if (!domain) return { ok: false, code: 'INVALID_EMAIL' }
  if (isDisposable(domain)) return { ok: false, code: 'DISPOSABLE' }
  if (isFreeMailbox(domain)) return { ok: false, code: 'FREE_MAILBOX' }
  if (kind === 'STUDENT' && !isAcademicDomain(domain)) return { ok: false, code: 'NOT_ACADEMIC' }
  return { ok: true, email: normalizeEmail(email), domain }
}

/** "r•••@ku.edu.np": enough for the owner to recognise it, without repeating the address. */
function maskEmail(email) {
  const value = normalizeEmail(email)
  const at = value.lastIndexOf('@')
  if (at < 1) return ''
  return `${value[0]}•••${value.slice(at)}`
}

// ── What the badge is attached to ─────────────────────────────────

const kindKey = (kind) => (kind === 'STUDENT' ? 'student' : 'work')

/**
 * The text a badge of `kind` sits next to on this profile row: the company for WORK, the
 * institution of a student profile for STUDENT. Empty when there is nothing to attach to.
 */
function subjectFor(profile, kind) {
  if (!profile) return ''
  if (kind === 'STUDENT') {
    if (profile.profile_type !== 'STUDENT') return ''
    return clean(profile.student?.institution)
  }
  return clean(profile.company)
}

/** Trimmed and case-insensitive: "Kathmandu University " still matches "kathmandu university". */
function sameSubject(a, b) {
  const left = clean(a).toLowerCase()
  const right = clean(b).toLowerCase()
  return left !== '' && left === right
}

// How a badge was earned. EMAIL: the owner entered a code sent to an address at `domain`.
// ADMIN: a QRCard admin looked at a document the owner provided (no domain is involved).
const METHODS = ['EMAIL', 'ADMIN']

// What kind of document an admin looked at. This word is public; the document's number,
// the admin's note and the admin's identity never are.
const CHECKED_DOCUMENTS = ['PAN', 'REGISTRATION', 'STUDENT_ID', 'OTHER']

/**
 * One stored badge, or null when the stored value is not usable:
 *   EMAIL  { method: 'EMAIL', domain, for, at }            (rows from before methods existed have no `method`)
 *   ADMIN  { method: 'ADMIN', checked, for, at }
 * Only these fields: an admin's internal `note` and `by` are never read here, so nothing
 * built from a badge can carry them.
 */
function readBadge(verification, kind) {
  const entry = verification && typeof verification === 'object' ? verification[kindKey(kind)] : null
  if (!entry || typeof entry !== 'object' || !clean(entry.for)) return null
  if (entry.method === 'ADMIN') {
    const checked = CHECKED_DOCUMENTS.includes(entry.checked) ? entry.checked : 'OTHER'
    return { method: 'ADMIN', checked, for: clean(entry.for), at: entry.at || null }
  }
  if (entry.method !== undefined && entry.method !== 'EMAIL') return null
  const domain = clean(entry.domain).toLowerCase()
  if (!domain) return null
  return { method: 'EMAIL', domain, for: clean(entry.for), at: entry.at || null }
}

/** True while the company or institution on `profile` is still the one that was there when verified. */
function badgeIsActive(profile, kind) {
  const badge = readBadge(profile?.verification, kind)
  return Boolean(badge) && sameSubject(badge.for, subjectFor(profile, kind))
}

/**
 * The verifications to show publicly for this profile row, each
 *   { method: 'EMAIL', domain, at, organisation }   or   { method: 'ADMIN', checked, at, organisation }.
 * `organisation` is the company or institution as the profile shows it now, and `at` the
 * moment it was verified. Only verifications that still match are included; never the
 * address that was used, and never an admin's note or identity.
 */
function publicBadges(profile) {
  const out = {}
  for (const kind of KINDS) {
    if (!badgeIsActive(profile, kind)) continue
    const badge = readBadge(profile.verification, kind)
    const how = badge.method === 'ADMIN' ? { checked: badge.checked } : { domain: badge.domain }
    out[kindKey(kind)] = { method: badge.method, ...how, at: badge.at, organisation: subjectFor(profile, kind) }
  }
  return out
}

/**
 * The badge a QRCard admin grants after looking at a document, as it is stored. `note` (the
 * document reference) and `by` (the admin's user id) are internal and never leave the admin panel.
 */
function adminBadge({ subject, checked, note, by, at = new Date() }) {
  return {
    method: 'ADMIN',
    for: clean(subject),
    at: new Date(at).toISOString(),
    checked: CHECKED_DOCUMENTS.includes(checked) ? checked : 'OTHER',
    note: clean(note),
    by,
  }
}

/** When QRCard removed the badge of `kind` (an ISO time), or null. Cleared by a new verification. */
function revokedAt(verification, kind) {
  const marks = verification && typeof verification === 'object' ? verification.revoked : null
  const at = marks && typeof marks === 'object' ? marks[kindKey(kind)]?.at : null
  return typeof at === 'string' && at ? at : null
}

/** The stored value with the badge of `kind` set to `entry`, and any "removed by QRCard" mark for it cleared. */
function withBadge(verification, kind, entry) {
  const stored = verification && typeof verification === 'object' ? { ...verification } : {}
  stored[kindKey(kind)] = entry
  return withoutRevokedMark(stored, kind)
}

function withoutRevokedMark(stored, kind) {
  if (!stored.revoked || typeof stored.revoked !== 'object') { delete stored.revoked; return stored }
  const marks = { ...stored.revoked }
  delete marks[kindKey(kind)]
  if (Object.keys(marks).length) stored.revoked = marks
  else delete stored.revoked
  return stored
}

/** The stored value with the badge of `kind` taken away by QRCard at `at`, remembered so the owner can be told. */
function withRevoked(verification, kind, at = new Date()) {
  const stored = verification && typeof verification === 'object' ? { ...verification } : {}
  delete stored[kindKey(kind)]
  const marks = stored.revoked && typeof stored.revoked === 'object' ? stored.revoked : {}
  stored.revoked = { ...marks, [kindKey(kind)]: { at: new Date(at).toISOString() } }
  return stored
}

/**
 * The profile row as the public card shows it. A team can lock the company on a member's
 * card, so the company a visitor reads may not be the one the member typed; a workplace
 * verification counts only for the company that is actually displayed.
 */
function asDisplayed(profile, displayedCompany) {
  return profile ? { ...profile, company: displayedCompany } : profile
}

/**
 * A public payload with its verifications matched against the company it finally shows.
 * Call it after anything that can change `payload.company` (team branding). `profile` is
 * the row the payload was built from. The payload is not changed.
 */
function matchDisplayed(payload, profile) {
  if (!payload || !profile) return payload
  return { ...payload, verification: publicBadges(asDisplayed(profile, payload.company)) }
}

// ── The code ──────────────────────────────────────────────────────

function generateCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0')
}

/**
 * Only this hash is stored. It is keyed with a server secret and bound to the user, the
 * kind and the address, so a code for one request is useless for another.
 */
function hashCode(code, { userId, kind, email }, secret = deriveKey('verification-code')) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${userId}|${kind}|${normalizeEmail(email)}|${clean(String(code ?? ''))}`)
    .digest('hex')
}

/** Constant-time comparison of two hex hashes. */
function hashesMatch(a, b) {
  const left = Buffer.from(String(a || ''), 'hex')
  const right = Buffer.from(String(b || ''), 'hex')
  if (left.length === 0 || left.length !== right.length) return false
  return crypto.timingSafeEqual(left, right)
}

const expiryFrom = (now = new Date()) => new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000)

const isExpired = (pending, now = new Date()) => !pending || new Date(pending.expires_at).getTime() <= now.getTime()

const attemptsLeft = (pending) => Math.max(0, MAX_ATTEMPTS - (pending?.attempts || 0))

/** A pending request that can still be confirmed. */
const isUsable = (pending, now = new Date()) => Boolean(pending) && !isExpired(pending, now) && attemptsLeft(pending) > 0

/** When a new code may be sent after this one. */
const resendAt = (pending) => new Date(new Date(pending.created_at).getTime() + RESEND_COOLDOWN_SECONDS * 1000)

/** Seconds still to wait before a resend; 0 when one may be sent now. */
function cooldownRemaining(pending, now = new Date()) {
  if (!pending) return 0
  return Math.max(0, Math.ceil((resendAt(pending).getTime() - now.getTime()) / 1000))
}

/**
 * Judges one attempt against a pending row as it was BEFORE the attempt was counted.
 * Returns { ok: true } or { ok: false, code: 'NO_PENDING' | 'EXPIRED' | 'TOO_MANY_ATTEMPTS' | 'WRONG_CODE', attempts_left }.
 */
function judgeAttempt(pending, code, context, now = new Date(), secret) {
  if (!pending) return { ok: false, code: 'NO_PENDING' }
  if (isExpired(pending, now)) return { ok: false, code: 'EXPIRED' }
  if (attemptsLeft(pending) <= 0) return { ok: false, code: 'TOO_MANY_ATTEMPTS', attempts_left: 0 }
  if (hashesMatch(pending.code_hash, hashCode(code, context, secret))) return { ok: true }
  const left = attemptsLeft(pending) - 1
  return { ok: false, code: left > 0 ? 'WRONG_CODE' : 'TOO_MANY_ATTEMPTS', attempts_left: left }
}

module.exports = {
  KINDS,
  METHODS,
  CHECKED_DOCUMENTS,
  adminBadge,
  revokedAt,
  withBadge,
  withRevoked,
  CODE_TTL_MINUTES,
  MAX_ATTEMPTS,
  RESEND_COOLDOWN_SECONDS,
  FREE_MAILBOX_DOMAINS,
  FREE_MAILBOX_BRANDS,
  DISPOSABLE_DOMAINS,
  normalizeEmail,
  emailDomain,
  isFreeMailbox,
  isDisposable,
  isAcademicDomain,
  checkEmail,
  maskEmail,
  kindKey,
  subjectFor,
  sameSubject,
  readBadge,
  badgeIsActive,
  publicBadges,
  asDisplayed,
  matchDisplayed,
  generateCode,
  hashCode,
  hashesMatch,
  expiryFrom,
  isExpired,
  attemptsLeft,
  isUsable,
  resendAt,
  cooldownRemaining,
  judgeAttempt,
}
