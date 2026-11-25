/*
 * Every email QRCard sends is built here, on one shared layout (`emailLayout`), so they all
 * look like the same product: the wordmark, a small category label, a heading, the message,
 * then at most one code, one details panel, one quote, one list and one button.
 *
 * Email clients only honour a narrow slice of HTML: the layout is tables with inline styles,
 * web-safe fonts and flat colours (no gradients, no web fonts, no images to block).
 * The colours are the app's own: its green on a pale green-grey page.
 *
 * Names, notes and messages in these come from strangers through public forms, so every
 * value goes through escapeHtml. Subjects are fixed text or our own wording: never a
 * stranger's message.
 *
 * ── Two languages ──────────────────────────────────────────────────────────────────────
 * Every template takes a `lang` ("en" | "ne"; anything else is English) and reads its own
 * words from src/i18n/emails.en.js and emails.ne.js. To write a new template:
 *
 *     function thingHappenedEmail({ name, url, lang }) {
 *       const t = emailText(lang)                                   // 1. pick the dictionary
 *       return { subject: t('thing.subject'),                       // 2. every word through t()
 *         html: emailLayout({ lang, heading: t('thing.heading', { name }), url }) } // 3. pass `lang` on
 *     }
 *
 * and add the 'thing.*' keys to BOTH dictionaries (emails.i18n.test.js fails on a key or a
 * {placeholder} that exists in one only) and the template to `cases` in emailTemplates.test.js,
 * which runs it in both languages. Values put into {placeholders} stay plain text: the layout
 * escapes them. Who gets which language is decided by the caller with utils/language.js
 * (`languageOf(user)`); print vendors and the QRCard inbox are always written to in English.
 */
const { asLanguage, DEFAULT_LANGUAGE, LANG_NE } = require('./language')

const { translator } = require('../i18n/translate')

/**
 * `emailText(lang)` gives `t(key, vars)` for one language: the text with its {placeholders}
 * filled in. A key missing in Nepali is answered in English (i18n/translate.js). The result
 * is plain text, never HTML.
 */
const emailText = translator({ en: require('../i18n/emails.en'), ne: require('../i18n/emails.ne') })

const BRAND = {
  green: '#1f7a55',
  greenSoft: '#eaf4ee',
  greenLine: '#cfe5d8',
  page: '#eef2ef',
  card: '#ffffff',
  line: '#e3e9e5',
  text: '#16211b',
  body: '#45524b',
  muted: '#7b8780',
}
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
// Nepali: the Devanagari faces that ship with the common mail clients' systems come first
// (Android and ChromeOS: Noto Sans Devanagari; iOS and macOS: Kohinoor Devanagari; Windows:
// Nirmala UI, Mangal on older ones), then the same stack as English for Latin letters and digits.
const FONT_NE = `'Noto Sans Devanagari','Kohinoor Devanagari','Nirmala UI','Mangal',${FONT}`
const MONO = "'SFMono-Regular',Menlo,Consolas,'Liberation Mono',monospace"

/** Text made safe to place inside HTML, in an element or a quoted attribute. */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * A link that is safe to put in an email: an absolute http or https address, nothing else.
 * Anything that does not parse, or uses another scheme (javascript:, data:, mailto: with
 * injected headers), becomes '' and the button or link is simply left out.
 */
