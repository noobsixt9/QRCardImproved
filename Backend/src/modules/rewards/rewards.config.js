/*
 * THE REFERRAL RULE, in one place. Change a number here and the server, the notification
 * and the "Refer & Earn" card (which reads these through GET /api/rewards) all follow.
 *
 * The rule: when someone who signed up with a referral link has their FIRST print order
 * paid (with real money), the person who invited them earns REWARD_PAISA of credit, once.
 * The invited person gets nothing automatically in this version.
 */
const REFERRAL = {
  // What the referrer earns for each invited person: Rs. 100.
  REWARD_PAISA: 100_00,
  // At most this many rewards for one referrer in any 30 days (Rs. 1,000 at Rs. 100 each).
  MAX_REWARDS_PER_30_DAYS: 10,
  // Codes are short and easy to read aloud: no 0/O, 1/I/L.
  CODE_LENGTH: 8,
  CODE_ALPHABET: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
}

// The PLAN_* rows belong to a plan purchase (Credit.plan_purchase_id): plans/plan.purchase.discounts.js.
const CREDIT_REASONS = ['REFERRAL_EARNED', 'ORDER_SPENT', 'ORDER_REFUNDED', 'ADMIN', 'PLAN_SPENT', 'PLAN_REFUNDED', 'PLAN_CHANGE_CREDIT']

/*
 * Credit an admin adds or takes away by hand (reason ADMIN), e.g. to make up for a late
 * order. One adjustment is at most MAX_PAISA either way, and always carries a note the
 * customer can read in their credit history.
 */
const ADMIN_ADJUSTMENT = {
  // Rs. 10,000
  MAX_PAISA: 10_000_00,
  NOTE_MIN: 5,
  NOTE_MAX: 200,
}

module.exports = { REFERRAL, CREDIT_REASONS, ADMIN_ADJUSTMENT }
