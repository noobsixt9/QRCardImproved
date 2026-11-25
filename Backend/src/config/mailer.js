const { Resend } = require('resend')
const nodemailer = require('nodemailer')

let resend = null
let smtpTransport = null

/** Gmail shows app passwords as "xxxx xxxx xxxx xxxx"; SMTP expects them without spaces. */
function smtpPass(env = process.env) {
  return String(env.SMTP_PASS || '').replace(/\s+/g, '').trim()
}

function smtpConfigured(env = process.env) {
  return Boolean(
    String(env.SMTP_HOST || '').trim()
    && String(env.SMTP_USER || '').trim()
    && smtpPass(env),
  )
}

function resendConfigured(env = process.env) {
  return Boolean(String(env.RESEND_API_KEY || '').trim())
}

/** True when any mail provider is ready to send. */
function isEmailConfigured(env = process.env) {
  return smtpConfigured(env) || resendConfigured(env)
}

function getResend() {
  if (!resendConfigured()) return null
  if (!resend) resend = new Resend(process.env.RESEND_API_KEY)
  return resend
}

function getSmtp() {
  if (!smtpConfigured()) return null
  if (!smtpTransport) {
    const port = Number(process.env.SMTP_PORT || 587)
    smtpTransport = nodemailer.createTransport({
      host: String(process.env.SMTP_HOST).trim(),
      port,
      secure: port === 465,
      auth: {
        user: String(process.env.SMTP_USER).trim(),
        pass: smtpPass(),
      },
    })
  }
  return smtpTransport
}

/**
 * Send one email. Prefers SMTP (Gmail) when configured, otherwise Resend.
 * Resolves { sent, id?, reason? }. Never throws for provider/send failures.
 */
async function sendMail({ from, to, subject, html, attachments, replyTo }) {
  const smtp = getSmtp()
  if (smtp) {
    try {
      const info = await smtp.sendMail({
        from,
        to: Array.isArray(to) ? to.join(', ') : to,
        subject,
        html,
        replyTo,
        attachments: attachments?.map((file) => ({
          filename: file.filename,
          content: file.content,
          contentType: file.contentType,
        })),
      })
      return { sent: true, id: info.messageId }
    } catch (err) {
      console.error('SMTP send failed:', err.message)
      return { sent: false, reason: err.message }
    }
  }

  const client = getResend()
  if (!client) return { sent: false, reason: 'not_configured' }

  const result = await client.emails.send({
    from,
    to,
    subject,
    html,
    attachments,
    ...(replyTo ? { replyTo } : {}),
  })
  if (result.error) {
    console.error('Resend send failed:', result.error.message)
    return { sent: false, reason: result.error.message }
  }
  return { sent: true, id: result.data?.id }
}

module.exports = {
  getResend,
  getSmtp,
  sendMail,
  isEmailConfigured,
  smtpConfigured,
  resendConfigured,
}
