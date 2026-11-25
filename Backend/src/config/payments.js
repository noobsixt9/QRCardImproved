/*
 * Payment provider settings, read from the environment each time they are needed.
 * A provider with missing or contradictory settings is "unavailable": it is listed as
 * not set up, and nothing can be paid through it.
 *
 *   ESEWA_MODE          test | live   (test when not given)
 *   ESEWA_PRODUCT_CODE  the merchant code
 *   ESEWA_SECRET_KEY    the signing secret
 *   ESEWA_FORM_URL      optional: replaces the payment form address for the mode
 *   ESEWA_STATUS_URL    optional: replaces the status check address for the mode
 *
 *   KHALTI_MODE         test | live   (test when not given)
 *   KHALTI_SECRET_KEY   the merchant secret key for that mode
 *   KHALTI_BASE_URL     optional: replaces the API address for the mode
 *
 * Bank transfer is paid outside the site: the buyer sends the money to this account,
 * uploads a photo of the slip, and an admin marks the order paid.
 *   BANK_NAME            the bank                      (needed)
 *   BANK_ACCOUNT_NUMBER  the account number            (needed)
 *   BANK_ACCOUNT_NAME    the account holder
 *   BANK_BRANCH          the branch
 *   FONEPAY_QR_URL       optional: https address of the shop's Fonepay QR image
 */

const ESEWA_URLS = {
  test: {
    form: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form',
    status: 'https://rc.esewa.com.np/api/epay/transaction/status/',
  },
  live: {
    form: 'https://epay.esewa.com.np/api/epay/main/v2/form',
    // TODO(owner): NOT CONFIRMED. The live status host has not been checked against a real
    // merchant account. Confirm it with eSewa when the live credentials arrive and set
    // ESEWA_STATUS_URL to the confirmed address. Payments are only marked paid after this
    // address answers, so a wrong one fails safe: nothing is marked paid.
    status: 'https://epay.esewa.com.np/api/epay/transaction/status/',
  },
}

const KHALTI_URLS = {
  test: 'https://dev.khalti.com/api/v2/',
  live: 'https://khalti.com/api/v2/',
}

// The public sandbox merchant code. It must never be used in live mode.
const ESEWA_SANDBOX_CODE = 'EPAYTEST'

const clean = (value) => String(value || '').trim()

function readMode(value) {
  const mode = clean(value).toLowerCase() || 'test'
  return mode === 'test' || mode === 'live' ? mode : null
}

function httpsUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1' ? url.toString() : null
  } catch {
    return null
  }
}

function esewaConfig() {
  const mode = readMode(process.env.ESEWA_MODE)
  const productCode = clean(process.env.ESEWA_PRODUCT_CODE)
  // Not trimmed: the secret is used exactly as given.
  const secret = process.env.ESEWA_SECRET_KEY || ''
  const base = { id: 'ESEWA', label: 'eSewa', mode: mode || 'test', testMode: mode !== 'live' }

  if (!mode) return { ...base, available: false, reason: 'ESEWA_MODE must be test or live' }
  if (!productCode || !secret) return { ...base, available: false, reason: 'eSewa credentials are not set' }
  if (mode === 'live' && productCode === ESEWA_SANDBOX_CODE) {
    return { ...base, available: false, reason: 'The eSewa sandbox merchant code cannot be used in live mode' }
  }

  const formUrl = httpsUrl(clean(process.env.ESEWA_FORM_URL) || ESEWA_URLS[mode].form)
  const statusUrl = httpsUrl(clean(process.env.ESEWA_STATUS_URL) || ESEWA_URLS[mode].status)
  if (!formUrl || !statusUrl) return { ...base, available: false, reason: 'An eSewa address is not a valid https URL' }

  return { ...base, available: true, productCode, secret, formUrl, statusUrl }
}

function khaltiConfig() {
  const mode = readMode(process.env.KHALTI_MODE)
  const secret = clean(process.env.KHALTI_SECRET_KEY)
  const base = { id: 'KHALTI', label: 'Khalti', mode: mode || 'test', testMode: mode !== 'live' }

  if (!mode) return { ...base, available: false, reason: 'KHALTI_MODE must be test or live' }
  if (!secret) return { ...base, available: false, reason: 'The Khalti secret key is not set' }

  const baseUrl = httpsUrl(clean(process.env.KHALTI_BASE_URL) || KHALTI_URLS[mode])
  if (!baseUrl) return { ...base, available: false, reason: 'The Khalti address is not a valid https URL' }

  return { ...base, available: true, secret, baseUrl: baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/` }
}

/** The shop's bank account. These details are shown to signed-in buyers: they are not secrets. */
function bankConfig() {
  const line = (value) => clean(value).replace(/\s+/g, ' ').slice(0, 120)
  const bankName = line(process.env.BANK_NAME)
  const accountNumber = line(process.env.BANK_ACCOUNT_NUMBER)
  const base = { id: 'BANK_TRANSFER', label: 'Bank Transfer / Fonepay', mode: 'manual', testMode: false }
  if (!bankName || !accountNumber) return { ...base, available: false, reason: 'BANK_NAME and BANK_ACCOUNT_NUMBER are not set' }
  const qr = clean(process.env.FONEPAY_QR_URL)
  return {
    ...base,
    available: true,
    details: {
      bank_name: bankName,
      account_name: line(process.env.BANK_ACCOUNT_NAME) || null,
      account_number: accountNumber,
      branch: line(process.env.BANK_BRANCH) || null,
      // Anything but an https address is left out rather than shown.
      fonepay_qr_url: (qr && httpsUrl(qr)) || null,
    },
  }
}

function providerConfig(id) {
  if (id === 'ESEWA') return esewaConfig()
  if (id === 'KHALTI') return khaltiConfig()
  if (id === 'BANK_TRANSFER') return bankConfig()
  return null
}

/**
 * Every payment method as the site may show it: no credentials, no addresses.
 * Bank transfer carries the account to pay into (`details`) when it is set up.
 */
function listProviders() {
  return [esewaConfig(), khaltiConfig(), bankConfig()].map((config) => ({
    id: config.id,
    label: config.label,
    available: config.available,
    mode: config.mode,
    test_mode: config.testMode,
    ...(config.id === 'BANK_TRANSFER' ? { manual: true } : {}),
    ...(config.details ? { details: config.details } : {}),
  }))
}

// How long we wait for a provider to answer before giving up.
const PROVIDER_TIMEOUT_MS = 12_000

module.exports = { esewaConfig, khaltiConfig, bankConfig, providerConfig, listProviders, PROVIDER_TIMEOUT_MS, ESEWA_URLS, KHALTI_URLS }
