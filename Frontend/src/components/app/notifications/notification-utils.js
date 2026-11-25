import { shellEnglish } from "@/i18n/use-shell-text"
import { Banknote, Bell, CalendarCheck, ClipboardList, CalendarClock, ChartNoAxesColumn, Inbox, MessageSquareText, PhoneCall, Printer, ShieldCheck, UserPlus, Users } from "lucide-react"

export { appPath } from "./notification-links.js"

/** The icon for each kind of notification the server sends. Anything else gets `DEFAULT`. */
export const TYPE_ICONS = {
  DEFAULT: Bell,
  CONTACT: UserPlus,
  NUMBER_REQUEST: PhoneCall,
  FOLLOW_UP: CalendarClock,
  ORDER: Printer,
  PAYMENT: Banknote,
  SCAN_SUMMARY: ChartNoAxesColumn,
  TEAM: Users,
  APPOINTMENT: CalendarCheck,
  INQUIRY: ClipboardList,
  FEEDBACK: MessageSquareText,
  ACCOUNT: ShieldCheck,
  // Work waiting for an admin: only the admin panel's bell is ever sent these.
  ADMIN: Inbox,
}

const MINUTE = 60 * 1000
const dayFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" })

/**
 * "Just now", "4 min ago", "3 h ago", "2 d ago", then the date. `now` is passed in so rendering stays pure.
 * Pass the `t` of useShellText() for the chosen language; without it the words are English.
 */
export function relativeTime(iso, now, t = shellEnglish) {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ""
  const minutes = Math.max(0, Math.floor((now - then) / MINUTE))
  if (minutes < 1) return t("time.justNow")
  if (minutes < 60) return t("time.minutes", { count: minutes })
  if (minutes < 1440) return t("time.hours", { count: Math.floor(minutes / 60) })
  if (minutes < 7 * 1440) return t("time.days", { count: Math.floor(minutes / 1440) })
  return dayFormat.format(then)
}

/** The number on the bell: "9+" past nine. */
export const badgeCount = (unread) => (unread > 9 ? "9+" : String(unread))

/**
 * The email switches in Settings, in the order they are shown. `key` is the server's name for it;
 * `titleKey` (and `descriptionKey`, where the title needs a line of explanation) are in the `shell` namespace.
 */
export const EMAIL_KINDS = [
  { key: "contact", titleKey: "email.contact.title", title: "New Contacts", description: "Email me when someone shares their details through my card." },
  { key: "number_request", titleKey: "email.numberRequest.title", descriptionKey: "email.numberRequest.body", title: "Number Requests", description: "Email me when someone asks to see my phone number." },
  { key: "order", titleKey: "email.order.title", title: "Order Updates", description: "Email me when a print order moves to a new stage." },
  { key: "payment", titleKey: "email.payment.title", title: "Payments", description: "Email me when a payment for an order is received." },
  { key: "follow_up", titleKey: "email.followUp.title", title: "Follow-Up Reminders", description: "Email me one list of the follow-ups that have come due." },
  { key: "summary", titleKey: "email.summary.title", title: "Daily Visit Summary", description: "Email me once a day when my card had visits the day before." },
]

/** What the switches show until the saved choices arrive: the server's own defaults. */
export const DEFAULT_EMAIL_PREFERENCES = { contact: true, number_request: true, order: true, payment: true, follow_up: false, summary: false }
