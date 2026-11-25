/*
 * What an account is told when its mobile number is added, changed or removed. Changing or
 * removing a way to sign in is a classic step of taking an account over, so the owner hears
 * about it in the app (the bell) and, when the account has an email address, by email too.
 * An account with no address is told in the app only: nothing is ever mailed to nobody.
 *
 * The payloads are pure (tested); tell() never throws and is not waited for.
 */
const { maskPhone } = require('../../utils/phone')

const TITLES = {
  added: 'Mobile Number Added',
  changed: 'Mobile Number Changed',
  removed: 'Mobile Number Removed',
}

/** The sentence for one change. Numbers are shown masked: a notification list is not the place for a full one. */
function sentence(change, { phone, previous }) {
  const now = maskPhone(phone)
  const before = maskPhone(previous)
  if (change === 'added') return `${now} was added to your account. You can now sign in with a code sent to it.`
  if (change === 'changed') return `The mobile number on your account was changed from ${before} to ${now}. Codes for signing in now go to the new number.`
  return `${before} was removed from your account. It can no longer be used to sign in.`
}

const WARNING = 'If this was not you, change your password and sign out of all devices in Settings straight away.'

/** The payload for notify() (notifications/notification.service.js). */
function phoneNotice(change, { phone = null, previous = null, at = new Date() } = {}) {
  if (!TITLES[change]) return null
  return {
    type: 'ACCOUNT',
    title: TITLES[change],
    body: `${sentence(change, { phone, previous })}${change === 'added' ? '' : ` ${WARNING}`}`,
    link: '/settings',
    data: { change: `phone_${change}` },
    dedupeKey: `phone:${change}:${new Date(at).toISOString()}`,
    // Emailed below, by this module: a security notice does not follow the notification switches.
    email: false,
  }
}

/** Tells the account in the app, and by email for a change or a removal when it has an address. */
function tell(user, change, details = {}) {
  const payload = phoneNotice(change, details)
  if (!user?.id || !payload) return
  setImmediate(async () => {
    try {
      await require('../notifications/notification.service').notify(user.id, payload)
      if (change === 'added') return
      if (!user.email) return // no address on this account: the notice in the app is all there is
      const { accountSecurityEmail } = require('../../utils/emailTemplates')
      const base = require('../../config/surfaces').surfaceUrl('app')
      const mail = accountSecurityEmail({ title: payload.title, body: sentence(change, details), warning: WARNING, url: base ? `${base}/settings` : null })
      await require('../../utils/mailService').sendEmail({ to: user.email, subject: mail.subject, html: mail.html })
    } catch (err) {
      console.error('[auth] phone notice failed:', err.message)
    }
  })
}

module.exports = { phoneNotice, tell, TITLES, WARNING }
