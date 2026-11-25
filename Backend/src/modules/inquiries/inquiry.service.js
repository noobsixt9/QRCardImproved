/*
 * Inquiries: what visitors send through a business's own inquiry form, and the owner's
 * inbox for them. The rules (the form, the checks on a submission, the CSV) are in
 * inquiry.form.js; this file is the database side. Every owner read and write is scoped
 * to the caller (`where: { id, user_id }`), and a miss is a 404.
 */
const prisma = require('../../config/db')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const { notify } = require('../notifications/notification.service')
const { inquiryReceived } = require('../notifications/notification.content')
const { findPublicOwner } = require('../appointments/public-owner')
const { ruleError } = require('../appointments/appointment.rules')
const form = require('./inquiry.form')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => ruleError(404, 'not_found', 'Inquiry not found')

function present(row) {
  return {
    id: row.id,
    name: row.name,
    contact: row.contact,
    answers: form.readAnswers(row.answers),
    status: form.STATUSES.includes(row.status) ? row.status : 'NEW',
    owner_note: row.owner_note || '',
    is_read: row.is_read,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

/**
 * A visitor sends the form. `body` is { name, contact, answers }. It is checked against the
 * PUBLISHED form; what is stored carries each question's label as it read today.
 * Throws 404 (no such public profile), 410 (card switched off), 403 (no form), 400 with
 * per-question `errors`, 409 (the same thing was just sent) or 429 (inbox full).
 */
async function createInquiry(username, body, now = new Date()) {
  const user = await findPublicOwner(username)
  if (!form.acceptsInquiries(user.profile)) {
    throw ruleError(403, 'not_accepting', 'This profile does not take inquiries')
  }
  const definition = form.readForm(user.profile.business)
  const checked = form.checkSubmission(definition, body)
  if (!checked.ok) {
    const err = ruleError(400, 'invalid_answers', 'Some answers need another look')
    err.errors = checked.errors
    throw err
  }
  const { name, contact, answers } = checked.data
  const key = form.contactKey(contact)
  const fingerprint = JSON.stringify(answers)

  const inquiry = await prisma.$transaction(async (tx) => {
    // Submissions for one profile are checked one after the other, so the limits below hold.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`inquiry:${user.id}`}, 0))`

    const stored = await tx.inquiry.count({ where: { user_id: user.id } })
    if (stored >= form.MAX_INQUIRIES_PER_PROFILE) {
      throw ruleError(429, 'profile_full', 'This business cannot take more inquiries right now. Please try again later')
    }
    const recent = await tx.inquiry.findMany({
      where: { user_id: user.id, created_at: { gte: new Date(new Date(now).getTime() - form.DUPLICATE_WINDOW_MS) } },
      select: { contact: true, answers: true },
      orderBy: { created_at: 'desc' },
      take: 200,
    })
    const repeat = recent.some((row) => form.contactKey(row.contact) === key && JSON.stringify(form.readAnswers(row.answers)) === fingerprint)
    if (repeat) throw ruleError(409, 'duplicate', 'You have already sent this. The business will get back to you')

    return tx.inquiry.create({ data: { user_id: user.id, name, contact, answers } })
  })

  // Tells the owner (bell, and email if they have it on). Never throws and is not waited for.
  notify(user.id, inquiryReceived(inquiry, definition.title))
  // The visitor gets nothing back but the fact that it arrived.
  return { received: true }
}

const statusCounts = async (userId) => {
  const groups = await prisma.inquiry.groupBy({ by: ['status'], where: { user_id: userId }, _count: { _all: true } })
  const counts = Object.fromEntries(form.STATUSES.map((status) => [status, 0]))
  for (const group of groups) if (group.status in counts) counts[group.status] = group._count._all
  return counts
}

/** Newest first, one page at a time. `query.status` filters; `query.q` searches the name and contact. */
async function listInquiries(userId, query = {}) {
  const { page, limit, skip } = parsePagination(query, 20, 50)
  const status = form.STATUSES.includes(String(query.status || '').toUpperCase()) ? String(query.status).toUpperCase() : null
  const q = form.oneLine(typeof query.q === 'string' ? query.q : '').slice(0, 80)
  const where = {
    user_id: userId,
    ...(status ? { status } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { contact: { contains: q, mode: 'insensitive' } }] } : {}),
  }
  const [rows, total, unread, counts, profile] = await Promise.all([
    prisma.inquiry.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip, take: limit }),
    prisma.inquiry.count({ where }),
    prisma.inquiry.count({ where: { user_id: userId, is_read: false } }),
    statusCounts(userId),
    prisma.profile.findUnique({ where: { user_id: userId }, select: { profile_type: true, business: true } }),
  ])
  return {
    items: rows.map(present),
    unread_count: unread,
    counts,
    all_count: Object.values(counts).reduce((sum, n) => sum + n, 0),
    is_business: profile?.profile_type === 'BUSINESS',
    enabled: form.acceptsInquiries(profile),
    meta: paginationMeta(total, page, limit),
  }
}

/** The number behind the sidebar badge. */
async function inquirySummary(userId) {
  return { unread_inquiries: await prisma.inquiry.count({ where: { user_id: userId, is_read: false } }) }
}

async function findOwn(userId, id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound()
  const row = await prisma.inquiry.findFirst({ where: { id, user_id: userId } })
  if (!row) throw notFound()
  return row
}

async function getInquiry(userId, id) {
  return present(await findOwn(userId, id))
}

/** The owner's own handling: `changes` may carry status, owner_note and is_read. The visitor's answers never change. */
async function updateInquiry(userId, id, changes) {
  const row = await findOwn(userId, id)
  const data = {}
  if (changes.status !== undefined) data.status = changes.status
  if (changes.owner_note !== undefined) data.owner_note = changes.owner_note || null
  if (changes.is_read !== undefined) data.is_read = changes.is_read
  await prisma.inquiry.updateMany({ where: { id: row.id, user_id: userId }, data })
  return present({ ...row, ...data, updated_at: new Date() })
}

async function markAllRead(userId) {
  const result = await prisma.inquiry.updateMany({ where: { user_id: userId, is_read: false }, data: { is_read: true } })
  return { updated: result.count }
}

async function deleteInquiry(userId, id) {
  const row = await findOwn(userId, id)
  await prisma.inquiry.deleteMany({ where: { id: row.id, user_id: userId } })
}

/** Every inquiry of the caller as one CSV file (newest first). */
async function exportInquiries(userId) {
  const rows = await prisma.inquiry.findMany({
    where: { user_id: userId },
    orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
    take: form.MAX_INQUIRIES_PER_PROFILE,
  })
  return { count: rows.length, csv: form.inquiriesCsv(rows) }
}

module.exports = {
  createInquiry, listInquiries, inquirySummary, getInquiry, updateInquiry, markAllRead, deleteInquiry, exportInquiries,
}
