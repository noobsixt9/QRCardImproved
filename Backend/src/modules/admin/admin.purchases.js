/*
 * Admin: plan purchases (accounts buying a plan themselves). Mounted on the admin router by
 * admin.routes.js, which already requires a signed-in admin.
 *
 *   GET  /plan-purchases                      ?status=&method=&proof=1&q=&page=&limit=  the list,
 *                                             with the plan revenue figures and whether limits are enforced
 *   GET  /plan-purchases/:id/payment-proof    the buyer's transfer slip (admins only; never under /uploads)
 *   POST /plan-purchases/:id/mark-paid        a bank transfer was checked: activates the plan
 *   POST /plan-purchases/:id/reject-proof     { note } removes the slip and asks the buyer for a new one
 *   POST /plan-purchases/:id/refund           { amount, note, end_plan?, password | username } records a refund
 *                                             of a paid purchase (the money itself is returned outside the app);
 *                                             the acting admin confirms with their own password (admin.reauth.js)
 *
 * eSewa and Khalti purchases are settled by the provider only (re-check them on the Payments page).
 */
const express = require('express')
const { z } = require('zod')
const { parseUuid } = require('../../utils/uuid')
const { validated, handle } = require('./admin.http')
const { searchText } = require('./admin.orders.rules')
const purchases = require('../plans/plan.purchase.service')
const { STATUSES, METHODS } = require('../plans/plan.purchase.rules')
const { confirmActingAdmin, reauthLimiter } = require('./admin.reauth')

const router = express.Router()

const upper = (values) => z.preprocess(
  (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : undefined),
  z.enum(values).optional(),
)

const listSchema = z.object({
  q: searchText,
  status: upper(STATUSES),
  method: upper(METHODS),
  // Only pending bank transfers whose slip is waiting to be checked.
  proof: z.preprocess((v) => v === '1' || v === 'true' || v === true, z.boolean()),
  // Only purchases with a refund recorded.
  refunded: z.preprocess((v) => v === '1' || v === 'true' || v === true, z.boolean()),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})

const rejectSchema = z.object({
  note: z.string({ required_error: 'Say what is wrong with the slip' }).trim().min(3, 'Say what is wrong with the slip').max(200, 'Note must be 200 characters or fewer'),
}).strict()

// The amount is in paisa and is checked again against what was paid and not yet refunded.
const refundSchema = z.object({
  amount: z.number({ required_error: 'Enter the amount that was refunded', invalid_type_error: 'The amount must be a number of paisa' })
    .int('The amount must be a whole number of paisa').positive('Enter the amount that was refunded').max(100_000_000, 'That amount is too large'),
  note: z.string({ required_error: 'Say how the refund was sent', invalid_type_error: 'The note must be text' })
    .trim().min(5, 'Say how the refund was sent, in at least 5 characters').max(200, 'The note can be at most 200 characters'),
  end_plan: z.boolean({ invalid_type_error: 'end_plan must be true or false' }).optional(),
  password: z.string().max(200).optional(),
  username: z.string().max(100).optional(),
}).strict()

router.get('/plan-purchases', validated(listSchema, 'query'), handle(async (req, res) => {
  const { items, meta, ...rest } = await purchases.adminList(req.query)
  res.status(200).json({ success: true, data: items, meta, ...rest })
}))

router.get('/plan-purchases/:id/payment-proof', handle(async (req, res) => {
  const { buffer, type } = await purchases.adminPaymentProof(parseUuid(req.params.id, 'purchase id'))
  res.status(200).set({
    'Content-Type': type,
    'Content-Length': buffer.length,
    'Content-Disposition': 'inline',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(buffer)
}))

router.post('/plan-purchases/:id/mark-paid', handle(async (req, res) => {
  const data = await purchases.adminMarkPaid(parseUuid(req.params.id, 'purchase id'), req.user)
  res.status(200).json({ success: true, message: 'Purchase marked paid and the plan activated', data })
}))

router.post('/plan-purchases/:id/reject-proof', validated(rejectSchema), handle(async (req, res) => {
  const data = await purchases.adminRejectProof(parseUuid(req.params.id, 'purchase id'), req.body, req.user)
  res.status(200).json({ success: true, message: 'Transfer slip rejected and the buyer notified', data })
}))

router.post('/plan-purchases/:id/refund', reauthLimiter, validated(refundSchema), handle(async (req, res) => {
  const id = parseUuid(req.params.id, 'purchase id')
  await confirmActingAdmin(req.user.id, { password: req.body.password, username: req.body.username, code: req.get('x-two-step-code') })
  const { amount, note, end_plan } = req.body
  const data = await purchases.adminRefund(id, { amount, note, end_plan }, req.user)
  res.status(200).json({
    success: true,
    message: data.plan_ended ? 'Refund recorded and the plan ended. Send the money to the buyer outside the app.' : 'Refund recorded. Send the money to the buyer outside the app.',
    data,
  })
}))

module.exports = router
