/*
 * The rules behind every number on the Analytics page. No database and no request
 * object in here, so each rule can be tested on its own (visitTracking.test.js).
 *
 *   Visit           one row with event_type "SCAN": a visitor opening a profile, counted
 *                   once per 30 minutes whatever they reload or however they came back.
 *   Visitor key     a hash that stands for one browser. Nothing that identifies a person
 *                   (IP address, the browser's own visitor ID) is ever stored.
 */
const crypto = require('crypto')
const { deriveKey } = require('../config/secrets')

const MINUTE = 60 * 1000

// Where a visit came from. `unknown` is only ever written by prisma/relabel-scan-sources.js,
// for rows recorded before sources were told apart; a visitor can never send it.
const SOURCES = ['qr', 'nfc', 'link', 'email-sig', 'vcard', 'unknown']
const CLIENT_SOURCES = ['qr', 'nfc', 'link', 'email-sig', 'vcard']
const DEFAULT_SOURCE = 'link'

const SOURCE_LABELS = {
  qr: 'Printed Card QR',
  nfc: 'NFC Tap',
  link: 'Shared Link',
  'email-sig': 'Email Signature',
  vcard: 'Offline Card Link',
  unknown: 'Unclassified',
}

// How long one visitor's repeat of the same thing counts as the same thing.
// CONTACT_EXCHANGE is absent on purpose: every submitted form is a real contact.
const DEDUPE_WINDOW_MS = {
  SCAN: 30 * MINUTE,
  LINK_CLICK: 30 * MINUTE,
  CONTACT_SAVE: 24 * 60 * MINUTE,
}

// Link-preview fetchers and crawlers. They load a page because a link was pasted
// somewhere, not because a person opened it.
const BOT_PATTERN = new RegExp(
  [
    'whatsapp', 'facebookexternalhit', 'facebot', 'linkedinbot', 'twitterbot', 'slackbot',
    'telegrambot', 'discordbot', 'applebot', 'googlebot', 'bingbot',
    'bot', 'crawler', 'spider', 'preview', 'headless',
  ].join('|'),
  'i'
)

/** True for crawlers and link-preview fetchers, and for a request that names no browser at all. */
function isBot(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent.trim() : ''
  if (!ua) return true
  return BOT_PATTERN.test(ua)
}

/** A source a visitor may claim; anything else is a plain shared link. */
function normaliseSource(raw) {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return CLIENT_SOURCES.includes(value) ? value : DEFAULT_SOURCE
}

/** The visitor ID a browser made up for itself: random letters and digits, nothing else. */
function isValidVid(vid) {
  return typeof vid === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(vid)
}

/** The browser without its version numbers, so an overnight update is still the same visitor. */
function normaliseUserAgent(userAgent) {
  return String(userAgent || '')
    .toLowerCase()
    .replace(/\d+([._]\d+)*/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "2026-11": the fallback key changes every month, so it cannot follow anyone for long. */
function monthlySalt(now = new Date()) {
  return new Date(now).toISOString().slice(0, 7)
}

function sha(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 32)
}

// A key of its own: VISITOR_KEY_SECRET when set, otherwise one derived from the server secret
// for this purpose only (config/secrets.js). Never the session-signing key, and never a
// built-in value: with no secret at all this throws.
function trackingSecret() {
  return process.env.VISITOR_KEY_SECRET || deriveKey('visitor-key').toString('hex')
}

/**
 * The only thing stored about who a visitor is.
 *   With a valid visitor ID:  hash(secret + vid)
 *   Without one:              hash(secret + IP + browser family + this month)
 * Neither can be turned back into the IP address or the visitor ID.
 */
function deriveVisitorKey({ vid, ip, userAgent, now = new Date(), secret = trackingSecret() } = {}) {
  if (isValidVid(vid)) return sha(`vid:${secret}:${vid}`)
  return sha(`net:${secret}:${ip || ''}:${normaliseUserAgent(userAgent)}:${monthlySalt(now)}`)
}

/**
 * Whether an event becomes a row.
 *   method, userAgent  from the request
 *   isOwner            a valid sign-in for the profile's owner came with the request
 *   eventType          SCAN | LINK_CLICK | CONTACT_SAVE | CONTACT_EXCHANGE
 *   lastAt             when this visitor last did the same thing on this profile (null: never)
 * Returns { record, reason } where reason is one of
 *   head | bot | owner | duplicate | ok
 */
function decideEvent({ method = 'POST', userAgent, isOwner = false, eventType, lastAt = null, now = new Date() }) {
  if (String(method).toUpperCase() === 'HEAD') return { record: false, reason: 'head' }
  if (isBot(userAgent)) return { record: false, reason: 'bot' }
  if (isOwner) return { record: false, reason: 'owner' }

  const windowMs = DEDUPE_WINDOW_MS[eventType]
  if (windowMs && lastAt) {
    const age = new Date(now).getTime() - new Date(lastAt).getTime()
    if (age < windowMs) return { record: false, reason: 'duplicate' }
  }
  return { record: true, reason: 'ok' }
}

/** The earliest moment a previous row still makes a new one a duplicate, or null when nothing is deduped. */
function dedupeSince(eventType, now = new Date()) {
  const windowMs = DEDUPE_WINDOW_MS[eventType]
  return windowMs ? new Date(new Date(now).getTime() - windowMs) : null
}

module.exports = {
  SOURCES,
  CLIENT_SOURCES,
  DEFAULT_SOURCE,
  SOURCE_LABELS,
  DEDUPE_WINDOW_MS,
  isBot,
  normaliseSource,
  isValidVid,
  normaliseUserAgent,
  monthlySalt,
  deriveVisitorKey,
  decideEvent,
  dedupeSince,
}
