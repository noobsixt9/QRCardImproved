/*
 * What the customer is told when an admin changes something on their account. Pure
 * functions returning payloads for notify() (notifications/notification.service.js), in the
 * same style as notification.content.js. All of them stay in the app (`email: false`):
 * none of the existing email templates says the right thing for these.
 *
 * None of them ever names the admin, and a verification notice never repeats the admin's
 * internal note (the document reference).
 */
const { clean, rupees } = require('../notifications/notification.content')

const PLAN_NAMES = { STARTER: 'Starter', GROWTH: 'Growth', ENTERPRISE: 'Enterprise' }
const DOCUMENT_WORDS = {
  PAN: 'a PAN certificate',
  REGISTRATION: 'a company registration certificate',
  STUDENT_ID: 'a student ID',
  OTHER: 'a document',
}

/** Credit was added or deducted by hand. The note is the one the customer also sees in their credit history. */
function creditAdjusted({ creditId, delta, balance, note }) {
  const added = delta > 0
  return {
    // Type PAYMENT: it follows the same "Payments" preference key as referral credit.
    type: 'PAYMENT',
    title: added ? `${rupees(delta)} of Credit Added by QRCard` : `${rupees(-delta)} of Credit Deducted by QRCard`,
    body: `Note from QRCard: ${clean(note, 200)} Your credit balance is now ${rupees(balance)}.`,
    link: '/settings',
    data: { amount: delta, kind: 'admin_credit', credit_id: creditId },
    dedupeKey: `credit:${creditId}`,
    email: false,
  }
}

const kindWord = (kind) => (kind === 'STUDENT' ? 'Education' : 'Workplace')

/** QRCard granted a verification after looking at a document. */
function verificationGranted({ kind, subject, checked, at }) {
  return {
    type: 'ACCOUNT',
    title: `${kindWord(kind)} Verified by QRCard`,
    body: `QRCard checked ${DOCUMENT_WORDS[checked] || DOCUMENT_WORDS.OTHER} for ${clean(subject, 120)}. The verified icon now shows next to your name while your card says the same. Visitors are told that QRCard looked at a document, and nothing more.`,
    link: '/digital-profile',
    data: { kind, change: 'verification_granted' },
    dedupeKey: `verification:${kind}:granted:${new Date(at).toISOString()}`,
    email: false,
  }
}

/** QRCard removed a verification. */
function verificationRevoked({ kind, at }) {
  return {
    type: 'ACCOUNT',
    title: `${kindWord(kind)} Verification Removed by QRCard`,
    body: 'It is no longer shown on your public profile. You can verify again from My Profile, under Verifications.',
    link: '/digital-profile',
    data: { kind, change: 'verification_revoked' },
    dedupeKey: `verification:${kind}:revoked:${new Date(at).toISOString()}`,
    email: false,
  }
}

/** QRCard changed the team's plan (a company that paid offline, or a correction). Told to the team owner. */
function teamPlanChanged({ team, from, to, at = new Date() }) {
  return {
    type: 'TEAM',
    // The old label only. A team's real plan (bought, or set by an admin) has its own notices: plans/plan.team.notices.js.
    title: `${clean(team.name, 80) || 'Your Team'} Is Now Labelled ${PLAN_NAMES[to] || to}`,
    body: `QRCard changed your team's label from ${PLAN_NAMES[from] || from} to ${PLAN_NAMES[to] || to}. The label changes no limit and nothing was charged. Your team's plan and seats are on the Teams page.`,
    link: '/team',
    data: { team_id: team.id, change: 'plan', from, to },
    dedupeKey: `team:${team.id}:plan:${to}:${new Date(at).toISOString().slice(0, 16)}`,
    email: false,
  }
}

/** An admin checked a bank transfer slip and asked the customer to upload a new one. */
function paymentProofRejected({ orderId, note, at = new Date() }) {
  const ref = String(orderId || '').slice(0, 8).toUpperCase()
  return {
    type: 'PAYMENT',
    title: `New Payment Slip Needed for Order #${ref}`,
    body: `Note from QRCard: ${clean(note, 200)} Please open Orders and upload a clear screenshot or photo of your transfer slip.`,
    link: '/orders',
    data: { order_id: orderId, change: 'proof_rejected' },
    dedupeKey: `proof_rejected:${orderId}:${new Date(at).toISOString().slice(0, 16)}`,
    email: false,
  }
}

module.exports = { PLAN_NAMES, DOCUMENT_WORDS, creditAdjusted, verificationGranted, verificationRevoked, teamPlanChanged, paymentProofRejected }
