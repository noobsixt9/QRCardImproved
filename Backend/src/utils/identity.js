/*
 * Who an account is: the ONE place the rules for usernames and email addresses live.
 * Pure (no database, no environment), covered by identity.test.js. The database lookups that
 * use these rules are utils/identityStore.js; the request fields are utils/identityFields.js.
 *
 * USERNAMES
 *   stored and compared   lower case, always. `Admin`, `ADMIN` and `admin` are one name.
 *   alphabet              ASCII a-z 0-9 _ only, 3 to 20 characters. Nothing else is ever
 *                         "repaired": full-width letters, Cyrillic or Greek look-alikes,
 *                         combining marks, zero-width or direction characters and spaces are
 *                         refused, never mapped to something that looks the same.
 *   normalizeUsername     the shape an EXISTING name can have: used by sign-in and by every
 *                         public lookup, so accounts made under older rules keep working.
 *   usernameProblem       the stricter rules for a NEW name (sign-up, admin-created accounts,
 *                         generated names, team card addresses). On top of the shape:
 *                           - no underscore first or last, and no two in a row
 *                           - not digits only (it could be read as a mobile number at sign-in)
 *                           - not reserved (below)
 *
 * RESERVED NAMES (isReservedUsername)
 *   1. An exact word from RESERVED_WORDS: authority and role words, the brand, technical
 *      words, and every first path segment of the site and the API (identity.test.js reads
 *      the real route tables and fails when one is missing here).
 *   2. A look-alike of a PROTECTED word. Names are compared by "skeleton": underscores
 *      removed, 0→o 1→l 3→e 4→a 5→s 7→t 8→b, i and l treated as one letter, repeated letters
 *      collapsed. Refused when
 *        a. the whole skeleton is a protected word          adm1n, a_d_m_i_n, addmin, supp0rt
 *        b. it is one with digits before or after           admin1, 2admin, support24
 *        c. one stands as its own part, set off by "_"      admin_ram, ram_official, the_admin_x
 *        d. it contains the brand anywhere                  qrcardhelp, the_qrcard, qrc4rd_np
 *      NOT refused: a name that merely contains those letters without a separator
 *      (badminton, adminan, supporter, staffan, rootless). Blocking those would refuse real
 *      names for little gain.
 *   An account that already has a reserved name keeps it and keeps signing in (the seeded
 *   administrator is `admin`): the rule is applied when a name is chosen, never at sign-in.
 *
 * EMAIL ADDRESSES
 *   normalizeEmail     the stored form: trimmed, lower case throughout, the domain's trailing
 *                      dot removed. The local part is lower-cased too: the standard allows a
 *                      mail server to tell `Ram@` from `ram@`, but no provider in use does, so
 *                      two spellings are in practice one mailbox, and treating them as two
 *                      accounts is how one person ends up with someone else's sign-up.
 *                      Refused outright: anything outside ASCII (Unicode local parts and
 *                      internationalised domains, including their `xn--` form, which is where
 *                      look-alike domains come from), control characters and line breaks,
 *                      spaces, quoted or commented or "Name <a@b>" forms, a local part that
 *                      starts or ends with a dot or has two in a row, a domain without a dot,
 *                      an IP address in place of a domain.
 *   emailIdentityKey   ONLY for "is this the same mailbox", never for sending. The normalised
 *                      address, with googlemail.com read as gmail.com and, for Gmail alone,
 *                      the dots and any "+tag" removed from the local part (Google delivers
 *                      all of those to one inbox). For every other domain nothing is removed:
 *                      whether `a+b@` or `a.b@` reach the same person as `ab@` is that
 *                      provider's rule, and guessing would merge strangers.
 *
 * SIGN-IN (classifyLoginIdentifier)
 *   What was typed is, in this order: an email address when it contains "@"; else a mobile
 *   number when utils/phone.js accepts it; else, unless it is digits only, a username. A
 *   username can never contain "@", a new one can never be digits only, and digits alone are
 *   never looked up as a username, so a name cannot stand in for someone else's address or
 *   number. (An account from before these rules whose name is all digits signs in with its
 *   email address or its number.)
 */
