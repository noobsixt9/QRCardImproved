/*
 * Run with: node --test src/modules/rewards/rewards.test.js
 * Referral codes, the credit ledger's arithmetic and the reward rule. No database is touched.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { REFERRAL } = require('./rewards.config')
const { newCode, normaliseCode, mailbox, phoneKey, samePerson, balanceOf, rewardDecision } = require('./rewards.rules')

test('the rule as configured: Rs. 100 a referral, at most ten in thirty days', () => {
  assert.equal(REFERRAL.REWARD_PAISA, 10000)
  assert.equal(REFERRAL.MAX_REWARDS_PER_30_DAYS, 10)
})

test('codes: eight unambiguous characters', () => {
  for (const confusing of ['0', 'O', '1', 'I', 'L']) assert.ok(!REFERRAL.CODE_ALPHABET.includes(confusing), confusing)
  const seen = new Set()
  for (let i = 0; i < 500; i += 1) {
    const code = newCode()
    assert.equal(code.length, REFERRAL.CODE_LENGTH)
    assert.equal(normaliseCode(code), code)
    seen.add(code)
  }
  assert.ok(seen.size > 495, 'codes are random')
  // The source of randomness can be replaced, so the alphabet is used end to end.
  assert.equal(newCode(() => 0), 'A'.repeat(8))
  assert.equal(newCode((n) => n - 1), '9'.repeat(8))
})

test('codes from a link: trimmed and upper-cased; anything else is no code', () => {
  assert.equal(normaliseCode(' abcdefgh '), 'ABCDEFGH')
  for (const bad of ['', 'ABC', 'ABCDEFGHJ', 'ABCDEFG0', 'ABCD EFG', null, undefined, {}, "';--"]) assert.equal(normaliseCode(bad), '')
})

test('ledger: the balance is the sum of the rows', () => {
  assert.equal(balanceOf([]), 0)
  assert.equal(balanceOf(null), 0)
  const rows = [
    { amount: 10000, reason: 'REFERRAL_EARNED' },
    { amount: 10000, reason: 'REFERRAL_EARNED' },
    { amount: -15000, reason: 'ORDER_SPENT' },
    { amount: 15000, reason: 'ORDER_REFUNDED' },
    { amount: -2550, reason: 'ORDER_SPENT' },
  ]
  assert.equal(balanceOf(rows), 17450)
  // Spending then cancelling leaves the balance where it started.
  assert.equal(balanceOf(rows.slice(0, 4)), 20000)
  // A row that is not a whole number of paisa is never counted.
  assert.equal(balanceOf([{ amount: 100 }, { amount: 0.5 }, { amount: '300' }, {}]), 100)
})

test('same person: the same mailbox (plus tags, Gmail dots) or the same phone number', () => {
  assert.equal(mailbox(' Aarav.Shrestha+ref@GMAIL.com '), 'aaravshrestha@gmail.com')
  assert.equal(mailbox('aarav.shrestha@googlemail.com'), 'aaravshrestha@gmail.com')
  assert.equal(mailbox('a.b+x@company.com.np'), 'a.b@company.com.np')
  assert.equal(phoneKey('+977 980-0000000'), '9800000000')
  assert.equal(phoneKey('12345'), '')
  assert.ok(samePerson({ email: 'aarav@gmail.com' }, { email: 'a.a.r.a.v+2@gmail.com' }))
  assert.ok(samePerson({ email: 'a@x.com', phone: '9800000000' }, { email: 'b@y.com', phone: '+977-9800000000' }))
  assert.ok(!samePerson({ email: 'a@x.com', phone: '9800000000' }, { email: 'b@y.com', phone: '9811111111' }))
  assert.ok(!samePerson({ email: 'a@x.com', phone: '' }, { email: 'b@y.com', phone: '' }), 'two blank phones are not a match')
  assert.ok(!samePerson(null, { email: 'a@x.com' }))
})

const facts = (changes = {}) => ({
  order: { payment_status: 'PAID', total_amount: 90000 },
  referredUser: { id: 'new', email: 'new@x.com', referred_by_id: 'ref' },
  referrer: { id: 'ref', email: 'ref@y.com', is_active: true },
  alreadyRewarded: false,
  earlierPaidOrders: 0,
  rewardsInWindow: 0,
  ...changes,
})

test('reward: a referred user\'s first paid order earns the referrer the reward', () => {
  assert.equal(rewardDecision(facts()), 'REWARD')
})

test('no reward: unpaid, nothing paid, not referred, referrer gone, already rewarded, not the first order', () => {
  assert.equal(rewardDecision(facts({ order: { payment_status: 'UNPAID', total_amount: 90000 } })), 'NOT_PAID')
  assert.equal(rewardDecision(facts({ order: { payment_status: 'PAID', total_amount: 0 } })), 'NOTHING_PAID')
  assert.equal(rewardDecision(facts({ order: { payment_status: 'PAID', total_amount: null } })), 'NOTHING_PAID')
  assert.equal(rewardDecision(facts({ referredUser: { id: 'new', email: 'new@x.com', referred_by_id: null } })), 'NOT_REFERRED')
  assert.equal(rewardDecision(facts({ referrer: null })), 'NO_REFERRER')
  assert.equal(rewardDecision(facts({ referrer: { id: 'ref', email: 'ref@y.com', is_active: false } })), 'NO_REFERRER')
  assert.equal(rewardDecision(facts({ alreadyRewarded: true })), 'ALREADY_REWARDED')
  assert.equal(rewardDecision(facts({ earlierPaidOrders: 1 })), 'NOT_FIRST_ORDER')
})

test('no reward: abuse limits', () => {
  assert.equal(rewardDecision(facts({ referrer: { id: 'new', email: 'ref@y.com', is_active: true } })), 'SELF')
  assert.equal(rewardDecision(facts({ referrer: { id: 'ref', email: 'n.e.w+1@x.com', is_active: true }, referredUser: { id: 'new', email: 'n.e.w+1@x.com', referred_by_id: 'ref' } })), 'SAME_PERSON')
  assert.equal(rewardDecision(facts({ referrer: { id: 'ref', email: 'ref@y.com', is_active: true, phone: '9800000000' }, referredUser: { id: 'new', email: 'new@x.com', referred_by_id: 'ref', phone: '980 000 0000' } })), 'SAME_PERSON')
  assert.equal(rewardDecision(facts({ rewardsInWindow: REFERRAL.MAX_REWARDS_PER_30_DAYS - 1 })), 'REWARD')
  assert.equal(rewardDecision(facts({ rewardsInWindow: REFERRAL.MAX_REWARDS_PER_30_DAYS })), 'MONTHLY_CAP')
})
