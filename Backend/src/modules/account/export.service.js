/*
 * "Download My Data": one JSON file with everything the account holds, written to the
 * response section by section (rows are read in pages, never all in memory).
 *
 * WHAT IS IN IT is decided by the two tables below and by nothing else:
 *
 *   SECTIONS   one entry per model that is exported: how its rows are found for an account
 *              (`where`), and for EVERY column of that model either a place in `fields`
 *              (exported) or in `omit` with the reason it is left out.
 *   EXCLUDED   models that are tied to an account but are not exported at all, with the reason.
 *
 * export.service.test.js walks the real schema: a model that points at an account and is in
 * neither table, or a column of an exported model that is in neither list, fails the test.
 * So a new table or column cannot slip in (or be forgotten) without a decision being written here.
 *
 * Left out everywhere: secrets (password hash, the two-step secret, token and code hashes,
 * the random tokens visitors hold), internal flags and counters, and other people's private
 * data. What visitors sent the owner (contacts, requests, feedback, inquiries, appointments)
 * IS the owner's data and is included exactly as the owner already sees it in the app.
 */
const prisma = require('../../config/db')
const twoStep = require('./twostep.service')
const notices = require('./account.notices')

const EXPORT_FORMAT = 'qrcard-account-export/1'
const EXPORTS_PER_DAY = 2
const EXPORT_KIND = 'DATA_EXPORT'
const PAGE = 500

const SECRET = 'a secret: never leaves the server'
const INTERNAL = 'internal bookkeeping, not the person\'s data'
const VISITOR_TOKEN = 'the random token the VISITOR holds to follow up their own request'
const FILE = 'the address of a private file; the file itself is downloaded in the app'

