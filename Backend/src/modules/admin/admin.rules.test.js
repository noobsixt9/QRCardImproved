/*
 * Run with: node --test src/modules/admin/admin.rules.test.js
 * The admin panel's pure rules and the notices it sends. No database is touched.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { guardAdminChange, creditAdjustment } = require('./admin.rules')
const { ADMIN_ADJUSTMENT } = require('../rewards/rewards.config')
const notices = require('./admin.notices')
const { TYPES, safeLink } = require('../notifications/notification.content')

const ME = 'admin-me'
const admin = (id, extra = {}) => ({ id, role: 'ADMIN', is_active: true, ...extra })
const user = (id, extra = {}) => ({ id, role: 'USER', is_active: true, ...extra })
const guard = (target, change, activeAdminCount = 2) => guardAdminChange({ target, change, actingAdminId: ME, activeAdminCount })

/* ── Who may lose admin access ───────────────────────────────────────────── */

test('an admin can never deactivate or demote themselves, however many admins there are', () => {
  for (const count of [1, 2, 50]) {
    const off = guard(admin(ME), { is_active: false }, count)
    assert.deepEqual([off.ok, off.status, off.code], [false, 400, 'SELF'])
    const down = guard(admin(ME), { role: 'USER' }, count)
    assert.deepEqual([down.ok, down.status, down.code], [false, 400, 'SELF'])
  }
})

test('changes to yourself that take nothing away are allowed', () => {
  assert.equal(guard(admin(ME), { role: 'ADMIN' }).ok, true)
  assert.equal(guard(admin(ME), { is_active: true }).ok, true)
})

test('the last active admin can be neither demoted nor deactivated', () => {
  const down = guard(admin('other'), { role: 'USER' }, 1)
  assert.deepEqual([down.ok, down.status, down.code], [false, 409, 'LAST_ADMIN'])
  const off = guard(admin('other'), { is_active: false }, 1)
  assert.deepEqual([off.ok, off.status, off.code], [false, 409, 'LAST_ADMIN'])
  assert.notEqual(down.message, off.message)
  // A count that is somehow zero is treated the same way.
  assert.equal(guard(admin('other'), { role: 'USER' }, 0).ok, false)
})

test('with another active admin left, an admin can be demoted or deactivated', () => {
  assert.equal(guard(admin('other'), { role: 'USER' }, 2).ok, true)
  assert.equal(guard(admin('other'), { is_active: false }, 2).ok, true)
})

test('a deactivated admin is not one of the active admins: demoting them is always allowed', () => {
  assert.equal(guard(admin('other', { is_active: false }), { role: 'USER' }, 1).ok, true)
  assert.equal(guard(admin('other', { is_active: false }), { is_active: true }, 1).ok, true)
})

test('ordinary users are never held back by the admin rules', () => {
  assert.equal(guard(user('u1'), { is_active: false }, 1).ok, true)
  assert.equal(guard(user('u1'), { is_active: true }, 1).ok, true)
  assert.equal(guard(user('u1'), { role: 'ADMIN' }, 1).ok, true)
  assert.equal(guard(user('u1'), { role: 'USER' }, 1).ok, true)
})

/* ── Credit adjustments ──────────────────────────────────────────────────── */

test('the limit as configured: Rs. 10,000 for one adjustment', () => {
  assert.equal(ADMIN_ADJUSTMENT.MAX_PAISA, 1000000)
})

test('adding credit: any whole amount up to the limit, whatever the balance', () => {
  assert.deepEqual(creditAdjustment({ type: 'ADD', amount: 50000, balance: 0 }), { ok: true, delta: 50000 })
  assert.deepEqual(creditAdjustment({ type: 'ADD', amount: ADMIN_ADJUSTMENT.MAX_PAISA, balance: 999 }), { ok: true, delta: ADMIN_ADJUSTMENT.MAX_PAISA })
  assert.equal(creditAdjustment({ type: 'ADD', amount: 1, balance: undefined }).delta, 1)
})

