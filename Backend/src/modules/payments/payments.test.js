/*
 * Run with: node --test src/modules/payments/payments.test.js
 * No database and no network: the provider calls are given a stand-in fetch.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const esewa = require('./esewa')
const khalti = require('./khalti')
const { esewaConfig, khaltiConfig, bankConfig, listProviders } = require('../../config/payments')

// eSewa's public sandbox merchant.
const SECRET = '8gBm/:&EnhH.1/q'
const CONFIG = { productCode: 'EPAYTEST', secret: SECRET, formUrl: 'https://rc-epay.esewa.com.np/api/epay/main/v2/form', statusUrl: 'https://rc.esewa.com.np/api/epay/transaction/status/' }

// A real success answer from the sandbox, exactly as eSewa wrote it (note 1000.0).
const SAMPLE_JSON = '{"transaction_code":"000AWEO","status":"COMPLETE","total_amount":1000.0,"transaction_uuid":"250610-162413","product_code":"EPAYTEST","signed_field_names":"transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names","signature":"62GcfZTmVkzhtUeh+QJ1AqiJrjoWWGof3U+eTPTZ7fA="}'
const encode = (text) => Buffer.from(text, 'utf8').toString('base64')
const SAMPLE = encode(SAMPLE_JSON)

const jsonFetch = (status, body, seen = {}) => async (url, options) => {
  seen.url = String(url)
  seen.options = options
  return { status, ok: status >= 200 && status < 300, json: async () => body }
}

test('eSewa request signature: Base64 HMAC-SHA256 over the three signed fields', () => {
  // Expected value worked out separately with:
  //   printf 'total_amount=100,transaction_uuid=11-201-13,product_code=EPAYTEST' | openssl dgst -sha256 -hmac '<secret>' -binary | base64
  assert.equal(
    esewa.requestSignature({ totalAmount: '100', transactionUuid: '11-201-13', productCode: 'EPAYTEST' }, SECRET),
    '5DZywcrTKD0gia/rsSMcrRHmJl+4Tbol6S+lWgdJ94E=',
  )
})

test('eSewa form: rupee amounts that add up, and a signature over the three signed fields', () => {
  const form = esewa.buildForm({ amount: 160750, reference: 'QRC-ABC-123', successUrl: 'https://site/s', failureUrl: 'https://site/f' }, CONFIG)
  assert.equal(form.url, CONFIG.formUrl)
  const f = form.fields
  assert.equal(f.total_amount, '1607.5')
  assert.equal(Number(f.amount) + Number(f.tax_amount) + Number(f.product_service_charge) + Number(f.product_delivery_charge), Number(f.total_amount))
  assert.equal(f.signed_field_names, 'total_amount,transaction_uuid,product_code')
  assert.equal(f.signature, esewa.requestSignature({ totalAmount: '1607.5', transactionUuid: 'QRC-ABC-123', productCode: 'EPAYTEST' }, SECRET))
  assert.equal(esewa.buildForm({ amount: 90000, reference: 'R', successUrl: 's', failureUrl: 'f' }, CONFIG).fields.total_amount, '900')
  assert.ok(!f.success_url.includes('?') && !f.failure_url.includes('?'))
})

test('eSewa response: the confirmed sandbox sample verifies', () => {
  const fields = esewa.readCallback(SAMPLE, SECRET)
  assert.equal(fields.status, 'COMPLETE')
  assert.equal(fields.transaction_uuid, '250610-162413')
  assert.equal(fields.product_code, 'EPAYTEST')
  // The amount keeps the text eSewa signed, and reads as Rs. 1,000.
  assert.equal(fields.total_amount, '1000.0')
  assert.equal(esewa.toPaisa(fields.total_amount), 100000)
})

test('eSewa response: also read when the query string turned "+" into a space', () => {
  // Signed here, with a value chosen so the Base64 text contains "+".
  const names = 'transaction_code,status,total_amount,transaction_uuid,product_code,signed_field_names'
  const signature = require('crypto').createHmac('sha256', SECRET)
    .update(`transaction_code=>>>,status=COMPLETE,total_amount=10.0,transaction_uuid=A-1,product_code=EPAYTEST,signed_field_names=${names}`).digest('base64')
  const data = encode(`{"transaction_code":">>>","status":"COMPLETE","total_amount":10.0,"transaction_uuid":"A-1","product_code":"EPAYTEST","signed_field_names":"${names}","signature":"${signature}"}`)
  assert.ok(data.includes('+'))
  assert.equal(esewa.readCallback(data, SECRET).transaction_code, '>>>')
  assert.equal(esewa.readCallback(data.replace(/\+/g, ' '), SECRET).transaction_code, '>>>')
})

const tampered = (change) => encode(change(SAMPLE_JSON))

test('eSewa response: a changed signature is rejected', () => {
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('62GcfZ', '72GcfZ')), SECRET), { status: 400 })
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('"signature":"62GcfZTmVkzhtUeh+QJ1AqiJrjoWWGof3U+eTPTZ7fA="', '"signature":""')), SECRET), { status: 400 })
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('"signature":"62GcfZTmVkzhtUeh+QJ1AqiJrjoWWGof3U+eTPTZ7fA="', '"signature":"AAAA"')), SECRET), { status: 400 })
})

test('eSewa response: a changed amount is rejected, even one that is the same number', () => {
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('1000.0', '10.0')), SECRET), { status: 400 })
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('1000.0', '1000')), SECRET), { status: 400 })
})

test('eSewa response: a changed product code, reference or status is rejected', () => {
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('"product_code":"EPAYTEST"', '"product_code":"OTHER"')), SECRET), { status: 400 })
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('250610-162413', '250610-162414')), SECRET), { status: 400 })
  assert.throws(() => esewa.readCallback(tampered((t) => t.replace('"status":"COMPLETE"', '"status":"PENDING"')), SECRET), { status: 400 })
})

test('eSewa response: the wrong secret, or a signature that skips the fields that matter, is rejected', () => {
  assert.throws(() => esewa.readCallback(SAMPLE, 'another-secret'), { status: 400 })
  // Correctly signed, but only over the transaction code: proves nothing about the amount.
  const names = 'transaction_code,signed_field_names'
  const signature = require('crypto').createHmac('sha256', SECRET).update(`transaction_code=000AWEO,signed_field_names=${names}`).digest('base64')
  const weak = JSON.stringify({ transaction_code: '000AWEO', status: 'COMPLETE', total_amount: 1000, transaction_uuid: 'X', product_code: 'EPAYTEST', signed_field_names: names, signature })
  assert.throws(() => esewa.readCallback(encode(weak), SECRET), { status: 400 })
})

test('eSewa response: junk, nested values and repeated keys are rejected', () => {
  for (const bad of ['', 'not base64 !!', encode('not json'), encode('[]'), encode('"text"'), encode('{"a":{"b":1}}'), 'x'.repeat(5000)]) {
    assert.throws(() => esewa.decodeCallback(bad), { status: 400 }, bad.slice(0, 20))
  }
  assert.throws(() => esewa.decodeCallback(tampered((t) => t.replace('{', '{"status":"PENDING",'))), { status: 400 })
  assert.throws(() => esewa.decodeCallback(undefined), { status: 400 })
})

test('eSewa status: only COMPLETE is paid', () => {
  assert.equal(esewa.mapStatus('COMPLETE'), 'PAID')
  for (const status of ['COMPLETED', 'complete', 'PENDING', 'AMBIGUOUS', 'SOMETHING_NEW', '', undefined]) assert.equal(esewa.mapStatus(status), 'PENDING')
  assert.equal(esewa.mapStatus('NOT_FOUND'), 'NOT_FOUND')
  assert.equal(esewa.mapStatus('CANCELED'), 'CANCELLED')
  assert.equal(esewa.mapStatus('FULL_REFUND'), 'FAILED')
  assert.equal(esewa.mapStatus('PARTIAL_REFUND'), 'FAILED')
})

test('eSewa status check: asks for our reference and amount, and reads the answer', async () => {
  const seen = {}
  const answer = await esewa.fetchStatus(
    { reference: 'QRC-1', amount: 10000 },
    CONFIG,
    jsonFetch(200, { product_code: 'EPAYTEST', transaction_uuid: 'QRC-1', total_amount: 100.0, status: 'COMPLETE', ref_id: '0001TS9' }, seen),
  )
  const url = new URL(seen.url)
  assert.equal(url.origin + url.pathname, CONFIG.statusUrl)
  assert.equal(url.searchParams.get('product_code'), 'EPAYTEST')
  assert.equal(url.searchParams.get('total_amount'), '100')
  assert.equal(url.searchParams.get('transaction_uuid'), 'QRC-1')
  assert.ok(seen.options.signal, 'the call has a timeout')
  assert.deepEqual(answer, { state: 'PAID', status: 'COMPLETE', providerRef: '0001TS9', amount: 10000, productCode: 'EPAYTEST', reference: 'QRC-1' })

  const missing = await esewa.fetchStatus({ reference: 'QRC-1', amount: 10000 }, CONFIG, jsonFetch(200, { product_code: 'EPAYTEST', transaction_uuid: 'QRC-1', total_amount: 100.0, status: 'NOT_FOUND', ref_id: null }))
  assert.equal(missing.state, 'NOT_FOUND')
  assert.equal(missing.providerRef, null)
})

test('eSewa status check: no answer or an unreadable one is an error, never "paid"', async () => {
  await assert.rejects(esewa.fetchStatus({ reference: 'R', amount: 100 }, CONFIG, async () => { throw new Error('network down') }), { status: 502 })
  await assert.rejects(esewa.fetchStatus({ reference: 'R', amount: 100 }, CONFIG, jsonFetch(200, { error_message: 'x' })), { status: 502 })
  await assert.rejects(esewa.fetchStatus({ reference: 'R', amount: 100 }, CONFIG, jsonFetch(200, null)), { status: 502 })
})

test('Khalti status mapping: only "Completed" is paid', () => {
  assert.equal(khalti.mapStatus('Completed'), 'PAID')
  assert.equal(khalti.mapStatus('Pending'), 'PENDING')
  assert.equal(khalti.mapStatus('Initiated'), 'PENDING')
  assert.equal(khalti.mapStatus('Expired'), 'EXPIRED')
  assert.equal(khalti.mapStatus('User canceled'), 'CANCELLED')
  assert.equal(khalti.mapStatus('Refunded'), 'FAILED')
  assert.equal(khalti.mapStatus('Partially Refunded'), 'FAILED')
  for (const status of ['completed', 'COMPLETED', 'Complete', 'Success', '', undefined]) assert.equal(khalti.mapStatus(status), 'PENDING')
})

const KHALTI = { secret: 'test-key', baseUrl: 'https://dev.khalti.com/api/v2/' }

test('Khalti initiate: sends whole paisa with the key header and returns the payment page', async () => {
  const seen = {}
  const started = await khalti.initiate(
    { amount: 90000, reference: 'QRC-1', orderName: 'Order', returnUrl: 'https://site/back', websiteUrl: 'https://site' },
    KHALTI,
    jsonFetch(200, { pidx: 'bZQLD9wRVWo4CdESSfuSsB', payment_url: 'https://test-pay.khalti.com/?pidx=bZQLD9wRVWo4CdESSfuSsB', expires_at: '2026-01-01T00:00:00', expires_in: 1800 }, seen),
  )
  assert.equal(seen.url, 'https://dev.khalti.com/api/v2/epayment/initiate/')
  assert.equal(seen.options.headers.Authorization, 'Key test-key')
  assert.deepEqual(JSON.parse(seen.options.body), { return_url: 'https://site/back', website_url: 'https://site', amount: 90000, purchase_order_id: 'QRC-1', purchase_order_name: 'Order' })
  assert.equal(started.pidx, 'bZQLD9wRVWo4CdESSfuSsB')
  assert.equal(started.paymentUrl, 'https://test-pay.khalti.com/?pidx=bZQLD9wRVWo4CdESSfuSsB')
})

test('Khalti initiate: a rejected key, a refusal, or a payment page that is not Khalti\'s is a clean error', async () => {
  const input = { amount: 90000, reference: 'QRC-1', orderName: 'Order', returnUrl: 'r', websiteUrl: 'w' }
  await assert.rejects(khalti.initiate(input, KHALTI, jsonFetch(401, { detail: 'Invalid token.', status_code: 401 })), (err) => {
    assert.equal(err.status, 502)
    assert.equal(err.code, 'PROVIDER_AUTH')
    assert.ok(!/Invalid token|test-key/.test(err.message))
    return true
  })
  await assert.rejects(khalti.initiate(input, KHALTI, jsonFetch(400, { amount: ['Amount should be greater than Rs. 10'], error_key: 'validation_error' })), { status: 502 })
  await assert.rejects(khalti.initiate(input, KHALTI, jsonFetch(200, { pidx: 'abc', payment_url: 'https://khalti.com.evil.example/pay' })), { status: 502 })
  await assert.rejects(khalti.initiate(input, KHALTI, jsonFetch(200, { pidx: 'abc', payment_url: 'http://pay.khalti.com/' })), { status: 502 })
  await assert.rejects(khalti.initiate(input, KHALTI, async () => { throw new Error('timeout') }), { status: 502 })
})

test('Khalti lookup: reads the status whatever the HTTP code', async () => {
  const paid = await khalti.lookup('pidx1', KHALTI, jsonFetch(200, { pidx: 'pidx1', total_amount: 90000, status: 'Completed', transaction_id: 'GFq9PFS7b2iYvL8Lir9oXe', fee: 0, refunded: false }))
  assert.deepEqual(paid, { state: 'PAID', status: 'Completed', providerRef: 'GFq9PFS7b2iYvL8Lir9oXe', amount: 90000, pidx: 'pidx1' })
  const cancelled = await khalti.lookup('pidx1', KHALTI, jsonFetch(400, { pidx: 'pidx1', total_amount: 90000, status: 'User canceled', transaction_id: null, fee: 0, refunded: false }))
  assert.equal(cancelled.state, 'CANCELLED')
  const expired = await khalti.lookup('pidx1', KHALTI, jsonFetch(400, { pidx: 'pidx1', total_amount: 90000, status: 'Expired', transaction_id: null, fee: 0, refunded: false }))
  assert.equal(expired.state, 'EXPIRED')
  await assert.rejects(khalti.lookup('pidx1', KHALTI, jsonFetch(404, { detail: 'Not found.' })), { status: 502 })
  await assert.rejects(khalti.lookup('pidx1', KHALTI, jsonFetch(401, { detail: 'Invalid token.' })), { code: 'PROVIDER_AUTH' })
})

test('provider settings: missing or contradictory settings make a provider unavailable', () => {
  const saved = { ...process.env }
  try {
    for (const key of Object.keys(process.env)) if (/^(ESEWA|KHALTI|BANK|FONEPAY)_/.test(key)) delete process.env[key]
    assert.equal(esewaConfig().available, false)
    assert.equal(khaltiConfig().available, false)
    assert.deepEqual(listProviders(), [
      { id: 'ESEWA', label: 'eSewa', available: false, mode: 'test', test_mode: true },
      { id: 'KHALTI', label: 'Khalti', available: false, mode: 'test', test_mode: true },
      { id: 'BANK_TRANSFER', label: 'Bank Transfer / Fonepay', available: false, mode: 'manual', test_mode: false, manual: true },
    ])

    // Bank transfer needs the bank and the account number; the rest is optional.
    process.env.BANK_NAME = 'Sample Bank (Not Real)'
    assert.equal(bankConfig().available, false)
    process.env.BANK_ACCOUNT_NUMBER = '0000-SAMPLE-0000'
    assert.equal(bankConfig().available, true)
    assert.deepEqual(bankConfig().details, { bank_name: 'Sample Bank (Not Real)', account_name: null, account_number: '0000-SAMPLE-0000', branch: null, fonepay_qr_url: null })
    process.env.FONEPAY_QR_URL = 'http://example.com/qr.png'
    assert.equal(bankConfig().details.fonepay_qr_url, null, 'a plain http QR address is left out')
    process.env.FONEPAY_QR_URL = 'https://example.com/qr.png'
    assert.equal(listProviders().find((p) => p.id === 'BANK_TRANSFER').details.fonepay_qr_url, 'https://example.com/qr.png')

    process.env.ESEWA_PRODUCT_CODE = 'EPAYTEST'
    process.env.ESEWA_SECRET_KEY = SECRET
    let config = esewaConfig()
    assert.equal(config.available, true)
    assert.equal(config.testMode, true)
    assert.equal(config.formUrl, 'https://rc-epay.esewa.com.np/api/epay/main/v2/form')
    assert.equal(config.statusUrl, 'https://rc.esewa.com.np/api/epay/transaction/status/')

    process.env.ESEWA_MODE = 'live'
    assert.equal(esewaConfig().available, false, 'the sandbox merchant is refused in live mode')
    process.env.ESEWA_PRODUCT_CODE = 'NP-ES-REAL'
    config = esewaConfig()
    assert.equal(config.available, true)
    assert.equal(config.testMode, false)
    assert.equal(config.formUrl, 'https://epay.esewa.com.np/api/epay/main/v2/form')
    process.env.ESEWA_STATUS_URL = 'https://status.example.com/api/'
    assert.equal(esewaConfig().statusUrl, 'https://status.example.com/api/')
    process.env.ESEWA_STATUS_URL = 'http://status.example.com/api/'
    assert.equal(esewaConfig().available, false, 'a plain http address is refused')
    process.env.ESEWA_MODE = 'sandbox'
    assert.equal(esewaConfig().available, false)

    process.env.KHALTI_SECRET_KEY = 'key'
    assert.equal(khaltiConfig().baseUrl, 'https://dev.khalti.com/api/v2/')
    process.env.KHALTI_MODE = 'live'
    assert.equal(khaltiConfig().baseUrl, 'https://khalti.com/api/v2/')
    assert.ok(!JSON.stringify(listProviders()).includes('key'), 'the list carries no credentials')
  } finally {
    for (const key of Object.keys(process.env)) if (/^(ESEWA|KHALTI|BANK|FONEPAY)_/.test(key)) delete process.env[key]
    Object.assign(process.env, saved)
  }
})
