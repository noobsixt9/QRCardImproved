/*
 * The Contact page's rules, with no database: each field, the hidden field, hostile text,
 * what counts as a contact, the Reply-To rule, the email to the team and the admin's filters.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const rules = require('./site.rules')
const { buildTeamEmail, notifyTeam, inboxUrl } = require('./site.service')
const { cleanReplyTo, sendEmail } = require('../../utils/mailService')

const B = String.fromCharCode
const GOOD = { name: 'Sita Sharma', contact: 'sita@example.com', topic: 'SALES', message: 'We would like cards for a team of twelve people.' }
const parse = (over = {}) => rules.contactSchema.safeParse({ ...GOOD, ...over })
const firstProblem = (result) => result.error.errors[0].message

test('a good message passes and comes back cleaned', () => {
  const result = parse({ name: '  Sita   Sharma ', contact: ' Sita@Example.COM ', topic: 'sales', message: 'Line one\r\nLine two\n\n\n\nLine three  ' })
  assert.equal(result.success, true)
  assert.deepEqual(result.data, { name: 'Sita Sharma', contact: 'sita@example.com', topic: 'SALES', message: 'Line one\nLine two\n\nLine three' })
  // The topic is optional and falls back to a general question.
  const { topic: _topic, ...withoutTopic } = GOOD
  assert.equal(rules.contactSchema.parse(withoutTopic).topic, 'GENERAL')
})

test('name: 2 to 80 characters, one line', () => {
  assert.equal(parse({ name: 'A' }).success, false)
  assert.equal(parse({ name: '   ' }).success, false)
  assert.equal(parse({ name: undefined }).success, false)
  assert.equal(parse({ name: 42 }).success, false)
  assert.equal(parse({ name: 'a'.repeat(80) }).success, true)
  assert.match(firstProblem(parse({ name: 'a'.repeat(81) })), /80/)
  assert.equal(parse({ name: 'Ram\r\nBcc: evil@example.com' }).data.name, 'Ram Bcc: evil@example.com')
  assert.equal(parse({ name: `Ram${B(0)}${B(0x202e)}Thapa` }).data.name, 'Ram Thapa')
  assert.equal(parse({ name: 'सीता शर्मा' }).data.name, 'सीता शर्मा')
  // The joiners Devanagari spelling uses are kept; the other invisible marks are not.
  assert.equal(parse({ name: `Ka${B(0x200d)}Kha${B(0x200c)}Ga${B(0x200b)}Gha` }).data.name, `Ka${B(0x200d)}Kha${B(0x200c)}Ga Gha`)
})

test('contact: one plain email address', () => {
  for (const good of ['a@b.co', 'first.last+tag@sub.example.com.np']) assert.equal(parse({ contact: good }).success, true, good)
  for (const bad of [
    'a@b', 'not-an-address', '@example.com', 'a@b.co, c@d.np', 'a@b.co;c@d.np', 'Name <a@b.co>', 'a b@c.co',
    'a@b.co\nBcc: evil@example.com', 'a@b.co\r\nReply-To: evil@example.com', `a@b.co${B(0x2028)}Bcc: x@y.co`, '', '   ', `${'a'.repeat(120)}@b.co`,
  ]) {
    const result = parse({ contact: bad })
    assert.equal(result.success, false, JSON.stringify(bad))
    assert.equal(firstProblem(result), rules.CONTACT_PROBLEM)
  }
})

test('contact: a Nepali mobile number in any usual form, or another number with its country code', () => {
  for (const typed of ['9812345678', '98-1234-5678', '+977 9812345678', '009779812345678', '09812345678']) {
    assert.deepEqual(rules.parseContact(typed), { ok: true, kind: 'phone', value: '+9779812345678', nepali_mobile: true }, typed)
  }
  assert.deepEqual(rules.parseContact('+1 (415) 555-0123'), { ok: true, kind: 'phone', value: '+14155550123', nepali_mobile: false })
  assert.deepEqual(rules.parseContact('0044 20 7946 0958'), { ok: true, kind: 'phone', value: '+442079460958', nepali_mobile: false })
  // A Kathmandu landline written with the country code.
  assert.deepEqual(rules.parseContact('+977 1 4123456'), { ok: true, kind: 'phone', value: '+97714123456', nepali_mobile: false })
  for (const bad of ['12345', '4155550123', '01-4123456', '+977 98123', '+12', '+1234567890123456', '+0123456789', 'call me', '+1 415 555 0123 ext 9', '98123456789012', '+1415555<script>']) {
    assert.equal(rules.parseContact(bad).ok, false, bad)
  }
  assert.deepEqual(rules.contactKind('+9779812345678'), { kind: 'phone', nepali_mobile: true })
  assert.deepEqual(rules.contactKind('a@b.co'), { kind: 'email', nepali_mobile: false })
  assert.deepEqual(rules.contactKind('something old'), { kind: 'other', nepali_mobile: false })
})

test('topic: one of the six', () => {
  for (const topic of rules.TOPICS) assert.equal(parse({ topic }).success, true, topic)
  for (const bad of ['OTHER', '', 5, null, ['SALES']]) assert.equal(parse({ topic: bad }).success, false, JSON.stringify(bad))
  assert.deepEqual(Object.keys(rules.TOPIC_LABELS), rules.TOPICS)
})

test('message: 10 to 2,000 characters after cleaning, line breaks kept, control characters gone', () => {
  assert.match(firstProblem(parse({ message: 'too short' })), /at least 10/)
  assert.equal(parse({ message: `${' '.repeat(40)}short${'\n'.repeat(40)}` }).success, false)
  assert.equal(parse({ message: 'a'.repeat(2000) }).success, true)
  assert.match(firstProblem(parse({ message: 'a'.repeat(2001) })), /2,000/)
  assert.equal(parse({ message: 'a'.repeat(7000) }).success, false)
  assert.equal(parse({ message: undefined }).success, false)
  assert.equal(parse({ message: { text: 'an object, not text' } }).success, false)
  const cleaned = parse({ message: `First line${B(0)}${B(7)}\tindented\r\n\r\n\r\n\r\nSecond${B(0x202e)} line${B(0x1b)}[31m` }).data.message
  assert.equal(cleaned, 'First line indented\n\nSecond line[31m')
  // eslint-disable-next-line no-control-regex
  assert.doesNotMatch(cleaned, /[\u0000-\u0009\u000b-\u001f\u007f]/)
})

test('hostile text is kept as text, not removed or altered', () => {
  const evil = '<script>alert(1)</script> "><img src=x onerror=alert(1)> {{7*7}} \'; DROP TABLE users; --'
  const result = parse({ name: '<b>Ram</b> <script>x</script>', message: evil })
  assert.equal(result.success, true)
  assert.equal(result.data.name, '<b>Ram</b> <script>x</script>')
  assert.equal(result.data.message, evil)
})

test('strict: unknown fields are refused, and the hidden field may only be empty', () => {
  assert.equal(parse({ status: 'CLOSED' }).success, false)
  assert.equal(parse({ user_id: '00000000-0000-4000-8000-000000000000' }).success, false)
  assert.equal(parse({ admin_note: 'x' }).success, false)
  assert.equal(parse({ [rules.HONEYPOT_FIELD]: '' }).success, true)
  assert.equal(parse({ [rules.HONEYPOT_FIELD]: 'https://spam.example' }).success, false)
  assert.equal(rules.honeypotFilled({ [rules.HONEYPOT_FIELD]: 'https://spam.example' }), true)
  assert.equal(rules.honeypotFilled({ [rules.HONEYPOT_FIELD]: ['x'] }), true)
  assert.equal(rules.honeypotFilled({ [rules.HONEYPOT_FIELD]: 0 }), true)
  for (const empty of [{}, { [rules.HONEYPOT_FIELD]: '' }, { [rules.HONEYPOT_FIELD]: '  ' }, { [rules.HONEYPOT_FIELD]: null }, null, undefined, 'text']) {
    assert.equal(rules.honeypotFilled(empty), false, JSON.stringify(empty))
  }
})

test('Reply-To: only when the contact is one plain email address', () => {
  assert.equal(rules.replyToOf('Sita@Example.com'), 'sita@example.com')
  for (const contact of ['+9779812345678', '+14155550123', 'a@b.co, c@d.np', 'a@b.co\nBcc: x@y.co', 'Name <a@b.co>', '', null, 'old free text']) {
    assert.equal(rules.replyToOf(contact), '', JSON.stringify(contact))
  }
  // The mailer's own check, whatever a caller hands it.
  assert.equal(cleanReplyTo('a@b.co'), 'a@b.co')
  for (const bad of ['a@b.co, c@d.np', 'a@b.co\r\nBcc: x@y.co', 'Name <a@b.co>', ['a@b.co'], ['a@b.co', 'c@d.np'], '', null, undefined, {}, '+9779812345678']) {
    assert.equal(cleanReplyTo(bad), null, JSON.stringify(bad))
  }
})

test('sendEmail hands the provider a Reply-To only when it is one plain address', async () => {
  const mailer = require('../../config/mailer')
  const before = {
    key: process.env.RESEND_API_KEY,
    redirect: process.env.EMAIL_REDIRECT_TO,
    smtpHost: process.env.SMTP_HOST,
    smtpUser: process.env.SMTP_USER,
    smtpPass: process.env.SMTP_PASS,
  }
  // Force the Resend path: SMTP wins when configured (config/mailer.js).
  delete process.env.SMTP_HOST
  delete process.env.SMTP_USER
  delete process.env.SMTP_PASS
  process.env.RESEND_API_KEY = 're_test_not_a_real_key'
  process.env.EMAIL_REDIRECT_TO = ''
  const sent = []
  const client = mailer.getResend()
  const realSend = client.emails.send
  client.emails.send = async (payload) => { sent.push(payload); return { data: { id: 'stub' }, error: null } }
  try {
    await sendEmail({ to: 'team@example.com', subject: 'S', html: '<p>x</p>', replyTo: 'sita@example.com' })
    await sendEmail({ to: 'team@example.com', subject: 'S', html: '<p>x</p>', replyTo: 'a@b.co\r\nBcc: evil@example.com' })
    await sendEmail({ to: 'team@example.com', subject: 'S', html: '<p>x</p>', replyTo: 'a@b.co, evil@example.com' })
    await sendEmail({ to: 'team@example.com', subject: 'S', html: '<p>x</p>' })
  } finally {
    client.emails.send = realSend
    process.env.RESEND_API_KEY = before.key ?? ''
    if (before.redirect === undefined) delete process.env.EMAIL_REDIRECT_TO
    else process.env.EMAIL_REDIRECT_TO = before.redirect
    for (const [name, value] of [['SMTP_HOST', before.smtpHost], ['SMTP_USER', before.smtpUser], ['SMTP_PASS', before.smtpPass]]) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
  assert.equal(sent.length, 4)
  assert.equal(sent[0].replyTo, 'sita@example.com')
  for (const payload of sent.slice(1)) assert.equal('replyTo' in payload, false)
  assert.ok(!JSON.stringify(sent).includes('evil@example.com'))
})

test('the email to the team: nothing without CONTACT_INBOX_EMAIL, everything escaped, a fixed subject', async () => {
  const evil = '<script>alert(1)</script><img src=x onerror=alert(1)>'
  const stored = { name: evil, contact: 'sita@example.com', topic: 'TEAMS', message: `${evil}\nsecond line`, user_id: null }
  assert.equal(buildTeamEmail(stored, {}), null)
  assert.equal(buildTeamEmail(stored, { CONTACT_INBOX_EMAIL: '  ' }), null)
  // Not one plain address: treated as unset rather than sent somewhere unexpected.
  assert.equal(buildTeamEmail(stored, { CONTACT_INBOX_EMAIL: 'a@b.co, c@d.np' }), null)
  assert.equal(rules.inboxAddress({ CONTACT_INBOX_EMAIL: ' team@qrcard.example ' }), 'team@qrcard.example')

  const env = { CONTACT_INBOX_EMAIL: 'team@qrcard.example', SITE_URL: 'https://qrcard.example' }
  const email = buildTeamEmail(stored, env)
  assert.equal(email.to, 'team@qrcard.example')
  assert.equal(email.replyTo, 'sita@example.com')
  assert.equal(email.subject, 'New Message From the Contact Page: Teams and Companies')
  assert.ok(!email.subject.includes('script'))
  assert.ok(!email.html.includes('<script'))
  assert.ok(!email.html.includes('<img'))
  assert.ok(email.html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(email.html.includes('second line'))
  assert.ok(email.html.includes('href="https://qrcard.example/admin-messages"'))

  // A phone contact: no Reply-To at all, and the email says how to answer.
  const byPhone = buildTeamEmail({ ...stored, contact: '+9779812345678' }, env)
  assert.equal('replyTo' in byPhone, false)
  assert.match(byPhone.html, /call or message that number/)

  // On three addresses the button opens the admin address's own path.
  const split = { SITE_URL: 'https://qrcard.example', APP_URL: 'https://app.qrcard.example', ADMIN_URL: 'https://admin.qrcard.example' }
  assert.equal(inboxUrl(split), 'https://admin.qrcard.example/messages')
  assert.equal(inboxUrl({ SITE_URL: 'https://qrcard.example' }), 'https://qrcard.example/admin-messages')

  // notifyTeam: sends once through whatever sender it is given, and never throws.
  const calls = []
  assert.deepEqual(await notifyTeam(stored, { env: {}, send: async (m) => { calls.push(m); return { sent: true } } }), { sent: false, reason: 'no_inbox' })
  assert.equal(calls.length, 0)
  assert.deepEqual(await notifyTeam(stored, { env, send: async (m) => { calls.push(m); return { sent: true } } }), { sent: true })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].replyTo, 'sita@example.com')
  assert.deepEqual(await notifyTeam(stored, { env, send: async () => { throw new Error('quota') } }), { sent: false, reason: 'failed' })
})

test('admin list: filters, search text and paging are validated', () => {
  // Filters left out come back as undefined keys; only what was asked for is compared.
  const ok = (query) => JSON.parse(JSON.stringify(rules.adminListSchema.parse(query)))
  assert.deepEqual(ok({}), {})
  assert.deepEqual(ok({ status: 'new', topic: 'teams', q: '  sita ', page: '2' }), { status: 'NEW', topic: 'TEAMS', q: 'sita', page: 2 })
  assert.deepEqual(ok({ status: '', topic: '', q: '', page: '' }), {})
  for (const bad of [{ status: 'OPEN' }, { topic: 'OTHER' }, { page: '0' }, { page: 'x' }, { page: '1.5' }, { q: `a${B(0)}b` }, { q: 'a'.repeat(101) }, { sort: 'name' }]) {
    assert.equal(rules.adminListSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
  assert.deepEqual(rules.messagesWhere({}), {})
  assert.deepEqual(rules.messagesWhere({ status: 'NEW', topic: 'SALES' }), { status: 'NEW', topic: 'SALES' })
  assert.deepEqual(rules.messagesWhere({ q: 'sita' }).OR.map((part) => Object.keys(part)[0]), ['name', 'contact', 'message'])
})

test('admin update: a status, a note, or both; nothing else', () => {
  const ok = (body) => rules.adminUpdateSchema.parse(body)
  assert.deepEqual(ok({ status: 'replied' }), { status: 'REPLIED' })
  assert.deepEqual(ok({ admin_note: ' Called back.\r\nNo answer. ' }), { admin_note: 'Called back.\nNo answer.' })
  assert.deepEqual(ok({ admin_note: '   ' }), { admin_note: null })
  assert.deepEqual(ok({ admin_note: null }), { admin_note: null })
  assert.deepEqual(ok({ status: 'CLOSED', admin_note: 'Done' }), { status: 'CLOSED', admin_note: 'Done' })
  for (const bad of [{}, { status: 'OPEN' }, { admin_note: 'a'.repeat(1001) }, { admin_note: 5 }, { handled_by: 'x', status: 'NEW' }, { name: 'New Name', status: 'NEW' }, { message: 'edited', status: 'NEW' }]) {
    assert.equal(rules.adminUpdateSchema.safeParse(bad).success, false, JSON.stringify(bad))
  }
})

test('the excerpt is one line and never longer than its cap', () => {
  assert.equal(rules.excerptOf('Short\nmessage'), 'Short message')
  const long = rules.excerptOf('word '.repeat(200))
  assert.ok(long.length <= rules.EXCERPT_MAX + 1)
  assert.ok(long.endsWith('…'))
  assert.ok(rules.excerptOf('x'.repeat(500)).length <= rules.EXCERPT_MAX + 1)
})
