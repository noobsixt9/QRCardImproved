/*
 * Sample data for the features that do not have a backend yet: scan
 * analytics, contacts, links, profile themes and multiple cards.
 *
 * Everything here is invented and deterministic (the same numbers on every
 * load), and dated relative to today so charts always look current. When the
 * backend exists, each export maps to one endpoint; see the note on each.
 */

/* A small seeded generator, so the "random" data never changes between loads. */
function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const DAY = 864e5
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d }
// Local date parts: toISOString() would shift the day in timezones ahead of UTC, such as Nepal.
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** GET /analytics/scans?days=N → one row per day: scans, estimated unique visitors, link clicks, contacts saved. */
export function scanSeries(days = 90) {
  const r = seeded(7)
  const today = startOfToday().getTime()
  // Always generate 90 days so shorter ranges are slices of the same history.
  const all = Array.from({ length: 90 }, (_, i) => {
    const date = new Date(today - (89 - i) * DAY)
    const weekend = date.getDay() === 6 // Saturday is the day off in Nepal
    const trend = 5 + i * 0.14
    const scans = Math.max(0, Math.round(trend * (0.55 + r() * 0.95) * (weekend ? 0.45 : 1)))
    return {
      date: iso(date),
      scans,
      unique: Math.round(scans * (0.6 + r() * 0.22)),
      clicks: Math.round(scans * (0.25 + r() * 0.3)),
      saves: Math.round(scans * (0.12 + r() * 0.16)),
    }
  })
  return all.slice(-days)
}

/** Totals for a range, with the change against the range before it. */
export function scanTotals(days = 30) {
  const all = scanSeries(90)
  const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0)
  const current = all.slice(-days)
  const previous = all.slice(-days * 2, -days)
  const change = (key) => {
    const before = sum(previous, key)
    return before ? Math.round(((sum(current, key) - before) / before) * 100) : null
  }
  return {
    scans: sum(current, "scans"), scansChange: change("scans"),
    unique: sum(current, "unique"), uniqueChange: change("unique"),
    clicks: sum(current, "clicks"), clicksChange: change("clicks"),
    saves: sum(current, "saves"), savesChange: change("saves"),
  }
}

/** GET /analytics/devices → share of scans by device. */
export const DEVICES = [
  { name: "iPhone", value: 46 },
  { name: "Android", value: 41 },
  { name: "Desktop", value: 9 },
  { name: "Other", value: 4 },
]

/** GET /analytics/locations → scans by city (from the scanner's IP, city level only). */
export const LOCATIONS = [
  { city: "Kathmandu", scans: 412 },
  { city: "Lalitpur", scans: 188 },
  { city: "Pokhara", scans: 96 },
  { city: "Bhaktapur", scans: 71 },
  { city: "Biratnagar", scans: 38 },
  { city: "Elsewhere", scans: 54 },
]

/** GET /analytics/hours → scans by hour of day, 0–23. */
export const HOURS = [1, 0, 0, 0, 0, 1, 3, 8, 14, 22, 31, 36, 28, 30, 34, 38, 33, 27, 19, 14, 9, 6, 3, 2]

/** GET /analytics/recent → the latest scans. `minutesAgo` becomes a timestamp from the server. */
export const RECENT_SCANS = [
  { id: "s1", minutesAgo: 4, device: "iPhone", city: "Kathmandu", via: "Printed Card QR", action: "Saved contact" },
  { id: "s2", minutesAgo: 27, device: "Android", city: "Lalitpur", via: "Printed Card QR", action: "Opened profile" },
  { id: "s3", minutesAgo: 58, device: "Android", city: "Kathmandu", via: "Shared Link", action: "Clicked Portfolio" },
  { id: "s4", minutesAgo: 143, device: "iPhone", city: "Pokhara", via: "Printed Card QR", action: "Left their details" },
  { id: "s5", minutesAgo: 190, device: "Desktop", city: "Kathmandu", via: "Email Signature", action: "Opened profile" },
  { id: "s6", minutesAgo: 320, device: "iPhone", city: "Bhaktapur", via: "Printed Card QR", action: "Saved contact" },
  { id: "s7", minutesAgo: 480, device: "Android", city: "Kathmandu", via: "Offline Card Link", action: "Clicked WhatsApp" },
  { id: "s8", minutesAgo: 1310, device: "iPhone", city: "Lalitpur", via: "Printed Card QR", action: "Opened profile" },
]

