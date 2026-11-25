/*
 * POST /api/site/contact through its real middleware chain, with no database: the service is
 * a stub that records what it was asked to store. Covers the hidden field, the bot check
 * (required when the server has its keys, with Google's answer stubbed), the rate limits and
 * what is answered.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const { createRouter } = require('./site.routes')
const verifyRecaptcha = require('../../middleware/verifyRecaptcha')
const rules = require('./site.rules')

const GOOD = { name: 'Sita Sharma', contact: 'sita@example.com', topic: 'SALES', message: 'We would like cards for a team of twelve people.' }

async function withApp(deps, run) {
  const stored = []
  const service = { submitMessage: async (fields, userId) => { stored.push({ fields, userId }); return { duplicate: false } }, ...deps?.service }
  const app = express()
  app.use(express.json())
  app.use('/api/site', createRouter({ userIdOf: async () => null, ...deps, service }))
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => res.status(500).json({ success: false, message: 'Internal server error' }))
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  const post = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/site/contact`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, json: await res.json() }
  }
  try {
    await run({ post, stored })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}
const skipCheck = (_req, _res, next) => next()

test('an accepted message: 201, a confirmation only, the cleaned fields stored', async () => {
  await withApp({ recaptcha: skipCheck, userIdOf: async () => 'user-1' }, async ({ post, stored }) => {
    const res = await post({ ...GOOD, name: '  Sita   Sharma ', website: '' })
    assert.equal(res.status, 201)
    assert.deepEqual(res.json, { success: true, message: 'Your message has been received.', data: { received: true } })
    assert.deepEqual(stored, [{ fields: GOOD, userId: 'user-1' }])
  })
})

test('a filled hidden field is answered like an accepted message and nothing is stored or checked', async () => {
  let checked = 0
  await withApp({ recaptcha: (_req, _res, next) => { checked += 1; next() } }, async ({ post, stored }) => {
    const res = await post({ ...GOOD, website: 'https://spam.example' })
    assert.equal(res.status, 200)
    assert.deepEqual(res.json.data, { received: true })
    assert.equal(res.json.message, 'Your message has been received.')
    // Even a body that would fail validation gets the same answer.
    assert.equal((await post({ website: 'x' })).status, 200)
    assert.equal(stored.length, 0)
    assert.equal(checked, 0)
  })
})

test('a repeated message is answered 200 and says so', async () => {
  await withApp({ recaptcha: skipCheck, service: { submitMessage: async () => ({ duplicate: true }) } }, async ({ post }) => {
    const res = await post(GOOD)
    assert.equal(res.status, 200)
    assert.deepEqual(res.json.data, { received: true, duplicate: true })
  })
})

test('validation refusals: 400 with the first problem in words, nothing stored', async () => {
  await withApp({ recaptcha: skipCheck }, async ({ post, stored }) => {
    for (const [body, pattern] of [
      [{ ...GOOD, name: 'A' }, /name/i],
      [{ ...GOOD, contact: 'nope' }, /email address/],
      [{ ...GOOD, contact: 'a@b.co\r\nBcc: evil@example.com' }, /email address/],
      [{ ...GOOD, topic: 'OTHER' }, /topic/i],
      [{ ...GOOD, message: 'short' }, /at least 10/],
      [{ ...GOOD, status: 'CLOSED' }, /Unknown field/],
      [{}, /name/i],
    ]) {
      const res = await post(body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.match(res.json.message, pattern)
      assert.equal(res.json.success, false)
    }
    assert.equal(stored.length, 0)
  })
})

test('the bot check is required when the server has its keys (Google stubbed)', async () => {
  const before = { site: process.env.RECAPTCHA_SITE_KEY, secret: process.env.RECAPTCHA_SECRET_KEY, min: process.env.RECAPTCHA_MIN_SCORE }
  const realFetch = global.fetch
  const realWarn = console.warn
  process.env.RECAPTCHA_SITE_KEY = 'test-site-key'
  process.env.RECAPTCHA_SECRET_KEY = 'test-secret-key'
  delete process.env.RECAPTCHA_MIN_SCORE
  console.warn = () => {}
  let googleAnswer = { success: false, 'error-codes': ['invalid-input-response'] }
  const asked = []
  global.fetch = async (url, options) => {
    if (String(url).startsWith('https://www.google.com/recaptcha/')) {
      asked.push(new URLSearchParams(options.body).get('response'))
      return { ok: true, json: async () => googleAnswer }
    }
    return realFetch(url, options)
  }
  try {
    await withApp({ recaptcha: verifyRecaptcha(rules.RECAPTCHA_ACTION) }, async ({ post, stored }) => {
      // No token at all.
      let res = await post(GOOD)
      assert.equal(res.status, 400)
      assert.match(res.json.message, /reCAPTCHA verification is required/)
      // A token Google does not recognise.
      res = await post({ ...GOOD, recaptchaToken: 'forged' })
      assert.equal(res.status, 403)
      assert.match(res.json.message, /reCAPTCHA verification failed/)
      // A genuine token with a bot's score.
      googleAnswer = { success: true, score: 0.1, action: 'CONTACT' }
      assert.equal((await post({ ...GOOD, recaptchaToken: 'low' })).status, 403)
      // A genuine token made for another form (the sign-in page's).
      googleAnswer = { success: true, score: 0.9, action: 'LOGIN' }
      assert.equal((await post({ ...GOOD, recaptchaToken: 'other-form' })).status, 403)
      assert.equal(stored.length, 0)
      // A genuine token for this form: stored, and the token itself is not part of what is stored.
      googleAnswer = { success: true, score: 0.9, action: 'CONTACT' }
      res = await post({ ...GOOD, recaptchaToken: 'good' })
      assert.equal(res.status, 201)
      assert.deepEqual(stored.map((entry) => entry.fields), [GOOD])
      assert.deepEqual(asked, ['forged', 'low', 'other-form', 'good'])
    })
  } finally {
    global.fetch = realFetch
    console.warn = realWarn
    for (const [name, value] of [['RECAPTCHA_SITE_KEY', before.site], ['RECAPTCHA_SECRET_KEY', before.secret], ['RECAPTCHA_MIN_SCORE', before.min]]) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('rate limit: five accepted messages an hour from one address, then 429', async () => {
  await withApp({ recaptcha: skipCheck }, async ({ post, stored }) => {
    // Refused attempts (a typo) do not use up the allowance.
    for (let i = 0; i < 3; i += 1) assert.equal((await post({ ...GOOD, contact: 'typo' })).status, 400)
    for (let i = 0; i < 5; i += 1) assert.equal((await post({ ...GOOD, message: `Message number ${i} from the same address.` })).status, 201)
    const res = await post({ ...GOOD, message: 'A sixth message within the hour.' })
    assert.equal(res.status, 429)
    assert.match(res.json.message, /Too many messages/)
    assert.equal(stored.length, 5)
  })
})

test('rate limit: twenty requests of any kind in ten minutes, then 429', async () => {
  await withApp({ recaptcha: skipCheck }, async ({ post }) => {
    for (let i = 0; i < 20; i += 1) assert.equal((await post({ ...GOOD, contact: 'typo' })).status, 400)
    assert.equal((await post({ ...GOOD, contact: 'typo' })).status, 429)
  })
})
