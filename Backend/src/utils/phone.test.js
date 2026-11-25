const test = require('node:test')
const assert = require('node:assert/strict')
const { normalisePhone, isStoredPhone, nationalDigits, maskPhone } = require('./phone')

test('every usual way of writing a Nepali mobile number gives the same stored form', () => {
  for (const typed of [
    '9812345678', '+9779812345678', '9779812345678', '009779812345678', '09812345678',
    '+977 981-234-5678', ' 98 1234 5678 ', '+977-9812345678', '(+977) 9812345678', '+977 (0) 9812345678', '981.234.5678',
  ]) {
    assert.deepEqual(normalisePhone(typed), { ok: true, phone: '+9779812345678', national: '9812345678' }, typed)
  }
  assert.equal(normalisePhone(9812345678).phone, '+9779812345678', 'a number typed as a number')
})

test('the 96, 97 and 98 series are mobiles; nothing else is', () => {
  for (const national of ['9801234567', '9741234567', '9761234567', '9611234567', '9621234567', '9881234567', '9721234567', '9701234567']) {
    assert.equal(normalisePhone(national).ok, true, national)
  }
  for (const national of ['9512345678', '9912345678', '9012345678', '8812345678', '1234567890']) {
    assert.equal(normalisePhone(national).ok, false, national)
  }
})

test('landlines are refused with their own message', () => {
  for (const typed of ['014123456', '01-4123456', '+977 1 4123456', '4123456', '061-123456', '021523456']) {
    const result = normalisePhone(typed)
    assert.equal(result.ok, false, typed)
    assert.equal(result.reason, 'landline', typed)
    assert.match(result.message, /Landline/)
  }
})

test('numbers of other countries are refused with their own message', () => {
  for (const typed of ['+919812345678', '+1 415 555 0100', '+44 7700 900123', '0044 7700 900123']) {
    const result = normalisePhone(typed)
    assert.equal(result.reason, 'foreign', typed)
    assert.match(result.message, /Nepali/)
  }
})

test('anything else is invalid, never an exception', () => {
  for (const typed of ['98123', '98123456789', '981234567a', 'call me', '98+12345678', '9812345678; DROP', '+', '--', '9'.repeat(40)]) {
    assert.equal(normalisePhone(typed).reason, 'invalid', typed)
  }
  for (const typed of ['', '   ', null, undefined, {}, [], true]) {
    assert.equal(normalisePhone(typed).reason, 'empty', String(typed))
  }
})

test('a stored number is recognised, shortened and masked', () => {
  assert.equal(isStoredPhone('+9779812345678'), true)
  for (const bad of ['9812345678', '+977981234567', '+9779512345678', '+97798123456789', null, 12]) assert.equal(isStoredPhone(bad), false)
  assert.equal(nationalDigits('+9779812345678'), '9812345678')
  assert.equal(nationalDigits('9812345678'), '')
  assert.equal(maskPhone('+9779812345678'), '+977 98•••••678')
  assert.equal(maskPhone('not a number'), '')
  // The masked form never holds the middle of the number.
  assert.ok(!maskPhone('+9779812345678').includes('12345'))
})
