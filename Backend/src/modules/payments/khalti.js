/*
 * Khalti ePayment: starting a payment and looking one up. Amounts are whole paisa.
 * Nothing the browser brings back from Khalti is trusted: only lookup() decides.
 */
const { PROVIDER_TIMEOUT_MS } = require('../../config/payments')

// Khalti refuses anything up to Rs. 10.
const MIN_AMOUNT = 10_00

function providerError(status, message, code = 'PROVIDER_UNREACHABLE') {
  const err = new Error(message)
  err.status = status
  err.code = code
  return err
}

async function call(path, payload, config, fetchImpl) {
  let response
  let body = null
  try {
    response = await fetchImpl(new URL(path, config.baseUrl), {
      method: 'POST',
      headers: {
        Authorization: `Key ${config.secret}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
    body = await response.json().catch(() => null)
  } catch {
    throw providerError(502, 'Khalti could not be reached. Please try again in a moment.')
  }
  if (response.status === 401 || response.status === 403) {
    // The key is wrong or was withdrawn. Said plainly, without repeating Khalti's wording.
    throw providerError(502, 'Khalti did not accept this shop\'s merchant key, so Khalti payments are unavailable right now.', 'PROVIDER_AUTH')
  }
  return { status: response.status, body: body && typeof body === 'object' ? body : {} }
}

/**
 * Starts a payment. Resolves { pidx, paymentUrl, expiresAt }.
 * The address is only accepted when it is an https page on Khalti's own domain.
 */
async function initiate({ amount, reference, orderName, returnUrl, websiteUrl }, config, fetchImpl = fetch) {
  const { status, body } = await call('epayment/initiate/', {
    return_url: returnUrl,
    website_url: websiteUrl,
    amount,
    purchase_order_id: reference,
    purchase_order_name: orderName,
  }, config, fetchImpl)

  if (status < 200 || status >= 300 || typeof body.pidx !== 'string' || typeof body.payment_url !== 'string') {
    throw providerError(502, 'Khalti could not start this payment. Please try again or choose another payment method.', 'PROVIDER_REJECTED')
  }

  let paymentUrl
  try {
    paymentUrl = new URL(body.payment_url)
  } catch {
    paymentUrl = null
  }
  const onKhalti = paymentUrl && paymentUrl.protocol === 'https:' && /(^|\.)khalti\.com$/i.test(paymentUrl.hostname)
  if (!onKhalti) {
    throw providerError(502, 'Khalti could not start this payment. Please try again or choose another payment method.', 'PROVIDER_REJECTED')
  }

  return { pidx: body.pidx, paymentUrl: paymentUrl.toString(), expiresAt: body.expires_at || null }
}

/**
 * What a Khalti lookup status means for us. Only "Completed" is paid; anything we do
 * not recognise is treated as not paid and left open.
 */
function mapStatus(status) {
  switch (status) {
    case 'Completed': return 'PAID'
    case 'Pending':
    case 'Initiated': return 'PENDING'
    case 'Expired': return 'EXPIRED'
    case 'User canceled': return 'CANCELLED'
    case 'Refunded':
    case 'Partially Refunded': return 'FAILED'
    default: return 'PENDING'
  }
}

/**
 * Asks Khalti, server to server, what became of a payment.
 * Resolves { state, status, providerRef, amount (paisa), pidx }.
 * "Expired" and "User canceled" arrive as HTTP 400 with a normal body, so the body is
 * read whatever the status code.
 */
async function lookup(pidx, config, fetchImpl = fetch) {
  const { body } = await call('epayment/lookup/', { pidx }, config, fetchImpl)
  if (typeof body.status !== 'string') {
    throw providerError(502, 'Khalti did not give a clear answer about the payment. Please check again in a moment.')
  }
  return {
    state: mapStatus(body.status),
    status: body.status,
    providerRef: body.transaction_id ? String(body.transaction_id) : null,
    amount: Number.isInteger(body.total_amount) ? body.total_amount : null,
    pidx: body.pidx ?? null,
  }
}

module.exports = { initiate, lookup, mapStatus, MIN_AMOUNT }
