/*
 * Messages sent to QRCard itself from the site's Contact page (model SiteMessage): storing
 * one, telling the team by email, and the admin inbox's reads and changes.
 *
 * The rules (what may be sent, cleaning, the contact's kind) are in site.rules.js.
 */
const prisma = require('../../config/db')
const rules = require('./site.rules')
const { readSurfaces, urlFor } = require('../../config/surfaces')
const { siteMessageEmail } = require('../../utils/emailTemplates')
const mailService = require('../../utils/mailService')

const fail = (status, message) => Object.assign(new Error(message), { status })

/** The admin panel's Messages page: /messages on its own address, /admin-messages on a shared one. */
function inboxUrl(env = process.env) {
  return urlFor('admin', readSurfaces(env).split ? '/messages' : '/admin-messages', env)
}

/**
 * The email to the team for one stored message, ready for sendEmail(), or null when
 * CONTACT_INBOX_EMAIL is not set. Reply-To is the sender only when the contact is an email
 * address. Pure, so it is tested without sending anything.
 */
function buildTeamEmail(message, env = process.env) {
  const to = rules.inboxAddress(env)
  if (!to) return null
  const replyTo = rules.replyToOf(message.contact)
  const built = siteMessageEmail({
    name: message.name,
    contact: message.contact,
    topic: rules.TOPIC_LABELS[message.topic] || rules.TOPIC_LABELS.GENERAL,
    message: message.message,
    signedIn: Boolean(message.user_id),
    canReply: Boolean(replyTo),
    url: inboxUrl(env),
  })
  return { to, subject: built.subject, html: built.html, ...(replyTo ? { replyTo } : {}) }
}

/** Tells the team. Never throws: the message is already stored, and that is what matters. */
async function notifyTeam(message, { send = mailService.sendEmail, env = process.env } = {}) {
  const email = buildTeamEmail(message, env)
  if (!email) return { sent: false, reason: 'no_inbox' }
  try {
    return await send(email)
  } catch (err) {
    console.error('Contact page email not sent:', err.message)
    return { sent: false, reason: 'failed' }
  }
}

/**
 * Stores a message a visitor sent. `fields` has passed contactSchema. The same contact
 * sending the same message again within 24 hours stores nothing new.
 * Returns { duplicate } only: the stored row is never handed back to the sender.
 */
async function submitMessage(fields, userId, { notify = notifyTeam } = {}) {
  const since = new Date(Date.now() - rules.DUPLICATE_WINDOW_MS)
  const earlier = await prisma.siteMessage.findFirst({
    where: { contact: fields.contact, message: fields.message, created_at: { gte: since } },
    select: { id: true },
  })
  if (earlier) return { duplicate: true }

  const stored = await prisma.siteMessage.create({
    data: { name: fields.name, contact: fields.contact, topic: fields.topic, message: fields.message, user_id: userId || null },
  })
  // Not awaited: the visitor's confirmation does not wait for the mail provider.
  Promise.resolve(notify(stored)).catch(() => {})
  // The admins' bell (admin/admin.alerts.js): never rejects, and is not waited for either.
  require('../admin/admin.alerts').events.messageReceived(stored)
  return { duplicate: false }
}

/* ── Admin ────────────────────────────────────────────────────────────────────────────────── */

const PERSON = { id: true, username: true, email: true }

async function peopleById(ids) {
  const wanted = [...new Set(ids.filter(Boolean))]
  if (!wanted.length) return new Map()
  const rows = await prisma.user.findMany({ where: { id: { in: wanted } }, select: PERSON })
  return new Map(rows.map((row) => [row.id, row]))
}

function toListItem(row) {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    contact_kind: rules.contactKind(row.contact),
    topic: row.topic,
    excerpt: rules.excerptOf(row.message),
    status: row.status,
    has_note: Boolean(row.admin_note),
    created_at: row.created_at,
  }
}

function toDetail(row, people) {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    contact_kind: rules.contactKind(row.contact),
    topic: row.topic,
    message: row.message,
    status: row.status,
    admin_note: row.admin_note || '',
    // Null when there was no sign-in, or the account has since been deleted.
    sender: row.user_id ? people.get(row.user_id) || null : null,
    handled_by: row.handled_by ? people.get(row.handled_by) || { id: row.handled_by, username: null, email: null } : null,
    handled_at: row.handled_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

/** How many messages there are in each status: { all, new, replied, closed }. */
async function counts() {
  const groups = await prisma.siteMessage.groupBy({ by: ['status'], _count: { _all: true } })
  const of = (status) => groups.find((group) => group.status === status)?._count._all || 0
  const result = { new: of('NEW'), replied: of('REPLIED'), closed: of('CLOSED') }
  return { all: groups.reduce((sum, group) => sum + group._count._all, 0), ...result }
}

/** Whether the team is emailed about new messages, and where. The address is the team's own. */
function notifyState(env = process.env) {
  const address = rules.inboxAddress(env)
  return { email_on: Boolean(address), address: address || null }
}

async function adminList(query = {}) {
  const page = query.page || 1
  const where = rules.messagesWhere(query)
  const [rows, total, statusCounts] = await Promise.all([
    prisma.siteMessage.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip: (page - 1) * rules.PAGE_SIZE, take: rules.PAGE_SIZE }),
    prisma.siteMessage.count({ where }),
    counts(),
  ])
  return {
    messages: rows.map(toListItem),
    total,
    page,
    page_size: rules.PAGE_SIZE,
    has_more: page * rules.PAGE_SIZE < total,
    counts: statusCounts,
    notify: notifyState(),
  }
}

async function adminGet(id) {
  const row = await prisma.siteMessage.findUnique({ where: { id } })
  if (!row) throw fail(404, 'Message not found')
  return toDetail(row, await peopleById([row.user_id, row.handled_by]))
}

/** Changes the status and/or the internal note, and records who did it and when. */
async function adminUpdate(id, adminId, changes) {
  const existing = await prisma.siteMessage.findUnique({ where: { id }, select: { id: true } })
  if (!existing) throw fail(404, 'Message not found')
  const data = { handled_by: adminId, handled_at: new Date() }
  if (changes.status !== undefined) data.status = changes.status
  if (changes.admin_note !== undefined) data.admin_note = changes.admin_note
  const row = await prisma.siteMessage.update({ where: { id }, data })
  return toDetail(row, await peopleById([row.user_id, row.handled_by]))
}

async function adminDelete(id) {
  const { count } = await prisma.siteMessage.deleteMany({ where: { id } })
  if (!count) throw fail(404, 'Message not found')
  return { deleted: true }
}

module.exports = {
  inboxUrl, buildTeamEmail, notifyTeam, submitMessage,
  counts, notifyState, adminList, adminGet, adminUpdate, adminDelete,
}
