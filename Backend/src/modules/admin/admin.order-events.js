/*
 * An order's history for the admin's order panel. Mounted under /api/admin/orders (admin
 * only: the parent router has already checked that).
 *
 *   GET  /:id/events   every line, public and private, with who did it
 *   POST /:id/notes    add a note: private unless `is_public` is true ("Show to Customer")
 *
 * The lines themselves are written by whoever changes the order (orders/order.events.js).
 * A note cannot be edited or removed afterwards: the history only grows.
 */
const express = require('express')
const { z } = require('zod')
const prisma = require('../../config/db')
const { parseUuid } = require('../../utils/uuid')
const { fail, handle, validated } = require('./admin.http')
const orderEvents = require('../orders/order.events')
const { recordAdminAction } = require('./admin.audit')

const noteSchema = z.object({
  text: z.string({ required_error: 'Write the note first' }).trim().min(1, 'Write the note first').max(orderEvents.NOTE_MAX, `A note is at most ${orderEvents.NOTE_MAX} characters`),
  is_public: z.boolean().optional(),
}).strict()

const router = express.Router()

router.get('/:id/events', handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const order = await prisma.printingOrder.findUnique({ where: { id: orderId }, select: { id: true } })
  if (!order) throw fail(404, 'Order not found', 'NOT_FOUND')
  res.status(200).json({ success: true, data: await orderEvents.listAllEvents(orderId) })
}))

router.post('/:id/notes', validated(noteSchema), handle(async (req, res) => {
  const orderId = parseUuid(req.params.id, 'order id')
  const isPublic = req.body.is_public === true
  // The note and its audit line commit together.
  await prisma.$transaction(async (tx) => {
    const event = await orderEvents.addAdminNote(orderId, { text: req.body.text, isPublic }, req.user.id, tx)
    await recordAdminAction(req, {
      action: 'ORDER_NOTE_ADDED',
      targetType: 'ORDER',
      targetId: orderId,
      summary: `Order ${orderId.slice(0, 8)}: ${isPublic ? 'note for the customer' : 'private note'} added`,
      detail: { event_id: event.id, is_public: isPublic, text: req.body.text },
    }, tx)
  })
  res.status(201).json({
    success: true,
    message: isPublic ? 'Note added. The customer can see it on their order.' : 'Private note added.',
    data: await orderEvents.listAllEvents(orderId),
  })
}))

module.exports = router
