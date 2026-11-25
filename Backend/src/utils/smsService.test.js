const test = require('node:test')
const assert = require('node:assert/strict')
const sms = require('./smsService')

const TO = '+9779800000001'
const SPARROW = { NODE_ENV: 'production', SMS_PROVIDER: 'sparrow', SPARROW_SMS_TOKEN: 'tok_secret_123', SMS_FROM: 'QRCardAlert' }
const answer = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

test('with no provider the message goes to the log in development, and the code is in it', async () => {
  const lines = []
  const result = await sms.sendSms({ to: TO, text: sms.codeMessage('123456') }, { env: { NODE_ENV: 'development' }, log: (line) => lines.push(line) })
  assert.deepEqual(result, { sent: true, logged: true, transport: 'log' })
  assert.equal(lines.length, 1)
  assert.match(lines[0], /\+9779800000001/)
  assert.match(lines[0], /123456 is your QRCard code/)
  assert.deepEqual(sms.smsStatus({ NODE_ENV: 'development' }), { transport: 'log', usable: true, logged: true })
})

test('PRODUCTION with no provider refuses: 503, nothing logged, nothing pretended', async () => {
  const lines = []
  for (const env of [{ NODE_ENV: 'production' }, { NODE_ENV: 'production', SMS_PROVIDER: 'log' }]) {
    await assert.rejects(
      sms.sendSms({ to: TO, text: sms.codeMessage('123456') }, { env, log: (line) => lines.push(line) }),
      (err) => err.status === 503 && err.code === 'SMS_UNAVAILABLE' && err.message === 'SMS is not set up',
    )
    assert.throws(() => sms.assertSmsUsable(env), (err) => err.status === 503 && err.message === 'SMS is not set up')
    assert.deepEqual(sms.smsStatus(env), { transport: 'log', usable: false, logged: false })
  }
  assert.equal(lines.length, 0)
})

test('a provider that is named but not configured, or not known, is unusable everywhere', () => {
  assert.equal(sms.smsStatus({ NODE_ENV: 'development', SMS_PROVIDER: 'sparrow' }).usable, false)
  assert.equal(sms.smsStatus({ NODE_ENV: 'development', SMS_PROVIDER: 'sparrow', SPARROW_SMS_TOKEN: 't' }).usable, false, 'no sender identity')
  assert.equal(sms.smsStatus({ NODE_ENV: 'development', SMS_PROVIDER: 'twillio' }).usable, false, 'a typo is not silently the log transport')
  assert.equal(sms.smsStatus({ ...SPARROW, SPARROW_SMS_URL: 'http://plain.example/sms' }).usable, false, 'never over plain http')
  assert.deepEqual(sms.smsStatus(SPARROW), { transport: 'sparrow', usable: true, logged: false })
})

test('Sparrow: the request it makes', async () => {
  const calls = []
  const fetchImpl = async (url, options) => { calls.push({ url, options }); return answer(200, { count: 1, response_code: 200, response: '1 mesages has been queued for delivery' }) }
  const lines = []
  const result = await sms.sendSms({ to: TO, text: sms.codeMessage('654321') }, { env: SPARROW, fetchImpl, log: (line) => lines.push(line) })
  assert.deepEqual(result, { sent: true, logged: false, transport: 'sparrow' })
  assert.equal(lines.length, 0, 'a real transport never prints the message')

  assert.equal(calls.length, 1)
  const { url, options } = calls[0]
  assert.equal(url, 'https://api.sparrowsms.com/v2/sms/')
  assert.equal(options.method, 'POST')
  assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded')
  assert.ok(options.signal, 'the request can time out')
  const body = new URLSearchParams(options.body)
  assert.deepEqual([...body.keys()].sort(), ['from', 'text', 'to', 'token'])
  assert.equal(body.get('token'), 'tok_secret_123')
  assert.equal(body.get('from'), 'QRCardAlert')
  assert.equal(body.get('to'), '9800000001', 'ten national digits')
  assert.equal(body.get('text'), '654321 is your QRCard code. It expires in 5 minutes. Do not share it with anyone.')
  // The token travels in the body only, never in the address (which ends up in logs).
  assert.ok(!url.includes('tok_secret_123'))
})

test('Sparrow: a refusal, an error status, a network failure and a timeout are all 502, and the token is never printed', async () => {
  const printed = []
  const original = console.error
  console.error = (...args) => printed.push(args.join(' '))
  try {
    const failures = [
      async () => answer(403, { response_code: 1002, response: 'Invalid Token' }),
      async () => answer(200, { response_code: 1011, response: 'No valid receiver' }),
      async () => answer(500, null),
      async () => { throw new Error('getaddrinfo ENOTFOUND api.sparrowsms.com') },
      async () => { const err = new Error('aborted'); err.name = 'AbortError'; throw err },
    ]
    for (const fetchImpl of failures) {
      await assert.rejects(sms.sendSms({ to: TO, text: sms.codeMessage('111111') }, { env: SPARROW, fetchImpl }), (err) => err.status === 502 && err.code === 'SMS_FAILED')
    }
  } finally {
    console.error = original
  }
  assert.equal(printed.length, 5)
  for (const line of printed) {
    assert.ok(!line.includes('tok_secret_123'))
    assert.ok(!line.includes('111111'), 'the code is not logged by a real transport')
  }
  assert.match(printed[0], /sparrow_1002/)
  assert.match(printed[4], /timeout/)
})

