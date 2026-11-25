/*
 * Coupon codes: what an admin does with them, and how an order uses one.
 *
 * A use is recorded as a CouponRedemption row plus Coupon.used_count, always together and
 * always inside the transaction that creates (or cancels) the order. redeemInTransaction
 * locks the coupon's row first, so two orders racing for the last use are taken one after
 * the other and the second is refused.
 */
const prisma = require('../../config/db')
const { normaliseCode, couponProblem, couponError } = require('./coupon.rules')

function fail(status, message) {
  const err = new Error(message)
  err.status = status
  return err
}

const present = (coupon) => ({
  id: coupon.id,
  code: coupon.code,
  kind: coupon.kind,
  value: coupon.value,
  max_discount: coupon.max_discount,
  min_amount: coupon.min_amount,
  max_uses: coupon.max_uses,
  per_user_limit: coupon.per_user_limit,
  used_count: coupon.used_count,
  starts_at: coupon.starts_at,
  expires_at: coupon.expires_at,
  is_active: coupon.is_active,
  note: coupon.note || '',
  created_at: coupon.created_at,
  // Rows that exist right now. A use that was released by a cancelled order is not counted.
  redemptions: coupon._count?.redemptions ?? undefined,
  discount_given: coupon.discount_given ?? undefined,
})

/* ── Admin ───────────────────────────────────────────────────────────────── */

async function listCoupons() {
  const [coupons, sums] = await Promise.all([
    prisma.coupon.findMany({ orderBy: { created_at: 'desc' }, include: { _count: { select: { redemptions: true } } } }),
    prisma.couponRedemption.groupBy({ by: ['coupon_id'], _sum: { amount: true } }),
  ])
  const given = new Map(sums.map((row) => [row.coupon_id, row._sum.amount || 0]))
  return coupons.map((coupon) => present({ ...coupon, discount_given: given.get(coupon.id) || 0 }))
}

async function createCoupon(data) {
  const taken = await prisma.coupon.findUnique({ where: { code: data.code }, select: { id: true } })
  if (taken) throw fail(409, `The code ${data.code} already exists`)
  const coupon = await prisma.coupon.create({
    data: {
      code: data.code,
      kind: data.kind,
      value: data.value,
      max_discount: data.kind === 'PERCENT' ? data.max_discount ?? null : null,
      min_amount: data.min_amount ?? null,
      max_uses: data.max_uses ?? null,
      per_user_limit: data.per_user_limit ?? 1,
      starts_at: data.starts_at ?? null,
      expires_at: data.expires_at ?? null,
      note: data.note ?? null,
      is_active: data.is_active !== false,
    },
  })
  return present({ ...coupon, _count: { redemptions: 0 }, discount_given: 0 })
}

async function updateCoupon(id, data) {
  const coupon = await prisma.coupon.findUnique({ where: { id } })
  if (!coupon) throw fail(404, 'Coupon not found')
  const updated = await prisma.coupon.update({
    where: { id },
    data: {
      ...(data.is_active !== undefined ? { is_active: data.is_active } : {}),
      ...(data.note !== undefined ? { note: data.note } : {}),
    },
    include: { _count: { select: { redemptions: true } } },
  })
  return present(updated)
}

/** Deletes a code that was never used. A used one is kept for the orders that name it: deactivate it instead. */
async function deleteCoupon(id) {
  const coupon = await prisma.coupon.findUnique({ where: { id }, include: { _count: { select: { redemptions: true } } } })
  if (!coupon) throw fail(404, 'Coupon not found')
  const onOrders = await prisma.printingOrder.count({ where: { coupon_code: coupon.code } })
  if (coupon.used_count > 0 || coupon._count.redemptions > 0 || onOrders > 0) {
    throw fail(409, 'This coupon has been used, so it cannot be deleted. Deactivate it instead.')
  }
  // Only while still unused: a use recorded between the check and here keeps the row.
  const removed = await prisma.coupon.deleteMany({ where: { id, used_count: 0 } })
  if (removed.count !== 1) throw fail(409, 'This coupon has just been used, so it cannot be deleted. Deactivate it instead.')
  return { id }
}

/* ── Checkout ────────────────────────────────────────────────────────────── */

/**
 * Looks a typed code up for the checkout quote. Nothing is reserved.
 * Resolves { coupon } when it applies to an order whose cards cost `subtotal`, or
 * { problem, min_amount? } with the short code of why it does not.
 */
async function checkCoupon(userId, typedCode, subtotal, now = new Date()) {
  const code = normaliseCode(typedCode)
  if (!code) return { problem: 'COUPON_UNKNOWN' }
  const coupon = await prisma.coupon.findUnique({ where: { code } })
  if (!coupon) return { problem: 'COUPON_UNKNOWN' }
  const userUses = await prisma.couponRedemption.count({ where: { coupon_id: coupon.id, user_id: userId } })
  const problem = couponProblem(coupon, { subtotal, userUses, now })
  if (problem) return { problem, ...(problem === 'COUPON_MIN_AMOUNT' ? { min_amount: coupon.min_amount } : {}) }
  return { coupon }
}

/**
 * Inside the order's transaction, before the order is priced: locks the coupon's row and
 * checks it again. Resolves the coupon, or throws the coded 409.
 * The lock is held until the transaction ends, so another order asking for the same code
 * waits here and then sees this one's use.
 */
async function lockCoupon(tx, userId, typedCode, subtotal, now = new Date()) {
  const code = normaliseCode(typedCode)
  if (!code) throw couponError('COUPON_UNKNOWN')
  const locked = await tx.$queryRaw`SELECT id FROM "Coupon" WHERE code = ${code} FOR UPDATE`
  if (locked.length === 0) throw couponError('COUPON_UNKNOWN')
  // Read after the lock: this is the row as the last committed order left it.
  const coupon = await tx.coupon.findUnique({ where: { id: locked[0].id } })
  const userUses = await tx.couponRedemption.count({ where: { coupon_id: coupon.id, user_id: userId } })
  const problem = couponProblem(coupon, { subtotal, userUses, now })
  if (problem) throw couponError(problem, coupon)
  return coupon
}

/** Inside the order's transaction, after the order row exists: records the use. */
async function recordRedemption(tx, coupon, { userId, orderId, amount }) {
  await tx.couponRedemption.create({ data: { coupon_id: coupon.id, user_id: userId, order_id: orderId, amount } })
  await tx.coupon.update({ where: { id: coupon.id }, data: { used_count: { increment: 1 } } })
}

/**
 * Inside the transaction that cancels an order: gives its coupon use back. The redemption
 * row is removed and used_count goes down by exactly the rows removed, so calling it twice
 * releases once.
 */
async function releaseRedemption(tx, orderId) {
  const rows = await tx.couponRedemption.findMany({ where: { order_id: orderId }, select: { id: true, coupon_id: true } })
  let released = 0
  for (const row of rows) {
    const removed = await tx.couponRedemption.deleteMany({ where: { id: row.id } })
    if (removed.count !== 1) continue
    await tx.coupon.updateMany({ where: { id: row.coupon_id, used_count: { gt: 0 } }, data: { used_count: { decrement: 1 } } })
    released += 1
  }
  return released
}

module.exports = {
  listCoupons, createCoupon, updateCoupon, deleteCoupon,
  checkCoupon, lockCoupon, recordRedemption, releaseRedemption,
}
