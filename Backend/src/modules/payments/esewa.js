/*
 * eSewa ePay v2: signing the payment form, reading the signed answer eSewa sends back
 * through the browser, and asking eSewa itself whether a transaction was paid.
 *
 * Amounts cross this file in paisa and are sent to eSewa in rupees as plain decimals.
 */
const crypto = require('crypto')
const { PROVIDER_TIMEOUT_MS } = require('../../config/payments')

const REQUEST_SIGNED_FIELDS = 'total_amount,transaction_uuid,product_code'
// An answer that does not sign all of these proves nothing we need to know.
const REQUIRED_RESPONSE_FIELDS = ['status', 'total_amount', 'transaction_uuid', 'product_code']
const MAX_DATA_CHARS = 4096

/** Paisa as the rupee figure eSewa expects: "1600", "1507.5". */
function rupees(paisa) {
  return String(paisa / 100)
}

/** A rupee figure from eSewa (1000.0, "1,000.0") as paisa, or null when it is not a number. */
function toPaisa(value) {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').replace(/,/g, ''))
  if (!Number.isFinite(number) || number < 0) return null
  return Math.round(number * 100)
}

function hmac(secret, message) {
  return crypto.createHmac('sha256', secret).update(message).digest()
}

function sign(secret, message) {
  return hmac(secret, message).toString('base64')
}

/** The signature of a payment request. */
function requestSignature({ totalAmount, transactionUuid, productCode }, secret) {
  return sign(secret, `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${productCode}`)
}

/**
 * The hidden form the browser posts to eSewa. The whole price goes in `amount`; tax,
 * service and delivery charges are sent as zero so the four always add up to the total.
 */
function buildForm({ amount, reference, successUrl, failureUrl }, config) {
  const total = rupees(amount)
  return {
    url: config.formUrl,
    fields: {
      amount: total,
      tax_amount: '0',
      total_amount: total,
      transaction_uuid: reference,
      product_code: config.productCode,
      product_service_charge: '0',
      product_delivery_charge: '0',
      success_url: successUrl,
      failure_url: failureUrl,
      signed_field_names: REQUEST_SIGNED_FIELDS,
      signature: requestSignature({ totalAmount: total, transactionUuid: reference, productCode: config.productCode }, config.secret),
    },
  }
}

function invalid(message) {
  const err = new Error(message)
  err.status = 400
  err.code = 'ESEWA_INVALID_CALLBACK'
  return err
}

/**
 * Each top-level value of a flat JSON object exactly as it is written in the text:
 * `1000.0` stays "1000.0" (JSON.parse would make it 1000 and the signature would not
 * match). Strings are unescaped. Throws when the text is not one flat object or names a
 * key twice.
 */
function rawFields(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    throw invalid('The payment response could not be read')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalid('The payment response could not be read')

  const fields = {}
  const body = text.trim().slice(1, -1)
  const pair = /\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"|[^,{}[\]\s"]+)\s*(,|$)/gy
  let end = 0
  let match
  while ((match = pair.exec(body))) {
    const key = JSON.parse(match[1])
    if (Object.hasOwn(fields, key)) throw invalid('The payment response could not be read')
    fields[key] = match[2].startsWith('"') ? JSON.parse(match[2]) : match[2]
    end = pair.lastIndex
  }
  // Anything the pattern did not consume means a nested or malformed value.
  if (end !== body.length || Object.keys(fields).length !== Object.keys(parsed).length) {
    throw invalid('The payment response could not be read')
  }
  return fields
}

/** Decodes the Base64 `data` value eSewa adds to the success address. */
function decodeCallback(data) {
  if (typeof data !== 'string' || !data || data.length > MAX_DATA_CHARS) throw invalid('The payment response could not be read')
  // Base64 from a query string may arrive with "+" turned into a space, or URL-safe.
  const normalised = data.trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/')
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalised)) throw invalid('The payment response could not be read')
  return rawFields(Buffer.from(normalised, 'base64').toString('utf8'))
}

/**
 * Checks the signature on a decoded answer, in constant time.
 * Returns the fields when it is genuine and throws a 400 otherwise.
 */
function verifyCallback(fields, secret) {
  const names = String(fields.signed_field_names || '').split(',').map((name) => name.trim()).filter(Boolean)
  if (typeof fields.signature !== 'string' || names.length === 0) throw invalid('The payment response is not signed')
  for (const required of REQUIRED_RESPONSE_FIELDS) {
    if (!names.includes(required)) throw invalid('The payment response is not signed')
  }
  if (names.some((name) => name === 'signature' || !Object.hasOwn(fields, name))) throw invalid('The payment response is not signed')

  const message = names.map((name) => `${name}=${fields[name]}`).join(',')
  const expected = hmac(secret, message)
  const given = Buffer.from(fields.signature, 'base64')
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    throw invalid('The payment response has an invalid signature')
  }
  return fields
}

/** decodeCallback + verifyCallback: the signed fields of a genuine answer. */
function readCallback(data, secret) {
  return verifyCallback(decodeCallback(data), secret)
}

/**
 * What an eSewa status means for us. Only COMPLETE is paid. Everything we do not
 * recognise is treated as not paid and left open.
 */
function mapStatus(status) {
  switch (status) {
    case 'COMPLETE': return 'PAID'
    case 'CANCELED': return 'CANCELLED'
    case 'FULL_REFUND':
    case 'PARTIAL_REFUND': return 'FAILED'
    case 'NOT_FOUND': return 'NOT_FOUND'
    default: return 'PENDING' // PENDING, AMBIGUOUS, anything new
  }
}

function unreachable(message) {
  const err = new Error(message)
  err.status = 502
  err.code = 'PROVIDER_UNREACHABLE'
  return err
}

/**
 * Asks eSewa, server to server, what became of a transaction.
 * Resolves { state, status, providerRef, amount (paisa), productCode, reference }.
 */
async function fetchStatus({ reference, amount }, config, fetchImpl = fetch) {
  const url = new URL(config.statusUrl)
  url.searchParams.set('product_code', config.productCode)
  url.searchParams.set('total_amount', rupees(amount))
  url.searchParams.set('transaction_uuid', reference)

  let body
  try {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    })
    body = await response.json()
  } catch {
    throw unreachable('eSewa could not be reached to confirm the payment. Please check again in a moment.')
  }
  if (!body || typeof body !== 'object' || typeof body.status !== 'string') {
    throw unreachable('eSewa did not give a clear answer about the payment. Please check again in a moment.')
  }

  return {
    state: mapStatus(body.status),
    status: body.status,
    providerRef: body.ref_id ? String(body.ref_id) : null,
    amount: toPaisa(body.total_amount),
    productCode: body.product_code ?? null,
    reference: body.transaction_uuid ?? null,
  }
}

module.exports = {
  rupees,
  toPaisa,
  requestSignature,
  buildForm,
  decodeCallback,
  verifyCallback,
  readCallback,
  mapStatus,
  fetchStatus,
  REQUEST_SIGNED_FIELDS,
}
