const { getResend } = require('../config/mailer')
const { orderReceiptEmail, vendorOrderEmail, vendorOrderWithdrawnEmail, signupOtpEmail, signupConfirmEmail, passwordResetEmail, emailSubject } = require('./emailTemplates')
const { languageOf, currentRequestLanguage } = require('./language')

const SIGNUP_OTP_EXPIRY_MINUTES = 10

/** One plain address: no display name, no list, no line breaks. */
const ADDRESS = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\]+$/

/**
 * A subject line safe to hand to the mail provider: one line, no control characters
 * (so nothing can be smuggled in as an extra header), and a sensible length.
 */
function cleanSubject(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

/** The recipients as a list of plain addresses, or null when any of them is not one. */
function cleanRecipients(to) {
  const list = [].concat(to).map((value) => String(value ?? '').trim())
  if (list.length === 0 || list.length > 5) return null
  return list.every((value) => value.length <= 254 && ADDRESS.test(value)) ? list : null
}

/**
 * A Reply-To address safe to hand to the mail provider: exactly one plain address by the same
 * rule as a recipient, or null. Anything else (a list, a display name, a value carrying a
 * line break that would start another header) is dropped, and the email goes out without one.
 */
function cleanReplyTo(value) {
  if (typeof value !== 'string') return null
  const list = cleanRecipients(value)
  return list && list.length === 1 ? list[0] : null
}

async function sendEmail({ to, subject, html, attachments, replyTo }) {
  const resend = getResend()
  if (!resend) {
    return { sent: false, reason: 'not_configured' }
  }

  // Recipients often come from a public form (an invited member, a visitor who left an
  // address). Anything that is not exactly one plain address each is refused, so a value
  // such as "a@x.com, b@y.com" or one carrying a line break can never add recipients.
  const recipients = cleanRecipients(to)
  if (!recipients) {
    console.error('Email not sent: the recipient is not a plain email address')
    return { sent: false, reason: 'invalid_recipient' }
  }
  const subjectLine = cleanSubject(subject)
  const replyAddress = cleanReplyTo(replyTo)

  // Local safety net: with EMAIL_REDIRECT_TO set, nothing reaches the real recipient. Every
  // email goes to that one address instead, with the intended recipient named in the subject.
  // Never honoured in production, so a stray value there cannot swallow customers' mail.
  const redirectTo = process.env.NODE_ENV !== 'production' ? (process.env.EMAIL_REDIRECT_TO || '').trim() : ''

  const result = await resend.emails.send({
    from: process.env.EMAIL_FROM || 'noreply@qrcard.com',
    to: redirectTo || recipients,
    subject: redirectTo ? cleanSubject(`[to ${recipients.join(', ')}] ${subjectLine}`) : subjectLine,
    html,
    attachments,
    // Only ever one validated address (cleanReplyTo); left out otherwise.
    ...(replyAddress ? { replyTo: replyAddress } : {}),
  })

  if (result.error) {
    console.error('Resend send failed:', result.error.message)
    return { sent: false, reason: result.error.message }
  }

  return { sent: true, id: result.data?.id }
}

/** To the customer, in the language stored on their account (`lang` overrides it). */
async function sendOrderConfirmationEmail(order, user, pdfBuffer, lang = languageOf(user)) {
  // An account made with a mobile number may have no address: nothing is mailed, and the
  // customer still has the order in the app and its in-app notification.
  if (!user?.email) return { sent: false, reason: 'no_email' }
  const result = await sendEmail({
    to: user.email,
    subject: emailSubject('orderReceipt', lang, { id: order.id }),
    html: orderReceiptEmail(order, user, lang),
    attachments: pdfBuffer
      ? [{ filename: `order-${order.id}.pdf`, content: pdfBuffer }]
      : undefined,
  })

  if (!result.sent && result.reason === 'not_configured') {
    console.warn('Resend not configured — skipping confirmation email')
  }
  return result
}

async function sendVendorOrderEmail(order, user, vendor, pdfBuffer, svgBuffer) {
  const attachments = []

  if (pdfBuffer) {
    attachments.push({ filename: `card-preview-${order.id}.pdf`, content: pdfBuffer })
  }

  if (svgBuffer) {
    // SVG as editable/print-ready vector file
    attachments.push({
      filename: `card-design-${order.id}.svg`,
      content: svgBuffer,
      contentType: 'image/svg+xml',
    })
  }

  const result = await sendEmail({
    to: vendor.email,
    subject: `QRCard Print Order #${order.id.slice(0, 8).toUpperCase()} — ${user.username}`,
    html: vendorOrderEmail(order, user, vendor),
    attachments,
  })

  if (!result.sent && result.reason === 'not_configured') {
    console.warn('Resend not configured — skipping vendor email')
  }
  return result
}

/**
 * Tells the vendor an order was taken from that it is no longer theirs to print.
 * Resolves the send result ({ sent, reason? }) so the caller can say whether it went out.
 */
async function sendVendorWithdrawnEmail(order, vendor) {
  const result = await sendEmail({
    to: vendor.email,
    subject: `QRCard Print Order #${order.id.slice(0, 8).toUpperCase()} Withdrawn: Do Not Print`,
    html: vendorOrderWithdrawnEmail(order, vendor),
  })
  if (!result.sent && result.reason === 'not_configured') {
    console.warn('Resend not configured — skipping vendor withdrawal email')
  }
  return result
}

/**
 * The person asking is the person written to, so the email is in the language of the page
 * they asked from (utils/language.js: the request's Accept-Language); `lang` overrides it.
 */
async function sendSignupOtpEmail(email, otp, purpose, lang = languageOf(null, currentRequestLanguage())) {
  const isReset = purpose === 'PASSWORD_RESET'
  const result = await sendEmail({
    to: email,
    subject: emailSubject(isReset ? 'passwordReset' : 'signupOtp', lang),
    html: isReset
      ? passwordResetEmail(otp, SIGNUP_OTP_EXPIRY_MINUTES, lang)
      : signupOtpEmail(otp, SIGNUP_OTP_EXPIRY_MINUTES, lang),
  })

  if (!result.sent) {
    if (result.reason === 'not_configured') {
      console.warn(`Resend not configured — signup OTP for ${email}: ${otp}`)
    }
    return result
  }

  return result
}

/**
 * The link that completes an email sign-up. The link is never written to the log here: with
 * no mail provider the email is simply not sent (auth.signup.service.js says how a developer
 * reads the link locally).
 */
async function sendSignupConfirmEmail(email, { url, username, expiresHours, lang = languageOf(null, currentRequestLanguage()) }) {
  const result = await sendEmail({
    to: email,
    subject: emailSubject('signupConfirm', lang),
    html: signupConfirmEmail({ url, username, expiresHours, lang }),
  })
  if (!result.sent && result.reason === 'not_configured') {
    console.warn('Resend not configured: the sign-up confirmation email was not sent (local development: LOG_SIGNUP_LINKS=1 writes the link to this log)')
  }
  return result
}

module.exports = {
  sendSignupConfirmEmail,
  cleanSubject,
  cleanRecipients,
  cleanReplyTo,
  sendEmail,
  sendOrderConfirmationEmail,
  sendVendorOrderEmail,
  sendVendorWithdrawnEmail,
  sendSignupOtpEmail,   // handles both SIGNUP and PASSWORD_RESET via purpose param
  SIGNUP_OTP_EXPIRY_MINUTES,
}
