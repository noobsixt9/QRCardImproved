/*
 * English text of the in-app notifications (modules/notifications/notification.content.js).
 * notifications.ne.js carries the same keys with the same {placeholders};
 * notifications.i18n.test.js fails when the two drift apart.
 *
 * Titles are Title Case, bodies are sentences. Plain text only: the app shows it as text and
 * the email layout escapes it.
 */
module.exports = {
  /* labels of the details panel in the email */
  'row.name': 'Name',
  'row.role': 'Role',
  'row.company': 'Company',
  'row.email': 'Email',
  'row.phone': 'Phone',
  'row.theirContact': 'Their contact',
  'row.service': 'Service',
  'row.preferredTime': 'Preferred time',
  'row.time': 'Time',
  'row.rating': 'Rating',
  'row.courier': 'Courier',
  'row.tracking': 'Tracking Number',

  /* someone shared their details */
  'contact.title': '{name} Shared Their Details',
  'contact.titleAnon': 'Someone Shared Their Details',
  'contact.body': '{from}.',
  'contact.bodyAt': '{from} at {event}.',
  'source.card': 'From your printed card',
  'source.nfc': 'From an NFC tap',
  'source.signature': 'From your email signature',
  'source.link': 'From your shared link',
  'source.other': 'Source: {source}',
  'source.unknown': 'unknown',

  /* requests for a hidden phone number or CV */
  'number.title': '{name} Asked For Your Number',
  'number.titleAnon': 'Someone Asked For Your Number',
  'cv.title': '{name} Asked For Your CV',
  'cv.titleAnon': 'Someone Asked For Your CV',
  'request.wrote': 'They wrote: {message}',
  'request.decide': 'Approve or decline the request in Contacts.',

  /* print orders */
  'cards.one': '{count} card',
  'cards.many': '{count} cards',
  'order.CONFIRMED.title': 'Order #{ref} Is Confirmed',
  'order.CONFIRMED.body': 'We have confirmed your order of {cards}. Printing starts soon.',
  'order.PROCESSING.title': 'Order #{ref} Is Being Printed',
  'order.PROCESSING.body': 'Your {cards} are now with the printer.',
  'order.DELIVERED.title': 'Order #{ref} Has Been Delivered',
  'order.DELIVERED.body': 'Your {cards} were marked as delivered.',
  'order.COMPLETED.title': 'Order #{ref} Is Complete',
  'order.COMPLETED.body': 'This order is finished. Thank you for printing with QRCard.',
  'order.CANCELLED.title': 'Order #{ref} Was Cancelled',
  'order.CANCELLED.body': 'This order was cancelled. Contact support if you did not expect this.',
  'shipped.title': 'Order #{ref} Is on Its Way',
  'shipped.body': 'Tracking number: {tracking}.',
  'shipped.bodyCourier': 'Sent with {courier}. Tracking number: {tracking}.',

  /* payments */
  'provider.ESEWA': 'eSewa',
  'provider.KHALTI': 'Khalti',
  'provider.BANK_TRANSFER': 'bank transfer',
  'provider.COD': 'cash on delivery',
  'provider.other': 'online payment',
  'payment.title': 'Payment Received',
  'payment.body': '{amount} received through {provider} for order #{ref}.',
  'refund.title': 'Refund Sent',
  'refund.body': '{amount} was refunded for cancelled order #{ref}. It can take a few days to reach your account.',
  'referral.title': 'Referral Credit Earned',
  'referral.body': 'Someone you invited paid for their first print order, so {amount} of credit was added to your account. Use it at checkout on your next order.',

  /* follow-ups and the daily summary */
  'followUp.title': 'Follow Up With {name}',
  'followUp.titleAnon': 'Follow Up With A Contact',
  'followUp.body': 'The follow-up was set for {day}.',
  'followUp.bodyPlace': 'You met at {place}. The follow-up was set for {day}.',
  'summary.titleOne': 'Your Card Had {count} Visit Yesterday',
  'summary.titleMany': 'Your Card Had {count} Visits Yesterday',
  'summary.body': 'That was {day}. Open Analytics to see where they came from.',

  /* teams */
  'team.fallbackTeam': 'Your Team',
  'team.fallbackMember': 'A Member',
  'team.accepted.title': '{member} Joined {team}',
  'team.accepted.body': "They accepted the invitation. The team's locked branding now shows on their card.",
  'team.declined.title': '{member} Declined the Invitation',
  'team.declined.body': 'They chose not to join {team}. Their company card is no longer shown.',
  'team.left.title': '{member} Left {team}',
  'team.left.body': "Their card is a personal card again, without the team's branding.",
  'team.deactivated.title': '{team} Switched Your Card Off',
  'team.deactivated.body': 'Visitors now see that your card is no longer active. You can leave the team to get a personal card back.',
  'team.reactivated.title': '{team} Switched Your Card Back On',
  'team.reactivated.body': "Your card is live again with the team's branding.",
  'team.removed.title': 'You Were Removed From {team}',
  'team.removed.body': "Your card is a personal card again, without the team's branding.",

  /* appointments */
  'appointment.requested.title': '{name} Requested an Appointment',
  'appointment.requested.titleAnon': 'Someone Requested an Appointment',
  'appointment.requested.body': '{when}. Confirm it, decline it or suggest another time in Requests.',
  'appointment.requested.bodyService': '{service}, {when}. Confirm it, decline it or suggest another time in Requests.',
  'appointment.customer': 'A Customer',
  'appointment.accepted.title': '{name} Accepted the Time You Suggested',
  'appointment.accepted.body': 'The appointment is confirmed for {when}.',
  'appointment.declined.title': '{name} Declined the Time You Suggested',
  'appointment.declined.body': 'The request is closed. Contact them if you would like to offer another time.',
  'appointment.cancelled.title': '{name} Cancelled Their Appointment Request',
  'appointment.cancelled.body': 'It was for {when}. Nothing more is needed from you.',

  /* private feedback */
  'feedback.title': 'New Private Feedback: {rating} out of 5',
  'feedback.rating': '{rating} out of 5',
  'feedback.wrote': 'They wrote: {comment}',
  'feedback.noComment': 'No comment was added. Open Requests to see it.',

  /* inquiry forms */
  'inquiry.title': '{name} Sent an Inquiry',
  'inquiry.titleAnon': 'Someone Sent an Inquiry',
  'inquiry.body': '{label}: {answer}. Open Requests to reply.',
  'inquiry.bodyMore': '{label}: {answer} (and {more} more). Open Requests to reply.',
  'inquiry.bodyEmpty': 'Open Requests to see it and reply.',
}
