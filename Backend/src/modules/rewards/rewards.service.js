/*
 * Referral codes and referral credit.
 *
 * Credit is a ledger (the Credit table): positive rows when it is earned or given back,
 * negative rows when it is spent on an order. The balance is always the sum of the rows.
 * Anything that reads a balance and then writes a row first locks that user's row in
 * "User" (lockUser), so two requests can never spend the same credit or earn the same
 * reward twice.
 *
 * Credit has no cash value: it only ever comes off the cards on a print order, or off a plan
 * purchase (plans/plan.purchase.discounts.js writes those rows, under the same lockUser).
 */
const prisma = require('../../config/db')
const { REFERRAL } = require('./rewards.config')
const rules = require('./rewards.rules')
const { notify } = require('../notifications/notification.service')
const { referralCreditEarned } = require('../notifications/notification.content')

const DAY_MS = 24 * 60 * 60 * 1000

/** Holds this user's ledger until the transaction ends. */
async function lockUser(tx, userId) {
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`
}

async function creditBalance(db, userId) {
  const sum = await db.credit.aggregate({ where: { user_id: userId }, _sum: { amount: true } })
  return sum._sum.amount || 0
}

/* ── Referral codes ──────────────────────────────────────────────────────── */

/** The user's own code, made the first time it is asked for. Unique: checked here, under a lock. */
async function referralCodeFor(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { referral_code: true } })
  if (user?.referral_code) return user.referral_code
  return prisma.$transaction(async (tx) => {
    await lockUser(tx, userId)
    const current = await tx.user.findUnique({ where: { id: userId }, select: { referral_code: true } })
    if (current?.referral_code) return current.referral_code
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const code = rules.newCode()
      const taken = await tx.user.findFirst({ where: { referral_code: code }, select: { id: true } })
      if (taken) continue
      await tx.user.update({ where: { id: userId }, data: { referral_code: code } })
      return code
    }
    throw new Error('A referral code could not be made. Please try again.')
  })
}

/**
 * The account a sign-up's referral code points to, for `referred_by_id` on the new account.
 * Null (silently) for no code, a code nobody has, a switched-off referrer, or a code that
 * belongs to the same mailbox as the new account. Never throws: a bad code must not stop a sign-up.
 */
async function resolveReferrer(typedCode, { email, phone } = {}) {
  try {
    const code = rules.normaliseCode(typedCode)
    if (!code) return null
    // The oldest holder, should two accounts ever have been given the same code.
    const referrer = await prisma.user.findFirst({
      where: { referral_code: code, is_active: true },
      orderBy: { created_at: 'asc' },
      select: { id: true, email: true, phone: true },
    })
    if (!referrer) return null
    // An account made with a mobile number has no address: it is matched on the number instead.
    if (rules.samePerson({ email: referrer.email, account_phone: referrer.phone }, { email, account_phone: phone })) return null
    return referrer.id
  } catch (err) {
    console.error('[rewards] referral code could not be checked:', err.message)
    return null
  }
}

/* ── Spending and giving back ────────────────────────────────────────────── */

/** Inside the order's transaction: writes the negative row for credit spent on `orderId`. */
async function spendCredit(tx, { userId, orderId, amount }) {
  if (!Number.isInteger(amount) || amount <= 0) return
  await tx.credit.create({
    data: { user_id: userId, amount: -amount, reason: 'ORDER_SPENT', order_id: orderId, note: `Used on order #${String(orderId).slice(0, 8).toUpperCase()}` },
  })
}

/**
 * Inside the transaction that cancels an order: gives back the credit it used. Writes
 * nothing when the order used none or it was already given back. Resolves the paisa returned.
 */
async function refundCredit(tx, order) {
  if (!Number.isInteger(order.credit_used) || order.credit_used <= 0) return 0
  await lockUser(tx, order.user_id)
  const rows = await tx.credit.findMany({ where: { user_id: order.user_id, order_id: order.id, reason: { in: ['ORDER_SPENT', 'ORDER_REFUNDED'] } }, select: { amount: true } })
  // What this order still holds: its spending minus anything already returned.
  const held = -rules.balanceOf(rows)
  if (held <= 0) return 0
  await tx.credit.create({
    data: { user_id: order.user_id, amount: held, reason: 'ORDER_REFUNDED', order_id: order.id, note: `Returned from cancelled order #${String(order.id).slice(0, 8).toUpperCase()}` },
  })
  return held
}

/* ── Earning ─────────────────────────────────────────────────────────────── */

/**
 * Called whenever an order has become paid. Gives the buyer's referrer their reward when
 * this is the buyer's first paid order, exactly once per invited person however often it
 * is called. Resolves the decision ('REWARD' or the reason there was none). Never throws.
 */
