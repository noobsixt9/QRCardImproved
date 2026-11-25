/*
 * Appointment requests: a visitor asks a business for a time, the owner confirms, declines
 * or suggests another time, and the visitor follows it with the token kept in their browser.
 * What is allowed when is decided by the pure rules in appointment.rules.js.
 */
const crypto = require('crypto')
const prisma = require('../../config/db')
const mailService = require('../../utils/mailService')
const templates = require('../../utils/emailTemplates')
const { notify } = require('../notifications/notification.service')
const { appointmentRequested, appointmentAnswered } = require('../notifications/notification.content')
const rules = require('./appointment.rules')
const { findPublicOwner, businessName } = require('./public-owner')

const { ruleError } = rules
const TOKEN_PATTERN = /^[a-f0-9]{32,128}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const LIST_LIMIT = 500
const GROUPS = ['pending', 'upcoming', 'past']

const notFound = () => ruleError(404, 'not_found', 'Request not found')

/* ── What each side is shown ─────────────────────────────────────────────── */

/** For the owner. The token stays with the visitor; the owner never needs it. */
function presentForOwner(row, now = new Date()) {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email || '',
    service: row.service || '',
    preferred_at: row.preferred_at,
    note: row.note || '',
    status: row.status,
    proposed_at: row.proposed_at,
    owner_note: row.owner_note || '',
    created_at: row.created_at,
    decided_at: row.decided_at,
    group: rules.groupOf(row, now),
    actions: rules.allowedActions(row.status, 'owner'),
  }
}

/** For the visitor holding the token: the state of their own request, nothing else. */
function presentForVisitor(row) {
  return {
    status: row.status,
    service: row.service || '',
    preferred_at: row.preferred_at,
    proposed_at: row.proposed_at,
    owner_note: row.owner_note || '',
    created_at: row.created_at,
    actions: rules.allowedActions(row.status, 'visitor'),
  }
}

/* ── Email to the visitor (only when they left an address) ───────────────── */

// The visitor's status page is a public page of the business's profile: the site address.
const siteUrl = () => require('../../config/surfaces').surfaceUrl('site')

/**
 * Tells the visitor what the owner decided. Never throws: a failed or skipped email leaves
 * the decision as it is. With NOTIFY_EMAIL_DRY_RUN=1 the email is built and logged, not sent.
 */
async function emailVisitor(appointment, kind, owner) {
  try {
    if (!appointment.email) return { sent: false, reason: 'no_email' }
    const dryRun = process.env.NOTIFY_EMAIL_DRY_RUN === '1'
    if (!require('../../config/mailer').isEmailConfigured() && !dryRun) return { sent: false, reason: 'not_configured' }

    const base = siteUrl()
    const email = templates.appointmentVisitorEmail({
      kind,
      businessName: businessName(owner),
      visitorName: appointment.name,
      service: appointment.service || '',
      when: rules.formatNepalTime(appointment.preferred_at),
      proposedWhen: appointment.proposed_at ? rules.formatNepalTime(appointment.proposed_at) : '',
      note: appointment.owner_note || '',
      // Opens the business's page with the request attached, so it also works on another device.
      url: base ? `${base}/u/${encodeURIComponent(owner.username)}?appointment=${appointment.token}` : null,
    })
    if (!email) return { sent: false, reason: 'no_template' }

    if (dryRun) {
      console.log(`[appointments] dry run, not sent: to the visitor, subject "${email.subject}", ${email.html.length} characters`)
      return { sent: false, reason: 'dry_run', ...email }
    }
    return await mailService.sendEmail({ to: appointment.email, subject: email.subject, html: email.html })
  } catch (err) {
    console.error('[appointments] email to the visitor failed:', err.message)
    return { sent: false, reason: 'error' }
  }
}

/* ── Visitor side ────────────────────────────────────────────────────────── */

async function findBusiness(username) {
  const user = await findPublicOwner(username)
  if (!rules.acceptsAppointments(user.profile)) {
    throw ruleError(403, 'not_accepting', 'This profile does not take appointment requests')
  }
  return user
}

async function createAppointment(username, data, now = new Date()) {
  const user = await findBusiness(username)
  const settings = rules.readAppointmentSettings(user.profile.business)

  // With a list of services, the request names one of them; without one, none is stored.
  let service = null
  if (settings.services.length) {
    service = settings.services.find((name) => name.toLowerCase() === String(data.service || '').toLowerCase()) || null
    if (!service) throw ruleError(400, 'service_required', 'Choose one of the listed services')
  }

  const preferredAt = rules.checkTime(data.preferred_at, now)
  const contact = rules.phoneKey(data.phone)
  const token = crypto.randomBytes(24).toString('hex')

  const appointment = await prisma.$transaction(async (tx) => {
    // Two requests for one profile are checked one after the other, so the limits below hold.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`appointment:${user.id}`}, 0))`

    const waiting = await tx.appointment.findMany({
      where: { user_id: user.id, status: { in: ['PENDING', 'PROPOSED', 'CONFIRMED'] }, OR: [{ status: { not: 'CONFIRMED' } }, { preferred_at: preferredAt }] },
      select: { phone: true, preferred_at: true, service: true, status: true },
      take: rules.MAX_OPEN_PER_PROFILE + 50,
    })
    const open = waiting.filter((row) => rules.OPEN_STATUSES.includes(row.status))
    const mine = waiting.filter((row) => rules.phoneKey(row.phone) === contact)

    const repeat = mine.some((row) =>
      new Date(row.preferred_at).getTime() === preferredAt.getTime() && (row.service || null) === service)
    if (repeat) throw ruleError(409, 'duplicate', 'You have already sent this request. The business will get back to you')

    if (mine.filter((row) => rules.OPEN_STATUSES.includes(row.status)).length >= rules.MAX_OPEN_PER_CONTACT) {
      throw ruleError(429, 'too_many_open', 'You already have requests waiting for an answer here. Please wait for a reply')
    }
    if (open.length >= rules.MAX_OPEN_PER_PROFILE) {
      throw ruleError(429, 'profile_full', 'This business has too many open requests. Please try again later')
    }

    return tx.appointment.create({
      data: {
        user_id: user.id,
        name: data.name,
        phone: data.phone,
        email: data.email || null,
        service,
        preferred_at: preferredAt,
        note: data.note || null,
        token,
      },
    })
  })

  // Tells the owner (bell, and email if they have it on). Never throws and is not waited for.
  notify(user.id, appointmentRequested(appointment))
  return { token, ...presentForVisitor(appointment) }
}

