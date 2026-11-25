/*
 * Run with: node --test src/modules/notifications/notification.i18n.test.js
 * No database and no network: the two-language side of notifications.
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const en = require('../../i18n/notifications.en')
const ne = require('../../i18n/notifications.ne')
const emailsNe = require('../../i18n/emails.ne')
const content = require('./notification.content')
const time = require('./notification.time')
const { present } = require('./notification.service')
const { buildEmail, buildFollowUpDigest } = require('./notification.email')

const DEVANAGARI = /[ऀ-ॿ]/
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(',')
const EVIL = `"><script>alert(1)</script>`

/** What notify() stores for a payload: the row the list and the email are later built from. */
function storedRow(payload) {
  const translations = content.storedTranslations(payload)
  return {
    id: 'n1', type: payload.type, title: content.clean(payload.title, 200), body: content.clean(payload.body, 500) || null,
    link: payload.link, data: translations ? { ...(payload.data || {}), i18n: translations } : payload.data, read_at: null, created_at: new Date(0),
  }
}

/* One payload from every builder in this file. */
const order = { id: 'ab12cd34-0000-0000-0000-000000000000', quantity: 100, tracking_number: 'TRK-1', courier_name: 'Nepal Can Move', refund_amount: 50000 }
const member = { id: 'm1', team_id: 't1', name: 'Sita Rai' }
const team = { name: 'Himal Traders' }
const appointment = { id: 'a1', name: 'Bikash Thapa', phone: '9800000001', email: 'b@example.com', service: 'Haircut', preferred_at: '2026-11-22T08:45:00Z', proposed_at: '2026-11-23T08:45:00Z', note: 'Window seat' }
const PAYLOADS = {
  contactShared: content.contactShared({ id: 'c1', name: 'Bikash Thapa', met_at: 'Nepal Tech Summit', source: 'Printed card', role: 'CTO', company: 'Himal', email: 'b@example.com', phone: '9800000001', note: 'Call me' }),
  contactOtherSource: content.contactShared({ id: 'c2', name: '', source: 'Poster' }),
  numberRequested: content.numberRequested({ id: 'r1', name: 'Bikash', contact: '9800000001', message: 'For a quote' }),
  cvRequested: content.cvRequested({ id: 'r2', name: '', contact: 'x@y.co', message: '' }),
  ...Object.fromEntries(['CONFIRMED', 'PROCESSING', 'DELIVERED', 'COMPLETED', 'CANCELLED'].map((status) => [`order.${status}`, content.orderStatusChanged(order, status)])),
  orderShipped: content.orderShipped(order),
  paymentReceived: content.paymentReceived({ provider: 'ESEWA', amount: 150000, order_id: order.id }),
  paymentOther: content.paymentReceived({ provider: 'SOMETHING', amount: 150050, order_id: order.id }),
  orderRefunded: content.orderRefunded(order),
  followUpDue: content.followUpDue({ id: 'c1', name: 'Bikash Thapa', met_at: 'Expo' }, '2026-11-20'),
  dailySummaryOne: content.dailySummary(1, '2026-11-19'),
  dailySummaryMany: content.dailySummary(12, '2026-11-19'),
  teamInviteAccepted: content.teamInviteAccepted(member, team),
  teamInviteDeclined: content.teamInviteDeclined(member, team),
  teamMemberLeft: content.teamMemberLeft(member, team),
  teamCardDeactivated: content.teamCardDeactivated(member, team),
  teamCardReactivated: content.teamCardReactivated(member, team),
  teamMemberRemoved: content.teamMemberRemoved(member, team),
  referralCreditEarned: content.referralCreditEarned({ amount: 10000, referredUserId: 'u2' }),
  appointmentRequested: content.appointmentRequested(appointment),
  ...Object.fromEntries(['accepted', 'declined', 'cancelled'].map((answer) => [`appointment.${answer}`, content.appointmentAnswered(appointment, answer, new Date(0))])),
  feedbackReceived: content.feedbackReceived({ id: 'f1', rating: 4, comment: 'Good', name: 'Asha', contact: '98' }),
  inquiryReceived: content.inquiryReceived({ id: 'i1', name: 'Asha', contact: '98', answers: [{ id: 'q1', label: 'Budget', value: '5000' }, { id: 'q2', label: 'When', value: 'Soon' }] }, 'Catering'),
}

test('both dictionaries carry the same keys and the same {placeholders}', () => {
  assert.deepEqual(Object.keys(en).filter((key) => !(key in ne)), [], 'missing in notifications.ne.js')
  assert.deepEqual(Object.keys(ne).filter((key) => !(key in en)), [], 'missing in notifications.en.js')
  for (const key of Object.keys(en)) {
    assert.ok(en[key] && ne[key], `empty: ${key}`)
    assert.equal(placeholders(ne[key]), placeholders(en[key]), `placeholders differ: ${key}`)
    assert.ok(!/[<>\r\n]/.test(en[key] + ne[key]), `markup or a line break in ${key}`)
  }
})

