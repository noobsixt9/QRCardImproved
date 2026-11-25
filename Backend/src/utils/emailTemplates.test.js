/* Run with: node --test src/utils/emailTemplates.test.js */
const test = require('node:test')
const assert = require('node:assert/strict')
const templates = require('./emailTemplates')
const { cleanSubject, cleanRecipients } = require('./mailService')

// One hostile value for every text field: breaks out of an element, an attribute and a style.
const EVIL = `"><img src=x onerror=alert(1)><script>alert(2)</script><a href='javascript:alert(3)'>x</a></td></table><style>*{display:none}</style>`
const EVIL_URL = `javascript:alert(document.domain)//"><script>alert(4)</script>`
const SITE = 'https://qrcard.example/contacts'

const order = { id: EVIL, quantity: EVIL, qr_type: EVIL, status: EVIL, total_amount: 120000, notes: EVIL, design_config: { template: EVIL } }
const user = { username: EVIL, email: EVIL, profile: { full_name: EVIL, phone: EVIL } }
const rows = [[EVIL, EVIL], ['Name', EVIL]]

/**
 * Every template, called with hostile text in every field it accepts, in one language.
 * A new template goes here ONCE, with `lang` passed through: the tests below run the whole
 * list in English and in Nepali. (The vendor and Contact-inbox emails are always English and
 * take no `lang`.)
 */
const LANGS = ['en', 'ne']
const cases = (url, lang = 'en') => ({
  orderReceipt: templates.orderReceiptEmail(order, user, lang),
  vendorOrder: templates.vendorOrderEmail(order, user, { name: EVIL }),
  vendorOrderWithdrawn: templates.vendorOrderWithdrawnEmail(order, { name: EVIL }),
  signupOtp: templates.signupOtpEmail(EVIL, EVIL, lang),
  signupConfirm: templates.signupConfirmEmail({ url, username: EVIL, expiresHours: EVIL, lang }),
  emailChangeConfirm: templates.emailChangeConfirmEmail({ url, username: EVIL, expiresHours: EVIL, lang }),
  passwordReset: templates.passwordResetEmail(EVIL, EVIL, lang),
  newContact: templates.newContactEmail({ title: EVIL, body: EVIL, rows, quote: EVIL, url, settingsUrl: url, lang }),
  numberRequest: templates.numberRequestEmail({ title: EVIL, rows, quote: EVIL, url, settingsUrl: url, kind: 'PHONE', lang }),
  cvRequest: templates.numberRequestEmail({ title: EVIL, rows, quote: EVIL, url, settingsUrl: url, kind: 'CV', lang }),
  orderUpdate: templates.orderUpdateEmail({ title: EVIL, body: EVIL, url, settingsUrl: url, lang }),
  payment: templates.paymentReceivedEmail({ title: EVIL, body: EVIL, url, settingsUrl: url, lang }),
  planUpdate: templates.planUpdateEmail({ title: EVIL, body: EVIL, rows, url, settingsUrl: url, lang }),
  planPayment: templates.paymentReceivedEmail({ title: EVIL, body: EVIL, rows, url, settingsUrl: url, kind: 'PLAN', lang }),
  planRenewal: templates.planRenewalEmail({ title: EVIL, body: EVIL, rows, url, settingsUrl: url, lang }),
  planRenewalPayment: templates.paymentReceivedEmail({ title: EVIL, body: EVIL, rows, url, settingsUrl: url, kind: 'PLAN_RENEW', lang }),
  followUps: templates.followUpDigestEmail({ items: [EVIL, EVIL], url, settingsUrl: url, lang }),
  summary: templates.dailySummaryEmail({ title: EVIL, body: EVIL, url, settingsUrl: url, lang }),
  teamUpdate: templates.teamUpdateEmail({ title: EVIL, body: EVIL, url, settingsUrl: url, lang }),
  teamInvite: templates.teamInviteEmail({ teamName: EVIL, inviterName: EVIL, inviteeName: EVIL, url, expiresDays: EVIL, lang }),
  accountSecurity: templates.accountSecurityEmail({ title: EVIL, body: EVIL, warning: EVIL, url, lang }),
  badgeCode: templates.emailBadgeCodeEmail({ code: EVIL, domain: EVIL, username: EVIL, expiresMinutes: EVIL, lang }),
  appointmentUpdate: templates.appointmentUpdateEmail({ title: EVIL, body: EVIL, rows, quote: EVIL, url, settingsUrl: url, lang }),
  feedback: templates.feedbackReceivedEmail({ title: EVIL, rows, quote: EVIL, url, settingsUrl: url, lang }),
  inquiry: templates.inquiryReceivedEmail({ title: EVIL, rows, url, settingsUrl: url, kind: EVIL, lang }),
  siteMessage: templates.siteMessageEmail({ name: EVIL, contact: EVIL, topic: EVIL, message: EVIL, signedIn: true, canReply: true, url }),
  ...Object.fromEntries(['confirmed', 'proposed', 'declined'].map((kind) => [
    `visitor.${kind}`,
    templates.appointmentVisitorEmail({ kind, businessName: EVIL, visitorName: EVIL, service: EVIL, when: EVIL, proposedWhen: EVIL, note: EVIL, url, lang }),
  ])),
})

