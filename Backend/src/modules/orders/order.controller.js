const orderService = require('./order.service')
const { parseUuid } = require('../../utils/uuid')
const { pricingCatalog } = require('./order.pricing')
const { receiptPdf } = require('./order.receipt')
const { requestLanguage } = require('../../utils/language')
const orderEvents = require('./order.events')

// The price rules, for the checkout to describe them.
function pricing(req, res, next) {
  try {
    res.status(200).json({ success: true, data: pricingCatalog() })
  } catch (err) {
    next(err)
  }
}

// A refusal the site has its own wording for carries a short `code` (and sometimes `details`).
function refuse(res, next, err) {
  if (err?.code && typeof err.code === 'string' && err.status && err.status < 500) {
    // Told to the coupon limiter, which counts only coupon checks that failed.
    if (err.code.startsWith('COUPON_')) res.locals.couponFailed = true
    return res.status(err.status).json({ success: false, message: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) })
  }
  return next(err)
}

// What an order would cost for this buyer, with a coupon code and referral credit when
// asked for. The same sum an order is charged when it is placed.
async function quote(req, res, next) {
  try {
    const { coupon_code, use_credit, ...input } = req.body
    const data = await orderService.quoteWithDiscounts(req.user.id, input, { coupon_code, use_credit })
    if (data.coupon && !data.coupon.applied) res.locals.couponFailed = true
    res.status(200).json({ success: true, data })
  } catch (err) {
    refuse(res, next, err)
  }
}

async function create(req, res, next) {
  try {
    const order = await orderService.createOrder(req.user.id, req.body)
    res.status(201).json({
      success: true,
      message: 'Order placed successfully',
      data: orderService.presentOrder(order),
    })
  } catch (err) {
    refuse(res, next, err)
  }
}

// What a team order would cost, with each member's line.
async function teamQuote(req, res, next) {
  try {
    const data = await orderService.quoteTeamOrder(req.user.id, req.body)
    if (data.coupon && !data.coupon.applied) res.locals.couponFailed = true
    res.status(200).json({ success: true, data })
  } catch (err) {
    refuse(res, next, err)
  }
}

// One order of cards for several members of the caller's own team.
async function createTeam(req, res, next) {
  try {
    const order = await orderService.createTeamOrder(req.user.id, req.body)
    res.status(201).json({ success: true, message: 'Team order placed successfully', data: orderService.presentOrder(order) })
  } catch (err) {
    refuse(res, next, err)
  }
}

// What the checkout needs to repeat one of the caller's own orders. No prices.
async function reorderTemplate(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    res.status(200).json({ success: true, data: await orderService.getReorderTemplate(req.user.id, orderId) })
  } catch (err) {
    next(err)
  }
}

async function list(req, res, next) {
  try {
    const { orders, meta } = await orderService.listUserOrders(req.user.id, req.query)
    res.status(200).json({ success: true, data: orders.map((order) => orderService.presentOrder(order)), meta })
  } catch (err) {
    next(err)
  }
}

async function getOne(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await orderService.getUserOrder(req.user.id, orderId)
    res.status(200).json({ success: true, data: orderService.presentOrder(order, { withDesign: true }) })
  } catch (err) {
    next(err)
  }
}

async function cancel(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await orderService.cancelOrder(req.user.id, orderId)
    res.status(200).json({
      success: true,
      message: 'Order cancelled successfully',
      data: orderService.presentOrder(order),
    })
  } catch (err) {
    next(err)
  }
}

function sendPdf(res, buffer, filename) {
  res.status(200).set({
    'Content-Type': 'application/pdf',
    'Content-Length': buffer.length,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(buffer)
}

// Builds a print file from the editor's renders without placing an order.
async function previewPrintFile(req, res, next) {
  try {
    const buffer = await orderService.previewPrintFile(req.body)
    sendPdf(res, buffer, 'qrcard-print-file.pdf')
  } catch (err) {
    next(err)
  }
}

// The stored print file of one of the caller's own orders.
async function downloadPrintFile(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const { buffer } = await orderService.getUserPrintFile(req.user.id, orderId)
    sendPdf(res, buffer, `qrcard-print-${orderId.slice(0, 8)}.pdf`)
  } catch (err) {
    next(err)
  }
}

// The payment receipt of one of the caller's own orders, paid or not.
async function downloadReceipt(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await orderService.getUserOrder(req.user.id, orderId)
    // In the language of the page the customer downloads it from (Nepali needs the server's Devanagari font).
    const { buffer, filename } = await receiptPdf({ ...order, user: { username: req.user.username } }, requestLanguage(req))
    sendPdf(res, buffer, filename)
  } catch (err) {
    next(err)
  }
}

// Saves (or replaces) the photo of the bank transfer slip for one of the caller's own orders.
async function uploadPaymentProof(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const order = await orderService.savePaymentProof(req.user.id, orderId, req.file)
    res.status(200).json({ success: true, message: 'Payment proof uploaded', data: orderService.presentOrder(order) })
  } catch (err) {
    next(err)
  }
}

// The caller's own proof, back to them. Never a public address.
async function viewPaymentProof(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const { buffer, type } = await orderService.getUserPaymentProof(req.user.id, orderId)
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

// The public lines of one of the caller's own orders, oldest first. Never cached.
async function listEvents(req, res, next) {
  try {
    const orderId = parseUuid(req.params.id, 'order id')
    const events = await orderEvents.listPublicEvents(req.user.id, orderId)
    res.status(200).set('Cache-Control', 'private, no-store').json({ success: true, data: events })
  } catch (err) {
    next(err)
  }
}

module.exports = { listEvents, pricing, quote, create, teamQuote, createTeam, reorderTemplate, list, getOne, cancel, previewPrintFile, downloadPrintFile, downloadReceipt, uploadPaymentProof, viewPaymentProof }