test('Nepali wording is Nepali: Devanagari, Latin digits, sentences end with the danda', () => {
  for (const [key, text] of Object.entries(ne)) {
    if (/^provider\.(ESEWA|KHALTI)$/.test(key)) { assert.equal(text, en[key]); continue }
    assert.ok(DEVANAGARI.test(text), `no Devanagari in ${key}`)
    assert.ok(!/[०-९]/.test(text), `Devanagari digit in ${key}`)
    assert.ok(!/[ऀ-ॿ]\.(\s|$)/.test(text), `${key} ends a Nepali sentence with a full stop`)
    if (/\.body/.test(key) && !/\{(from|label)\}/.test(text)) assert.ok(/[।:]$|\{\w+\}$/.test(text.trim()), `${key} does not end with ।`)
  }
})

test('every builder writes English as before and Nepali beside it', () => {
  for (const [name, payload] of Object.entries(PAYLOADS)) {
    assert.ok(payload, name)
    assert.ok(payload.title && !DEVANAGARI.test(payload.title + (payload.body || '')), `${name}: the payload's own text is English`)
    const neText = payload.i18n?.ne
    assert.ok(neText?.title && DEVANAGARI.test(neText.title), `${name}: no Nepali title`)
    assert.ok(neText.body && DEVANAGARI.test(neText.body), `${name}: no Nepali body`)
    assert.ok(!/\{\w+\}/.test(payload.title + payload.body + neText.title + neText.body), `${name}: an unfilled placeholder`)
    assert.ok(!/[०-९]/.test(neText.title + neText.body), `${name}: Devanagari digits`)
    assert.ok(content.TYPES.includes(payload.type))
  }
})

test('the English wording did not change', () => {
  assert.equal(PAYLOADS.contactShared.title, 'Bikash Thapa Shared Their Details')
  assert.equal(PAYLOADS.contactShared.body, 'From your printed card at Nepal Tech Summit.')
  assert.equal(PAYLOADS.contactOtherSource.title, 'Someone Shared Their Details')
  assert.equal(PAYLOADS.contactOtherSource.body, 'Source: Poster.')
  assert.equal(PAYLOADS.cvRequested.title, 'Someone Asked For Your CV')
  assert.equal(PAYLOADS.cvRequested.body, 'Approve or decline the request in Contacts.')
  assert.equal(PAYLOADS['order.PROCESSING'].title, 'Order #AB12CD34 Is Being Printed')
  assert.equal(PAYLOADS['order.PROCESSING'].body, 'Your 100 cards are now with the printer.')
  assert.equal(PAYLOADS.orderShipped.body, 'Sent with Nepal Can Move. Tracking number: TRK-1.')
  assert.equal(PAYLOADS.paymentReceived.body, 'Rs. 1,500 received through eSewa for order #AB12CD34.')
  assert.equal(PAYLOADS.paymentOther.body, 'Rs. 1,500.50 received through online payment for order #AB12CD34.')
  assert.equal(PAYLOADS.followUpDue.body, 'You met at Expo. The follow-up was set for 20 Nov.')
  assert.equal(PAYLOADS.dailySummaryOne.title, 'Your Card Had 1 Visit Yesterday')
  assert.equal(PAYLOADS.teamInviteDeclined.body, 'They chose not to join Himal Traders. Their company card is no longer shown.')
  assert.equal(PAYLOADS.appointmentRequested.body, 'Haircut, Sun, 22 Nov 2026, 2:30 PM (Nepal time). Confirm it, decline it or suggest another time in Requests.')
  assert.equal(PAYLOADS['appointment.cancelled'].body, 'It was for Mon, 23 Nov 2026, 2:30 PM (Nepal time). Nothing more is needed from you.')
  assert.equal(PAYLOADS.feedbackReceived.title, 'New Private Feedback: 4 out of 5')
  assert.equal(PAYLOADS.inquiryReceived.body, 'Budget: 5000 (and 1 more). Open Requests to reply.')
  assert.deepEqual(PAYLOADS.contactShared.email.rows[0], ['Name', 'Bikash Thapa'])
  assert.equal(PAYLOADS.contactShared.email.quote, 'Call me')
  assert.equal(PAYLOADS.cvRequested.email.kind, 'CV')
  assert.equal(PAYLOADS.inquiryReceived.email.kind, 'Catering')
  assert.equal(PAYLOADS['order.CONFIRMED'].email, false)
  assert.equal(PAYLOADS.followUpDue.email, false)
  assert.equal(PAYLOADS['order.PROCESSING'].email, undefined)
})

