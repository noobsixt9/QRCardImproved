/*
 * What an account is told when something about how it signs in, or who it is, changes:
 * two-step sign-in on / off / reset, recovery codes replaced or used, the email address, the
 * username, a download of its data. Always in the app (the bell) and, when the account has an
 * address, by email; a security notice does not follow the notification switches.
 *
 * notice() builds the payload (pure, tested); tell() sends it, never throws and is not waited for.
 */
const WARNING = 'If this was not you, change your password and sign out of all devices in Settings straight away, then contact QRCard.'

/** j***@example.com: enough for the owner to recognise, not enough to copy. */
function maskEmail(email) {
  const text = String(email || '')
  const at = text.lastIndexOf('@')
  if (at < 1) return ''
  return `${text[0]}***${text.slice(at)}`
}

const EVENTS = {
  two_step_on: () => ['Two-Step Sign-In Turned On', 'Two-step sign-in is now on for your account. Signing in asks for a code from your authenticator app. Your other devices were signed out.'],
  two_step_off: () => ['Two-Step Sign-In Turned Off', 'Two-step sign-in was turned off for your account. Signing in now needs only your password. Your other devices were signed out.'],
  two_step_reset: () => ['Two-Step Sign-In Reset by QRCard', 'QRCard support turned off two-step sign-in for your account and signed out every device. Sign in with your password and turn it on again in Settings.'],
  recovery_regenerated: () => ['New Recovery Codes Made', 'New recovery codes were made for your account. The earlier ones no longer work.'],
  recovery_used: ({ left }) => ['Recovery Code Used', `A recovery code was used on your account. ${left} unused ${left === 1 ? 'code is' : 'codes are'} left.`],
  email_change_requested: ({ to }) => ['Email Change Requested', `A change of your account's email address to ${maskEmail(to)} was asked for. It happens only when the link sent to that address is confirmed.`],
  email_changed: ({ to }) => ['Email Address Changed', `Your account's email address was changed to ${maskEmail(to)}. Every device was signed out. Sign in with the new address.`],
  data_exported: () => ['Your Data Was Downloaded', 'A copy of your account\'s data was downloaded from Settings.'],
}

/** → { title, body, payload } for one event, or null for an unknown one. */
function notice(event, details = {}, at = new Date()) {
  const build = EVENTS[event]
  if (!build) return null
  const [title, body] = build(details)
  return {
    title,
    body,
    payload: {
      type: 'ACCOUNT',
      title,
      body: `${body} ${WARNING}`,
      link: '/settings?section=security',
      data: { change: event },
      dedupeKey: `account:${event}:${new Date(at).toISOString()}`,
      email: false, // emailed below
    },
  }
}

/**
 * Tells the account. `user` is { id, email }.
 *   emailTo   send the email to this address instead of the account's own (the OLD address of
 *             an email change); `inApp: false` skips the bell.
 */
function tell(user, event, details = {}, { emailTo = undefined, inApp = true } = {}) {
  const built = notice(event, details)
  if (!user?.id || !built) return
  setImmediate(async () => {
    try {
      if (inApp) await require('../notifications/notification.service').notify(user.id, built.payload)
      const to = emailTo === undefined ? user.email : emailTo
      if (!to) return
      const { accountSecurityEmail } = require('../../utils/emailTemplates')
      const base = require('../../config/surfaces').surfaceUrl('app')
      const mail = accountSecurityEmail({ title: built.title, body: built.body, warning: WARNING, url: base ? `${base}/settings?section=security` : null })
      await require('../../utils/mailService').sendEmail({ to, subject: mail.subject, html: mail.html })
    } catch (err) {
      console.error('[account] notice failed:', err.message)
    }
  })
}

module.exports = { WARNING, EVENTS, maskEmail, notice, tell }