const { normalisePhone } = require('./phone')

const USERNAME_MIN = 3
const USERNAME_MAX = 20
const EMAIL_MAX = 254
const EMAIL_LOCAL_MAX = 64

/* ── Usernames ───────────────────────────────────────────────────────────── */

const USERNAME_MESSAGES = {
  empty: 'Enter a username',
  too_short: `Username must be at least ${USERNAME_MIN} characters`,
  too_long: `Username must be at most ${USERNAME_MAX} characters`,
  characters: 'Username can only contain letters, numbers, and underscores',
  underscores: 'Username cannot start or end with an underscore, or have two in a row',
  digits: 'Username cannot be numbers only',
  reserved: 'This username is not available. Choose another',
}

const refuseName = (reason) => ({ ok: false, reason, message: USERNAME_MESSAGES[reason] })

/** The reason a value cannot be any account's name, or null. Never looks at reserved words. */
function shapeProblem(input) {
  if (typeof input !== 'string' || input === '') return 'empty'
  // Checked before the length, so "ａｄｍｉｎ" is told about its letters, not its length.
  if (!/^[A-Za-z0-9_]+$/.test(input)) return 'characters'
  if (input.length < USERNAME_MIN) return 'too_short'
  if (input.length > USERNAME_MAX) return 'too_long'
  return null
}

/**
 * The canonical (lower-case) form of a name that may already exist.
 * → { ok: true, username } or { ok: false, reason, message }.
 */
function normalizeUsername(input) {
  const problem = shapeProblem(input)
  return problem ? refuseName(problem) : { ok: true, username: input.toLowerCase() }
}

const words = (text) => text.split(/\s+/).filter(Boolean)

// Refused when a name looks like one of these (rules 2a to 2c above).
const PROTECTED_WORDS = words('admin administrator support official qrcard moderator security staff verified root')
// Refused when it appears anywhere in a name's skeleton (rule 2d).
const BRAND_WORDS = ['qrcard']

const RESERVED_WORDS = new Set(words(`
  admin administrator admins root superuser super_user sysadmin sys_admin moderator moderators mod mods
  staff support help helpdesk help_desk security official verified verify system owner team billing
  payments payment abuse postmaster webmaster hostmaster noreply no_reply info contact sales legal
  privacy terms customer_care customercare service services ceo

  qrcard qr_card qrcards qrcardnepal qrcard_nepal qrcode qr_code

  api www web mail email ftp smtp imap pop pop3 cdn static assets uploads upload media img images files
  null undefined nan true false you anonymous anon guest user users username everyone all nobody none
  unknown deleted test tests testing demo example sample localhost index default new edit delete create
  update search status health robots sitemap favicon manifest well_known app site home about pricing faq
  docs news press careers jobs shop store

  login logout register signup sign_up signin sign_in verify_otp check_email confirm_account confirm_email dashboard digital_profile qr_codes
  ai_bio card_design orders printing_order settings analytics contacts requests links appearance cards
  share_tools event_mode preview plans welcome queue_display save_card verify_human blog team_invite local_google
  teams vendors coupons posts messages auth profile profiles notifications verification rewards
  appointments feedback queues inquiries design_requests verify_id offline_card audit_log
`))