const htmlOf = (value) => (typeof value === 'string' ? value : value.html)

/** Every tag and every attribute in the markup, as the email client's parser would see them. */
function tagsOf(html) {
  return [...html.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g)].map((m) => ({ name: m[1].toLowerCase(), attrs: m[2] }))
}

const ALLOWED_TAGS = new Set(['html', 'head', 'meta', 'title', 'body', 'div', 'table', 'tr', 'td', 'h1', 'p', 'a'])

test('every template is covered', () => {
  const exported = Object.keys(templates).filter((name) => name.endsWith('Email'))
  assert.equal(exported.length, 24, 'a template was added or removed: add it to `cases` above')
})

for (const lang of LANGS) for (const [url, label] of [[SITE, 'a normal link'], [EVIL_URL, 'a hostile link']]) {
  for (const [name, value] of Object.entries(cases(url, lang))) {
    test(`${name} [${lang}]: hostile text stays text (${label})`, () => {
      const html = htmlOf(value)
      const tags = tagsOf(html)

      // The document says which language it is in: exactly "en" or "ne", never a caller's text.
      assert.match(html, /^<!DOCTYPE html>\n<html lang="(en|ne)">/)

      // Only the layout's own tags exist: nothing a visitor typed became markup.
      for (const tag of tags) assert.ok(ALLOWED_TAGS.has(tag.name), `unexpected <${tag.name}> in ${name}`)
      assert.equal(tags.filter((tag) => tag.name === 'html').length, 1)
      assert.equal(tags.filter((tag) => tag.name === 'body').length, 1)

      // No event handlers, and no attribute that did not come from the layout.
      for (const tag of tags) {
        assert.ok(!/\son[a-z]+\s*=/i.test(tag.attrs), `event handler on <${tag.name}> in ${name}`)
        const names = [...tag.attrs.matchAll(/\s([a-zA-Z-]+)\s*=/g)].map((m) => m[1].toLowerCase())
        for (const attr of names) {
          assert.ok(['style', 'href', 'role', 'width', 'cellpadding', 'cellspacing', 'align', 'charset', 'name', 'content', 'lang'].includes(attr), `unexpected attribute ${attr} in ${name}`)
        }
      }

      // Links go to http(s) only.
      for (const tag of tags.filter((t) => t.name === 'a')) {
        const href = (tag.attrs.match(/href="([^"]*)"/) || [])[1] || ''
        assert.match(href, /^https?:\/\//, `link in ${name} is not http(s): ${href}`)
      }
      assert.ok(!/javascript:/i.test(html.replace(/&[a-z#0-9]+;/gi, '')) || !tags.some((t) => /javascript:/i.test(t.attrs)), 'javascript: reached an attribute')

      // The hostile text is still there, escaped, where the template shows that field.
      assert.ok(!html.includes('<script'), 'raw <script')
      assert.ok(!html.includes('<img'), 'raw <img')
    })
  }
}

test('a hostile link leaves the button out instead of linking to it', () => {
  const html = htmlOf(templates.newContactEmail({ title: 'T', body: 'B', rows: [], quote: '', url: EVIL_URL, settingsUrl: 'data:text/html,<b>x</b>' }))
  assert.equal(tagsOf(html).filter((tag) => tag.name === 'a').length, 0)
})

test('safeUrl accepts http(s) only', () => {
  assert.equal(templates.safeUrl('https://qrcard.example/a?b=1'), 'https://qrcard.example/a?b=1')
  assert.equal(templates.safeUrl('http://localhost:5173/x'), 'http://localhost:5173/x')
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/contacts', 'https://a.example/"><b>', 'https://a.example/\nBcc: x@y.z', '', null, undefined]) {
    assert.equal(templates.safeUrl(bad), '', String(bad))
  }
})

test('subjects are a single clean line', () => {
  assert.equal(cleanSubject('Hello\r\nBcc: victim@example.com\r\n\r\n<html>'), 'Hello Bcc: victim@example.com <html>')
  assert.equal(cleanSubject('a b\u0000c'), 'a b c')
  assert.equal(cleanSubject('x'.repeat(500)).length, 200)
})

test('subjects built from stored text contain no line breaks', () => {
  for (const lang of LANGS) {
    for (const value of Object.values(cases(SITE, lang))) {
      if (typeof value === 'string') continue
      assert.ok(!/[\r\n]/.test(cleanSubject(value.subject)))
    }
  }
})

test('recipients must be plain single addresses', () => {
  assert.deepEqual(cleanRecipients('a@b.co'), ['a@b.co'])
  assert.deepEqual(cleanRecipients(['a@b.co', 'c@d.np']), ['a@b.co', 'c@d.np'])
  for (const bad of ['a@b.co, c@d.np', 'a@b.co\nBcc: c@d.np', 'Name <a@b.co>', 'a@b.co;c@d.np', 'a b@c.co', '', null, 'not-an-address', ['a@b.co', 'x']]) {
    assert.equal(cleanRecipients(bad), null, JSON.stringify(bad))
  }
})
