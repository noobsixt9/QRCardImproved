/*
 * The email side of a notification. Nothing here throws: a failed or skipped email is
 * logged and the in-app notification stays as it is.
 *
 * An email goes out only when the site can send email (SMTP or RESEND_API_KEY) and the owner has
 * that kind switched on (Profile.notification_prefs). With NOTIFY_EMAIL_DRY_RUN=1 the
 * email is built and logged but not sent, which is how it is checked locally.
 */
const prisma = require('../../config/db')
const mailService = require('../../utils/mailService')
const templates = require('../../utils/emailTemplates')
const { PREF_KEY, readPrefs, clean, textIn } = require('./notification.content')
const { languageOf } = require('../../utils/language')
const { shortDay } = require('./notification.time')

const emailConfigured = () => require('../../config/mailer').isEmailConfigured()
const dryRun = () => process.env.NOTIFY_EMAIL_DRY_RUN === '1'

// Where the buttons in these emails lead: every one opens a page of the signed-in user area
// (orders, contacts, requests, settings), so the APP address. From configuration only
// (config/surfaces.js; on one address it is the site's own). Empty when it is not set.
const siteUrl = () => require('../../config/surfaces').surfaceUrl('app')

function appUrls(link) {
  const base = siteUrl()
  if (!base) return { url: null, settingsUrl: null }
  return { url: `${base}${link || '/dashboard'}`, settingsUrl: `${base}/settings?section=notifications` }
}

const TEMPLATES = {
  CONTACT: templates.newContactEmail,
  NUMBER_REQUEST: templates.numberRequestEmail,
  ORDER: templates.orderUpdateEmail,
  PAYMENT: templates.paymentReceivedEmail,
  SCAN_SUMMARY: templates.dailySummaryEmail,
  TEAM: templates.teamUpdateEmail,
  APPOINTMENT: templates.appointmentUpdateEmail,
  FEEDBACK: templates.feedbackReceivedEmail,
  INQUIRY: templates.inquiryReceivedEmail,
}

/**
 * { subject, html } for one notification, or null when its kind has no single email.
 * `lang` is the recipient's language. A notification that was stored without Nepali wording
 * (an older row, a builder that has not been translated) is sent wholly in English rather
 * than as English sentences inside a Nepali frame. `details.i18n.ne.rows` are the details
 * panel in Nepali, from the same builder.
 */
function buildEmail(notification, details = {}, lang) {
  const template = TEMPLATES[notification.type]
  if (!template) return null
  const text = textIn(notification, lang === 'ne' ? 'ne' : 'en')
  const translatedRows = text.lang === 'ne' ? details.i18n?.ne?.rows : null
  const rows = Array.isArray(translatedRows) ? translatedRows : details.rows
  return template({
    title: text.title,
    body: text.body || '',
    rows: Array.isArray(rows) ? rows : [],
    quote: details.quote || '',
    kind: details.kind || '',
    lang: text.lang,
    ...appUrls(notification.link),
  })
}

/** One email listing every follow-up that has just come due, in the recipient's language. */
function buildFollowUpDigest(entries, lang) {
  const t = templates.emailText(lang)
  const items = entries.map(({ contact, dueDay }) => {
    const place = clean(contact.met_at, 80)
    const vars = { name: clean(contact.name, 100) || t('followUps.aContact'), place, day: shortDay(dueDay, lang === 'ne' ? 'ne' : 'en') }
    return place ? t('followUps.itemPlace', vars) : t('followUps.item', vars)
  })
  return templates.followUpDigestEmail({ items, lang, ...appUrls('/contacts?followUp=due') })
}

/** Who to write to, in which language, and whether they want this kind. Null when they should get nothing. */
async function recipientFor(userId, type) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, is_active: true, language: true, profile: { select: { notification_prefs: true } } },
  })
  if (!user || !user.is_active || !user.email) return null
  if (!readPrefs(user.profile?.notification_prefs)[PREF_KEY[type]]) return null
  return { to: user.email, lang: languageOf(user) }
}

async function send(userId, type, ids, build) {
  try {
    if (!emailConfigured() && !dryRun()) return { sent: false, reason: 'not_configured' }
    const recipient = await recipientFor(userId, type)
    if (!recipient) return { sent: false, reason: 'disabled' }
    const { to, lang } = recipient
    const email = build(lang)
    if (!email) return { sent: false, reason: 'no_template' }

    if (dryRun()) {
      console.log(`[notifications] dry run, not sent: to ${to}, subject "${email.subject}", ${email.html.length} characters`)
      return { sent: false, reason: 'dry_run', to, ...email }
    }

    const result = await mailService.sendEmail({ to, subject: email.subject, html: email.html })
    if (result.sent) {
      await prisma.notification.updateMany({ where: { id: { in: ids } }, data: { emailed_at: new Date() } })
    }
    return result
  } catch (err) {
    console.error(`[notifications] email for ${type} failed:`, err.message)
    return { sent: false, reason: 'error' }
  }
}

/** Emails one notification if its owner wants that kind. `details` are the email-only extras. */
function deliver(notification, details) {
  return send(notification.user_id, notification.type, [notification.id], (lang) => buildEmail(notification, details, lang))
}

/** Emails one digest for follow-ups that were just created: entries are { notification, contact, dueDay }. */
function deliverFollowUpDigest(userId, entries) {
  if (!entries.length) return Promise.resolve({ sent: false, reason: 'empty' })
  return send(userId, 'FOLLOW_UP', entries.map((entry) => entry.notification.id), (lang) => buildFollowUpDigest(entries, lang))
}

module.exports = { emailConfigured, buildEmail, buildFollowUpDigest, deliver, deliverFollowUpDigest }
