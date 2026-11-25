/*
 * Referral codes and the credit ledger: the pure rules (no database), covered by
 * rewards.test.js.
 */
const crypto = require('crypto')
const { REFERRAL } = require('./rewards.config')
const { emailIdentityKey } = require('../../utils/identity')

const CODE_PATTERN = new RegExp(`^[${REFERRAL.CODE_ALPHABET}]{${REFERRAL.CODE_LENGTH}}$`)

/** A fresh code. `randomInt(n)` returns 0..n-1; the default is cryptographically random. */
function newCode(randomInt = crypto.randomInt) {
  let code = ''
  for (let i = 0; i < REFERRAL.CODE_LENGTH; i += 1) code += REFERRAL.CODE_ALPHABET[randomInt(REFERRAL.CODE_ALPHABET.length)]
  return code
}

/** A typed or linked code as it is stored, or "" when it cannot be one. */
function normaliseCode(value) {
  const code = String(value ?? '').trim().toUpperCase()
  return CODE_PATTERN.test(code) ? code : ''
}

/**
 * An email address reduced to the mailbox it really reaches, so one person cannot refer
 * themselves with a variation of their own address. The rule is the product's one definition
 * of "the same mailbox", utils/identity.js emailIdentityKey: lower case, and for Gmail the
 * dots and any "+tag" removed. Here alone a "+tag" is dropped on every domain: a wrong match
 * costs one reward, never an account. (A value that is not a usable address is compared as typed.)
 */
function mailbox(email) {
  return emailIdentityKey(email, { plusTagsEverywhere: true }) || String(email ?? '').trim().toLowerCase()
}

/** The last ten digits of a phone number, or "" when there are fewer than seven digits. */
function phoneKey(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '')
  return digits.length >= 7 ? digits.slice(-10) : ''
}

/**
 * True when the two accounts look like the same person: the same mailbox, or the same
 * phone number on both profiles or accounts. Each side is { email, phone, account_phone? }.
 */
function samePerson(a, b) {
  if (!a || !b) return false
  const [mailA, mailB] = [mailbox(a.email), mailbox(b.email)]
  if (mailA && mailA === mailB) return true
  // The number on the profile and the number the account signs in with (account_phone) both count.
  const numbers = (side) => [phoneKey(side.phone), phoneKey(side.account_phone)].filter(Boolean)
  const numbersB = numbers(b)
  return numbers(a).some((key) => numbersB.includes(key))
}

/** The balance of a ledger: the sum of its rows, never stored anywhere else. */
function balanceOf(rows) {
  return (rows || []).reduce((sum, row) => sum + (Number.isInteger(row?.amount) ? row.amount : 0), 0)
}

/**
 * Whether a paid order earns its buyer's referrer the reward, or the reason it does not.
 * `facts`: { order, referredUser, referrer, alreadyRewarded, earlierPaidOrders, rewardsInWindow }.
 */
function rewardDecision({ order, referredUser, referrer, alreadyRewarded, earlierPaidOrders, rewardsInWindow }) {
  if (!order || order.payment_status !== 'PAID') return 'NOT_PAID'
  // An order that cost nothing (covered by a coupon or credit) brought in no money.
  if (!Number.isInteger(order.total_amount) || order.total_amount <= 0) return 'NOTHING_PAID'
  if (!referredUser?.referred_by_id) return 'NOT_REFERRED'
  if (!referrer || referrer.is_active === false) return 'NO_REFERRER'
  if (referrer.id === referredUser.id) return 'SELF'
  if (alreadyRewarded) return 'ALREADY_REWARDED'
  if (earlierPaidOrders > 0) return 'NOT_FIRST_ORDER'
  if (samePerson(referrer, referredUser)) return 'SAME_PERSON'
  if (rewardsInWindow >= REFERRAL.MAX_REWARDS_PER_30_DAYS) return 'MONTHLY_CAP'
  return 'REWARD'
}

module.exports = { CODE_PATTERN, newCode, normaliseCode, mailbox, phoneKey, samePerson, balanceOf, rewardDecision }