test('the Nepali wording keeps names, brands, references and digits as they are', () => {
  const n = (name) => PAYLOADS[name].i18n.ne
  assert.equal(n('contactShared').title, 'Bikash Thapaले आफ्नो विवरण पठाउनुभयो')
  assert.equal(n('contactShared').body, 'तपाईंको छापिएको कार्डबाट, Nepal Tech Summit मा।')
  assert.equal(n('order.PROCESSING').title, 'अर्डर #AB12CD34 छापिँदै छ')
  assert.equal(n('paymentReceived').body, 'अर्डर #AB12CD34 का लागि eSewa बाट Rs. 1,500 प्राप्त भयो।')
  assert.equal(n('followUpDue').body, 'तपाईंहरूको भेट Expo मा भएको थियो। फलो-अपको मिति 20 नोभेम्बर राखिएको थियो।')
  assert.equal(n('dailySummaryMany').title, 'हिजो तपाईंको कार्ड 12 पटक हेरियो')
  assert.match(n('appointmentRequested').body, /^Haircut, आइतबार, 22 नोभेम्बर 2026, दिउँसो 2:30 \(नेपाली समय\)।/)
  assert.deepEqual(n('contactShared').rows[0], ['नाम', 'Bikash Thapa'])
  assert.equal(n('followUpDue').rows, undefined, 'an in-app-only notification carries no email rows')
  // The owner's own question labels are not translated.
  assert.deepEqual(n('inquiryReceived').rows.slice(-2), [['Budget', '5000'], ['When', 'Soon']])
})

test('Nepal time and short days are written in both languages with Latin digits', () => {
  assert.equal(time.shortDay('2026-11-09'), '9 Nov')
  assert.equal(time.shortDay('2026-11-09', 'ne'), '9 नोभेम्बर')
  assert.equal(time.shortDay('2026-01-31', 'fr'), '31 Jan')
  const at = new Date('2026-11-22T08:45:00Z')
  assert.equal(time.nepalTimeText(at), 'Sun, 22 Nov 2026, 2:30 PM (Nepal time)')
  assert.equal(time.nepalTimeText(at), require('../appointments/appointment.rules').formatNepalTime(at))
  assert.equal(time.nepalTimeText(at, 'ne'), 'आइतबार, 22 नोभेम्बर 2026, दिउँसो 2:30 (नेपाली समय)')
  assert.equal(time.nepalTimeText(new Date('2026-11-22T01:00:00Z'), 'ne'), 'आइतबार, 22 नोभेम्बर 2026, बिहान 6:45 (नेपाली समय)')
  assert.equal(time.nepalTimeText(new Date('2026-11-22T19:00:00Z'), 'ne'), 'सोमबार, 23 नोभेम्बर 2026, राति 12:45 (नेपाली समय)')
  assert.equal(time.nepalTimeText('nonsense', 'ne'), '')
})

test('what is stored: Nepali title and body only, cleaned and capped like the English', () => {
  const stored = content.storedTranslations(PAYLOADS.contactShared)
  assert.deepEqual(Object.keys(stored), ['ne'])
  assert.deepEqual(Object.keys(stored.ne).sort(), ['body', 'title'], 'email rows (a stranger\'s details) are never stored')
  assert.equal(content.storedTranslations({ title: 'x' }), null)
  assert.equal(content.storedTranslations({ i18n: { ne: { title: '   ' } } }), null)
  assert.equal(content.storedTranslations({ i18n: { ne: 'text' } }), null)
  const long = content.storedTranslations({ i18n: { ne: { title: `क\n${'ख'.repeat(400)}`, body: 'ग'.repeat(900) } } })
  assert.equal(long.ne.title.length, 200)
  assert.ok(!/\n/.test(long.ne.title))
  assert.equal(long.ne.body.length, 500)
})

test('the list answers in the language asked for, and old rows stay readable', () => {
  const row = storedRow(PAYLOADS.contactShared)
  assert.equal(present(row, 'en').title, 'Bikash Thapa Shared Their Details')
  assert.equal(present(row).title, 'Bikash Thapa Shared Their Details')
  assert.equal(present(row, 'ne').title, 'Bikash Thapaले आफ्नो विवरण पठाउनुभयो')
  assert.equal(present(row, 'ne').body, 'तपाईंको छापिएको कार्डबाट, Nepal Tech Summit मा।')
  for (const odd of ['fr', '', null, 5, {}, '__proto__']) assert.equal(present(row, odd).title, row.title)
  // The stored translations themselves never leave through the API.
  assert.deepEqual(Object.keys(present(row, 'ne')).sort(), ['body', 'created_at', 'id', 'link', 'read', 'read_at', 'title', 'type'])

  // Rows from before this change, and rows whose data is something else entirely.
  for (const data of [null, undefined, {}, { order_id: 'x' }, { i18n: null }, { i18n: { ne: null } }, { i18n: { ne: { title: '' } } }, { i18n: { ne: { title: 7 } } }, { i18n: 'ne' }, []]) {
    const old = { id: 'n2', type: 'ORDER', title: 'Order #AB Is Confirmed', body: 'Body.', link: '/orders', data, read_at: null, created_at: new Date(0) }
    assert.equal(present(old, 'ne').title, 'Order #AB Is Confirmed', JSON.stringify(data))
    assert.equal(present(old, 'ne').body, 'Body.')
  }
})

