const prisma = require('../../config/db')

function conflict() {
  const err = new Error('Another vendor already uses this email address')
  err.status = 409
  return err
}

// Email addresses are compared without regard to case, so "Print@x.np" and "print@x.np"
// are one vendor.
const sameEmail = (email) => ({ equals: email, mode: 'insensitive' })

// The unique index is the last word when two requests race.
const isUniqueClash = (err) => err?.code === 'P2002'

async function createVendor(data) {
  const existing = await prisma.vendor.findFirst({ where: { email: sameEmail(data.email) } })
  if (existing) {
    const err = new Error(existing.is_active
      ? 'Vendor with this email already exists'
      : 'A blocked vendor already uses this email address. Activate that vendor instead of adding it again')
    err.status = 409
    throw err
  }

  try {
    return await prisma.vendor.create({ data })
  } catch (err) {
    if (isUniqueClash(err)) throw conflict()
    throw err
  }
}

// Orders a vendor is working on now: sent to them and not yet delivered.
const OPEN_STATUSES = ['CONFIRMED', 'PROCESSING']
const COMPLETED_STATUSES = ['DELIVERED', 'COMPLETED']

/**
 * Every vendor, active and blocked, for the admin's vendor list. Each carries
 * `order_count` (every order ever sent to them), `open_order_count` (in progress now),
 * `completed_order_count`, `total_cards_printed`, and `last_assigned_at`.
 * Not for choosing who gets an order: that is listAssignableVendors.
 */
async function listVendors() {
  const [vendors, open, completed, cardStats] = await Promise.all([
    prisma.vendor.findMany({
      orderBy: { created_at: 'desc' },
      include: {
        _count: { select: { orders: true } },
      },
    }),
    prisma.printingOrder.groupBy({
      by: ['vendor_id'],
      where: { vendor_id: { not: null }, status: { in: OPEN_STATUSES } },
      _count: { _all: true },
    }),
    prisma.printingOrder.groupBy({
      by: ['vendor_id'],
      where: { vendor_id: { not: null }, status: { in: COMPLETED_STATUSES } },
      _count: { _all: true },
    }),
    prisma.printingOrder.groupBy({
      by: ['vendor_id'],
      where: { vendor_id: { not: null }, status: { not: 'CANCELLED' } },
      _sum: { quantity: true },
      _max: { updated_at: true },
    }),
  ])
  const openBy = new Map(open.map((row) => [row.vendor_id, row._count._all]))
  const completedBy = new Map(completed.map((row) => [row.vendor_id, row._count._all]))
  const statsBy = new Map(cardStats.map((row) => [row.vendor_id, { cards: row._sum.quantity || 0, last: row._max.updated_at || null }]))

  return vendors.map(({ _count, ...vendor }) => ({
    ...vendor,
    order_count: _count.orders,
    open_order_count: openBy.get(vendor.id) || 0,
    completed_order_count: completedBy.get(vendor.id) || 0,
    total_cards_printed: statsBy.get(vendor.id)?.cards || 0,
    last_assigned_at: statsBy.get(vendor.id)?.last || null,
  }))
}

/** The vendors an order may be sent to: active ones only, by name. */
async function listAssignableVendors() {
  return prisma.vendor.findMany({
    where: { is_active: true },
    orderBy: { name: 'asc' },
    select: { id: true, name: true, email: true, phone: true, address: true },
  })
}

async function getVendorById(vendorId) {
  const orderService = require('../orders/order.service')
  const vendor = await prisma.vendor.findUnique({
    where: { id: vendorId },
    include: {
      orders: {
        orderBy: { created_at: 'desc' },
        take: 25,
        // The vendor panel lists these orders; it never shows the design. The stored design
        // (with its preview images) is tens of kilobytes an order, so it is left behind.
        omit: { design_config: true, profile_snapshot: true, team_members: true },
        include: {
          user: { select: { id: true, username: true, email: true, phone: true } },
          payments: orderService.PAYMENTS_INCLUDE,
        },
      },
      _count: { select: { orders: true } },
    },
  })

  if (!vendor) {
    const err = new Error('Vendor not found')
    err.status = 404
    throw err
  }

  const [byStatus, cardsAgg] = await Promise.all([
    prisma.printingOrder.groupBy({
      by: ['status'],
      where: { vendor_id: vendorId },
      _count: { _all: true },
    }),
    prisma.printingOrder.aggregate({
      where: { vendor_id: vendorId, status: { not: 'CANCELLED' } },
      _sum: { quantity: true },
    }),
  ])

  const statusCounts = { pending: 0, confirmed: 0, processing: 0, delivered: 0, completed: 0, cancelled: 0 }
  for (const row of byStatus) {
    const k = row.status.toLowerCase()
    if (k in statusCounts) statusCounts[k] = row._count._all
  }

  const { _count, orders, ...rest } = vendor
  return {
    ...rest,
    order_count: _count.orders,
    open_order_count: statusCounts.confirmed + statusCounts.processing,
    completed_order_count: statusCounts.delivered + statusCounts.completed,
    total_cards_printed: cardsAgg?._sum?.quantity || 0,
    by_status: statusCounts,
    orders: orders.map((order) => orderService.presentOrder(order)),
  }
}

async function requireVendor(vendorId) {
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true } })
  if (!vendor) {
    const err = new Error('Vendor not found')
    err.status = 404
    throw err
  }
  return vendor
}

async function updateVendor(vendorId, data) {
  await requireVendor(vendorId)

  if (data.email) {
    const existing = await prisma.vendor.findFirst({
      where: { email: sameEmail(data.email), NOT: { id: vendorId } },
    })
    if (existing) throw conflict()
  }

  try {
    return await prisma.vendor.update({
      where: { id: vendorId },
      data,
    })
  } catch (err) {
    if (isUniqueClash(err)) throw conflict()
    throw err
  }
}

async function deactivateVendor(vendorId) {
  await requireVendor(vendorId)

  return prisma.vendor.update({
    where: { id: vendorId },
    data: { is_active: false },
  })
}

async function getActiveVendor(vendorId) {
  const vendor = await prisma.vendor.findFirst({
    where: { id: vendorId, is_active: true },
  })

  if (!vendor) {
    const err = new Error('Vendor not found or inactive')
    err.status = 404
    throw err
  }

  return vendor
}

module.exports = {
  createVendor,
  listVendors,
  listAssignableVendors,
  getVendorById,
  updateVendor,
  deactivateVendor,
  getActiveVendor,
}