const SECTIONS = [
  {
    key: 'account', model: 'User', single: true, where: (id) => ({ id }),
    fields: ['id', 'email', 'phone', 'phone_verified_at', 'username', 'language', 'password_changed_at', 'totp_enabled_at', 'role', 'is_verified', 'created_at', 'updated_at', 'referral_code', 'plan_expires_at'],
    omit: {
      firebase_uid: 'the sign-in provider\'s internal id', password_hash: SECRET, reset_token: SECRET, reset_expires: SECRET,
      totp_secret_enc: SECRET, totp_recovery_hashes: SECRET, totp_last_step: INTERNAL, token_version: INTERNAL, email_key: INTERNAL,
      plan_prompted_at: INTERNAL, is_active: INTERNAL, referred_by_id: 'another account\'s id', plan_id: 'internal id; the plan is named in "plan_purchases"',
      plan_note: 'an administrator\'s internal note',
      username_changed_at: 'never set: a username is permanent',
    },
  },
  {
    key: 'profile', model: 'Profile', single: true, where: (id) => ({ user_id: id }),
    fields: ['full_name', 'job_title', 'company', 'bio', 'phone', 'public_email', 'website', 'address', 'whatsapp', 'viber', 'avatar_url', 'social_links', 'appearance', 'lead_capture_enabled', 'full_name_ne', 'job_title_ne', 'company_ne', 'profile_type', 'privacy', 'business', 'payment_qr_url', 'student', 'cv_url', 'brochure_url', 'career', 'date_of_birth', 'gender', 'event_mode', 'follow_up_days', 'notification_prefs', 'qr_design', 'is_public', 'completeness_score', 'created_at', 'updated_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, verification: 'holds code hashes; the verified addresses are in "email_verifications"', draft: 'unsaved edits, kept only until they are published or discarded', draft_updated_at: INTERNAL, onboarding: 'how far through the first-run guide this account is; internal UI state' },
  },
  {
    key: 'links', model: 'ProfileLink', where: (id) => ({ user_id: id }),
    fields: ['id', 'title', 'url', 'icon', 'position', 'active', 'clicks', 'created_at', 'updated_at'], omit: { user_id: INTERNAL },
  },
  {
    key: 'qr_codes', model: 'QRCode', where: (id) => ({ user_id: id }),
    fields: ['type', 'vcard_content', 'scan_count', 'created_at', 'updated_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, qr_data_url: 'a picture made from the address or the vCard, which are included; download it on the QR Codes page' },
  },
  {
    key: 'cards', model: 'UserCard', where: (id) => ({ user_id: id }),
    fields: ['id', 'label', 'username', 'name', 'title', 'company', 'theme', 'accent', 'is_primary', 'content', 'is_active', 'scans', 'contacts', 'created_at', 'updated_at'], omit: { user_id: INTERNAL },
  },
  {
    key: 'contacts', model: 'Contact', where: (id) => ({ user_id: id }),
    fields: ['id', 'name', 'role', 'company', 'email', 'phone', 'source', 'tags', 'note', 'is_new', 'met_at', 'met_on', 'follow_up_at', 'follow_up_done', 'created_at', 'updated_at'],
    omit: { user_id: INTERNAL, saved_user_id: 'another account\'s id' },
  },
  {
    key: 'visits', model: 'ScanEvent', where: (id) => ({ user_id: id }),
    fields: ['event_type', 'link_id', 'source', 'device', 'city', 'created_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, ip_hash: 'derived from the visitor\'s network address', visitor_key: 'identifies the visitor\'s browser', user_agent: 'the visitor\'s browser details' },
  },
  {
    key: 'orders', model: 'PrintingOrder', where: (id) => ({ user_id: id }),
    fields: ['id', 'design_config', 'qr_type', 'quantity', 'status', 'notes', 'profile_snapshot', 'total_amount', 'payment_method', 'payment_status', 'paid_at', 'payment_proof_at', 'delivery_zone', 'delivery_city', 'delivery_landmark', 'courier_name', 'tracking_number', 'buyer_company', 'buyer_pan', 'coupon_code', 'coupon_discount', 'credit_used', 'team_id', 'team_members', 'reorder_of', 'refunded_at', 'refund_amount', 'refund_note', 'created_at', 'updated_at'],
    omit: { user_id: INTERNAL, vendor_id: 'which print shop made it is internal', print_file_url: FILE, payment_proof_url: FILE, refunded_by: 'the administrator who made the refund' },
  },
  {
    key: 'payments', model: 'Payment', where: (id) => ({ user_id: id }),
    fields: ['id', 'order_id', 'plan_purchase_id', 'provider', 'amount', 'status', 'reference', 'provider_ref', 'test_mode', 'paid_at', 'created_at', 'updated_at'],
    omit: { user_id: INTERNAL, provider_response: 'the payment provider\'s raw answer' },
  },
  {
    key: 'plan_purchases', model: 'PlanPurchase', where: (id) => ({ user_id: id }),
    fields: ['id', 'months', 'amount', 'plan_name', 'unit_price', 'status', 'payment_method', 'paid_at', 'starts_at', 'ends_at', 'payment_proof_at', 'team_id', 'seats', 'billing_period', 'kind', 'list_amount', 'proration_credit', 'coupon_code', 'coupon_discount', 'credit_used', 'refunded_amount', 'refunded_at', 'refund_note', 'created_at', 'updated_at'],
    omit: { user_id: INTERNAL, plan_id: 'internal id; the plan\'s name is included', payment_proof_url: FILE, refunded_by: 'the administrator who made the refund' },
  },
  {
    key: 'coupon_uses', model: 'CouponRedemption', where: (id) => ({ user_id: id }),
    fields: ['order_id', 'plan_purchase_id', 'amount', 'created_at'], omit: { id: INTERNAL, user_id: INTERNAL, coupon_id: 'internal id; the code is on the order or the purchase' },
  },
  {
    key: 'credits', model: 'Credit', where: (id) => ({ user_id: id }),
    fields: ['id', 'amount', 'reason', 'order_id', 'plan_purchase_id', 'note', 'created_at'], omit: { user_id: INTERNAL, source_user_id: 'another account\'s id' },
  },
  {
    key: 'usage', model: 'UsageCounter', where: (id) => ({ user_id: id }),
    fields: ['feature', 'period', 'count', 'updated_at'], omit: { id: INTERNAL, user_id: INTERNAL },
  },
  {
    key: 'teams_owned', model: 'Team', where: (id) => ({ owner_id: id }),
    fields: ['id', 'name', 'slug', 'plan', 'plan_expires_at', 'seat_limit', 'kind', 'public_verify', 'brand_color', 'logo_url', 'locked_fields', 'template_config', 'created_at', 'updated_at'],
    omit: { owner_id: INTERNAL, plan_id: 'internal id' },
  },
  {
    key: 'team_memberships', model: 'TeamMember', where: (id) => ({ user_id: id }),
    fields: ['team_id', 'name', 'email', 'job_title', 'role', 'status', 'card_slug', 'invited_at', 'joined_at', 'member_no', 'valid_until', 'created_at', 'updated_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, invite_token_hash: SECRET, invite_expires: INTERNAL, verify_code: 'the public code printed on the ID; shown in the app' },
  },
  {
    key: 'access_requests', model: 'AccessRequest', where: (id) => ({ user_id: id }),
    fields: ['id', 'name', 'contact', 'message', 'status', 'kind', 'created_at', 'decided_at'], omit: { user_id: INTERNAL, token: VISITOR_TOKEN },
  },
  {
    key: 'appointments', model: 'Appointment', where: (id) => ({ user_id: id }),
    fields: ['id', 'name', 'phone', 'email', 'service', 'preferred_at', 'note', 'status', 'proposed_at', 'owner_note', 'created_at', 'decided_at'], omit: { user_id: INTERNAL, token: VISITOR_TOKEN },
  },
  {
    key: 'feedback', model: 'Feedback', where: (id) => ({ user_id: id }),
    fields: ['id', 'rating', 'comment', 'name', 'contact', 'is_read', 'may_publish', 'is_published', 'display_name', 'published_at', 'created_at'], omit: { user_id: INTERNAL },
  },
  {
    key: 'inquiries', model: 'Inquiry', where: (id) => ({ user_id: id }),
    fields: ['id', 'name', 'contact', 'answers', 'status', 'owner_note', 'is_read', 'created_at', 'updated_at'], omit: { user_id: INTERNAL },
  },
  {
    key: 'queues', model: 'Queue', where: (id) => ({ user_id: id }),
    fields: ['id', 'name', 'is_open', 'note', 'minutes_per_person', 'max_waiting', 'created_at', 'updated_at'], omit: { user_id: INTERNAL },
  },
  {
    key: 'notifications', model: 'Notification', where: (id) => ({ user_id: id, type: { not: 'DISMISSED' } }),
    fields: ['type', 'title', 'body', 'link', 'read_at', 'created_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, data: INTERNAL, dedupe_key: INTERNAL, emailed_at: INTERNAL },
  },
  {
    key: 'email_verifications', model: 'EmailVerification', where: (id) => ({ user_id: id }),
    fields: ['email', 'kind', 'created_at'], omit: { id: INTERNAL, user_id: INTERNAL, code_hash: SECRET, expires_at: INTERNAL, attempts: INTERNAL },
  },
  {
    key: 'messages_to_qrcard', model: 'SiteMessage', where: (id) => ({ user_id: id }),
    fields: ['name', 'contact', 'topic', 'message', 'status', 'created_at'],
    omit: { id: INTERNAL, user_id: INTERNAL, admin_note: 'QRCard staff\'s internal note', handled_by: 'the administrator who answered', handled_at: INTERNAL, updated_at: INTERNAL },
  },
  {
    key: 'blog_posts_written', model: 'BlogPost', where: (id) => ({ author_id: id }),
    fields: ['slug', 'title', 'title_ne', 'excerpt', 'excerpt_ne', 'body', 'body_ne', 'cover_url', 'tags', 'status', 'published_at', 'created_at', 'updated_at'], omit: { id: INTERNAL, author_id: INTERNAL },
  },
  {
    // A pending change of email address. Never a sign-in
    // challenge or an attempt counter (those are other kinds of the same table).
    key: 'identity_changes', model: 'IdentityChange', where: (id) => ({ user_id: id, kind: 'EMAIL' }),
    fields: ['kind', 'new_value', 'expires_at', 'created_at'], omit: { id: INTERNAL, user_id: INTERNAL, token_hash: SECRET },
  },
]

/** Models tied to an account that are not exported, and why. */
const EXCLUDED = {
  Plan: 'the price list, not the account\'s data; the account\'s own purchases are in "plan_purchases"',
  AdminAuditLog: 'the record of what administrators did (actor_id is the administrator). Not shown to customers; kept for the security of the service.',
  OrderEvent: 'has no account column of its own: an order\'s history lines, which include internal notes. The order itself, with its status and dates, is in "orders".',
}

/** For the test: every model of the schema that points at an account, by a relation or by a column name. */
const ACCOUNT_COLUMN = /^(user_id|owner_id|author_id|actor_id|saved_user_id|source_user_id|referred_by_id|handled_by|refunded_by)$/
function accountLinkedModels(dmmf = require('@prisma/client').Prisma.dmmf) {
  return dmmf.datamodel.models
    .filter((model) => model.name === 'User' || model.fields.some((field) => field.type === 'User' || ACCOUNT_COLUMN.test(field.name)))
    .map((model) => model.name)
}

const delegate = (model) => prisma[model.charAt(0).toLowerCase() + model.slice(1)]
const selectOf = (section) => Object.fromEntries(section.fields.map((field) => [field, true]))

/** Only the listed fields, whatever the row holds. */
function pick(row, fields) {
  const out = {}
  for (const field of fields) if (row && row[field] !== undefined) out[field] = row[field]
  return out
}

/** Rows of one section for one account, a page at a time. */
async function* rowsOf(section, userId) {
  const model = delegate(section.model)
  if (section.single) {
    const row = await model.findFirst({ where: section.where(userId), select: selectOf(section) })
    if (row) yield pick(row, section.fields)
    return
  }
  let skip = 0
  for (;;) {
    const rows = await model.findMany({
      where: section.where(userId),
      // Read by id (stable under paging); the id itself is only kept where it is listed.
      select: { ...selectOf(section), id: true },
      orderBy: { id: 'asc' },
      skip,
      take: PAGE,
    })
    for (const row of rows) yield pick(row, section.fields)
    if (rows.length < PAGE) return
    skip += rows.length
  }
}

/** `qrcard-data-20260131.json`: fixed shape, nothing from the account in it. */
const exportFilename = (now = new Date()) => `qrcard-data-${new Date(now).toISOString().slice(0, 10).replace(/-/g, '')}.json`

function refuse(status, code, message, extra = {}) {
  const err = new Error(message)
  err.status = status
  err.code = code
  Object.assign(err, extra)
  return err
}

/**
 * Checks the owner (password, and the code with two-step sign-in) and the daily limit, and
 * records this download. Throws before anything is written to the response.
 */
async function authorizeExport(userId, given, { now = Date.now() } = {}) {
  const { user } = await twoStep.proveOwner(userId, given)
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`qrcard:export:${userId}`}))::text AS locked`
    await tx.identityChange.deleteMany({ where: { user_id: userId, kind: EXPORT_KIND, expires_at: { lte: new Date(now) } } })
    const recent = await tx.identityChange.findMany({ where: { user_id: userId, kind: EXPORT_KIND }, orderBy: { expires_at: 'asc' } })
    if (recent.length >= EXPORTS_PER_DAY) {
      const retryAfter = Math.max(1, Math.ceil((recent[0].expires_at.getTime() - now) / 1000))
      throw refuse(429, 'EXPORT_LIMIT', `Your data can be downloaded ${EXPORTS_PER_DAY} times a day. Try again later.`, { retry_after: retryAfter })
    }
    await tx.identityChange.create({ data: { user_id: userId, kind: EXPORT_KIND, new_value: 'export', token_hash: 'none', expires_at: new Date(now + 24 * 60 * 60 * 1000) } })
  })
  return user
}

/**
 * Writes the file to `out` (anything with write()). → { counts }.
 * The summary comes first so a person opening the file reads what it is before the data.
 */
async function writeExport(out, userId, { now = new Date() } = {}) {
  const counts = {}
  for (const section of SECTIONS) {
    counts[section.key] = await delegate(section.model).count({ where: section.where(userId) })
  }
  const summary = {
    what_this_is: 'A copy of the data your QRCard account holds, made because you asked for it in Settings.',
    how_to_read: 'This is a JSON file: it opens in any text editor or browser. "sections" lists each part under "data" with how many entries it has.',
    amounts: 'Money is in paisa (100 paisa = Rs. 1).',
    not_included: [
      'Passwords, sign-in secrets, security codes and their hashes.',
      'Pictures and files (your photo, print files, payment slips, QR images): the file addresses are listed where they are yours to open; download the files in the app.',
      'Tokens that belong to your visitors, and other accounts\' ids.',
      'QRCard\'s internal notes and records.',
    ],
    sections: SECTIONS.map((section) => ({ name: section.key, entries: counts[section.key] })),
  }
  out.write(`{\n"format": ${JSON.stringify(EXPORT_FORMAT)},\n"generated_at": ${JSON.stringify(new Date(now).toISOString())},\n"summary": ${JSON.stringify(summary, null, 1)},\n"data": {`)
  let firstSection = true
  for (const section of SECTIONS) {
    out.write(`${firstSection ? '' : ','}\n${JSON.stringify(section.key)}: `)
    firstSection = false
    if (section.single) {
      let value = null
      for await (const row of rowsOf(section, userId)) value = row
      out.write(JSON.stringify(value))
      continue
    }
    out.write('[')
    let first = true
    for await (const row of rowsOf(section, userId)) {
      out.write(`${first ? '' : ','}\n${JSON.stringify(row)}`)
      first = false
    }
    out.write(first ? ']' : '\n]')
  }
  out.write('\n}\n}\n')
  return { counts }
}

/** The whole export as an object (for tests and small accounts). */
async function buildExport(userId, options) {
  const chunks = []
  await writeExport({ write: (chunk) => chunks.push(chunk) }, userId, options)
  return JSON.parse(chunks.join(''))
}

const tellExported = (user) => notices.tell(user, 'data_exported')

module.exports = {
  EXPORT_FORMAT,
  EXPORTS_PER_DAY,
  EXPORT_KIND,
  SECTIONS,
  EXCLUDED,
  accountLinkedModels,
  exportFilename,
  authorizeExport,
  writeExport,
  buildExport,
  tellExported,
}
