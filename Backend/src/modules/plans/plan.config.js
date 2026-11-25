/*
 * Plans: everything the system understands about them. An ACCOUNT plan is what an individual
 * account is on; PRODUCT and TEAM entries exist for the landing page's pricing section only
 * (a team's own plan is a separate thing and lives in the Teams module).
 *
 * The admin screen is generated from this file, and a plan can only store the keys listed
 * here, so adding a limit or a switch means adding it here AND wiring a guard for it
 * (plan.guard.js). Do not list a switch for a feature that does not exist.
 */
const { MAX_GALLERY } = require('../profile/profile.media')
const { MAX_NOTICES, MAX_BRANCHES } = require('../profile/profile.bizinfo')

/**
 * kind 'counter': uses per calendar month (Nepal time). null = no limit.
 * kind 'cap': how many of something an account may keep. `ceiling` is the most the product
 * itself allows (the profile schemas refuse more); a plan may lower it, never raise it.
 * null = the system ceiling. A cap with `ceiling: null` has no system maximum.
 */
const LIMITS = [
  { key: 'ai_bio', kind: 'counter', label: 'AI Bio Writer', unit: 'bios per month', description: 'Bios written by the AI bio writer in a calendar month.' },
  { key: 'ai_followup', kind: 'counter', label: 'AI Follow-Up Writer', unit: 'messages per month', description: 'Follow-up messages written by AI in a calendar month. Over the allowance, the built-in template is used instead.' },
  { key: 'card_scan', kind: 'counter', label: 'Paper Card Scanner', unit: 'scans per month', description: 'Paper visiting cards read from a photo in a calendar month.' },
  { key: 'gallery_photos', kind: 'cap', ceiling: MAX_GALLERY, label: 'Gallery Photos', unit: 'photos', description: 'Photos in a business profile gallery.' },
  { key: 'links', kind: 'cap', ceiling: null, label: 'Custom Links', unit: 'links', description: 'Custom links on the Links page. The product has no maximum of its own.' },
  { key: 'branches', kind: 'cap', ceiling: MAX_BRANCHES, label: 'Branches', unit: 'branches', description: 'Branches listed on a business profile.' },
  { key: 'notices', kind: 'cap', ceiling: MAX_NOTICES, label: 'Offers And Notices', unit: 'notices', description: 'Offers and notices shown on a business profile.' },
]

/**
 * Switches. `enforced_on` says where the server refuses the feature when it is off, so the
 * admin screen can be honest about switches the server cannot enforce.
 */
const FEATURES = [
  { key: 'appointments', label: 'Appointment Requests', description: 'Visitors can ask a business for an appointment.', enforced_on: 'server' },
  { key: 'private_feedback', label: 'Private Feedback', description: 'Visitors can leave private feedback for a business.', enforced_on: 'server' },
  { key: 'brochure_pdf', label: 'Brochure PDF', description: 'A business can upload a PDF menu or brochure.', enforced_on: 'server' },
  { key: 'event_badges', label: 'Event Badges', description: 'Printable event badges from the Share page.', enforced_on: 'app' },
  { key: 'counter_stand', label: 'Counter Stand', description: 'Printable counter stand from the Share page.', enforced_on: 'app' },
  { key: 'contacts_export', label: 'Contacts Export', description: 'Download contacts as a CSV file.', enforced_on: 'app' },
]

const COUNTER_KEYS = LIMITS.filter((l) => l.kind === 'counter').map((l) => l.key)
const CAP_KEYS = LIMITS.filter((l) => l.kind === 'cap').map((l) => l.key)
const FEATURE_KEYS = FEATURES.map((f) => f.key)

// The most a monthly allowance or an uncapped cap can be set to: a typing-mistake guard, not a product rule.
const MAX_COUNTER = 100000
const MAX_OPEN_CAP = 1000

const TIME_ZONE = 'Asia/Kathmandu'
// Nepal is UTC+05:45 all year (no daylight saving).
const NEPAL_OFFSET_MS = (5 * 60 + 45) * 60 * 1000

/** Limits are counted always, and refused only when this is on. Read on every request. */
const enforcing = () => ['1', 'true', 'on', 'yes'].includes(String(process.env.ENFORCE_PLAN_LIMITS || '').trim().toLowerCase())

/*
 * ── What an entry is, and how it reads on the landing page's pricing section ──
 *
 * ACCOUNT  a plan an account can be on: assignable, can be the default, carries limits and switches.
 * PRODUCT  something bought once (a print pack). Pricing section only.
 * TEAM     a team tier. Pricing section only (a team's own plan is set in the Teams module).
 */
const KINDS = [
  { key: 'ACCOUNT', label: 'Account Plan', plural: 'Account Plans', description: 'A plan an account is on. It can be assigned, can be the default, and carries the allowances, caps and switches.' },
  { key: 'PRODUCT', label: 'Product', plural: 'Products', description: 'Something bought once, such as a print pack. Shown on the pricing section only: it cannot be assigned and has no limits.' },
  { key: 'TEAM', label: 'Team Tier', plural: 'Team Tiers', description: 'A team tier for the Teams & Business tab of the pricing section. Shown there only: a team\'s real plan is set on the Teams page.' },
]
const KIND_KEYS = KINDS.map((k) => k.key)

/** How the price is worded on the pricing section. */
const BILLINGS = [
  { key: 'FREE', label: 'Free', wording: 'Rs. 0 / forever' },
  { key: 'ONE_TIME', label: 'One-Time', wording: 'price / one-time' },
  { key: 'MONTHLY', label: 'Monthly', wording: 'price / per month' },
  { key: 'PER_MEMBER', label: 'Per Member', wording: 'price / member / month' },
  { key: 'CUSTOM', label: 'Custom', wording: '"Custom", no figure' },
]
const BILLING_KEYS = BILLINGS.map((b) => b.key)

const BADGES = [
  { key: 'BEST_VALUE', label: 'Best Value' },
  { key: 'COMING_SOON', label: 'Coming Soon' },
]
const BADGE_KEYS = BADGES.map((b) => b.key)

/** The most the landing page text may hold (plan.rules.js validates against these). */
const MARKETING_MAX = { name: 60, description: 160, feature: 80, features: 8, cta: 40, href: 120 }

/** Where a pricing card's button may lead: in-app paths only. The dialog offers these and a free in-app path. */
const CTA_TARGETS = [
  { href: '/register', label: 'Sign Up' },
  { href: '/printing-order', label: 'Order Cards' },
  { href: '/', label: 'Contact' },
]

module.exports = {
  LIMITS,
  FEATURES,
  COUNTER_KEYS,
  CAP_KEYS,
  FEATURE_KEYS,
  MAX_COUNTER,
  MAX_OPEN_CAP,
  TIME_ZONE,
  NEPAL_OFFSET_MS,
  KINDS,
  KIND_KEYS,
  BILLINGS,
  BILLING_KEYS,
  BADGES,
  BADGE_KEYS,
  MARKETING_MAX,
  CTA_TARGETS,
  enforcing,
}
