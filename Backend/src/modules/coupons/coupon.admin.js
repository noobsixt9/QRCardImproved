/* The admin panel's Coupons page. Mounted under /api/admin/coupons (admin only). */
const express = require('express')
const validate = require('../../middleware/validate')
const { parseUuid } = require('../../utils/uuid')
const { createCouponSchema, updateCouponSchema } = require('./coupon.schema')
const coupons = require('./coupon.service')

const router = express.Router()

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res)
  } catch (err) {
    next(err)
  }
}

router.get('/', handle(async (_req, res) => {
  res.status(200).json({ success: true, data: await coupons.listCoupons() })
}))

router.post('/', validate(createCouponSchema), handle(async (req, res) => {
  res.status(201).json({ success: true, message: 'Coupon created', data: await coupons.createCoupon(req.body) })
}))

// Activate, deactivate, or change the note. The terms of a code never change after it is made.
router.patch('/:id', validate(updateCouponSchema), handle(async (req, res) => {
  const data = await coupons.updateCoupon(parseUuid(req.params.id, 'coupon id'), req.body)
  res.status(200).json({ success: true, message: 'Coupon updated', data })
}))

// Only a code that was never used.
router.delete('/:id', handle(async (req, res) => {
  const data = await coupons.deleteCoupon(parseUuid(req.params.id, 'coupon id'))
  res.status(200).json({ success: true, message: 'Coupon deleted', data })
}))

module.exports = router
