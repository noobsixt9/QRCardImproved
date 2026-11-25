/*
 * Admin: a user's store credit. The ledger, the referral counts beside it, and adjusting
 * the balance by hand. Mounted at /api/admin/users/:id/credit (admin.users.js).
 *
 * An adjustment is one more row in the Credit ledger with reason ADMIN: the signed amount,
 * the note (which the customer reads in their own credit history) and, in `source_user_id`
 * ("who the credit came from"), the admin who made it. Who that was is shown here only.
 * The balance is read and the row written under the same lock on the user's row that
 * spending credit on an order takes, so a deduction can never take it below zero.
 */
const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const { parsePagination, paginationMeta } = require('../../utils/pagination')
const { ADMIN_ADJUSTMENT } = require('../rewards/rewards.config')
const { lockUser, creditBalance } = require('../rewards/rewards.service')
const { notify } = require('../notifications/notification.service')
const { creditAdjusted } = require('./admin.notices')
const { creditAdjustment } = require('./admin.rules')
const { validated, handle, fail } = require('./admin.http')

const router = express.Router({ mergeParams: true })

const orderRef = (orderId) => (orderId ? String(orderId).slice(0, 8).toUpperCase() : null)

async function requireUser(db, userId) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, username: true } })
  if (!user) throw fail(404, 'User not found', 'NOT_FOUND')
  return user
}

/** Balance, referral counts and one page of the ledger, newest first. */
async function getCredit(userId, query = {}) {
  await requireUser(prisma, userId)
  const { page, limit, skip } = parsePagination(query, 10, 50)
  const [balance, total, rows, invited, rewarded] = await Promise.all([
    creditBalance(prisma, userId),
    prisma.credit.count({ where: { user_id: userId } }),
    prisma.credit.findMany({ where: { user_id: userId }, orderBy: [{ created_at: 'desc' }, { id: 'desc' }], skip, take: limit }),
    // People who signed up with this user's code, and how many of them earned the user a reward.
    prisma.user.count({ where: { referred_by_id: userId } }),
    prisma.credit.count({ where: { user_id: userId, reason: 'REFERRAL_EARNED' } }),
  ])

  // On ADMIN rows `source_user_id` is the admin who made the adjustment.
  const adminIds = [...new Set(rows.filter((row) => row.reason === 'ADMIN' && row.source_user_id).map((row) => row.source_user_id))]
  const admins = adminIds.length
    ? await prisma.user.findMany({ where: { id: { in: adminIds } }, select: { id: true, username: true } })
    : []
  const adminName = new Map(admins.map((admin) => [admin.id, admin.username]))

  return {
    balance,
    invited_count: invited,
    rewarded_count: rewarded,
    max_adjustment: ADMIN_ADJUSTMENT.MAX_PAISA,
    note_min: ADMIN_ADJUSTMENT.NOTE_MIN,
    note_max: ADMIN_ADJUSTMENT.NOTE_MAX,
    items: rows.map((row) => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason,
      note: row.note || null,
      order_id: row.order_id || null,
      order_ref: orderRef(row.order_id),
      adjusted_by: row.reason === 'ADMIN'
        ? { id: row.source_user_id || null, username: adminName.get(row.source_user_id) || null }
        : null,
      created_at: row.created_at,
    })),
    meta: paginationMeta(total, page, limit),
  }
}

/**
 * Adds or deducts `amount` paisa. Resolves { credit, balance } with the new balance.
 * Refused (409) when a deduction is larger than the balance at the moment it is written.
 */
async function adjustCredit(userId, { type, amount, note }, adminId) {
  const result = await prisma.$transaction(async (tx) => {
    await requireUser(tx, userId)
    // One at a time for this user: a second adjustment (or an order spending credit) waits here.
    await lockUser(tx, userId)
    const balance = await creditBalance(tx, userId)
    const verdict = creditAdjustment({ type, amount, balance })
    if (!verdict.ok) throw fail(verdict.status, verdict.message, verdict.code)
    const credit = await tx.credit.create({
      data: { user_id: userId, amount: verdict.delta, reason: 'ADMIN', source_user_id: adminId, note },
    })
    return { credit, balance: balance + verdict.delta }
  })

  await notify(userId, creditAdjusted({ creditId: result.credit.id, delta: result.credit.amount, balance: result.balance, note }))
  return result
}

const adjustSchema = z.object({
  type: z.enum(['ADD', 'DEDUCT'], { errorMap: () => ({ message: 'Choose whether to add or deduct credit.' }) }),
  // Whole paisa only. The size limit is checked with the balance (admin.rules.js) so its message can name the limit.
  amount: z.number({ required_error: 'Enter an amount.', invalid_type_error: 'Enter an amount.' })
    .int('The amount must be a whole number of paisa.')
    .positive('Enter an amount greater than zero.'),
  note: z.string({ required_error: 'A note is required.', invalid_type_error: 'A note is required.' })
    .trim()
    .min(ADMIN_ADJUSTMENT.NOTE_MIN, `Write a note of at least ${ADMIN_ADJUSTMENT.NOTE_MIN} characters. The customer sees it in their credit history.`)
    .max(ADMIN_ADJUSTMENT.NOTE_MAX, `The note can be at most ${ADMIN_ADJUSTMENT.NOTE_MAX} characters.`),
}).strict()

// A page number the database cannot skip to is a bad request, not a server error.
const ledgerQuerySchema = z.object({
  page: z.coerce.number().int('page must be a whole number').min(1).max(100000).default(1),
  limit: z.coerce.number().int('limit must be a whole number').min(1).max(50).default(10),
})

router.get('/', validated(ledgerQuerySchema, 'query'), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  res.json({ success: true, data: await getCredit(userId, req.query) })
}))

router.post('/adjust', validated(adjustSchema), handle(async (req, res) => {
  const userId = parseUuid(req.params.id, 'user id')
  const { credit, balance } = await adjustCredit(userId, req.body, req.user.id)
  req.audit?.set({
    summary: `Store credit ${credit.amount > 0 ? 'added' : 'deducted'}: Rs. ${(Math.abs(credit.amount) / 100).toLocaleString('en-IN')}`,
    detail: { amount: credit.amount, note: credit.note, before: { balance: balance - credit.amount }, after: { balance }, credit_id: credit.id },
  })
  res.status(201).json({
    success: true,
    message: credit.amount > 0 ? 'Credit added' : 'Credit deducted',
    data: { id: credit.id, amount: credit.amount, note: credit.note, balance, created_at: credit.created_at },
  })
}))

module.exports = router
module.exports.getCredit = getCredit
module.exports.adjustCredit = adjustCredit