const LOOK_ALIKE = { 0: 'o', 1: 'l', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', i: 'l' }

/** A name reduced to what it looks like: see rule 2 at the top of this file. */
function skeleton(value) {
  let out = ''
  for (const char of String(value ?? '').toLowerCase()) {
    if (char === '_') continue
    const letter = LOOK_ALIKE[char] || char
    if (letter !== out[out.length - 1]) out += letter
  }
  return out
}

const PROTECTED_SKELETONS = new Set(PROTECTED_WORDS.map(skeleton))
const BRAND_SKELETONS = BRAND_WORDS.map(skeleton)

/** True when `part` reads as a protected word, alone or with digits before or after it. */
function looksProtected(part) {
  if (!part) return false
  const variants = [part, part.replace(/\d+$/, ''), part.replace(/^\d+/, ''), part.replace(/^\d+|\d+$/g, '')]
  return variants.some((variant) => variant && PROTECTED_SKELETONS.has(skeleton(variant)))
}

/** True for a (lower-case) name nobody may newly take. Existing holders are not affected. */
function isReservedUsername(username) {
  const name = String(username ?? '').toLowerCase()
  if (!name) return false
  if (RESERVED_WORDS.has(name)) return true
  if (looksProtected(name)) return true
  const whole = skeleton(name)
  if (BRAND_SKELETONS.some((brand) => whole.includes(brand))) return true
  // A protected word standing as its own part of the name, set off by underscores:
  // admin_ram, ram_official, real_admin_ram, a_d_m_i_n_ram.
  const parts = name.split('_').filter(Boolean)
  for (let from = 0; from < parts.length; from += 1) {
    for (let to = from + 1; to <= parts.length; to += 1) {
      if (looksProtected(parts.slice(from, to).join(''))) return true
    }
  }
  return false
}

/**
 * Why a value cannot be taken as a NEW username, or null when it can (whether it is already
 * someone's is a separate question, answered by identityStore.usernameAvailability):
 * 'empty' | 'characters' | 'too_short' | 'too_long' | 'underscores' | 'digits' | 'reserved'.
 */
function usernameProblem(input) {
  const shape = shapeProblem(input)
  if (shape) return shape
  const name = input.toLowerCase()
  if (name.startsWith('_') || name.endsWith('_') || name.includes('__')) return 'underscores'
  if (/^\d+$/.test(name)) return 'digits'
  if (isReservedUsername(name)) return 'reserved'
  return null
}

/** A value as a new username: { ok: true, username } (lower case) or { ok: false, reason, message }. */
function checkNewUsername(input) {
  const problem = usernameProblem(input)
  return problem ? refuseName(problem) : { ok: true, username: input.toLowerCase() }
}

/**
 * A name as a base for a generated username: lower-case ASCII letters and digits with single
 * underscores between them, at most `max` characters. May be empty; the caller checks the
 * result with usernameProblem like any other new name.
 */
function usernameBase(text, max = 15) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max)
    .replace(/_+$/, '')
}

/* ── Email addresses ─────────────────────────────────────────────────────── */

const EMAIL_MESSAGES = {
  empty: 'Enter an email address',
  too_long: 'This email address is too long',
  non_ascii: 'Email addresses with accented or non-English characters are not supported yet. Use an address written in plain English letters',
  format: 'Invalid email address',
  local: 'Invalid email address: check the part before the @',
  domain: 'Invalid email address: check the part after the @',
}

const refuseEmail = (reason) => ({ ok: false, reason, message: EMAIL_MESSAGES[reason] })

const LOCAL_CHARS = /^[a-z0-9._+-]+$/
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/**
 * An address as it is stored and sent to.
 * → { ok: true, email, local, domain } or { ok: false, reason, message } with reason
 * 'empty' | 'too_long' | 'non_ascii' | 'format' | 'local' | 'domain'.
 */
