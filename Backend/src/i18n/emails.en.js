/*
 * English text of every email (utils/emailTemplates.js). emails.ne.js carries the same keys
 * with the same {placeholders}; emails.i18n.test.js fails when the two drift apart.
 *
 * Plain text only: the layout escapes every value, so nothing here is ever HTML. A
 * {placeholder} is filled with the caller's value as it is; never put markup in one.
 */
module.exports = {
  /* the shared layout */
  'layout.button': 'Open QRCard',
  'layout.buttonFallback': 'If the button does not work, open this link:',
  'layout.why': 'You get this email because it is switched on for your account.',
  'layout.settingsBefore': 'You can choose which emails you get in ',
  'layout.settingsLink': 'Settings',
  'layout.settingsAfter': '.',
  'layout.tagline': 'Digital visiting cards for Nepal',

  /* words several emails share */
  'common.hello': 'Hello {name}. ',
  'common.validMinutes': 'Valid for {minutes} minutes',
  'common.cards': '{count} cards',
  'common.qrOnline': 'Online',
  'common.qrOffline': 'Offline',
  'common.none': 'None',
  'common.notGiven': 'Not given',
  'common.default': 'Default',
  'row.order': 'Order',
  'row.quantity': 'Quantity',
  'row.qrType': 'QR Type',
  'row.status': 'Status',
  'row.amount': 'Amount to Pay',
  'row.username': 'Username',
  'status.PENDING': 'Pending',
  'status.CONFIRMED': 'Confirmed',
  'status.PROCESSING': 'Processing',
  'status.DELIVERED': 'Delivered',
  'status.COMPLETED': 'Completed',
  'status.CANCELLED': 'Cancelled',

  /* print order: to the customer */
  'orderReceipt.subject': 'QRCard Order Confirmed #{id}',
  'orderReceipt.eyebrow': 'Print Order',
  'orderReceipt.heading': 'Order {ref} Is Confirmed',
  'orderReceipt.body': 'Hello {name}. We have your printing order and will let you know as it moves along.',
  'orderReceipt.after': 'Your payment receipt is attached when one is available.',
  'orderReceipt.footer': 'You got this email because you placed a print order on QRCard.',

  /* print order: to the vendor (always English, see utils/language.js) */
  'vendorOrder.eyebrow': 'New Print Job',
  'vendorOrder.heading': 'Print Order {ref}',
  'vendorOrder.body': 'Hello {name}. A new print order has been assigned to you. The print-ready file is attached when there is one.',
  'vendorOrder.template': 'Template',
  'vendorOrder.notes': 'Notes',
  'vendorOrder.customer': 'Customer',
  'vendorOrder.customerEmail': 'Customer Email',
  'vendorOrder.customerPhone': 'Customer Phone',
  'vendorOrder.footer': 'You got this email because you are registered as a print vendor for QRCard.',
  'vendorWithdrawn.eyebrow': 'Print Job Withdrawn',
  'vendorWithdrawn.heading': 'Do Not Print Order {ref}',
  'vendorWithdrawn.body': 'Hello {name}. Print order {ref}, which was sent to you earlier, is no longer assigned to you. Please do not print it and discard the file you were sent.',
  'vendorWithdrawn.body2': 'If printing has already started, reply to this email or contact QRCard before going any further.',
  'vendorWithdrawn.preheader': 'Print order {ref} is no longer assigned to you',

  /* sign-up and password */
  'signupOtp.subject': 'Your QRCard signup verification code',
  'signupOtp.eyebrow': 'Welcome',
  'signupOtp.heading': 'Verify Your Email',
  'signupOtp.body': 'Enter this code in QRCard to finish creating your account.',
  'signupOtp.after': 'If you did not create a QRCard account, ignore this email: no account is made without the code.',
  'signupOtp.footer': 'You got this email because this address was used to sign up for QRCard.',
  'signupOtp.preheader': 'Your QRCard verification code',

  'signupConfirm.subject': 'Confirm your QRCard account',
  'signupConfirm.eyebrow': 'Welcome',
  'signupConfirm.heading': 'Confirm Your Account',
  'signupConfirm.body': 'Thanks for signing up for QRCard. Confirm that this email address is yours to finish creating your account.',
  'signupConfirm.button': 'Confirm Account',
  'signupConfirm.expiry': 'This link works once and expires in {hours} hours.',
  'signupConfirm.ignore': 'If you did not sign up for QRCard, ignore this email: no account is made unless the link is opened and confirmed.',
  'signupConfirm.footer': 'You got this email because this address was used to sign up for QRCard.',
  'signupConfirm.preheader': 'Confirm your email address to finish creating your QRCard account',

  'passwordReset.subject': 'QRCard - Password Reset OTP',
  'passwordReset.eyebrow': 'Security',
  'passwordReset.heading': 'Reset Your Password',
  'passwordReset.body': 'We received a request to reset the password for your QRCard account. Enter this code to choose a new one.',
  'passwordReset.after': 'If you did not ask for this, ignore this email and do not share the code. Your password stays as it is.',
  'passwordReset.footer': 'You got this email because a password reset was requested for this address.',
  'passwordReset.preheader': 'Your QRCard password reset code',

  /* notifications (the heading and first paragraph come from the notification itself) */
  'newContact.subject': 'Someone Shared Their Details With You',
  'newContact.eyebrow': 'New Contact',
  'newContact.button': 'View Contact',

  'numberRequest.subject': 'New Phone Number Request',
  'numberRequest.subjectCv': 'New CV Request',
  'numberRequest.body': 'Someone asked to see the phone number on your card. They only get it if you approve.',
  'numberRequest.bodyCv': 'Someone asked for the CV on your card. They only get it if you approve.',
  'numberRequest.eyebrow': 'Detail Request',
  'numberRequest.button': 'Review Request',

  'orderUpdate.eyebrow': 'Print Order',
  'orderUpdate.button': 'View Order',

  'plan.eyebrow': 'Plans & Billing',
  'plan.button': 'Open Plans & Billing',
  'plan.renewButton': 'Renew Plan',

  'payment.subject': 'Payment Received',
  'payment.eyebrow': 'Payment',
  'payment.button': 'View Order',

  'followUps.headingOne': '1 Follow-Up Is Due',
  'followUps.headingMany': '{count} Follow-Ups Are Due',
  'followUps.bodyOne': 'It is time to get back to this contact:',
  'followUps.bodyMany': 'It is time to get back to these contacts:',
  'followUps.eyebrow': 'Follow-Ups',
  'followUps.button': 'Open Follow-Ups',
  'followUps.item': '{name} (due {day})',
  'followUps.itemPlace': '{name}, met at {place} (due {day})',
  'followUps.aContact': 'A contact',

  'summary.eyebrow': 'Daily Summary',
  'summary.button': 'Open Analytics',

  'team.eyebrow': 'Team',
  'team.button': 'Open Team',

  'security.subject': 'QRCard: {title}',
  'security.eyebrow': 'Account Security',
  'security.button': 'Open Settings',
  'security.footer': 'You got this email because a sign-in detail of your QRCard account changed. Security notices are always sent.',

  /* changing the account's email address: to the NEW address */
  'emailChange.subject': 'Confirm your new QRCard email address',
  'emailChange.heading': 'Confirm Your New Email Address',
  'emailChange.body': 'A QRCard account asked to use this email address from now on. Confirm that the address is yours to make the change.',
  'emailChange.button': 'Confirm Email Address',
  'emailChange.signedOut': 'When you confirm, the account is signed out on every device and signs in with this address from then on.',
  'emailChange.ignore': 'If you did not ask for this, ignore this email: nothing changes unless the link is opened and confirmed.',
  'emailChange.footer': 'You got this email because this address was entered as the new email address of a QRCard account.',
  'emailChange.preheader': 'Confirm this address to finish changing your QRCard email',

  /* team invitation */
  'teamInvite.subject': 'You Are Invited to Join a Team on QRCard',
  'teamInvite.heading': 'Join {team} on QRCard',
  'teamInvite.intro': '{inviter} invited you to join the team {team} on QRCard, a digital visiting card service.',
  'teamInvite.meaning': "If you accept, {team}'s name and branding appear on your QRCard card, and {team} can switch that card off, for example if you leave the company. You can leave the team yourself at any time, which gives you a personal card again.",
  'teamInvite.expiry': 'The invitation is valid for {days} days. Open it to read the details and accept or decline. You can use an existing QRCard account or create one.',
  'teamInvite.eyebrow': 'Team Invitation',
  'teamInvite.button': 'View Invitation',
  'teamInvite.footer': 'You got this email because someone entered your address as a team member. If you do not know them, ignore it: nothing changes unless you accept.',

  /* verified email badge */
  'badge.subject': 'Your QRCard email verification code',
  'badge.eyebrow': 'Verification',
  'badge.heading': 'Confirm This Email Address',
  'badge.body': 'The QRCard account {username} asked to show that it can receive email at {domain}. Enter this code in QRCard to confirm.',
  'badge.after': 'Once confirmed, the public card shows a verified icon beside the name, with a note that the owner can receive email at {domain}. Your full address is never shown.',
  'badge.ignore': 'If you did not ask for this, ignore this email and do not share the code: without it nothing changes.',
  'badge.footer': 'You got this email because this address was entered for verification on QRCard.',
  'badge.preheader': 'Your QRCard email verification code',

  /* appointments, feedback, inquiries: to the owner */
  'appointment.subject': 'Appointment Request Update',
  'appointment.eyebrow': 'Appointment',
  'appointment.button': 'Open Requests',

  'feedback.subject': 'New Private Feedback',
  'feedback.body': 'A customer sent you private feedback from your QRCard page. Only you can see it; it is not a public review.',
  'feedback.eyebrow': 'Private Feedback',
  'feedback.button': 'Read Feedback',

  'inquiry.subject': 'New Inquiry From Your QRCard Page',
  'inquiry.body': 'Someone filled in the inquiry form on your QRCard page. Their answers are below.',
  'inquiry.bodyKind': 'Someone filled in "{kind}" on your QRCard page. Their answers are below.',
  'inquiry.reply': 'Reply to them using the contact they gave.',
  'inquiry.eyebrow': 'Inquiry',
  'inquiry.button': 'Open Inquiries',

  /* appointments: to the visitor */
  'visitor.business': 'The business',
  'visitor.footer': 'You got this email because this address was entered with an appointment request to {business} on QRCard. If that was not you, ignore it.',
  'visitor.note': 'Note from the business',
  'visitor.service': 'Service',
  'visitor.when': 'When',
  'visitor.asked': 'You asked for',
  'visitor.suggested': 'Suggested time',
  'visitor.eyebrow': 'Appointment',
  'visitor.confirmed.subject': 'Your Appointment Is Confirmed',
  'visitor.confirmed.heading': '{business} Confirmed Your Appointment',
  'visitor.confirmed.body': '{business} confirmed your appointment. Please contact them directly if you can no longer make it.',
  'visitor.confirmed.button': 'View Appointment',
  'visitor.proposed.subject': 'Another Time Was Suggested for Your Appointment',
  'visitor.proposed.heading': '{business} Suggested Another Time',
  'visitor.proposed.body': '{business} cannot take the time you asked for and suggested another one. The appointment is not confirmed until you accept it.',
  'visitor.proposed.button': 'Accept or Decline',
  'visitor.declined.subject': 'Your Appointment Request Was Declined',
  'visitor.declined.heading': '{business} Could Not Take Your Appointment',
  'visitor.declined.body': '{business} declined your appointment request. You can send a new request for another time from their page.',
  'visitor.declined.button': 'Open Their Page',

  /* the Contact page: to the QRCard team (always English) */
  'siteMessage.subject': 'New Message From the Contact Page: {topic}',
  'siteMessage.topicDefault': 'General Question',
  'siteMessage.eyebrow': 'Contact Page',
  'siteMessage.heading': 'New Message From the Contact Page',
  'siteMessage.body': 'Someone sent QRCard a message from the Contact page of the site.',
  'siteMessage.canReply': 'Replying to this email writes to the address they gave.',
  'siteMessage.cannotReply': 'They left a phone number, so replying to this email does not reach them: call or message that number instead.',
  'siteMessage.name': 'Name',
  'siteMessage.contact': 'Contact',
  'siteMessage.topic': 'Topic',
  'siteMessage.account': 'Account',
  'siteMessage.signedIn': 'Signed in to QRCard when sending',
  'siteMessage.notSignedIn': 'Not signed in',
  'siteMessage.button': 'Open Messages',
  'siteMessage.footer': 'You get this email because this address is set as CONTACT_INBOX_EMAIL on the QRCard server.',
}