test('a message is one short line with the code and the product name, and never a link', () => {
  const text = sms.codeMessage('123456')
  assert.ok(text.length <= 160)
  assert.match(text, /123456/)
  assert.match(text, /QRCard/)
  assert.equal(sms.cleanText(text), text)
  assert.equal(sms.cleanText('Line one\nLine two'), 'Line one Line two')
  for (const bad of ['', '   ', 'Open https://qrcard.example/x', 'see www.qrcard.example', 'x'.repeat(161)]) assert.equal(sms.cleanText(bad), null, bad)
})

test('only a stored Nepali mobile number is ever sent to', async () => {
  let called = 0
  const fetchImpl = async () => { called += 1; return answer(200, { response_code: 200 }) }
  for (const to of ['9800000001', '+919800000001', '+97714123456', '', null]) {
    await assert.rejects(sms.sendSms({ to, text: 'hello from QRCard' }, { env: SPARROW, fetchImpl }), (err) => err.status === 400)
  }
  await assert.rejects(sms.sendSms({ to: TO, text: 'go to https://x.example' }, { env: SPARROW, fetchImpl }), (err) => err.code === 'SMS_BAD_TEXT')
  assert.equal(called, 0)
})

/* ── Two languages ─────────────────────────────────────────────────────────── */

const { withRequestLanguage } = require('./language')

test('the code message is English by default and Nepali when asked, with the code in Latin digits first', () => {
  assert.equal(sms.codeMessage('123456', 5), '123456 is your QRCard code. It expires in 5 minutes. Do not share it with anyone.')
  assert.equal(sms.codeMessage('123456', 5, 'en'), sms.codeMessage('123456', 5))
  const ne = sms.codeMessage('123456', 5, 'ne')
  assert.match(ne, /^123456 /)
  assert.match(ne, /QRCard/)
  assert.match(ne, /[ऀ-ॿ]/)
  assert.ok(!/[०-९]/.test(ne), 'no Devanagari digits')
  assert.ok(ne.endsWith('।'))
  for (const odd of ['fr', '', null, {}, '<x>']) assert.equal(sms.codeMessage('123456', 5, odd), sms.codeMessage('123456', 5))
})

test('the Nepali code message fits one Unicode SMS part; the English one fits one plain part', () => {
  for (const minutes of [5, 10, 99]) {
    const ne = sms.smsSegments(sms.codeMessage('123456', minutes, 'ne'))
    assert.equal(ne.unicode, true)
    assert.ok(ne.length <= 70, `${ne.length} characters`)
    assert.equal(ne.segments, 1)
    const en = sms.smsSegments(sms.codeMessage('123456', minutes, 'en'))
    assert.deepEqual([en.unicode, en.segments], [false, 1])
  }
  assert.equal(sms.codeMessage('123456', 5, 'ne').length, 65)
  assert.equal(sms.codeMessage('123456', 5, 'en').length, 81)
  assert.equal(sms.cleanText(sms.codeMessage('123456', 5, 'ne')), sms.codeMessage('123456', 5, 'ne'))
})

test('segments are counted the way the network counts them', () => {
  assert.deepEqual(sms.smsSegments(''), { unicode: false, length: 0, segments: 0 })
  assert.equal(sms.smsSegments('x'.repeat(160)).segments, 1)
  assert.equal(sms.smsSegments('x'.repeat(161)).segments, 2)
  assert.equal(sms.smsSegments('क'.repeat(70)).segments, 1)
  assert.equal(sms.smsSegments('क'.repeat(71)).segments, 2)
  assert.equal(sms.smsSegments('क'.repeat(134)).segments, 2)
  assert.equal(sms.smsSegments('क'.repeat(135)).segments, 3)
  // A Nepali message of more than two parts is refused rather than sent as three.
  assert.equal(sms.cleanText('क'.repeat(134)), 'क'.repeat(134))
  assert.equal(sms.cleanText('क'.repeat(135)), null)
})

test('with no language given, the message follows the page the code was asked from', async () => {
  assert.match(await withRequestLanguage('ne', async () => sms.codeMessage('123456', 5)), /कोड हो।/)
  assert.match(await withRequestLanguage('en', async () => sms.codeMessage('123456', 5)), /is your QRCard code/)
  assert.match(sms.codeMessage('123456', 5), /is your QRCard code/)
  // A language given by the caller wins over the page.
  assert.match(await withRequestLanguage('ne', async () => sms.codeMessage('123456', 5, 'en')), /is your QRCard code/)
})

test('a Nepali message goes to the provider as it is, in the form body', async () => {
  let sent = null
  const fetchImpl = async (url, options) => { sent = options.body; return answer(200, { response_code: 200 }) }
  const text = sms.codeMessage('654321', 5, 'ne')
  const result = await sms.sendSms({ to: TO, text }, { env: SPARROW, fetchImpl })
  assert.equal(result.sent, true)
  assert.equal(new URLSearchParams(sent).get('text'), text)
})
