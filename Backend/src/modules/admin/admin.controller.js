const adminService = require('./admin.service')
const orderService = require('../orders/order.service')
const vendorService = require('../vendor/vendor.service')
const { parseUuid } = require('../../utils/uuid')
const { getOrderDetail } = require('./admin.order-detail')

async function dashboard(_req, res, next) {
  try {
    const data = await adminService.getDashboard()
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function getOrder(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    // Everything the order panel shows, in one answer (admin.order-detail.js).
    res.status(200).json({ success: true, data: await getOrderDetail(orderId) })
  } catch (err) {
    next(err)
  }
}

// The PDF for the printer: the stored print-ready file, or the legacy layout for an order without one.
async function downloadOrderPrintFile(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const { kind, buffer, filename } = await adminService.getOrderPrintFile(orderId)
    res.status(200).set({
      'Content-Type': 'application/pdf',
      'Content-Length': buffer.length,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Print-File-Kind': kind,
      'Access-Control-Expose-Headers': 'X-Print-File-Kind, Content-Disposition',
    })
    res.end(buffer)
  } catch (err) {
    next(err)
  }
}

async function updateOrderTracking(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await adminService.setOrderTracking(orderId, req.body, req.user.id)
    req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: tracking details ${order.tracking_number ? 'saved' : 'cleared'}`, detail: { courier_name: order.courier_name || null, tracking_number: order.tracking_number || null, customer_id: order.user_id } })
    res.status(200).json({
      success: true,
      message: order.tracking_number ? 'Tracking details saved' : 'Tracking details cleared',
      data: orderService.presentOrder(order),
    })
  } catch (err) {
    next(err)
  }
}

async function markOrderPaid(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await adminService.markOrderPaid(orderId, req.user.id)
    req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: marked paid by hand (${order.payment_method})`, detail: { before: { payment_status: 'UNPAID' }, after: { payment_status: order.payment_status }, payment_method: order.payment_method, amount: order.total_amount, customer_id: order.user_id } })
    res.status(200).json({ success: true, message: 'Order marked as paid', data: orderService.presentOrder(order) })
  } catch (err) {
    next(err)
  }
}

// The customer's bank transfer slip, for the admin who checks it.
async function viewPaymentProof(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const { buffer, type } = await orderService.getPaymentProof(orderId)
    res.status(200).set({
      'Content-Type': type,
      'Content-Length': buffer.length,
      'Content-Disposition': 'inline',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(buffer)
  } catch (err) {
    next(err)
  }
}

async function downloadOrderReceipt(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const { buffer, filename } = await adminService.getOrderReceipt(orderId)
    res.status(200).set({
      'Content-Type': 'application/pdf',
      'Content-Length': buffer.length,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(buffer)
  } catch (err) {
    next(err)
  }
}

async function updateOrderStatus(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const before = await require('../../config/db').printingOrder.findUnique({ where: { id: orderId }, select: { status: true } })
    const order = await adminService.updateOrderStatus(orderId, req.body.status, req.user.id)
    req.audit?.set({ summary: `Order ${orderId.slice(0, 8)}: status ${before?.status || '?'} → ${order.status}`, detail: { before: { status: before?.status || null }, after: { status: order.status }, customer_id: order.user_id } })
    res.status(200).json({
      success: true,
      message: 'Order status updated successfully',
      data: orderService.presentOrder(order),
    })
  } catch (err) {
    next(err)
  }
}

async function createVendor(req, res, next) {
  try {
    const vendor = await vendorService.createVendor(req.body)
    req.audit?.set({ targetId: vendor.id, summary: `Vendor created: ${vendor.name}`, detail: { after: req.body } })
    res.status(201).json({
      success: true,
      message: 'Vendor created successfully',
      data: vendor,
    })
  } catch (err) {
    next(err)
  }
}

async function listVendors(_req, res, next) {
  try {
    const vendors = await vendorService.listVendors()
    res.status(200).json({ success: true, data: vendors })
  } catch (err) {
    next(err)
  }
}

async function getVendor(req, res, next) {
  try {
    const vendorId = parseUuid(req.params.id, 'vendor id')
    const vendor = await vendorService.getVendorById(vendorId)
    res.status(200).json({ success: true, data: vendor })
  } catch (err) {
    next(err)
  }
}

async function updateVendor(req, res, next) {
  try {
    const vendorId = parseUuid(req.params.id, 'vendor id')
    const vendor = await vendorService.updateVendor(vendorId, req.body)
    req.audit?.set({ summary: `Vendor updated: ${vendor.name}`, detail: { changed: req.body } })
    res.status(200).json({
      success: true,
      message: 'Vendor updated successfully',
      data: vendor,
    })
  } catch (err) {
    next(err)
  }
}

async function deleteVendor(req, res, next) {
  try {
    const vendorId = parseUuid(req.params.id, 'vendor id')
    const vendor = await vendorService.deactivateVendor(vendorId)
    req.audit?.set({ summary: `Vendor deactivated: ${vendor.name}`, detail: { after: { is_active: false } } })
    res.status(200).json({
      success: true,
      message: 'Vendor deactivated successfully',
      data: vendor,
    })
  } catch (err) {
    next(err)
  }
}

module.exports = {
  dashboard,
  getOrder,
  downloadOrderPrintFile,
  updateOrderStatus,
  updateOrderTracking,
  markOrderPaid,
  viewPaymentProof,
  downloadOrderReceipt,
  createVendor,
  listVendors,
  getVendor,
  updateVendor,
  deleteVendor,
}
