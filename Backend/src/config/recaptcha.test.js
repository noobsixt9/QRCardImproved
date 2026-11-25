/*
 * Run with: node --test src/config/recaptcha.test.js
 * What Google's reCAPTCHA answer means for a request (v3 score and action; v2 has neither).
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { judgeRecaptcha, minScore, DEFAULT_MIN_SCORE } = require('./recaptcha')

const v3 = (extra = {}) => ({ success: true, score: 0.9, action: 'LOGIN', hostname: 'app.qrcard.dev', challenge_ts: '2026-11-23T10:00:00Z', ...extra })

test('v3: genuine, a good score and the expected action', () => {
  const verdict = judgeRecaptcha(v3(), 'LOGIN', {})
  assert.deepEqual(verdict, { version: 'v3', score: 0.9, action: 'LOGIN', hostname: 'app.qrcard.dev', challenge_ts: '2026-11-23T10:00:00Z', valid: true, reason: null })
  assert.equal(judgeRecaptcha(v3({ score: 0.5 }), 'LOGIN', {}).valid, true)
})

test('v3: a low score is refused, at the default and at a configured threshold', () => {
  assert.equal(DEFAULT_MIN_SCORE, 0.5)
  assert.deepEqual([judgeRecaptcha(v3({ score: 0.4 }), 'LOGIN', {}).valid, judgeRecaptcha(v3({ score: 0.4 }), 'LOGIN', {}).reason], [false, 'low score'])
  assert.equal(judgeRecaptcha(v3({ score: 0 }), 'LOGIN', {}).valid, false)
  assert.equal(judgeRecaptcha(v3({ score: 0.6 }), 'LOGIN', { RECAPTCHA_MIN_SCORE: '0.7' }).valid, false)
  assert.equal(judgeRecaptcha(v3({ score: 0.4 }), 'LOGIN', { RECAPTCHA_MIN_SCORE: '0.3' }).valid, true)
  assert.equal(judgeRecaptcha(v3({ score: Number.NaN }), 'LOGIN', {}).valid, false)
})

test('v3: a token made for another form is refused', () => {
  const verdict = judgeRecaptcha(v3({ action: 'SIGNUP' }), 'LOGIN', {})
  assert.deepEqual([verdict.valid, verdict.reason], [false, 'action mismatch'])
  assert.equal(judgeRecaptcha(v3({ action: undefined }), 'LOGIN', {}).valid, false)
  // A route that names no action accepts any.
  assert.equal(judgeRecaptcha(v3({ action: 'SIGNUP' }), undefined, {}).valid, true)
})

test('anything Google did not confirm is refused, whatever else it says', () => {
  for (const data of [{ success: false, score: 0.9, action: 'LOGIN', 'error-codes': ['timeout-or-duplicate'] }, { success: 'true', score: 1 }, { score: 1, action: 'LOGIN' }, {}, null, undefined, 'ok']) {
    assert.equal(judgeRecaptcha(data, 'LOGIN', {}).valid, false, JSON.stringify(data))
  }
  assert.equal(judgeRecaptcha({ success: false, 'error-codes': ['invalid-input-response', 'bad-request'] }, 'LOGIN', {}).reason, 'invalid-input-response, bad-request')
})

test('v2 (no score): Google\'s yes is the whole answer', () => {
  const verdict = judgeRecaptcha({ success: true, hostname: 'qrcard.dev' }, 'LOGIN', {})
  assert.deepEqual([verdict.valid, verdict.version, verdict.score], [true, 'v2', null])
  assert.equal(judgeRecaptcha({ success: false }, 'LOGIN', {}).valid, false)
})

test('RECAPTCHA_MIN_SCORE: a number from 0 to 1, or the default', () => {
  assert.equal(minScore({}), 0.5)
  assert.equal(minScore({ RECAPTCHA_MIN_SCORE: '0.7' }), 0.7)
  assert.equal(minScore({ RECAPTCHA_MIN_SCORE: '1' }), 1)
  assert.equal(minScore({ RECAPTCHA_MIN_SCORE: '0' }), 0)
  for (const value of ['', 'high', '1.5', '-0.2', '0.5abc', '50%']) assert.equal(minScore({ RECAPTCHA_MIN_SCORE: value }), 0.5, value)
})
