/*
 * Private feedback: a rating and an optional comment a customer sends to the business.
 * It has nothing to do with the Google review link, and it stays private unless BOTH the
 * customer allowed it to be shown (their tick when sending) and the owner then chose to
 * show it (testimonials: the rules are in feedback.testimonials.js).
 */
const prisma = require('../../config/db')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const { notify } = require('../notifications/notification.service')
const { feedbackReceived } = require('../notifications/notification.content')
const rules = require('./appointment.rules')
const { findPublicOwner } = require('./public-owner')
const testimonials = require('./feedback.testimonials')

const { ruleError } = rules
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const notFound = () => ruleError(404, 'not_found', 'Feedback not found')

function present(row) {
  return {
    id: row.id,
    rating: row.rating,
    comment: row.comment || '',
    name: row.name || '',
    contact: row.contact || '',
    is_read: row.is_read,
    created_at: row.created_at,
    // Testimonials: what the customer allowed, and whether the owner is showing it.
    may_publish: row.may_publish === true,
    display_name: row.may_publish === true ? row.display_name || '' : '',
    can_publish: testimonials.canPublish(row),
    is_published: testimonials.isShown(row),
    published_at: testimonials.isShown(row) ? row.published_at : null,
  }
}

async function createFeedback(username, data) {
  const user = await findPublicOwner(username)
  if (!rules.acceptsFeedback(user.profile)) {
    throw ruleError(403, 'not_accepting', 'This profile does not take feedback')
  }
  const stored = await prisma.feedback.count({ where: { user_id: user.id } })
  if (stored >= rules.MAX_FEEDBACK_PER_PROFILE) {
    throw ruleError(429, 'profile_full', 'This business cannot take more feedback right now. Please try again later')
  }

  const feedback = await prisma.feedback.create({
    data: {
      user_id: user.id,
      rating: data.rating,
      comment: data.comment || null,
      name: data.name || null,
      contact: data.contact || null,
      // Off unless the customer ticked it; the name to show is kept only with that consent.
      ...testimonials.consentFields(data),
    },
  })
  // Tells the owner (bell, and email if they have it on). Never throws and is not waited for.
  notify(user.id, feedbackReceived(feedback))
  // The visitor gets nothing back but the fact that it arrived.
  return { received: true }
}

/** Newest first, one page at a time, with the unread count and the 90-day summary. */
async function listFeedback(userId, query = {}, now = new Date()) {
  const { page, limit, skip } = parsePagination(query, 20, 50)
  const where = { user_id: userId }
  const since = new Date(new Date(now).getTime() - rules.FEEDBACK_SUMMARY_DAYS * rules.DAY_MS)
  const [rows, total, unread, recent, profile, published] = await Promise.all([
    prisma.feedback.findMany({ where, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip, take: limit }),
    prisma.feedback.count({ where }),
    prisma.feedback.count({ where: { ...where, is_read: false } }),
    prisma.feedback.findMany({ where: { ...where, created_at: { gte: since } }, select: { rating: true, created_at: true } }),
    prisma.profile.findUnique({ where: { user_id: userId }, select: { profile_type: true, business: true } }),
    prisma.feedback.count({ where: SHOWN(userId) }),
  ])
  return {
    items: rows.map(present),
    published_count: published,
    published_max: testimonials.MAX_PUBLISHED,
    // The switch as it is published: with it off, nothing shows on the card whatever is chosen here.
    testimonials_enabled: testimonials.testimonialsEnabled(profile),
    unread_count: unread,
    // Null until there are at least 3 ratings in the last 90 days.
    summary: rules.feedbackSummary(recent, now),
    summary_min: rules.FEEDBACK_SUMMARY_MIN,
    summary_days: rules.FEEDBACK_SUMMARY_DAYS,
    is_business: profile?.profile_type === 'BUSINESS',
    enabled: rules.acceptsFeedback(profile),
    meta: paginationMeta(total, page, limit),
  }
}

// Rows that are on the public card: shown by the owner, allowed by the customer, with words.
const SHOWN = (userId) => ({ user_id: userId, is_published: true, may_publish: true, NOT: [{ comment: null }, { comment: '' }] })

async function findOwn(userId, id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound()
  const row = await prisma.feedback.findFirst({ where: { id, user_id: userId } })
  if (!row) throw notFound()
  return row
}

async function markRead(userId, id) {
  const row = await findOwn(userId, id)
  if (!row.is_read) await prisma.feedback.updateMany({ where: { id: row.id, user_id: userId }, data: { is_read: true } })
  return present({ ...row, is_read: true })
}

