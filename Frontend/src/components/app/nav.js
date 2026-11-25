import { adminPath } from "../../config/surface-routes.js"
import {
  Banknote, Building2, CalendarClock, ChartNoAxesCombined, ContactRound, CreditCard, Inbox, Layers, LayoutDashboard, Link2, Mail, Newspaper, Package, Paintbrush,
  Palette, QrCode, ScrollText, Settings, TicketPercent, Truck, UserRound, Users,
} from "lucide-react"

/*
 * The four tabs of the My Profile workspace. Each tab has its own address, so links and bookmarks
 * to any of them keep working. `command` is the tab's name in the command palette.
 * `key` and `commandKey` are the same two names in the `shell` text namespace (see use-shell-text.js).
 */
export const PROFILE_TABS = [
  { to: "/digital-profile", key: "nav.tab.details", commandKey: "nav.command.details", label: "Details", command: "Profile Details", icon: UserRound },
  { to: "/links", key: "nav.tab.links", commandKey: "nav.command.links", label: "Links", command: "Links", icon: Link2 },
  { to: "/appearance", key: "nav.tab.appearance", commandKey: "nav.command.appearance", label: "Appearance", command: "Appearance", icon: Paintbrush },
  { to: "/event-mode", key: "nav.tab.eventMode", commandKey: "nav.command.eventMode", label: "Event Mode", command: "Event Mode", icon: CalendarClock },
]

/** Whether a navigation item is the current page. An item with a `match` list covers several addresses. */
export const isNavItemActive = (item, pathname) => item.to === pathname || Boolean(item.match?.includes(pathname))

/*
 * The signed-in navigation, shared by the app shell, the command palette and the landing-page preview.
 * `key` is the label's name in the `shell` text namespace; `label` is its English text.
 */
export const NAV_GROUPS = [
  {
    key: "nav.group.overview",
    label: "Overview",
    items: [
      { to: "/dashboard", key: "nav.dashboard", label: "Dashboard", icon: LayoutDashboard },
      { to: "/analytics", key: "nav.analytics", label: "Analytics", icon: ChartNoAxesCombined },
      { to: "/contacts", key: "nav.contacts", label: "Contacts", icon: ContactRound, badge: "contacts" },
      { to: "/requests", key: "nav.requests", label: "Requests", icon: Inbox, badge: "requests" },
    ],
  },
  {
    key: "nav.group.card",
    label: "Your Card",
    items: [
      { to: "/digital-profile", key: "nav.profile", label: "My Profile", icon: UserRound, match: PROFILE_TABS.map((tab) => tab.to) },
      { to: "/cards", key: "nav.cards", label: "My Cards", icon: Layers },
      { to: "/qr-codes", key: "nav.qr", label: "QR & Share", icon: QrCode },
    ],
  },
  {
    key: "nav.group.print",
    label: "Print",
    items: [
      { to: "/card-design", key: "nav.cardDesign", label: "Card Design", icon: Palette },
      { to: "/orders", key: "nav.orders", label: "Orders", icon: Package },
    ],
  },
  {
    key: "nav.group.account",
    label: "Account",
    items: [
      { to: "/team", key: "nav.teams", label: "Teams", icon: Building2 },
      { to: "/plans", key: "nav.plans", label: "Plans & Billing", icon: CreditCard },
      { to: "/settings", key: "nav.settings", label: "Settings", icon: Settings },
    ],
  },
]

/* The admin panel's navigation. It stays English, so it has no text keys. */
export const ADMIN_NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { to: adminPath("dashboard"), label: "Dashboard", icon: LayoutDashboard },
      { to: adminPath("analytics"), label: "Analytics", icon: ChartNoAxesCombined },
    ],
  },
  {
    label: "People",
    items: [
      { to: adminPath("users"), label: "Users & Profiles", icon: Users },
      { to: adminPath("teams"), label: "Teams", icon: Building2 },
      { to: adminPath("plans"), label: "Plans", icon: Layers },
    ],
  },
  {
    label: "Print & Billing",
    items: [
      { to: adminPath("orders"), label: "Orders", icon: Package },
      { to: adminPath("payments"), label: "Payments", icon: Banknote },
      { to: adminPath("vendors"), label: "Vendors", icon: Truck },
      { to: adminPath("coupons"), label: "Coupons", icon: TicketPercent },
    ],
  },
  {
    label: "Content",
    items: [
      { to: adminPath("blog"), label: "Blog", icon: Newspaper },
      // Messages from the site's Contact page; the number is how many are still New.
      { to: adminPath("messages"), label: "Messages", icon: Mail, badge: "messages" },
    ],
  },
  {
    label: "Account",
    items: [
      { to: adminPath("settings"), label: "Settings", icon: Settings },
      // Every change an admin made, every export and every admin sign-in (read-only).
      { to: adminPath("audit-log"), label: "Audit Log", icon: ScrollText },
    ],
  },
]

export const initialsOf = (text) =>
  (text || "").trim().split(/[\s_]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "QR"
