/*
 * What each notification says. Every function here is pure: it takes the thing that
 * happened and returns the payload for notify() (notification.service.js).
 *
 * Titles are Title Case, bodies are sentences. Names and messages come from strangers
 * through public forms: they are kept as plain text here, shown as text in the app, and
 * escaped by the email templates. `email` holds extra details for the email only
 * (never stored); `email: false` means this one is never emailed.
 *
 * Two languages. Every builder writes its notification in English AND Nepali with `inBoth`:
 *
 *     return inBoth((t, lang) => ({ title: t('thing.title', { name }), body: t('thing.body') }),
 *       { type: 'ORDER', link: '/orders', data: { ... } })
 *
 * with the words in src/i18n/notifications.en.js and notifications.ne.js. The English is the
 * payload's own `title` and `body` (what was always stored); the Nepali rides in
 * `i18n.ne` and is stored beside it (notification.service.js), so the bell and the email
 * show whichever the reader uses. A payload without `i18n` (an older row, or a builder
 * elsewhere that has not been translated) is simply shown in English.
 */
const { shortDay, nepalTimeText } = require('./notification.time')
const { translator } = require('../../i18n/translate')

const notificationText = translator({ en: require('../../i18n/notifications.en'), ne: require('../../i18n/notifications.ne') })

// ACCOUNT: something QRCard itself changed on the account (admin/admin.notices.js). In the app only, never emailed.
// ADMIN: work waiting for an admin (admin/admin.alerts.js). Shown only by the admin panel's bell, never emailed.
const ADMIN_TYPE = 'ADMIN'
const TYPES = ['CONTACT', 'NUMBER_REQUEST', 'FOLLOW_UP', 'ORDER', 'PAYMENT', 'SCAN_SUMMARY', 'TEAM', 'APPOINTMENT', 'FEEDBACK', 'INQUIRY', 'ACCOUNT', ADMIN_TYPE]

// Notification type → the key of its email switch in Profile.notification_prefs.
const PREF_KEY = {
  CONTACT: 'contact',
  NUMBER_REQUEST: 'number_request',
  ORDER: 'order',
  PAYMENT: 'payment',
  FOLLOW_UP: 'follow_up',
  SCAN_SUMMARY: 'summary',
  // Team changes have no switch of their own: they follow the "New Contacts" one.
  TEAM: 'contact',
  // Appointment requests and private feedback are customers getting in touch: the same switch.
  APPOINTMENT: 'contact',
  FEEDBACK: 'contact',
  // An inquiry form a visitor filled in (modules/inquiries): the same switch again.
  INQUIRY: 'contact',
}

// Email is on for things that need the owner soon, off for the two routine reminders.
const DEFAULT_PREFS = { contact: true, number_request: true, order: true, payment: true, follow_up: false, summary: false }

/** The stored preferences with every key present. Anything that is not a boolean is ignored. */
function readPrefs(stored) {
  const prefs = { ...DEFAULT_PREFS }
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const key of Object.keys(DEFAULT_PREFS)) {
      if (typeof stored[key] === 'boolean') prefs[key] = stored[key]
    }
  }
  return prefs
}