test('deducting: never below zero', () => {
  assert.deepEqual(creditAdjustment({ type: 'DEDUCT', amount: 10000, balance: 10000 }), { ok: true, delta: -10000 })
  assert.deepEqual(creditAdjustment({ type: 'DEDUCT', amount: 1, balance: 10000 }), { ok: true, delta: -1 })
  const over = creditAdjustment({ type: 'DEDUCT', amount: 10001, balance: 10000 })
  assert.deepEqual([over.ok, over.status, over.code], [false, 409, 'BELOW_ZERO'])
  assert.match(over.message, /Rs\. 100\b/)
  assert.match(over.message, /Rs\. 100\.01/)
  const empty = creditAdjustment({ type: 'DEDUCT', amount: 100, balance: 0 })
  assert.deepEqual([empty.ok, empty.code], [false, 'BELOW_ZERO'])
  // A balance that could not be read counts as nothing to take.
  assert.equal(creditAdjustment({ type: 'DEDUCT', amount: 100, balance: undefined }).ok, false)
  assert.equal(creditAdjustment({ type: 'DEDUCT', amount: 100, balance: -500 }).ok, false)
})

test('amounts: whole paisa, more than zero, at most the limit, in either direction', () => {
  for (const amount of [0, -100, 10.5, '100', null, undefined, NaN, Infinity]) {
    for (const type of ['ADD', 'DEDUCT']) {
      const verdict = creditAdjustment({ type, amount, balance: 10 ** 9 })
      assert.deepEqual([verdict.ok, verdict.status, verdict.code], [false, 400, 'AMOUNT'], `${type} ${amount}`)
    }
  }
  for (const type of ['ADD', 'DEDUCT']) {
    const big = creditAdjustment({ type, amount: ADMIN_ADJUSTMENT.MAX_PAISA + 1, balance: 10 ** 9 })
    assert.deepEqual([big.ok, big.status, big.code], [false, 400, 'TOO_LARGE'])
    assert.match(big.message, /Rs\. 10,000/)
  }
  assert.equal(creditAdjustment({ type: 'GIFT', amount: 100, balance: 0 }).code, 'TYPE')
})

/* ── What the customer is told ───────────────────────────────────────────── */

const assertNotice = (payload) => {
  assert.ok(TYPES.includes(payload.type), payload.type)
  assert.equal(payload.email, false, 'stays in the app')
  assert.equal(safeLink(payload.link), payload.link)
  assert.ok(payload.title && payload.body && payload.dedupeKey)
}

test('credit notices say the amount, the note and the new balance, and never who', () => {
  const added = notices.creditAdjusted({ creditId: 'c1', delta: 50000, balance: 60000, note: 'Compensation for delayed order #AB12CD34.' })
  assertNotice(added)
  assert.equal(added.type, 'PAYMENT')
  assert.equal(added.title, 'Rs. 500 of Credit Added by QRCard')
  assert.match(added.body, /Compensation for delayed order #AB12CD34\./)
  assert.match(added.body, /Rs\. 600/)
  const taken = notices.creditAdjusted({ creditId: 'c2', delta: -2550, balance: 0, note: 'Added twice by mistake' })
  assert.equal(taken.title, 'Rs. 25.50 of Credit Deducted by QRCard')
  assert.notEqual(added.dedupeKey, taken.dedupeKey)
})

test('verification notices never carry the internal note or the admin', () => {
  const at = new Date('2026-03-05T08:00:00.000Z')
  const granted = notices.verificationGranted({ kind: 'WORK', subject: 'Acme Nepal Pvt. Ltd.', checked: 'PAN', at, note: 'PAN 301234567', by: 'admin-id' })
  assertNotice(granted)
  assert.match(granted.body, /a PAN certificate for Acme Nepal Pvt\. Ltd\./)
  assert.ok(!JSON.stringify(granted).includes('301234567'))
  assert.ok(!JSON.stringify(granted).includes('admin-id'))
  assert.equal(notices.verificationGranted({ kind: 'STUDENT', subject: 'KU', checked: 'STUDENT_ID', at }).title, 'Education Verified by QRCard')
  const revoked = notices.verificationRevoked({ kind: 'STUDENT', at })
  assertNotice(revoked)
  assert.equal(revoked.title, 'Education Verification Removed by QRCard')
})

test('the plan notice names both plans and says that limits do not change', () => {
  const notice = notices.teamPlanChanged({ team: { id: 't1', name: 'Himal Traders' }, from: 'STARTER', to: 'GROWTH', at: new Date('2026-03-05T08:00:30Z') })
  assertNotice(notice)
  assert.equal(notice.type, 'TEAM')
  assert.equal(notice.title, 'Himal Traders Is Now Labelled Growth')
  assert.match(notice.body, /from Starter to Growth/)
  assert.match(notice.body, /changes no limit and nothing was charged/)
})
