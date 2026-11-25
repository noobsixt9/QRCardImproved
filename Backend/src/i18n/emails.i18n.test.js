/* Run with: node --test src/i18n/emails.i18n.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const en = require('./emails.en')
const ne = require('./emails.ne')
const templates = require('../utils/emailTemplates')

// Sent in English whoever reads them (print vendors, the QRCard inbox): no Nepali needed.
const ENGLISH_ONLY = /^(vendorOrder|vendorWithdrawn|siteMessage)\./
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(',')
const DEVANAGARI = /[ऀ-ॿ]/
const EVIL = `"><script>alert(1)</script>`

test('both dictionaries carry the same keys', () => {
  const needed = Object.keys(en).filter((key) => !ENGLISH_ONLY.test(key))
  assert.deepEqual(needed.filter((key) => !(key in ne)), [], 'missing in emails.ne.js')
  assert.deepEqual(Object.keys(ne).filter((key) => !(key in en)), [], 'missing in emails.en.js')
  assert.deepEqual(Object.keys(ne).filter((key) => ENGLISH_ONLY.test(key)), [], 'an English-only email has Nepali text nobody is sent')
})

test('every text is a non-empty string with the same {placeholders} in both languages', () => {
  for (const [key, text] of Object.entries(en)) {
    assert.equal(typeof text, 'string', key)
    assert.ok(text.length > 0, `empty: ${key}`)
    if (key in ne) {
      assert.equal(typeof ne[key], 'string', key)
      assert.ok(ne[key].length > 0, `empty in ne: ${key}`)
      assert.equal(placeholders(ne[key]), placeholders(text), `placeholders differ: ${key}`)
    }
  }
})

test('no dictionary text contains markup or a link: values are text and are escaped by the layout', () => {
  for (const [name, dict] of [['en', en], ['ne', ne]]) {
    for (const [key, text] of Object.entries(dict)) {
      assert.ok(!/[<>]/.test(text), `${name} ${key} contains < or >`)
      assert.ok(!/https?:\/\//i.test(text), `${name} ${key} contains a link`)
      assert.ok(!/[\r\n]/.test(text), `${name} ${key} contains a line break`)
    }
  }
})

test('Nepali text is Nepali: Devanagari, Latin digits, sentences end with the danda', () => {
  for (const [key, text] of Object.entries(ne)) {
    if (key === 'security.subject' || key === 'layout.settingsBefore') continue
    assert.ok(DEVANAGARI.test(text), `no Devanagari in ${key}`)
    assert.ok(!/[०-९]/.test(text), `Devanagari digit in ${key}`)
    assert.ok(!/[ऀ-ॿ]\.(\s|$)/.test(text), `a Nepali sentence in ${key} ends with a full stop instead of ।`)
  }
})

test('emailText answers in the language asked for, in English for anything else', () => {
  assert.equal(templates.emailText('ne')('layout.button'), ne['layout.button'])
  assert.equal(templates.emailText('en')('layout.button'), en['layout.button'])
  for (const odd of [undefined, null, '', 'fr', 'NE ', EVIL, {}, 7, '__proto__', 'constructor']) {
    const expected = odd === 'NE ' ? ne['layout.button'] : en['layout.button']
    assert.equal(templates.emailText(odd)('layout.button'), expected, String(odd))
  }
  // An English-only key asked for in Nepali is answered in English; an unknown key as itself.
  assert.equal(templates.emailText('ne')('siteMessage.heading'), en['siteMessage.heading'])
  assert.equal(templates.emailText('ne')('no.such.key'), 'no.such.key')
  assert.equal(templates.emailText('ne')('constructor'), 'constructor')
  assert.equal(templates.emailText('ne')('__proto__'), '__proto__')
})

test('placeholders are filled once, as text: a value cannot bring in another placeholder', () => {
  const t = templates.emailText('en')
  assert.equal(t('common.hello', { name: '{name}{minutes}' }), 'Hello {name}{minutes}. ')
  assert.equal(t('common.validMinutes', {}), 'Valid for {minutes} minutes')
  assert.equal(t('common.validMinutes', { minutes: 0 }), 'Valid for 0 minutes')
})

test('a Nepali email says so on its root, uses a Devanagari font stack and carries Nepali text', () => {
  const html = templates.signupConfirmEmail({ url: 'https://app.qrcard.example/confirm', username: 'aarav', expiresHours: 24, lang: 'ne' })
  assert.match(html, /^<!DOCTYPE html>\n<html lang="ne">/)
  assert.match(html, /font-family:'Noto Sans Devanagari','Kohinoor Devanagari','Nirmala UI','Mangal',/)
  assert.ok(html.includes(ne['signupConfirm.heading']))
  assert.ok(html.includes(ne['signupConfirm.button']))
  assert.ok(html.includes('24 घण्टामा'))
  assert.ok(html.includes(ne['layout.tagline']))
  // The brand, the username and the digits stay as they are.
  assert.ok(html.includes('QRCard') && html.includes('aarav'))
  assert.ok(!/[०-९]/.test(html))
  // No letter-spacing or forced upper case on Devanagari.
  assert.ok(!/text-transform:uppercase/.test(html))
})

test('an English email is unchanged by the language work: lang="en", the plain font stack', () => {
  for (const lang of [undefined, 'en', 'fr', EVIL]) {
    const html = templates.signupConfirmEmail({ url: 'https://app.qrcard.example/confirm', username: 'aarav', expiresHours: 24, lang })
    assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/)
    assert.ok(!html.includes('Devanagari'))
    assert.ok(html.includes('Confirm Your Account'))
    assert.ok(!html.includes('<script'))
  }
})

test('subjects are translated, stay one line, and never carry a stranger\'s text', () => {
  assert.equal(templates.emailSubject('signupConfirm', 'ne'), ne['signupConfirm.subject'])
  assert.equal(templates.emailSubject('signupConfirm', 'en'), 'Confirm your QRCard account')
  assert.equal(templates.emailSubject('passwordReset', 'en'), 'QRCard - Password Reset OTP')
  assert.equal(templates.emailSubject('orderReceipt', 'ne', { id: 'AB12' }), 'QRCard अर्डर पुष्टि भयो #AB12')
  const contact = templates.newContactEmail({ title: EVIL, body: EVIL, rows: [], quote: EVIL, url: null, settingsUrl: null, lang: 'ne' })
  assert.equal(contact.subject, ne['newContact.subject'])
  for (const kind of ['confirmed', 'proposed', 'declined']) {
    const mail = templates.appointmentVisitorEmail({ kind, businessName: EVIL, visitorName: EVIL, when: 'x', lang: 'ne' })
    assert.equal(mail.subject, ne[`visitor.${kind}.subject`])
    assert.ok(!mail.subject.includes('script'))
  }
  assert.equal(templates.appointmentVisitorEmail({ kind: 'constructor', lang: 'ne' }), null)
  assert.equal(templates.appointmentVisitorEmail({ kind: '__proto__', lang: 'ne' }), null)
})

test('vendors and the QRCard inbox are written to in English whatever is asked', () => {
  const order = { id: 'abcdef1234', quantity: 100, qr_type: 'ONLINE' }
  const vendor = templates.vendorOrderEmail(order, { username: 'aarav' }, { name: 'Print House' }, 'ne')
  assert.match(vendor, /<html lang="en">/)
  assert.ok(!DEVANAGARI.test(vendor))
  const inbox = templates.siteMessageEmail({ name: 'A', contact: 'a@b.co', topic: 'Teams', message: 'नमस्ते', lang: 'ne' })
  assert.match(inbox.html, /<html lang="en">/)
  assert.equal(inbox.subject, 'New Message From the Contact Page: Teams')
})

test('an order status we know is worded; an unknown one is shown as stored, escaped', () => {
  const user = { username: 'aarav' }
  const known = templates.orderReceiptEmail({ id: 'abcdef1234', quantity: 100, qr_type: 'OFFLINE', status: 'PENDING', total_amount: 150000 }, user, 'ne')
  assert.ok(known.includes(ne['status.PENDING']) && known.includes(ne['common.qrOffline']) && known.includes('100 वटा कार्ड') && known.includes('Rs. 1,500'))
  const odd = templates.orderReceiptEmail({ id: 'abcdef1234', quantity: 1, status: EVIL }, user, 'ne')
  assert.ok(!odd.includes('<script'))
})