/** One line of plain text: no line breaks or control characters, trimmed to `max`. */
function clean(value, max = 200) {
  // eslint-disable-next-line no-control-regex
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

/** Only paths inside the app: one leading slash, nothing that could leave the site. */
function safeLink(link) {
  if (typeof link !== 'string') return null
  // eslint-disable-next-line no-control-regex
  if (!/^\/(?![/\\])/.test(link) || /[\\\u0000-\u001f\u007f\s]/.test(link) || link.length > 300) return null
  return link
}

const orderRef = (orderId) => String(orderId).slice(0, 8).toUpperCase()

/** Paisa as "Rs. 1,234", with decimals only when it is not a whole rupee. */
function rupees(paisa) {
  const amount = Number(paisa) / 100
  const whole = Number.isInteger(amount)
  return `Rs. ${amount.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`
}

/**
 * One notification in both languages. `write(t, lang)` returns { title, body, rows? } for one
 * language; `rest` is everything that does not depend on language (type, link, data,
 * dedupeKey, and `email`: false, or the email-only extras such as { quote, kind }).
 */
function inBoth(write, rest = {}) {
  const en = write(notificationText('en'), 'en')
  const ne = write(notificationText('ne'), 'ne')
  const payload = { type: rest.type, title: en.title, body: en.body, ...rest }
  if (rest.email !== false && (en.rows || rest.email)) payload.email = { ...(rest.email || {}), ...(en.rows ? { rows: en.rows } : {}) }
  payload.i18n = { ne: { title: ne.title, body: ne.body, ...(ne.rows && rest.email !== false ? { rows: ne.rows } : {}) } }
  return payload
}

/**
 * What is stored for the other language: { ne: { title, body } }, cleaned and capped exactly
 * like the English, or null when the payload carries none. Never the email-only rows.
 */
function storedTranslations(payload) {
  const ne = payload?.i18n?.ne
  if (!ne || typeof ne !== 'object') return null
  const title = clean(ne.title, 200)
  if (!title) return null
  return { ne: { title, body: clean(ne.body, 500) || '' } }
}

/**
 * The title and body of a stored notification in `lang`: the Nepali kept beside it when there
 * is one and Nepali is asked for, the row's own (English) text otherwise.
 * `translated` says whether the answer is really in `lang`.
 */
function textIn(row, lang) {
  const ne = lang === 'ne' ? row?.data?.i18n?.ne : null
  if (ne && typeof ne === 'object' && typeof ne.title === 'string' && ne.title.trim()) {
    return { title: ne.title, body: typeof ne.body === 'string' ? ne.body : '', lang: 'ne', translated: true }
  }
  return { title: row?.title || '', body: row?.body || '', lang: 'en', translated: lang !== 'ne' }
}

const cards = (quantity, t) => t(quantity === 1 ? 'cards.one' : 'cards.many', { count: quantity })
/** [label key, value] pairs as [label, value] rows in one language, without the empty ones. */
const rowsIn = (t, pairs) => pairs.filter(([, value]) => value).map(([key, value]) => [t(key), value])

/* ── Dedupe keys: one notification per user for each of these, however often it is tried ── */

const dedupeKeys = {
  orderStatus: (orderId, status) => `order:${orderId}:${status}`,
  payment: (orderId) => `payment:${orderId}`,
  // One per tracking number: saving the same number again says nothing new.
  tracking: (orderId, trackingNumber) => `tracking:${orderId}:${String(trackingNumber).trim().toLowerCase()}`,
  followUp: (contactId, dueDay) => `followup:${contactId}:${dueDay}`,
  summary: (day) => `summary:${day}`,
  // One per member, kind of change and minute: a double click or a retry says it once.
  team: (memberId, change, at = new Date()) => `team:${memberId}:${change}:${new Date(at).toISOString().slice(0, 16)}`,
}

/* ── The six everyday kinds (team changes are further down) ──────────────── */

// The stored source of a contact → the key of its phrase.
const SOURCE_KEYS = {
  'Printed card': 'source.card',
  'NFC tap': 'source.nfc',
  'Email signature': 'source.signature',
  'Shared link': 'source.link',
}

/** Someone filled in the exchange form on the public page. */
function contactShared(contact) {
  const name = clean(contact.name, 60)
  const event = clean(contact.met_at, 80)
  const source = clean(contact.source, 40)
  return inBoth((t) => {
    const from = SOURCE_KEYS[contact.source] ? t(SOURCE_KEYS[contact.source]) : t('source.other', { source: source || t('source.unknown') })
    return {
      title: name ? t('contact.title', { name }) : t('contact.titleAnon'),
      body: event ? t('contact.bodyAt', { from, event }) : t('contact.body', { from }),
      rows: rowsIn(t, [
        ['row.name', clean(contact.name, 100)],
        ['row.role', clean(contact.role, 100)],
        ['row.company', clean(contact.company, 100)],
        ['row.email', clean(contact.email, 120)],
        ['row.phone', clean(contact.phone, 40)],
      ]),
    }
  }, {
    type: 'CONTACT',
    link: '/contacts',
    data: { contact_id: contact.id },
    email: { quote: clean(contact.note, 500) },
  })
}

/* A request for something kept "on request": `what` is 'number' or 'cv'. */
function detailRequested(request, what, data, emailExtra = {}) {
  const name = clean(request.name, 60)
  const message = clean(request.message, 160)
  return inBoth((t) => ({
    title: name ? t(`${what}.title`, { name }) : t(`${what}.titleAnon`),
    body: message ? t('request.wrote', { message }) : t('request.decide'),
    rows: rowsIn(t, [
      ['row.name', clean(request.name, 100)],
      ['row.theirContact', clean(request.contact, 120)],
    ]),
  }), {
    type: 'NUMBER_REQUEST',
    link: '/contacts?tab=requests',
    data,
    email: { ...emailExtra, quote: clean(request.message, 500) },
  })
}

/** A visitor asked to see a phone number that is kept "on request". */
function numberRequested(request) {
  return detailRequested(request, 'number', { request_id: request.id })
}

/** A visitor asked for a CV that is kept "on request". Uses the number-request type, so the same preference covers it. */
function cvRequested(request) {
  return detailRequested(request, 'cv', { request_id: request.id, kind: 'CV' }, { kind: 'CV' })
}

// The statuses there is something to say about (order.<STATUS>.title / .body in the dictionaries).
const ORDER_STATUSES = ['CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED', 'CANCELLED']

// Statuses that already send their own email (the order confirmation with the PDF):
// they get the in-app notification only.
const ORDER_STATUS_EMAILED_ELSEWHERE = ['CONFIRMED']

/** A print order moved to a new status. Null for a status there is nothing to say about. */
function orderStatusChanged(order, status = order.status) {
  if (!ORDER_STATUSES.includes(status)) return null
  const ref = orderRef(order.id)
  return inBoth((t) => ({
    title: t(`order.${status}.title`, { ref }),
    body: t(`order.${status}.body`, { cards: cards(order.quantity, t) }),
  }), {
    type: 'ORDER',
    link: '/orders',
    data: { order_id: order.id, status },
    dedupeKey: dedupeKeys.orderStatus(order.id, status),
    ...(ORDER_STATUS_EMAILED_ELSEWHERE.includes(status) ? { email: false } : {}),
  })
}

/** An admin entered the courier and tracking number for an order. Null without a tracking number. */
function orderShipped(order) {
  const tracking = clean(order.tracking_number, 60)
  if (!tracking) return null
  const courier = clean(order.courier_name, 60)
  return inBoth((t) => ({
    title: t('shipped.title', { ref: orderRef(order.id) }),
    body: courier ? t('shipped.bodyCourier', { courier, tracking }) : t('shipped.body', { tracking }),
    rows: rowsIn(t, [['row.courier', courier], ['row.tracking', tracking]]),
  }), {
    type: 'ORDER',
    link: '/orders',
    data: { order_id: order.id, courier_name: courier || null, tracking_number: tracking },
    dedupeKey: dedupeKeys.tracking(order.id, tracking),
  })
}

const PROVIDERS = ['ESEWA', 'KHALTI', 'BANK_TRANSFER', 'COD']

/**
 * A payment was settled: `payment` is the online attempt that paid its order, or
 * { provider, amount, order_id } for one an admin marked paid by hand.
 */
function paymentReceived(payment) {
  const providerKey = PROVIDERS.includes(payment.provider) ? `provider.${payment.provider}` : 'provider.other'
  return inBoth((t) => ({
    title: t('payment.title'),
    body: t('payment.body', { amount: rupees(payment.amount), provider: t(providerKey), ref: orderRef(payment.order_id) }),
  }), {
    type: 'PAYMENT',
    link: '/orders',
    data: { order_id: payment.order_id, reference: payment.reference ?? null, amount: payment.amount },
    dedupeKey: dedupeKeys.payment(payment.order_id),
  })
}

/**
 * A refund for a cancelled order was recorded by an admin. In the app only: the one payment
 * email template is titled "Payment Received", which would be the wrong thing to send.
 */
function orderRefunded(order) {
  return inBoth((t) => ({
    title: t('refund.title'),
    body: t('refund.body', { amount: rupees(order.refund_amount), ref: orderRef(order.id) }),
  }), {
    type: 'PAYMENT',
    link: '/orders',
    data: { order_id: order.id, amount: order.refund_amount },
    dedupeKey: `refund:${order.id}`,
    email: false,
  })
}

/** A contact's follow-up day has come (`dueDay` is that day in Nepal). Emailed as a digest, not singly. */
function followUpDue(contact, dueDay) {
  const name = clean(contact.name, 60)
  const place = clean(contact.met_at, 80)
  return inBoth((t, lang) => ({
    title: name ? t('followUp.title', { name }) : t('followUp.titleAnon'),
    body: place ? t('followUp.bodyPlace', { place, day: shortDay(dueDay, lang) }) : t('followUp.body', { day: shortDay(dueDay, lang) }),
  }), {
    type: 'FOLLOW_UP',
    link: '/contacts?followUp=due',
    data: { contact_id: contact.id, due: dueDay },
    dedupeKey: dedupeKeys.followUp(contact.id, dueDay),
    email: false,
  })
}

/** How many visits the card had on one Nepal day (`day`), told the day after. */
function dailySummary(count, day) {
  return inBoth((t, lang) => ({
    title: t(count === 1 ? 'summary.titleOne' : 'summary.titleMany', { count }),
    body: t('summary.body', { day: shortDay(day, lang) }),
  }), {
    type: 'SCAN_SUMMARY',
    link: '/analytics',
    data: { day, visits: count },
    dedupeKey: dedupeKeys.summary(day),
  })
}

/* ── Teams: told to the team owner, or to the member ─────────────────────── */

/* `change` names the title and body: team.<change>.title / .body. */
function teamChange(member, team, change) {
  const teamName = clean(team?.name, 80)
  const memberName = clean(member?.name, 60)
  return inBoth((t) => {
    const names = { team: teamName || t('team.fallbackTeam'), member: memberName || t('team.fallbackMember') }
    return { title: t(`team.${change}.title`, names), body: t(`team.${change}.body`, names) }
  }, {
    type: 'TEAM',
    link: '/team',
    data: { team_id: member.team_id, member_id: member.id, change },
    dedupeKey: dedupeKeys.team(member.id, change),
  })
}

/** An invited person accepted and their account joined the team. (To the owner.) */
const teamInviteAccepted = (member, team) => teamChange(member, team, 'accepted')

/** An invited person said no. (To the owner.) */
const teamInviteDeclined = (member, team) => teamChange(member, team, 'declined')

/** A member left the team. (To the owner.) */
const teamMemberLeft = (member, team) => teamChange(member, team, 'left')

/** The team owner switched the member's card off. (To the member.) */
const teamCardDeactivated = (member, team) => teamChange(member, team, 'deactivated')

/** The team owner switched the member's card back on. (To the member.) */
const teamCardReactivated = (member, team) => teamChange(member, team, 'reactivated')

/** The team owner removed the member from the team. (To the member.) */
const teamMemberRemoved = (member, team) => teamChange(member, team, 'removed')

/* ── Referral credit (rewards/rewards.service.js) ────────────────────────── */

/**
 * Someone the user invited has paid for their first print order. Once per invited person.
 * Follows the "Payments" email switch. It never says who the invited person is.
 */
function referralCreditEarned({ amount, referredUserId }) {
  return inBoth((t) => ({
    title: t('referral.title'),
    body: t('referral.body', { amount: rupees(amount) }),
  }), {
    type: 'PAYMENT',
    link: '/settings',
    data: { amount, kind: 'referral' },
    dedupeKey: `referral:${referredUserId}`,
  })
}

/* ── Appointment requests and private feedback (modules/appointments) ────── */

/** A visitor asked a business for an appointment. It is a request until the owner confirms it. */
function appointmentRequested(appointment) {
  const name = clean(appointment.name, 60)
  const service = clean(appointment.service, 60)
  return inBoth((t, lang) => {
    const when = nepalTimeText(appointment.preferred_at, lang)
    return {
      title: name ? t('appointment.requested.title', { name }) : t('appointment.requested.titleAnon'),
      body: service ? t('appointment.requested.bodyService', { service, when }) : t('appointment.requested.body', { when }),
      rows: rowsIn(t, [
        ['row.name', clean(appointment.name, 100)],
        ['row.phone', clean(appointment.phone, 40)],
        ['row.email', clean(appointment.email, 120)],
        ['row.service', service],
        ['row.preferredTime', when],
      ]),
    }
  }, {
    type: 'APPOINTMENT',
    link: '/requests?tab=appointments',
    data: { appointment_id: appointment.id, change: 'requested' },
    email: { quote: clean(appointment.note, 500) },
  })
}

const APPOINTMENT_ANSWERS = ['accepted', 'declined', 'cancelled']

/**
 * The visitor answered: `answer` is 'accepted' or 'declined' (a time the owner suggested)
 * or 'cancelled'. `appointment` is the row after the change. Null for anything else.
 */
function appointmentAnswered(appointment, answer, at = new Date()) {
  if (!APPOINTMENT_ANSWERS.includes(answer)) return null
  const name = clean(appointment.name, 60)
  // For a cancellation the time that mattered is the one last on the table.
  const instant = answer === 'cancelled' && appointment.proposed_at ? appointment.proposed_at : appointment.preferred_at
  return inBoth((t, lang) => {
    const when = nepalTimeText(instant, lang)
    return {
      title: t(`appointment.${answer}.title`, { name: name || t('appointment.customer') }),
      body: t(`appointment.${answer}.body`, { when }),
      rows: rowsIn(t, [
        ['row.name', clean(appointment.name, 100)],
        ['row.phone', clean(appointment.phone, 40)],
        ['row.service', clean(appointment.service, 60)],
        ['row.time', when],
      ]),
    }
  }, {
    type: 'APPOINTMENT',
    link: '/requests?tab=appointments',
    data: { appointment_id: appointment.id, change: answer },
    // One per request, answer and minute: a double tap says it once.
    dedupeKey: `appointment:${appointment.id}:${answer}:${new Date(at).toISOString().slice(0, 16)}`,
  })
}

/** A customer sent private feedback. Only the owner ever sees it. */
function feedbackReceived(feedback) {
  const rating = Number(feedback.rating)
  const comment = clean(feedback.comment, 160)
  return inBoth((t) => ({
    title: t('feedback.title', { rating }),
    body: comment ? t('feedback.wrote', { comment }) : t('feedback.noComment'),
    rows: rowsIn(t, [
      ['row.rating', t('feedback.rating', { rating })],
      ['row.name', clean(feedback.name, 100)],
      ['row.theirContact', clean(feedback.contact, 120)],
    ]),
  }), {
    type: 'FEEDBACK',
    link: '/requests?tab=feedback',
    data: { feedback_id: feedback.id, rating },
    email: { quote: clean(feedback.comment, 500) },
  })
}


/* ── Inquiry forms (modules/inquiries) ───────────────────────────────────── */

/**
 * A visitor filled in the business's inquiry form. `inquiry.answers` is the stored list of
 * { id, label, value }; every label and value is the owner's or the visitor's own text and
 * stays plain text here (the email template escapes it).
 */
function inquiryReceived(inquiry, formTitle) {
  const { readAnswers, answerText } = require('../inquiries/inquiry.form')
  const name = clean(inquiry.name, 60)
  const answers = readAnswers(inquiry.answers)
  const first = answers[0]
  return inBoth((t) => {
    const firstText = first && { label: clean(first.label, 60), answer: clean(answerText(first.value), 120) }
    return {
      title: name ? t('inquiry.title', { name }) : t('inquiry.titleAnon'),
      body: !first
        ? t('inquiry.bodyEmpty')
        : answers.length > 1 ? t('inquiry.bodyMore', { ...firstText, more: answers.length - 1 }) : t('inquiry.body', firstText),
      rows: [
        ...rowsIn(t, [
          ['row.name', clean(inquiry.name, 100)],
          ['row.theirContact', clean(inquiry.contact, 120)],
        ]),
        // The questions are the owner's own words: the same in both languages.
        ...answers.map((answer) => [clean(answer.label, 60), clean(answerText(answer.value), 400)]).filter(([label, value]) => label && value),
      ],
    }
  }, {
    type: 'INQUIRY',
    link: '/requests?tab=inquiries',
    data: { inquiry_id: inquiry.id },
    email: { kind: clean(formTitle, 60) },
  })
}


module.exports = {
  TYPES,
  ADMIN_TYPE,
  inBoth,
  storedTranslations,
  textIn,
  notificationText,
  inquiryReceived,
  appointmentRequested,
  appointmentAnswered,
  feedbackReceived,
  PREF_KEY,
  DEFAULT_PREFS,
  readPrefs,
  clean,
  safeLink,
  orderRef,
  rupees,
  dedupeKeys,
  contactShared,
  numberRequested,
  cvRequested,
  orderStatusChanged,
  orderShipped,
  paymentReceived,
  orderRefunded,
  followUpDue,
  dailySummary,
  teamInviteAccepted,
  teamInviteDeclined,
  teamMemberLeft,
  teamCardDeactivated,
  teamCardReactivated,
  teamMemberRemoved,
  referralCreditEarned,
}