function safeUrl(value) {
  const text = String(value ?? '').trim()
  if (!text || /[\u0000-\u001f\u007f\s<>"'`]/.test(text)) return ''
  try {
    const parsed = new URL(text)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''
  } catch {
    return ''
  }
}

/**
 * The shared layout. Everything passed in is plain text and is escaped here.
 *
 *  - lang         "en" (the default) or "ne": the document language, the font stack and the
 *                 layout's own few words (the footer, the line under the button)
 *  - eyebrow      small category label above the heading ("Security", "New Contact")
 *  - heading      the one-line headline
 *  - paragraphs   lines of body text shown before the panels
 *  - code         a one-time code, shown large; `codeNote` is the line beneath it
 *  - rows         [label, value] pairs shown as a details panel
 *  - quote        a stranger's own words, set apart
 *  - items        a bulleted list
 *  - after        lines of quieter text shown after the panels
 *  - buttonLabel / url   the single action; left out when the site address is not configured
 *  - settingsUrl  adds "choose which emails you get" to the footer
 *  - footerNote   replaces the footer's default "why you got this" sentence
 *  - preheader    the preview line an inbox shows next to the subject (defaults to the first paragraph)
 */
function emailLayout({
  eyebrow, heading, paragraphs = [], code, codeNote, rows = [], quote = '', items = [], after = [],
  buttonLabel, url: rawUrl, settingsUrl: rawSettingsUrl, footerNote, preheader, lang: rawLang,
}) {
  // Only ever one of the two fixed values, so it is safe in the lang attribute as it is.
  const lang = asLanguage(rawLang) || DEFAULT_LANGUAGE
  const nepali = lang === LANG_NE
  const t = emailText(lang)
  const font = nepali ? FONT_NE : FONT
  // Devanagari has marks above and below the line and joins its letters: it gets a little
  // more line height, and no letter-spacing (spacing pulls conjuncts apart in some clients).
  const headingStyle = nepali ? 'line-height:1.4;font-weight:700;' : 'line-height:1.25;font-weight:700;letter-spacing:-0.3px;'
  const eyebrowStyle = nepali ? 'font-size:13px;font-weight:700;' : 'font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;'
  const bodyLine = nepali ? '1.75' : '1.65'

  const url = safeUrl(rawUrl)
  const settingsUrl = safeUrl(rawSettingsUrl)
  const lines = paragraphs.filter(Boolean)
  const text = lines
    .map((line) => `<p style="margin:0 0 16px;color:${BRAND.body};font-size:15px;line-height:${bodyLine};">${escapeHtml(line)}</p>`)
    .join('')
  const codeBlock = code
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
            <tr><td align="center" style="background:${BRAND.greenSoft};border:1px solid ${BRAND.greenLine};border-radius:14px;padding:22px 16px;">
              <div style="font-family:${MONO};font-size:34px;line-height:1.2;font-weight:700;letter-spacing:8px;color:${BRAND.text};padding-left:8px;">${escapeHtml(code)}</div>
              ${codeNote ? `<div style="margin-top:10px;color:${BRAND.muted};font-size:13px;line-height:1.5;">${escapeHtml(codeNote)}</div>` : ''}
            </td></tr>
          </table>`
    : ''
  const table = rows.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;border:1px solid ${BRAND.line};border-radius:14px;border-collapse:separate;">${rows.map(([label, value], index) => `
            <tr>
              <td style="padding:12px 16px;${index ? `border-top:1px solid ${BRAND.line};` : ''}color:${BRAND.muted};font-size:13px;line-height:1.5;white-space:nowrap;vertical-align:top;width:1%;">${escapeHtml(label)}</td>
              <td style="padding:12px 16px 12px 0;${index ? `border-top:1px solid ${BRAND.line};` : ''}color:${BRAND.text};font-size:14px;line-height:1.5;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td>
            </tr>`).join('')}
          </table>`
    : ''
  const quoted = quote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
            <tr><td style="border-left:3px solid ${BRAND.green};background:${BRAND.greenSoft};border-radius:0 12px 12px 0;padding:14px 18px;color:${BRAND.text};font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word;">${escapeHtml(quote)}</td></tr>
          </table>`
    : ''
  const list = items.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">${items.map((item) => `
            <tr>
              <td style="padding:5px 10px 5px 2px;color:${BRAND.green};font-size:14px;line-height:1.6;vertical-align:top;width:1%;">&bull;</td>
              <td style="padding:5px 0;color:${BRAND.text};font-size:14px;line-height:1.6;word-break:break-word;">${escapeHtml(item)}</td>
            </tr>`).join('')}
          </table>`
    : ''
  const quiet = after.filter(Boolean)
    .map((line) => `<p style="margin:0 0 12px;color:${BRAND.muted};font-size:13px;line-height:1.6;">${escapeHtml(line)}</p>`)
    .join('')
  const button = url
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 8px;">
            <tr><td style="background:${BRAND.green};border-radius:999px;">
              <a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 26px;color:#ffffff;font-family:${font};font-size:14px;font-weight:700;line-height:${nepali ? '1.3' : '1'};text-decoration:none;">${escapeHtml(buttonLabel || t('layout.button'))}</a>
            </td></tr>
          </table>
          <p style="margin:14px 0 0;color:${BRAND.muted};font-size:12px;line-height:1.6;word-break:break-all;">${escapeHtml(t('layout.buttonFallback'))} <a href="${escapeHtml(url)}" style="color:${BRAND.green};">${escapeHtml(url)}</a></p>`
    : ''
  const settings = settingsUrl
    ? ` ${escapeHtml(t('layout.settingsBefore'))}<a href="${escapeHtml(settingsUrl)}" style="color:${BRAND.muted};text-decoration:underline;">${escapeHtml(t('layout.settingsLink'))}</a>${escapeHtml(t('layout.settingsAfter'))}`
    : ''
  const why = footerNote ? escapeHtml(footerNote) : `${escapeHtml(t('layout.why'))}${settings}`
  const preview = escapeHtml(preheader || lines[0] || heading || '')

  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:${BRAND.page};font-family:${font};-webkit-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preview}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.page};">
    <tr><td align="center" style="padding:32px 16px;">
      <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;">
        <tr><td style="padding:0 4px 18px;">
          <table role="presentation" cellpadding="0" cellspacing="0">
            <tr>
              <td style="background:${BRAND.green};border-radius:9px;width:30px;height:30px;text-align:center;vertical-align:middle;color:#ffffff;font-family:${FONT};font-size:13px;font-weight:800;line-height:30px;">QR</td>
              <td style="padding-left:10px;color:${BRAND.text};font-family:${FONT};font-size:18px;font-weight:700;letter-spacing:-0.2px;">QRCard</td>
            </tr>
          </table>
        </td></tr>
        <tr><td style="background:${BRAND.card};border:1px solid ${BRAND.line};border-radius:20px;padding:36px 32px 32px;font-family:${font};">
          ${eyebrow ? `<div style="margin:0 0 10px;color:${BRAND.green};${eyebrowStyle}">${escapeHtml(eyebrow)}</div>` : ''}
          <h1 style="margin:0 0 16px;color:${BRAND.text};font-family:${font};font-size:24px;${headingStyle}">${escapeHtml(heading)}</h1>
          ${text}
          ${codeBlock}
          ${table}
          ${quoted}
          ${list}
          ${quiet}
          ${button}
        </td></tr>
        <tr><td style="padding:20px 8px 0;text-align:center;font-family:${font};">
          <p style="margin:0 0 6px;color:${BRAND.muted};font-size:12px;line-height:1.6;">${why}</p>
          <p style="margin:0;color:${BRAND.muted};font-size:12px;line-height:1.6;">QRCard &middot; ${escapeHtml(t('layout.tagline'))}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`
}

/** Kept under its earlier name for the notification emails below. */
const notificationLayout = emailLayout

const shortId = (id) => `#${String(id ?? '').slice(0, 8).toUpperCase()}`
const rupees = (paisa) => (Number.isFinite(paisa) ? `Rs. ${(paisa / 100).toLocaleString('en-IN')}` : null)

/** An order status as a word: our own wording for the ones we know, the stored value otherwise. */
function statusText(status, t) {
  const raw = String(status || '')
  const known = t(`status.${raw}`)
  return known === `status.${raw}` ? raw.charAt(0) + raw.slice(1).toLowerCase() : known
}

/**
 * The subject of one of the emails whose template returns the HTML only (the caller sends it
 * with attachments): `emailSubject('orderReceipt', lang, { id })`.
 */
function emailSubject(name, lang, vars) {
  return emailText(lang)(`${name}.subject`, vars)
}

/** To the customer once a print order is placed. Returns the HTML only; the subject is emailSubject('orderReceipt', lang, { id }). */
function orderReceiptEmail(order, user, lang) {
  const t = emailText(lang)
  const name = user.profile?.full_name || user.username
  const total = rupees(order.total_amount)
  return emailLayout({
    lang,
    eyebrow: t('orderReceipt.eyebrow'),
    heading: t('orderReceipt.heading', { ref: shortId(order.id) }),
    paragraphs: [t('orderReceipt.body', { name })],
    rows: [
      [t('row.order'), shortId(order.id)],
      [t('row.quantity'), t('common.cards', { count: order.quantity })],
      [t('row.qrType'), order.qr_type === 'OFFLINE' ? t('common.qrOffline') : t('common.qrOnline')],
      [t('row.status'), statusText(order.status, t)],
      ...(total ? [[t('row.amount'), total]] : []),
    ],
    after: [t('orderReceipt.after')],
    footerNote: t('orderReceipt.footer'),
  })
}

/** To the print vendor an order was assigned to. Always English. Returns the HTML only. */
function vendorOrderEmail(order, user, vendor) {
  const t = emailText('en')
  return emailLayout({
    eyebrow: t('vendorOrder.eyebrow'),
    heading: t('vendorOrder.heading', { ref: shortId(order.id) }),
    paragraphs: [t('vendorOrder.body', { name: vendor.name })],
    rows: [
      [t('row.order'), shortId(order.id)],
      [t('row.quantity'), t('common.cards', { count: order.quantity })],
      [t('row.qrType'), order.qr_type === 'OFFLINE' ? t('common.qrOffline') : t('common.qrOnline')],
      [t('vendorOrder.template'), order.design_config?.template || t('common.default')],
      [t('vendorOrder.notes'), order.notes || t('common.none')],
      [t('vendorOrder.customer'), user.profile?.full_name || user.username],
      [t('vendorOrder.customerEmail'), user.email || t('common.notGiven')],
      [t('vendorOrder.customerPhone'), user.profile?.phone || user.phone || t('common.notGiven')],
    ],
    footerNote: t('vendorOrder.footer'),
  })
}

/**
 * Tells a vendor that a print job they were sent has been given to someone else, so they
 * do not print it. Always English. Returns the HTML only.
 */
function vendorOrderWithdrawnEmail(order, vendor) {
  const t = emailText('en')
  const ref = shortId(order.id)
  return emailLayout({
    eyebrow: t('vendorWithdrawn.eyebrow'),
    heading: t('vendorWithdrawn.heading', { ref }),
    paragraphs: [
      t('vendorWithdrawn.body', { name: vendor.name, ref }),
      t('vendorWithdrawn.body2'),
    ],
    rows: [
      [t('row.order'), ref],
      [t('row.quantity'), t('common.cards', { count: order.quantity })],
    ],
    footerNote: t('vendorOrder.footer'),
    preheader: t('vendorWithdrawn.preheader', { ref }),
  })
}

/** The code that completes a sign-up. Returns the HTML only; the subject is emailSubject('signupOtp', lang). */
function signupOtpEmail(otp, expiresMinutes, lang) {
  const t = emailText(lang)
  return emailLayout({
    lang,
    eyebrow: t('signupOtp.eyebrow'),
    heading: t('signupOtp.heading'),
    paragraphs: [t('signupOtp.body')],
    code: otp,
    codeNote: t('common.validMinutes', { minutes: expiresMinutes }),
    after: [t('signupOtp.after')],
    footerNote: t('signupOtp.footer'),
    preheader: t('signupOtp.preheader'),
  })
}

/**
 * The link that completes a sign-up: { url, username, expiresHours, lang }. The account is made
 * only when the button on the page it opens is pressed. Returns the HTML only; the subject is
 * emailSubject('signupConfirm', lang).
 */
function signupConfirmEmail({ url, username, expiresHours, lang }) {
  const t = emailText(lang)
  return emailLayout({
    lang,
    eyebrow: t('signupConfirm.eyebrow'),
    heading: t('signupConfirm.heading'),
    paragraphs: [t('signupConfirm.body')],
    rows: username ? [[t('row.username'), String(username)]] : [],
    buttonLabel: t('signupConfirm.button'),
    url,
    after: [
      t('signupConfirm.expiry', { hours: expiresHours }),
      t('signupConfirm.ignore'),
    ],
    footerNote: t('signupConfirm.footer'),
    preheader: t('signupConfirm.preheader'),
  })
}

/** The code that allows a password to be reset. Returns the HTML only; the subject is emailSubject('passwordReset', lang). */
function passwordResetEmail(otp, expiresMinutes, lang) {
  const t = emailText(lang)
  return emailLayout({
    lang,
    eyebrow: t('passwordReset.eyebrow'),
    heading: t('passwordReset.heading'),
    paragraphs: [t('passwordReset.body')],
    code: otp,
    codeNote: t('common.validMinutes', { minutes: expiresMinutes }),
    after: [t('passwordReset.after')],
    footerNote: t('passwordReset.footer'),
    preheader: t('passwordReset.preheader'),
  })
}

/*
 * The notification emails. `title` and `body` are the notification's own text, already in the
 * recipient's language (notifications/notification.email.js picks it); `rows` likewise.
 */

/** Someone shared their details: { title, body, rows, quote, url, settingsUrl, lang }. */
function newContactEmail({ title, body, rows, quote, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: t('newContact.subject'),
    html: notificationLayout({ lang, heading: title, paragraphs: [body], rows, quote, eyebrow: t('newContact.eyebrow'), buttonLabel: t('newContact.button'), url, settingsUrl }),
  }
}

/** A visitor asked for the phone number. The visitor's message is in the body only, never the subject. */
function numberRequestEmail({ title, rows, quote, url, settingsUrl, kind, lang }) {
  const t = emailText(lang)
  // The same email serves a request for the CV (kind 'CV').
  const cv = kind === 'CV'
  return {
    subject: cv ? t('numberRequest.subjectCv') : t('numberRequest.subject'),
    html: notificationLayout({
      lang,
      heading: title,
      paragraphs: [cv ? t('numberRequest.bodyCv') : t('numberRequest.body')],
      rows,
      quote,
      eyebrow: t('numberRequest.eyebrow'),
      buttonLabel: t('numberRequest.button'),
      url,
      settingsUrl,
    }),
  }
}

/** A print order moved on. The title is our own wording ("Order #AB12CD34 Is Being Printed"). */
function orderUpdateEmail({ title, body, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: title,
    html: notificationLayout({ lang, eyebrow: t('orderUpdate.eyebrow'), heading: title, paragraphs: [body], buttonLabel: t('orderUpdate.button'), url, settingsUrl }),
  }
}

/**
 * Something about a bought account plan: it is active, it ends soon, it has ended, or a
 * transfer slip must be sent again. The subject is our own title ("Your Pro Plan Is Active
 * Until 23 May 2027"): the plan's name is the only text in it that is not ours.
 */
function planUpdateEmail({ title, body, rows, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: title,
    html: notificationLayout({ lang, eyebrow: t('plan.eyebrow'), heading: title, paragraphs: [body], rows, buttonLabel: t('plan.button'), url, settingsUrl }),
  }
}

/**
 * A plan is about to end, or has ended, and can be bought again. Nothing renews by itself: the
 * button opens the plan's checkout (`url` is /plans?plan=KEY&renew=1 on the app address).
 */
function planRenewalEmail({ title, body, rows, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: title,
    html: notificationLayout({ lang, eyebrow: t('plan.eyebrow'), heading: title, paragraphs: [body], rows, buttonLabel: t('plan.renewButton'), url, settingsUrl }),
  }
}

function paymentReceivedEmail({ title, body, rows, url, settingsUrl, kind, lang }) {
  // A payment notification about an account plan (kind 'PLAN') is not "Payment Received" for an order.
  if (kind === 'PLAN') return planUpdateEmail({ title, body, rows, url, settingsUrl, lang })
  if (kind === 'PLAN_RENEW') return planRenewalEmail({ title, body, rows, url, settingsUrl, lang })
  const t = emailText(lang)
  return {
    subject: t('payment.subject'),
    html: notificationLayout({ lang, eyebrow: t('payment.eyebrow'), heading: title, paragraphs: [body], buttonLabel: t('payment.button'), url, settingsUrl }),
  }
}

/** One email for every follow-up that has just come due: `items` are lines like "Name, met at Place". */
function followUpDigestEmail({ items, url, settingsUrl, lang }) {
  const t = emailText(lang)
  const count = items.length
  const heading = count === 1 ? t('followUps.headingOne') : t('followUps.headingMany', { count })
  return {
    subject: heading,
    html: notificationLayout({
      lang,
      heading,
      paragraphs: [count === 1 ? t('followUps.bodyOne') : t('followUps.bodyMany')],
      items,
      eyebrow: t('followUps.eyebrow'),
      buttonLabel: t('followUps.button'),
      url,
      settingsUrl,
    }),
  }
}

function dailySummaryEmail({ title, body, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: title,
    html: notificationLayout({ lang, heading: title, paragraphs: [body], eyebrow: t('summary.eyebrow'), buttonLabel: t('summary.button'), url, settingsUrl }),
  }
}

/** Something changed in a team: someone joined, declined or left, or a card was switched off or on. */
function teamUpdateEmail({ title, body, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: title,
    html: notificationLayout({ lang, heading: title, paragraphs: [body], eyebrow: t('team.eyebrow'), buttonLabel: t('team.button'), url, settingsUrl }),
  }
}

/**
 * A security notice: a way of signing in to the account was changed or removed (today, its
 * mobile number). Sent whatever the notification switches say, to the account's own address.
 * `title`, `body` and `warning` are the caller's sentences, in the language it passes as `lang`.
 */
function accountSecurityEmail({ title, body, warning, url, lang }) {
  const t = emailText(lang)
  return {
    subject: t('security.subject', { title }),
    html: notificationLayout({
      lang,
      heading: title,
      paragraphs: [body, warning],
      eyebrow: t('security.eyebrow'),
      buttonLabel: t('security.button'),
      url,
      footerNote: t('security.footer'),
    }),
  }
}

/**
 * The link that completes a change of email address, sent to the NEW address:
 * { url, username, expiresHours, lang }. Nothing changes unless the button on the page it opens
 * is pressed. `lang`: the account's language (the person asking is the person written to).
 */
function emailChangeConfirmEmail({ url, username, expiresHours, lang }) {
  const t = emailText(lang)
  return {
    subject: t('emailChange.subject'),
    html: emailLayout({
      lang,
      eyebrow: t('security.eyebrow'),
      heading: t('emailChange.heading'),
      paragraphs: [t('emailChange.body')],
      rows: username ? [[t('row.username'), String(username)]] : [],
      buttonLabel: t('emailChange.button'),
      url,
      after: [
        t('signupConfirm.expiry', { hours: expiresHours }),
        t('emailChange.signedOut'),
        t('emailChange.ignore'),
      ],
      footerNote: t('emailChange.footer'),
      preheader: t('emailChange.preheader'),
    }),
  }
}

/**
 * An invitation to join a team, sent to the address the team owner typed. It says who is
 * asking and exactly what accepting means; nothing changes for anyone who ignores it.
 * `teamName`, `inviterName` and `inviteeName` are the owner's own text and are escaped.
 * `lang`: the invited person's language when they already have an account, else the inviter's.
 */
function teamInviteEmail({ teamName, inviterName, inviteeName, url, expiresDays, lang }) {
  const t = emailText(lang)
  return {
    subject: t('teamInvite.subject'),
    html: notificationLayout({
      lang,
      heading: t('teamInvite.heading', { team: teamName }),
      paragraphs: [
        `${inviteeName ? t('common.hello', { name: inviteeName }) : ''}${t('teamInvite.intro', { inviter: inviterName, team: teamName })}`,
        t('teamInvite.meaning', { team: teamName }),
        t('teamInvite.expiry', { days: expiresDays }),
      ],
      eyebrow: t('teamInvite.eyebrow'),
      buttonLabel: t('teamInvite.button'),
      url,
      footerNote: t('teamInvite.footer'),
    }),
  }
}

/**
 * The code for the "verified email" badge, sent to the work or college address being checked.
 * `username` is the QRCard account that asked, so someone who gets this by mistake can tell.
 * It promises only what the badge says: that this inbox received a code.
 */
function emailBadgeCodeEmail({ code, domain, username, expiresMinutes, lang }) {
  const t = emailText(lang)
  return {
    subject: t('badge.subject'),
    html: emailLayout({
      lang,
      eyebrow: t('badge.eyebrow'),
      heading: t('badge.heading'),
      paragraphs: [t('badge.body', { username, domain })],
      code,
      codeNote: t('common.validMinutes', { minutes: expiresMinutes }),
      after: [
        t('badge.after', { domain }),
        t('badge.ignore'),
      ],
      footerNote: t('badge.footer'),
      preheader: t('badge.preheader'),
    }),
  }
}

/* ── Appointment requests and private feedback (modules/appointments) ──────── */

/** To the owner: a new appointment request, or the visitor's answer to a suggested time. */
function appointmentUpdateEmail({ title, body, rows, quote, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: t('appointment.subject'),
    html: notificationLayout({ lang, heading: title, paragraphs: [body], rows, quote, eyebrow: t('appointment.eyebrow'), buttonLabel: t('appointment.button'), url, settingsUrl }),
  }
}

/** To the owner: a customer left private feedback. The comment is in the body only, never the subject. */
function feedbackReceivedEmail({ title, rows, quote, url, settingsUrl, lang }) {
  const t = emailText(lang)
  return {
    subject: t('feedback.subject'),
    html: notificationLayout({
      lang,
      heading: title,
      paragraphs: [t('feedback.body')],
      rows,
      quote,
      eyebrow: t('feedback.eyebrow'),
      buttonLabel: t('feedback.button'),
      url,
      settingsUrl,
    }),
  }
}

/**
 * To the owner: a visitor filled in the inquiry form on their card. `kind` is the form's own
 * title; `rows` are the visitor's name and contact and then one row per answer (question,
 * answer). All of it is typed by the owner or a stranger and is escaped by the layout.
 */
function inquiryReceivedEmail({ title, rows, url, settingsUrl, kind, lang }) {
  const t = emailText(lang)
  return {
    subject: t('inquiry.subject'),
    html: notificationLayout({
      lang,
      heading: title,
      paragraphs: [
        kind ? t('inquiry.bodyKind', { kind }) : t('inquiry.body'),
        t('inquiry.reply'),
      ],
      rows,
      eyebrow: t('inquiry.eyebrow'),
      buttonLabel: t('inquiry.button'),
      url,
      settingsUrl,
    }),
  }
}

/**
 * To the visitor, only when they left an email address: what the business decided about
 * their appointment request. `kind` is 'confirmed', 'declined' or 'proposed'. The business
 * name, service and note are the owner's and the visitor's own text and are escaped by the
 * layout. Null for an unknown kind. `lang` is the visitor's language when it is known.
 */
function appointmentVisitorEmail({ kind, businessName, visitorName, service, when, proposedWhen, note, url, lang }) {
  const t = emailText(lang)
  const business = businessName || t('visitor.business')
  const hello = visitorName ? t('common.hello', { name: visitorName }) : ''
  const footerNote = t('visitor.footer', { business })
  const noteRow = note ? [[t('visitor.note'), note]] : []
  const serviceRow = service ? [[t('visitor.service'), service]] : []
  const rowsFor = {
    confirmed: [...serviceRow, [t('visitor.when'), when], ...noteRow],
    proposed: [...serviceRow, [t('visitor.asked'), when], [t('visitor.suggested'), proposedWhen], ...noteRow],
    declined: [...serviceRow, [t('visitor.asked'), when], ...noteRow],
  }
  if (!Object.prototype.hasOwnProperty.call(rowsFor, kind)) return null
  return {
    subject: t(`visitor.${kind}.subject`),
    html: notificationLayout({
      lang,
      heading: t(`visitor.${kind}.heading`, { business }),
      paragraphs: [`${hello}${t(`visitor.${kind}.body`, { business })}`],
      rows: rowsFor[kind],
      eyebrow: t('visitor.eyebrow'),
      buttonLabel: t(`visitor.${kind}.button`),
      url,
      footerNote,
    }),
  }
}

/**
 * To the QRCard team: a visitor sent a message from the site's Contact page. `topic` is our
 * own label for it; the name, the contact and the message are a stranger's text and are
 * escaped by the layout. The subject carries the topic only, never anything the visitor typed.
 * Always English: it is read by the team, not by the visitor.
 */
function siteMessageEmail({ name, contact, topic, message, signedIn = false, canReply = false, url }) {
  const t = emailText('en')
  const topicText = topic || t('siteMessage.topicDefault')
  return {
    subject: t('siteMessage.subject', { topic: topicText }),
    html: emailLayout({
      eyebrow: t('siteMessage.eyebrow'),
      heading: t('siteMessage.heading'),
      paragraphs: [
        t('siteMessage.body'),
        canReply ? t('siteMessage.canReply') : t('siteMessage.cannotReply'),
      ],
      rows: [
        [t('siteMessage.name'), name],
        [t('siteMessage.contact'), contact],
        [t('siteMessage.topic'), topicText],
        [t('siteMessage.account'), signedIn ? t('siteMessage.signedIn') : t('siteMessage.notSignedIn')],
      ],
      quote: message,
      buttonLabel: t('siteMessage.button'),
      url,
      footerNote: t('siteMessage.footer'),
    }),
  }
}

module.exports = {
  emailLayout,
  emailText,
  emailSubject,
  siteMessageEmail,
  safeUrl,
  orderReceiptEmail,
  appointmentUpdateEmail,
  feedbackReceivedEmail,
  inquiryReceivedEmail,
  appointmentVisitorEmail,
  vendorOrderEmail,
  vendorOrderWithdrawnEmail,
  signupOtpEmail,
  signupConfirmEmail,
  emailChangeConfirmEmail,
  passwordResetEmail,
  escapeHtml,
  newContactEmail,
  numberRequestEmail,
  orderUpdateEmail,
  paymentReceivedEmail,
  planUpdateEmail,
  planRenewalEmail,
  followUpDigestEmail,
  dailySummaryEmail,
  emailBadgeCodeEmail,
  teamUpdateEmail,
  teamInviteEmail,
  accountSecurityEmail,
}