function normalizeEmail(input) {
  if (typeof input !== 'string') return refuseEmail('empty')
  // Far beyond any real address: refused before anything looks at it character by character.
  if (input.length > 1000) return refuseEmail('too_long')
  // Only plain spaces, tabs and line ends around a pasted address are dropped.
  const raw = input.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
  if (!raw) return refuseEmail('empty')
  if (/[^\x00-\x7f]/.test(raw)) return refuseEmail('non_ascii')
  // Control characters (a line break is how a header is injected into a message) and spaces.
  if (/[\x00-\x20\x7f]/.test(raw)) return refuseEmail('format')
  // Quoted local parts, comments, "Name <a@b>" and lists of addresses.
  if (/["()<>[\]\\,;:]/.test(raw)) return refuseEmail('format')
  if (raw.length > EMAIL_MAX + 1) return refuseEmail('too_long')

  const at = raw.indexOf('@')
  if (at < 0 || at !== raw.lastIndexOf('@')) return refuseEmail('format')
  const local = raw.slice(0, at).toLowerCase()
  let domain = raw.slice(at + 1).toLowerCase()
  // "example.com." is example.com written out in full.
  if (domain.endsWith('.')) domain = domain.slice(0, -1)

  if (!local || local.length > EMAIL_LOCAL_MAX) return refuseEmail('local')
  if (!LOCAL_CHARS.test(local) || local.startsWith('.') || local.endsWith('.') || local.includes('..')) return refuseEmail('local')

  const labels = domain.split('.')
  if (!domain || domain.length > 253 || labels.length < 2) return refuseEmail('domain')
  if (!labels.every((label) => DOMAIN_LABEL.test(label))) return refuseEmail('domain')
  // Internationalised names in their ASCII form: the same look-alike domains by another road.
  if (labels.some((label) => label.startsWith('xn--'))) return refuseEmail('non_ascii')
  // A real top-level domain is letters; this also refuses an IP address used as a domain.
  if (!/^[a-z]{2,63}$/.test(labels[labels.length - 1])) return refuseEmail('domain')

  const email = `${local}@${domain}`
  if (email.length > EMAIL_MAX) return refuseEmail('too_long')
  return { ok: true, email, local, domain }
}

const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com']

/**
 * The mailbox an address reaches, for duplicate checks only (never send to this). "" when the
 * value is not a usable address.
 *
 * `plusTagsEverywhere` also drops a "+tag" on domains other than Gmail. It is for one caller,
 * the referral self-check (modules/rewards/rewards.rules.js), where wrongly calling two
 * addresses one person costs a reward at most. It must never decide whether an account exists.
 */
function emailIdentityKey(input, { plusTagsEverywhere = false } = {}) {
  const parsed = normalizeEmail(input)
  if (!parsed.ok) return ''
  if (!GMAIL_DOMAINS.includes(parsed.domain)) {
    const untagged = plusTagsEverywhere ? parsed.local.split('+')[0] : parsed.local
    return untagged ? `${untagged}@${parsed.domain}` : parsed.email
  }
  // Gmail ignores dots and everything from the first "+". Nothing left means it was never a Gmail name.
  const local = parsed.local.split('+')[0].replace(/\./g, '')
  return local ? `${local}@gmail.com` : parsed.email
}

/** True when both values are usable addresses of one mailbox. */
function sameMailbox(a, b) {
  const key = emailIdentityKey(a)
  return Boolean(key) && key === emailIdentityKey(b)
}

/* ── Sign-in ─────────────────────────────────────────────────────────────── */

/**
 * What was typed into the sign-in box:
 *   { kind: 'email', email } | { kind: 'phone', phone } | { kind: 'username', username } | { kind: 'invalid' }
 */
function classifyLoginIdentifier(input) {
  if (typeof input !== 'string') return { kind: 'invalid' }
  const value = input.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '')
  if (!value || value.length > 1000) return { kind: 'invalid' }
  if (value.includes('@')) {
    const email = normalizeEmail(value)
    return email.ok ? { kind: 'email', email: email.email } : { kind: 'invalid' }
  }
  const phone = normalisePhone(value)
  if (phone.ok) return { kind: 'phone', phone: phone.phone }
  // Digits alone are a number or nothing (a landline, a mistyped mobile): never a username.
  if (/^\d+$/.test(value)) return { kind: 'invalid' }
  const name = normalizeUsername(value)
  return name.ok ? { kind: 'username', username: name.username } : { kind: 'invalid' }
}

module.exports = {
  USERNAME_MIN,
  USERNAME_MAX,
  USERNAME_MESSAGES,
  EMAIL_MESSAGES,
  PROTECTED_WORDS,
  RESERVED_WORDS,
  GMAIL_DOMAINS,
  normalizeUsername,
  usernameProblem,
  checkNewUsername,
  isReservedUsername,
  skeleton,
  usernameBase,
  normalizeEmail,
  emailIdentityKey,
  sameMailbox,
  classifyLoginIdentifier,
}
