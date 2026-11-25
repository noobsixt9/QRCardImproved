const { PRIVACY_DEFAULT, readPrivacy } = require('./profile.privacy')

/*
 * Draft and publish. A profile's `draft` column holds only the content fields
 * that differ from what is live; nothing in it is public until it is published.
 * Everything here is pure, so it can be tested without a database.
 */

// The profile's content. Uploads, event mode, is_public, lead capture and
// follow-up days are saved live and never go through a draft.
const DRAFT_FIELDS = [
  'full_name', 'job_title', 'company', 'bio', 'phone', 'whatsapp', 'viber', 'public_email', 'website', 'address',
  'social_links', 'full_name_ne', 'job_title_ne', 'company_ne',
  'profile_type', 'privacy', 'business', 'student', 'appearance', 'career',
]

const isPlainObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isEmpty = (v) => v === null || v === undefined || v === ''

// A WhatsApp or Viber number as it is stored: spaces, dashes and brackets go,
// and a Nepali mobile typed without its country code (10 digits starting 97 or
// 98, with or without a leading 977) gains +977. Null when there is nothing,
// undefined when it is not a phone number.
function normalizeMessengerNumber(v) {
  if (v === null || v === undefined) return null
  const t = String(v).replace(/[\s\-().]/g, '')
  if (t === '') return null
  if (!/^\+?\d{7,15}$/.test(t)) return undefined
  if (t.startsWith('+')) return t
  if (/^9[78]\d{8}$/.test(t)) return `+977${t}`
  if (/^9779[78]\d{8}$/.test(t)) return `+${t}`
  return t
}

function normalizeUrl(v) {
  if (!v || v.trim() === '') return null
  const t = v.trim()
  if (t.startsWith('http://') || t.startsWith('https://')) return t
  return `https://${t}`
}

// What a validated update turns into before it is stored: empty strings become
// null and partial URLs gain https://. Live saves and drafts share it, so a
// drafted value compares equal to the same value once it is live.
function normalizeProfileInput(data) {
  const payload = { ...data }

  if ('website' in payload) payload.website = normalizeUrl(payload.website)
  if ('public_email' in payload && payload.public_email === '') payload.public_email = null
  if ('phone'   in payload && payload.phone   === '') payload.phone   = null
  if ('address' in payload && payload.address === '') payload.address = null
  for (const key of ['whatsapp', 'viber']) {
    // Already validated by the schema; anything unreadable is stored as nothing.
    if (key in payload && payload[key] !== undefined) payload[key] = normalizeMessengerNumber(payload[key]) ?? null
  }
  if ('bio'     in payload && payload.bio     === '') payload.bio     = null

  if (payload.social_links && typeof payload.social_links === 'object') {
    payload.social_links = Object.fromEntries(
      Object.entries(payload.social_links).map(([k, v]) => [k, normalizeUrl(v)])
    )
  }

  return payload
}

// Deep comparison in which null, undefined and "" all mean "nothing there",
// and a missing key equals an empty one.
function sameValue(a, b) {
  if (isEmpty(a) && isEmpty(b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = Array.isArray(a) ? a : isEmpty(a) ? [] : null
    const right = Array.isArray(b) ? b : isEmpty(b) ? [] : null
    if (!left || !right || left.length !== right.length) return false
    return left.every((item, i) => sameValue(item, right[i]))
  }
  if (isPlainObject(a) || isPlainObject(b)) {
    const left = isPlainObject(a) ? a : isEmpty(a) ? {} : null
    const right = isPlainObject(b) ? b : isEmpty(b) ? {} : null
    if (!left || !right) return false
    const keys = new Set([...Object.keys(left), ...Object.keys(right)])
    for (const key of keys) if (!sameValue(left[key], right[key])) return false
    return true
  }
  return a === b
}

// The live value a drafted field is compared with. Stored privacy may be missing or partial.
function liveValue(profile, key) {
  if (key === 'privacy') return readPrivacy(profile)
  return profile?.[key]
}

// Keeps only the drafted fields that still differ from the live profile. Null when none do.
function pruneDraft(profile, draft) {
  if (!isPlainObject(draft)) return null
  const out = {}
  for (const key of DRAFT_FIELDS) {
    if (!(key in draft)) continue
    if (!sameValue(draft[key], liveValue(profile, key))) out[key] = draft[key]
  }
  return Object.keys(out).length ? out : null
}

// Adds validated fields to the stored draft. Returns the new draft, or null when
// every drafted value now matches what is live.
function mergeDraft(profile, patch) {
  const current = isPlainObject(profile?.draft) ? profile.draft : {}
  const incoming = normalizeProfileInput(patch)
  const next = { ...current }

  for (const key of DRAFT_FIELDS) {
    if (!(key in incoming) || incoming[key] === undefined) continue
    if (key === 'privacy') {
      // Always a full object, so one key never resets the others when it is published.
      next.privacy = incoming.privacy === null
        ? { ...PRIVACY_DEFAULT }
        : { ...readPrivacy(profile), ...(isPlainObject(current.privacy) ? current.privacy : {}), ...incoming.privacy }
    } else {
      next[key] = incoming[key]
    }
  }

  return pruneDraft(profile, next)
}

// The profile as it would be once the draft is published.
function applyDraft(profile, draft) {
  const pending = pruneDraft(profile, draft === undefined ? profile?.draft : draft)
  return pending ? { ...profile, ...pending } : { ...profile }
}

// Body keys that cannot go into a draft.
function nonDraftableKeys(body) {
  return Object.keys(isPlainObject(body) ? body : {}).filter((key) => !DRAFT_FIELDS.includes(key))
}

module.exports = {
  DRAFT_FIELDS,
  normalizeUrl,
  normalizeMessengerNumber,
  normalizeProfileInput,
  sameValue,
  pruneDraft,
  mergeDraft,
  applyDraft,
  nonDraftableKeys,
}
