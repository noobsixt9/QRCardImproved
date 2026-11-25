/*
 * Run with: node --test src/modules/coupons/coupon.test.js
 * The rules of a coupon code and what an admin may create. No database is touched.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { normaliseCode, couponProblem, couponError, PROBLEMS } = require('./coupon.rules')
const { createCouponSchema, updateCouponSchema } = require('./coupon.schema')

const NOW = new Date('2026-11-21T06:00:00Z')
const coupon = (changes = {}) => ({
  code: 'DASHAIN10', kind: 'PERCENT', value: 10, max_discount: null, min_amount: null, max_uses: null,
  per_user_limit: 1, used_count: 0, starts_at: null, expires_at: null, is_active: true, ...changes,
})
const problem = (changes, facts = {}) => couponProblem(coupon(changes), { subtotal: 80000, userUses: 0, now: NOW, ...facts })

test('codes: trimmed and upper-cased; 4 to 20 letters and digits, nothing else', () => {
  assert.equal(normaliseCode('  dashain10 '), 'DASHAIN10')
  assert.equal(normaliseCode('ABCD'), 'ABCD')
  assert.equal(normaliseCode('A'.repeat(20)), 'A'.repeat(20))
  for (const bad of ['', 'ABC', 'A'.repeat(21), 'SAVE 10', 'SAVE-10', "X' OR 1=1", 'दशैं१०', null, undefined, 12]) {
    assert.equal(normaliseCode(bad), '', String(bad))
  }
})

test('a coupon with no limits applies', () => {
  assert.equal(problem({}), null)
})

test('each reason a coupon does not apply has its own code', () => {
  assert.equal(couponProblem(null, { subtotal: 80000 }), 'COUPON_UNKNOWN')
  assert.equal(problem({ is_active: false }), 'COUPON_INACTIVE')
  assert.equal(problem({ starts_at: new Date('2026-11-22T00:00:00Z') }), 'COUPON_NOT_STARTED')
  assert.equal(problem({ expires_at: new Date('2026-11-20T00:00:00Z') }), 'COUPON_EXPIRED')
  assert.equal(problem({ max_uses: 5, used_count: 5 }), 'COUPON_USED_UP')
  assert.equal(problem({}, { userUses: 1 }), 'COUPON_ALREADY_USED')
  assert.equal(problem({ min_amount: 80001 }), 'COUPON_MIN_AMOUNT')
  for (const code of ['COUPON_UNKNOWN', 'COUPON_INACTIVE', 'COUPON_NOT_STARTED', 'COUPON_EXPIRED', 'COUPON_USED_UP', 'COUPON_ALREADY_USED', 'COUPON_MIN_AMOUNT']) {
    assert.ok(PROBLEMS[code], code)
  }
})

test('dates: usable from the start instant up to, but not at, the expiry instant', () => {
  assert.equal(problem({ starts_at: NOW }), null)
  assert.equal(problem({ starts_at: new Date(NOW.getTime() + 1) }), 'COUPON_NOT_STARTED')
  assert.equal(problem({ expires_at: new Date(NOW.getTime() + 1) }), null)
  assert.equal(problem({ expires_at: NOW }), 'COUPON_EXPIRED')
})

test('limits: the last use is allowed, the one after is not; per-user limits above one', () => {
  assert.equal(problem({ max_uses: 5, used_count: 4 }), null)
  assert.equal(problem({ max_uses: 5, used_count: 6 }), 'COUPON_USED_UP')
  assert.equal(problem({ per_user_limit: 3 }, { userUses: 2 }), null)
  assert.equal(problem({ per_user_limit: 3 }, { userUses: 3 }), 'COUPON_ALREADY_USED')
})

test('minimum order: compared with the cards subtotal, and exactly the minimum is enough', () => {
  assert.equal(problem({ min_amount: 80000 }), null)
  assert.equal(problem({ min_amount: 80000 }, { subtotal: 79999 }), 'COUPON_MIN_AMOUNT')
})

test('the most useful reason wins: inactive before expired, used up before too small', () => {
  assert.equal(problem({ is_active: false, expires_at: new Date('2020-01-01') }), 'COUPON_INACTIVE')
  assert.equal(problem({ expires_at: new Date('2020-01-01'), max_uses: 1, used_count: 1 }), 'COUPON_EXPIRED')
  assert.equal(problem({ max_uses: 1, used_count: 1, min_amount: 10 ** 9 }), 'COUPON_USED_UP')
})

test('the refusal is a 409 with the code, and the minimum for a too-small order', () => {
  const err = couponError('COUPON_MIN_AMOUNT', coupon({ min_amount: 150000 }))
  assert.equal(err.status, 409)
  assert.equal(err.code, 'COUPON_MIN_AMOUNT')
  assert.deepEqual(err.details, { min_amount: 150000 })
  assert.equal(couponError('COUPON_EXPIRED').details, undefined)
})

test('admin create: the code is stored upper case and must be 4 to 20 of A-Z and 0-9', () => {
  const made = createCouponSchema.parse({ code: ' newyear25 ', kind: 'PERCENT', value: 25 })
  assert.equal(made.code, 'NEWYEAR25')
  assert.equal(made.per_user_limit, 1)
  assert.equal(made.is_active, true)
  for (const code of ['abc', 'has space', 'x'.repeat(21), 'save-10', '']) {
    assert.equal(createCouponSchema.safeParse({ code, kind: 'PERCENT', value: 10 }).success, false, code)
  }
})

test('admin create: percent is 1 to 100, fixed is paisa above zero, whole numbers only', () => {
  const ok = (body) => createCouponSchema.safeParse({ code: 'TESTCODE', ...body }).success
  assert.ok(ok({ kind: 'PERCENT', value: 1 }))
  assert.ok(ok({ kind: 'PERCENT', value: 100, max_discount: 50000 }))
  assert.ok(!ok({ kind: 'PERCENT', value: 0 }))
  assert.ok(!ok({ kind: 'PERCENT', value: 101 }))
  assert.ok(!ok({ kind: 'PERCENT', value: 12.5 }))
  assert.ok(ok({ kind: 'FIXED', value: 5000 }))
  assert.ok(!ok({ kind: 'FIXED', value: 0 }))
  assert.ok(!ok({ kind: 'FIXED', value: -100 }))
  assert.ok(!ok({ kind: 'FIXED', value: 5000, max_discount: 1000 }), 'a cap only makes sense on percent codes')
  assert.ok(!ok({ kind: 'HALF', value: 50 }))
})

test('admin create: optional limits may be blank; dates must be in order', () => {
  const made = createCouponSchema.parse({
    code: 'LIMITS1', kind: 'FIXED', value: 10000, min_amount: '', max_uses: '', starts_at: '', expires_at: '', note: '',
  })
  assert.equal(made.min_amount, null)
  assert.equal(made.max_uses, null)
  assert.equal(made.starts_at, null)
  assert.equal(made.note, null)
  const dated = createCouponSchema.parse({ code: 'DATED01', kind: 'FIXED', value: 100, starts_at: '2026-12-01', expires_at: '2026-12-31T18:14:59.000Z' })
  assert.ok(dated.starts_at instanceof Date && dated.expires_at instanceof Date)
  assert.equal(createCouponSchema.safeParse({ code: 'DATED02', kind: 'FIXED', value: 100, starts_at: '2026-12-31', expires_at: '2026-12-01' }).success, false)
  assert.equal(createCouponSchema.safeParse({ code: 'DATED03', kind: 'FIXED', value: 100, expires_at: 'soon' }).success, false)
  assert.equal(createCouponSchema.safeParse({ code: 'LIMITS2', kind: 'FIXED', value: 100, max_uses: 0 }).success, false)
  assert.equal(createCouponSchema.safeParse({ code: 'LIMITS3', kind: 'FIXED', value: 100, per_user_limit: 0 }).success, false)
})

test('admin update: only the switch and the note, and something must change', () => {
  assert.deepEqual(updateCouponSchema.parse({ is_active: false, value: 99, code: 'OTHER' }), { is_active: false })
  assert.equal(updateCouponSchema.safeParse({}).success, false)
  assert.equal(updateCouponSchema.parse({ note: '' }).note, null)
})