async function findByToken(username, token) {
  const user = await findPublicOwner(username)
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) throw notFound()
  // Scoped to the owner, so a token from one profile is worthless on another.
  const appointment = await prisma.appointment.findFirst({ where: { token, user_id: user.id } })
  if (!appointment) throw notFound()
  return { user, appointment }
}

async function getAppointmentStatus(username, token) {
  const { appointment } = await findByToken(username, token)
  return presentForVisitor(appointment)
}

/** Writes a change only if the status is still the one it was worked out from. */
async function applyChange(appointment, change) {
  const result = await prisma.appointment.updateMany({
    where: { id: appointment.id, status: appointment.status },
    data: change,
  })
  if (!result.count) throw ruleError(409, 'changed', 'This request was just changed. Reload and try again')
  return { ...appointment, ...change }
}

/** The visitor's answer with their token: accept or decline a suggested time, or cancel. */
async function answerAsVisitor(username, token, action, now = new Date()) {
  const { user, appointment } = await findByToken(username, token)
  const updated = await applyChange(appointment, rules.transition(appointment, 'visitor', action, {}, now))
  // `action` is what they did; the notification says it in the owner's words.
  const answer = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'cancelled'
  notify(user.id, appointmentAnswered(updated, answer, now))
  return presentForVisitor(updated)
}

/* ── Owner side ──────────────────────────────────────────────────────────── */

async function listAppointments(userId, query = {}, now = new Date()) {
  const [rows, owner] = await Promise.all([
    prisma.appointment.findMany({
      where: { user_id: userId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: LIST_LIMIT,
    }),
    prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, profile: { select: { profile_type: true, business: true, company: true, full_name: true } } },
    }),
  ])
  const profile = owner?.profile
  const all = rows.map((row) => presentForOwner(row, now))
  const counts = Object.fromEntries(GROUPS.map((group) => [group, all.filter((item) => item.group === group).length]))
  const filter = GROUPS.includes(query.filter) ? query.filter : null
  return {
    items: filter ? all.filter((item) => item.group === filter) : all,
    counts,
    // What the owner's WhatsApp message to a customer signs off with.
    business_name: businessName(owner),
    is_business: profile?.profile_type === 'BUSINESS',
    enabled: rules.acceptsAppointments(profile),
  }
}

async function findOwn(userId, id) {
  // Anything that is not an id or is not theirs gets the same answer.
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound()
  const appointment = await prisma.appointment.findFirst({ where: { id, user_id: userId } })
  if (!appointment) throw notFound()
  return appointment
}

const VISITOR_EMAIL_FOR = { confirm: 'confirmed', decline: 'declined', propose: 'proposed' }

/** The owner confirms, declines or suggests another time: body is { action, proposed_at, note }. */
async function decideAppointment(userId, id, body, now = new Date()) {
  const appointment = await findOwn(userId, id)
  const change = rules.transition(appointment, 'owner', body.action, { proposed_at: body.proposed_at, note: body.note }, now)
  const updated = await applyChange(appointment, change)

  if (updated.email) {
    const owner = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, profile: { select: { company: true, full_name: true } } },
    })
    // Not waited for: the owner's click should not hang on the mail service.
    setImmediate(() => { emailVisitor(updated, VISITOR_EMAIL_FOR[body.action], owner) })
  }
  return presentForOwner(updated, now)
}

/** Removes a request that is over. One that is still waiting or ahead must be answered first. */
async function deleteAppointment(userId, id, now = new Date()) {
  const appointment = await findOwn(userId, id)
  if (rules.groupOf(appointment, now) !== 'past') {
    throw ruleError(409, 'still_open', 'Decline this request before removing it, so the customer is told')
  }
  await prisma.appointment.deleteMany({ where: { id: appointment.id, user_id: userId } })
}

/** The numbers behind the sidebar badge, and which of the two features are switched on. */
async function requestsSummary(userId, now = new Date()) {
  const [pending, unread, profile] = await Promise.all([
    prisma.appointment.count({ where: { user_id: userId, status: 'PENDING', preferred_at: { gte: now } } }),
    prisma.feedback.count({ where: { user_id: userId, is_read: false } }),
    prisma.profile.findUnique({ where: { user_id: userId }, select: { profile_type: true, business: true } }),
  ])
  return {
    pending_appointments: pending,
    unread_feedback: unread,
    is_business: profile?.profile_type === 'BUSINESS',
    appointments_enabled: rules.acceptsAppointments(profile),
    feedback_enabled: rules.acceptsFeedback(profile),
  }
}

module.exports = {
  createAppointment,
  getAppointmentStatus,
  answerAsVisitor,
  listAppointments,
  decideAppointment,
  deleteAppointment,
  requestsSummary,
  emailVisitor,
}