async function markAllRead(userId) {
  const result = await prisma.feedback.updateMany({ where: { user_id: userId, is_read: false }, data: { is_read: true } })
  return { updated: result.count }
}

async function deleteFeedback(userId, id) {
  const row = await findOwn(userId, id)
  await prisma.feedback.deleteMany({ where: { id: row.id, user_id: userId } })
}

/**
 * The owner shows a piece of feedback on the public card, or hides it again. Only feedback
 * the customer allowed, with a comment, can be shown, and at most MAX_PUBLISHED at a time.
 * Nothing else about the feedback can be changed: not the words, not the rating.
 */
async function setPublished(userId, id, publish) {
  const row = await findOwn(userId, id)
  if (!publish) {
    await prisma.feedback.updateMany({ where: { id: row.id, user_id: userId }, data: { is_published: false, published_at: null } })
    return present({ ...row, is_published: false, published_at: null })
  }
  const refusal = testimonials.publishRefusal(row)
  if (refusal === 'no_consent') throw ruleError(403, 'no_consent', 'The customer did not allow this feedback to be shown publicly')
  if (refusal === 'no_comment') throw ruleError(400, 'no_comment', 'Feedback without a comment cannot be shown publicly')
  if (testimonials.isShown(row)) return present(row)

  const publishedAt = new Date()
  await prisma.$transaction(async (tx) => {
    // One at a time per profile, so two taps cannot both squeeze under the limit.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`testimonials:${userId}`}, 0))`
    const shown = await tx.feedback.count({ where: { ...SHOWN(userId), id: { not: row.id } } })
    if (shown >= testimonials.MAX_PUBLISHED) {
      throw ruleError(409, 'testimonial_limit', `You can show up to ${testimonials.MAX_PUBLISHED} testimonials. Hide one first`)
    }
    // The consent is part of the condition, so a row cannot be published without it.
    const result = await tx.feedback.updateMany({
      where: { id: row.id, user_id: userId, may_publish: true },
      data: { is_published: true, published_at: publishedAt },
    })
    if (result.count !== 1) throw notFound()
  })
  return present({ ...row, is_published: true, published_at: publishedAt })
}

/**
 * The `testimonials` part of a public profile, or null. `profile` is the row being shown
 * (the live one for visitors; live with the draft applied for the owner's preview).
 * Nothing is read from the database unless the section is switched on.
 */
async function publicTestimonials(userId, profile, now = new Date()) {
  if (!userId || !testimonials.testimonialsEnabled(profile)) return null
  const columns = { rating: true, comment: true, display_name: true, created_at: true, may_publish: true, is_published: true }
  const [published, recent] = await Promise.all([
    prisma.feedback.findMany({ where: SHOWN(userId), orderBy: [{ created_at: 'desc' }, { id: 'desc' }], take: testimonials.MAX_PUBLISHED, select: columns }),
    testimonials.averageWanted(profile)
      ? prisma.feedback.findMany({ where: { user_id: userId, created_at: { gte: testimonials.summarySince(now) } }, select: { rating: true, created_at: true } })
      : [],
  ])
  return testimonials.buildPublicTestimonials(profile, { published, recent }, now)
}

/** An admin takes a testimonial off a public card (the feedback itself stays with its owner). */
async function adminUnpublish(id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw notFound()
  const row = await prisma.feedback.findUnique({ where: { id }, select: { id: true, user_id: true, is_published: true } })
  if (!row) throw notFound()
  if (row.is_published) await prisma.feedback.update({ where: { id: row.id }, data: { is_published: false, published_at: null } })
  return { id: row.id, user_id: row.user_id, is_published: false, changed: row.is_published }
}

/** What an admin sees of one account's testimonials: the ones on its public card right now. */
async function adminListPublished(userId) {
  if (typeof userId !== 'string' || !UUID.test(userId)) throw notFound()
  const rows = await prisma.feedback.findMany({
    where: SHOWN(userId),
    orderBy: [{ published_at: 'desc' }, { id: 'desc' }],
    take: testimonials.MAX_PUBLISHED,
    select: { id: true, rating: true, comment: true, display_name: true, created_at: true, published_at: true },
  })
  return { items: rows.map((row) => ({ ...row, comment: testimonials.plainComment(row.comment), display_name: row.display_name || null })) }
}

module.exports = {
  createFeedback, listFeedback, markRead, markAllRead, deleteFeedback,
  setPublished, publicTestimonials, adminUnpublish, adminListPublished,
}