test('a stranger\'s text stays text in both languages, in the list and in the email', () => {
  const payload = content.contactShared({ id: 'c1', name: EVIL, met_at: EVIL, source: EVIL, role: EVIL, note: EVIL })
  const row = storedRow(payload)
  for (const lang of ['en', 'ne']) {
    // The API hands the text over as text (React escapes it); nothing here turns it into markup.
    assert.ok(present(row, lang).title.includes('<script>'))
    const mail = buildEmail(row, { ...payload.email, i18n: payload.i18n }, lang)
    assert.ok(!mail.html.includes('<script'), `${lang}: raw markup in the email`)
    assert.ok(mail.html.includes('&lt;script&gt;'))
    assert.ok(!/[<>]/.test(mail.subject) && !/[\r\n]/.test(mail.subject), 'the subject is our own fixed text')
  }
})

test('the email follows the recipient: Nepali words, rows and frame; English for an untranslated row', () => {
  const payload = PAYLOADS.contactShared
  const row = storedRow(payload)
  const details = { ...payload.email, i18n: payload.i18n }

  const neMail = buildEmail(row, details, 'ne')
  assert.equal(neMail.subject, emailsNe['newContact.subject'])
  assert.match(neMail.html, /<html lang="ne">/)
  assert.ok(neMail.html.includes('Bikash Thapaले आफ्नो विवरण पठाउनुभयो'))
  assert.ok(neMail.html.includes('>नाम</td>') && !neMail.html.includes('>Name</td>'))
  assert.ok(neMail.html.includes('Call me'), 'the visitor\'s own note is shown as written')

  const enMail = buildEmail(row, details, 'en')
  assert.equal(enMail.subject, 'Someone Shared Their Details With You')
  assert.match(enMail.html, /<html lang="en">/)
  assert.ok(enMail.html.includes('>Name</td>') && !DEVANAGARI.test(enMail.html))
  assert.deepEqual(buildEmail(row, details), enMail, 'no language given is English')

  // A row stored without Nepali (older, or from a builder not yet translated) is sent wholly in English.
  const old = { type: 'ORDER', title: 'Order #AB Is Being Printed', body: 'Body.', link: '/orders', data: { order_id: 'x' } }
  const oldMail = buildEmail(old, {}, 'ne')
  assert.match(oldMail.html, /<html lang="en">/)
  assert.ok(!DEVANAGARI.test(oldMail.html))
  assert.equal(oldMail.subject, 'Order #AB Is Being Printed')

  // An order update's subject is its own title, in the language it is sent in.
  const shipped = storedRow(PAYLOADS.orderShipped)
  assert.equal(buildEmail(shipped, { ...PAYLOADS.orderShipped.email, i18n: PAYLOADS.orderShipped.i18n }, 'ne').subject, 'अर्डर #AB12CD34 बाटोमा छ')
})

test('the follow-up digest is written in the recipient\'s language', () => {
  const entries = [{ contact: { name: 'Bikash', met_at: 'Expo' }, dueDay: '2026-11-23' }, { contact: { name: '', met_at: '' }, dueDay: '2026-11-24' }]
  const enMail = buildFollowUpDigest(entries)
  assert.equal(enMail.subject, '2 Follow-Ups Are Due')
  assert.ok(enMail.html.includes('Bikash, met at Expo (due 23 Nov)') && enMail.html.includes('A contact (due 24 Nov)'))
  const neMail = buildFollowUpDigest(entries, 'ne')
  assert.equal(neMail.subject, '2 जनालाई फलो-अप गर्ने बेला भयो')
  assert.ok(neMail.html.includes('Bikash, Expo मा भेट भएको (मिति: 23 नोभेम्बर)'))
  assert.match(neMail.html, /<html lang="ne">/)
  const one = buildFollowUpDigest(entries.slice(0, 1), 'ne')
  assert.equal(one.subject, '1 जनालाई फलो-अप गर्ने बेला भयो')
})

test('a caller cannot plant translations through `data`: only the payload\'s own i18n is kept', () => {
  // What notify() does with `data`, restated: a foreign data.i18n is dropped, the payload's kept.
  const translations = content.storedTranslations({ title: 'T', data: { i18n: { ne: { title: 'planted' } } } })
  assert.equal(translations, null)
})