async function rewardReferrerForOrder(orderId) {
  try {
    const result = await prisma.$transaction(async (tx) => {
      const order = await tx.printingOrder.findUnique({
        where: { id: orderId },
        select: { id: true, user_id: true, total_amount: true, payment_status: true, paid_at: true, created_at: true },
      })
      if (!order) return { decision: 'NOT_PAID' }
      // One at a time for each invited person: a second call waits here, then sees the first one's row.
      await lockUser(tx, order.user_id)
      const referredUser = await tx.user.findUnique({
        where: { id: order.user_id },
        select: { id: true, email: true, phone: true, username: true, referred_by_id: true, profile: { select: { phone: true, full_name: true } } },
      })
      if (!referredUser?.referred_by_id) return { decision: 'NOT_REFERRED' }

      const [referrer, alreadyRewarded, earlierPaidOrders] = await Promise.all([
        tx.user.findUnique({ where: { id: referredUser.referred_by_id }, select: { id: true, email: true, phone: true, is_active: true, profile: { select: { phone: true } } } }),
        tx.credit.count({ where: { reason: 'REFERRAL_EARNED', source_user_id: referredUser.id } }),
        tx.printingOrder.count({ where: { user_id: referredUser.id, id: { not: order.id }, payment_status: 'PAID', total_amount: { gt: 0 }, paid_at: { lt: order.paid_at || new Date() } } }),
      ])
      // The referrer's own ledger is locked too, so the 30-day count cannot be passed by two rewards at once.
      if (referrer) await lockUser(tx, referrer.id)
      const rewardsInWindow = referrer
        ? await tx.credit.count({ where: { user_id: referrer.id, reason: 'REFERRAL_EARNED', created_at: { gte: new Date(Date.now() - 30 * DAY_MS) } } })
        : 0

      const decision = rules.rewardDecision({
        order,
        referredUser: { ...referredUser, phone: referredUser.profile?.phone, account_phone: referredUser.phone },
        referrer: referrer ? { ...referrer, phone: referrer.profile?.phone, account_phone: referrer.phone } : null,
        alreadyRewarded: alreadyRewarded > 0,
        earlierPaidOrders,
        rewardsInWindow,
      })
      if (decision !== 'REWARD') return { decision }

      await tx.credit.create({
        data: {
          user_id: referrer.id,
          amount: REFERRAL.REWARD_PAISA,
          reason: 'REFERRAL_EARNED',
          source_user_id: referredUser.id,
          order_id: order.id,
          note: 'Referral reward',
        },
      })
      return { decision, referrerId: referrer.id, referredUser }
    })

    if (result.decision === 'REWARD') {
      await notify(result.referrerId, referralCreditEarned({ amount: REFERRAL.REWARD_PAISA, referredUserId: result.referredUser.id }))
    }
    return result.decision
  } catch (err) {
    console.error(`[rewards] referral reward for order ${orderId} failed:`, err.message)
    return 'ERROR'
  }
}

/* ── The "Refer & Earn" card ─────────────────────────────────────────────── */

async function getSummary(userId) {
  const code = await referralCodeFor(userId)
  const [rows, invited, rewarded] = await Promise.all([
    prisma.credit.findMany({ where: { user_id: userId }, orderBy: { created_at: 'desc' } }),
    prisma.user.count({ where: { referred_by_id: userId } }),
    prisma.credit.count({ where: { user_id: userId, reason: 'REFERRAL_EARNED' } }),
  ])
  return {
    code,
    // The site adds its own address in front: <site>/register?ref=CODE
    share_path: `/register?ref=${code}`,
    balance: rules.balanceOf(rows),
    rule: { reward: REFERRAL.REWARD_PAISA, max_rewards_per_30_days: REFERRAL.MAX_REWARDS_PER_30_DAYS },
    invited_count: invited,
    rewarded_count: rewarded,
    // Never who the other person is: only what happened and which order it was.
    history: rows.slice(0, 50).map((row) => ({
      id: row.id,
      amount: row.amount,
      reason: row.reason,
      order_ref: row.order_id && row.reason !== 'REFERRAL_EARNED' ? String(row.order_id).slice(0, 8).toUpperCase() : null,
      // What QRCard wrote when it adjusted the balance by hand. Never who at QRCard did it.
      note: row.reason === 'ADMIN' ? row.note || null : null,
      created_at: row.created_at,
    })),
  }
}

module.exports = { lockUser, creditBalance, referralCodeFor, resolveReferrer, spendCredit, refundCredit, rewardReferrerForOrder, getSummary }