/** GET /contacts → people who left their details on the public profile. */
export const CONTACTS = [
  { id: "c1", name: "Sita Gurung", role: "Brand Strategist", company: "Himal Creative", email: "sita@himalcreative.example", phone: "+977 981 000 0101", source: "Printed card", daysAgo: 0, tags: ["Lead"], note: "", isNew: true },
  { id: "c2", name: "Rohan Karki", role: "Sales Lead", company: "Lumbini Traders", email: "rohan@lumbinitraders.example", phone: "+977 982 000 0102", source: "Printed card", daysAgo: 0, tags: ["Lead"], note: "Met at the Bhrikutimandap expo. Wants a quote for 500 cards.", isNew: true },
  { id: "c3", name: "Anjali Thapa", role: "Founder", company: "Kora Studio", email: "anjali@korastudio.example", phone: "+977 983 000 0103", source: "Shared link", daysAgo: 1, tags: ["Partner"], note: "", isNew: true },
  { id: "c4", name: "Bikash Rai", role: "Engineer", company: "Sagarmatha Tech", email: "bikash@sagarmathatech.example", phone: "+977 984 000 0104", source: "Printed card", daysAgo: 3, tags: [], note: "", isNew: false },
  { id: "c5", name: "Priya Maharjan", role: "Marketing Manager", company: "Newa Foods", email: "priya@newafoods.example", phone: "+977 985 000 0105", source: "Printed card", daysAgo: 4, tags: ["Client"], note: "Follow up after Dashain.", isNew: false },
  { id: "c6", name: "Suman Adhikari", role: "Photographer", company: "Freelance", email: "suman@sumanphoto.example", phone: "+977 986 000 0106", source: "Shared link", daysAgo: 6, tags: [], note: "", isNew: false },
  { id: "c7", name: "Nisha Shakya", role: "Architect", company: "Patan Design Lab", email: "nisha@patandesign.example", phone: "+977 987 000 0107", source: "Printed card", daysAgo: 9, tags: ["Client"], note: "", isNew: false },
  { id: "c8", name: "Dipesh Tamang", role: "Product Manager", company: "Yeti Pay", email: "dipesh@yetipay.example", phone: "+977 988 000 0108", source: "Printed card", daysAgo: 12, tags: ["Lead"], note: "", isNew: false },
  { id: "c9", name: "Kabita Poudel", role: "HR Lead", company: "Annapurna Hotels", email: "kabita@annapurnahotels.example", phone: "+977 989 000 0109", source: "Shared link", daysAgo: 15, tags: [], note: "", isNew: false },
  { id: "c10", name: "Aashish Bhandari", role: "Consultant", company: "Independent", email: "aashish@bhandari.example", phone: "+977 980 000 0110", source: "Printed card", daysAgo: 21, tags: ["Partner"], note: "", isNew: false },
  { id: "c11", name: "Mina Lama", role: "Designer", company: "Boudha Crafts", email: "mina@boudhacrafts.example", phone: "+977 981 000 0111", source: "Printed card", daysAgo: 26, tags: [], note: "", isNew: false },
  { id: "c12", name: "Prakash Joshi", role: "Director", company: "Everest Logistics", email: "prakash@everestlogistics.example", phone: "+977 982 000 0112", source: "Shared link", daysAgo: 34, tags: ["Client"], note: "", isNew: false },
]

/** The tags a contact can carry. */
export const CONTACT_TAGS = ["Lead", "Client", "Partner"]

/** GET /links → the buttons on the public profile, in display order. `icon` is a key the page maps to an icon. */
export const LINKS = [
  { id: "l1", title: "Portfolio", url: "https://aarav.example/work", icon: "globe", clicks: 214, active: true },
  { id: "l2", title: "Book a Call", url: "https://cal.example/aarav", icon: "calendar", clicks: 96, active: true },
  { id: "l3", title: "WhatsApp", url: "https://wa.me/9779800000000", icon: "message", clicks: 143, active: true },
  { id: "l4", title: "LinkedIn", url: "https://linkedin.com/in/aarav", icon: "linkedin", clicks: 77, active: true },
  { id: "l5", title: "Pay with eSewa", url: "https://esewa.example/aarav", icon: "wallet", clicks: 12, active: false },
]

/** Icons a link can use, as { key: label }. */
export const LINK_ICONS = { globe: "Website", calendar: "Booking", message: "Chat", linkedin: "LinkedIn", wallet: "Payment", mail: "Email", phone: "Phone", file: "Document" }

/**
 * Themes for the public profile page. Colours are data: they style the
 * visitor-facing page, not the app. `button` is "filled" | "outline" | "soft".
 */
export const THEMES = [
  { id: "graphite", name: "Graphite", background: "#111614", surface: "#1b2320", text: "#f2f5f3", muted: "#9db0a8", accent: "#34d399", button: "filled" },
  { id: "paper", name: "Paper", background: "#f6f7f4", surface: "#ffffff", text: "#141a17", muted: "#5c6b64", accent: "#0f8a5f", button: "filled" },
  { id: "midnight", name: "Midnight", background: "#0b1020", surface: "#141b33", text: "#eef1ff", muted: "#98a2c7", accent: "#7c9cff", button: "soft" },
  { id: "sand", name: "Sand", background: "#f3ece1", surface: "#fbf7f0", text: "#2a2118", muted: "#7a6a58", accent: "#c2410c", button: "outline" },
  { id: "rose", name: "Rose", background: "#fdf2f4", surface: "#ffffff", text: "#2b1a1f", muted: "#8a6470", accent: "#e11d48", button: "filled" },
  { id: "mono", name: "Mono", background: "#ffffff", surface: "#f4f4f5", text: "#09090b", muted: "#71717a", accent: "#09090b", button: "outline" },
]

/** The accent choices offered on top of a theme. */
export const ACCENTS = ["#34d399", "#0f8a5f", "#7c9cff", "#c2410c", "#e11d48", "#f59e0b", "#0ea5e9", "#09090b"]

/** GET /cards → the cards on this account. The first is the one tied to the real profile. */
export const CARDS = [
  { id: "work", label: "Work", name: "Aarav Shrestha", title: "Product Designer", company: "Studio", username: "aarav", accent: "#10b981", scans: 859, contacts: 12, primary: true },
  { id: "personal", label: "Personal", name: "Aarav Shrestha", title: "Photographer on weekends", company: "", username: "aarav-photo", accent: "#f59e0b", scans: 131, contacts: 3, primary: false },
]

/** "4 min ago", "3 h ago", "2 d ago". */
export function timeAgo(minutes) {
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${Math.round(minutes)} min ago`
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`
  return `${Math.round(minutes / 1440)} d ago`
}

/** "Today", "Yesterday", "12 Nov". */
export function dayLabel(daysAgo) {
  if (daysAgo === 0) return "Today"
  if (daysAgo === 1) return "Yesterday"
  const date = new Date(startOfToday().getTime() - daysAgo * DAY)
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date)
}
