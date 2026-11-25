const paymentService = require('./payment.service')
const { surfaceBaseUrl } = require('../../config/origins')

function providers(req, res, next) {
  try {
    res.status(200).json({ success: true, data: paymentService.listProviders() })
  } catch (err) {
    next(err)
  }
}

async function initiate(req, res, next) {
  try {
    // The provider sends the customer back to /payment/…, which is a page of the app: the app
    // address (the caller's own origin only when it is that address, or on one address).
    const data = await paymentService.initiatePayment(req.user.id, req.body, surfaceBaseUrl('app', req))
    res.status(201).json({ success: true, message: 'Payment started', data })
  } catch (err) {
    next(err)
  }
}

async function verifyEsewa(req, res, next) {
  try {
    const data = await paymentService.verifyEsewa(req.user.id, req.body)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function verifyKhalti(req, res, next) {
  try {
    const data = await paymentService.verifyKhalti(req.user.id, req.body)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

async function recheck(req, res, next) {
  try {
    const data = await paymentService.recheckPayment(req.user.id, req.body)
    res.status(200).json({ success: true, data })
  } catch (err) {
    next(err)
  }
}

module.exports = { providers, initiate, verifyEsewa, verifyKhalti, recheck }
