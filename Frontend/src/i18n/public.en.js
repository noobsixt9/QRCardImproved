/*
 * English text for the public profile page. public.ne.js carries the same keys.
 * Titles, labels and buttons are in Title Case; descriptions are in sentence case.
 */
export default {
  /* language switch */
  "language.label": "Language / भाषा",
  "language.english": "English",
  "language.nepali": "नेपाली",

  /* page states */
  "state.loading": "Loading profile",
  "state.notFoundTitle": "Profile Not Found",
  "state.notFoundBody": "This profile does not exist or has been removed.",
  "state.notFoundShort": "Profile not found",
  // The next two are only shown in Nepali; in English the server's own message is shown.
  "state.tooManyRequests": "Too many requests, please try again later",
  "state.loadFailed": "This profile could not be loaded. Please try again.",
  "state.backHome": "Back to QRCard",
  "state.ownView": "You are viewing your own profile — this visit is not counted",

  /* owner preview */
  "notice.previewSignIn": "Sign in as the owner to preview unpublished changes. This is the live profile.",
  "notice.previewNotOwner": "You can only preview your own profile. This is the live profile.",
  "notice.previewFailed": "The preview could not be loaded. This is the live profile.",
  "preview.title": "Preview — Only You Can See This",
  "preview.back": "Back to Editing",
  "preview.withDraft": "Your profile with your unpublished changes applied. Visitors still see the live one.",
  "preview.noDraft": "You have no unpublished changes, so this matches your live profile.",
  "preview.off": "Exchange Contact, number requests and tracking are off here.",
  "preview.switchedOff": "Switched off in preview",

  /* top bar and main actions */
  "action.showQr": "Show QR code",
  "action.share": "Share profile",
  "action.saveContact": "Save Contact",
  "action.exchangeContact": "Exchange Contact",
  "action.messageOnWhatsApp": "Message {name} on WhatsApp",
  "action.messageOnViber": "Message {name} on Viber",
  "action.viberTitle": "Opens only if Viber is installed on this device",
  "action.viberNote": "Viber opens only if the app is installed on this device.",
  "whatsapp.greeting": "Hi {name}, I found you through your QRCard.",

  /* contact rows */
  "contact.phone": "Phone",
  "contact.email": "Email",
  "contact.website": "Website",
  "contact.address": "Address",
  "contact.profileLink": "Profile link",
  "contact.copy": "Copy {label}",
  "contact.opensInMaps": "Opens in Maps",
  "contact.viewOnMap": "View on Map",
  "toast.copied": "{label} copied",
  "toast.copyFailed": "Could not copy to clipboard",
  "toast.contactDownloaded": "Contact card downloaded",

  /* phone number on request */
  "phone.onRequest": "Phone Number on Request",
  "phone.pending": "Request Sent — waiting for approval",
  "phone.denied": "Request Declined — the owner chose not to share this number.",
  "phone.approved": "Request Approved — reload this page to see the number.",
  "phone.request": "Request Number",
  "request.title": "Request Phone Number",
  "request.description": "{name} shares this number on request. Send your details and they can approve it.",
  "request.contact": "Your Phone or Email *",
  "request.contactHelp": "So {name} knows who is asking.",
  "request.message": "Message",
  "request.messageHelp": "Optional. Say why you would like the number.",
  "request.send": "Send Request",
  "request.sentTitle": "Request Sent",
  "request.sentBody": "{name} will see your request. Open this page again on this device to check whether it was approved.",
  "request.sentToast": "Request sent",
  "request.failed": "Could not send your request right now.",
  "request.errorNameLong": "Keep your name under 80 characters.",
  "request.errorContact": "Add your phone number or email.",
  "request.errorContactInvalid": "Enter a valid phone number or email address.",
  "request.errorMessageLong": "Keep the message under {max} characters.",

  /* shared form text */
  "form.name": "Your Name *",
  "form.errorName": "Please enter your name.",
  "form.cancel": "Cancel",
  "form.sending": "Sending…",
  "form.done": "Done",
  "form.tooManyRequests": "Too many requests, please try again later",

  /* exchange contact */
  "exchange.title": "Share Your Details with {name}",
  "exchange.description": "Leave your contact information so they can follow up with you right away.",
  "exchange.email": "Email",
  "exchange.phone": "Phone",
  "exchange.role": "Role",
  "exchange.company": "Company",
  "exchange.note": "Note",
  "exchange.namePlaceholder": "Sita Gurung",
  "exchange.emailPlaceholder": "you@company.com",
  "exchange.phonePlaceholder": "+977 980 000 0000",
  "exchange.rolePlaceholder": "Product Manager",
  "exchange.companyPlaceholder": "Himal Creative",
  "exchange.notePlaceholder": "Great meeting you at the event!",
  "exchange.send": "Send Details",
  "exchange.errorContact": "Add an email or phone number so they can reach you.",
  "exchange.failed": "Could not send your details right now.",
  "exchange.sentToast": "Details shared with {name}",
  "exchange.sentTitle": "Details Shared",
  "exchange.sentBody": "Your contact information has been sent directly to {name}.",
  "exchange.sayHi": "Say Hi on WhatsApp",
  "exchange.sayHiMessage": "Hi {name}, I just shared my details with you on QRCard.",
  "exchange.getCard": "Get Your Own Card",

  /* profile QR dialog */
  "qr.description": "Scan with any phone camera to open this card.",
  "qr.alt": "QR code for {name}",
  "qr.copyLink": "Copy Profile Link",

  /* event banner */
  "event.aria": "Featured event",
  "event.label": "Featured Event",
  "event.until": "Until {when}",
  "event.openLink": "Open Link",

  /* business */
  "business.directions": "Get Directions",
  "business.payByQr": "Pay by QR",
  "business.payDescription": "Scan this code with your own payment app to pay {name}.",
  "business.payFailed": "The payment QR could not be loaded.",
  "business.payAlt": "Payment QR code",
  "business.payAltLabelled": "Payment QR code: {label}",
  "business.payScreenshot": "Viewing this on the phone you pay with? Take a screenshot, then load it from the gallery in your payment app's scanner.",
  "business.items": "Items",
  "business.showLess": "Show Less",
  "business.showAll": "Show All {count}",
  "business.review": "Leave a Review",
  "business.reviewHint": "Opens Google in a new tab",
  "wifi.title": "Guest Wi-Fi",
  "wifi.network": "Network",
  "wifi.password": "Password",
  "wifi.copyPassword": "Copy Password",
  "wifi.copied": "Copied",
  "wifi.passwordCopied": "Wi-Fi password copied",
  "wifi.open": "Open network — no password",
  "price.rupees": "Rs. {amount}",

  /* opening hours */
  "hours.aria": "Opening hours",
  "hours.title": "Opening Hours",
  "hours.openNow": "Open Now",
  "hours.closedNow": "Closed Now",
  "hours.today": "Today",
  "hours.closed": "Closed",
  "hours.allDay": "Open 24 Hours",
  "hours.nepalTime": "Hours are shown in Nepal time.",
  "hours.range": "{from} – {to}",

  /* days */
  "day.sunday": "Sunday",
  "day.monday": "Monday",
  "day.tuesday": "Tuesday",
  "day.wednesday": "Wednesday",
  "day.thursday": "Thursday",
  "day.friday": "Friday",
  "day.saturday": "Saturday",

  /* clock: the five parts of the day are AM/PM in English and words in Nepali */
  "time.clock": "{time} {period}",
  "time.lateNight": "AM",
  "time.morning": "AM",
  "time.afternoon": "PM",
  "time.evening": "PM",
  "time.night": "PM",

  /* dates: English event dates are formatted by the browser, so these are only read in Nepali */
  "date.monthDay": "{month} {day}",
  "date.dateTime": "{date}, {time}",
  "month.1": "Jan",
  "month.2": "Feb",
  "month.3": "Mar",
  "month.4": "Apr",
  "month.5": "May",
  "month.6": "Jun",
  "month.7": "Jul",
  "month.8": "Aug",
  "month.9": "Sep",
  "month.10": "Oct",
  "month.11": "Nov",
  "month.12": "Dec",

  /* student */
  "student.education": "Education",
  "student.institution": "Institution",
  "student.program": "Program",
  "student.graduationYear": "Graduation Year",
  "student.skills": "Skills",
  "student.projects": "Projects",
  "student.downloadCv": "Download CV",

  /* footer */
  "footer.create": "Create your own free QRCard in 30s",
  "footer.poweredBy": "Powered by {brand}",
}
