/*
 * Vendor routes of the admin order desk. Mounted under /api/admin/vendors, ahead of the
 * older vendor routes in admin.routes.js (admin only: the parent router has checked that).
 *
 *   GET /assignable   the vendors an order may be sent to: active ones only
 *
 * The full list, with blocked vendors, is GET /api/admin/vendors and is for the Vendors page.
 */
const express = require('express')
const vendorService = require('../vendor/vendor.service')

const router = express.Router()

router.get('/assignable', async (_req, res, next) => {
  try {
    res.status(200).json({ success: true, data: await vendorService.listAssignableVendors() })
  } catch (err) {
    next(err)
  }
})

module.exports = router
