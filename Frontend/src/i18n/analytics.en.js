/*
 * English text of the Analytics page (the `analytics` namespace): Pages/User/Analytics.jsx
 * and components/app/analytics/*. analytics.ne.js carries the same keys.
 *
 * Numbers are written with Latin digits in both languages (formatNumber in
 * components/app/analytics/util.js); dates and hours go through
 * components/app/analytics/text.js.
 */
export default {
  "page.title": "Analytics",
  "page.description": "Track profile visits, estimated unique visitors, contact saves, and link clicks across your cards.",
  "page.loadFailed": "Could not load live analytics",

  /* range switch */
  "range.aria": "Date range",
  "range.days": "{days} Days",
  "range.short": "{days}D",
  "range.itemAria": "Last {days} days",
  "range.lastDays": "Last {days} Days",

  /* export menu */
  "export.button": "Export CSV",
  "export.allData": "All Data",
  "export.daily": "Daily Visits",
  "export.sources": "Visits by Source",
  "export.devices": "Devices",
  "export.cities": "Cities",
  "export.hours": "Hours of Day",
  "export.links": "Link Performance",
  "export.recent": "Recent Activity",
  "export.done": "{label} exported",
  "export.rowsOne": "{count} row saved as {file}.csv",
  "export.rowsMany": "{count} rows saved as {file}.csv",
  "export.countOne": "Exported {count} row",
  "export.countMany": "Exported {count} rows",

  /* CSV column headings */
  "column.date": "Date",
  "column.visits": "Visits",
  "column.unique": "Estimated Unique Visitors",
  "column.clicks": "Link Clicks",
  "column.saves": "Contacts Saved",
  "column.source": "Source",
  "column.share": "Share (%)",
  "column.device": "Device",
  "column.city": "City",
  "column.hour": "Hour",
  "column.link": "Link",
  "column.url": "URL",
  "column.status": "Status",
  "column.linkClicks": "Clicks",
  "column.time": "Time",
  "column.action": "Action",
  "status.visible": "Visible",
  "status.hidden": "Hidden",

  /* nothing yet */
  "empty.title": "No Visits Yet",
  "empty.body": "Share your QR code or link to get visits.",

  /* headline numbers */
  "metric.visits": "Visits",
  "metric.unique": "Estimated Unique Visitors",
  "metric.saves": "Contacts Saved",
  "metric.clicks": "Link Clicks",
  "metric.returning": "Returning Visitors",
  "hint.noEarlier": "No earlier period to compare",
  "hint.vsPrevious": "vs previous {days} days",
  "info.visits": "Profile opens. Repeats within 30 min count once.",
  "info.unique": "Distinct browsers in this period.",
  "info.saves": "Contact saves plus exchange forms sent.",
  "info.clicks": "Clicks on your profile links.",
  "info.offline": "Offline code scans cannot be counted.",

  /* visits over time */
  "overTime.title": "Visits Over Time",
  "overTime.summary": "Busiest day: {day} ({count})",
  "overTime.average": "Daily Average",

  /* sources */
  "sources.title": "Visits by Source",
  "sources.unitVisits": "visits",
  "source.qr": "Printed Card QR",
  "source.nfc": "NFC Tap",
  "source.link": "Shared Link",
  "source.email-sig": "Email Signature",
  "source.vcard": "Offline Card Link",
  "source.unknown": "Unclassified",

  /* devices and hours */
  "devices.title": "Devices",
  "device.Desktop": "Desktop",
  "hours.title": "Visits by Hour of Day",
  "hours.busiest": "Busiest between {from} and {to}, {zone}.",
  "hours.none": "No visits yet.",
  "hours.range": "{from} to {to}",
  "zone.nepal": "Nepal time",

  /* cities */
  "cities.title": "Visits by City",
  "cities.none": "No visits in this period.",
  "city.unknown": "Unknown",

  /* link performance */
  "links.title": "Link Performance",
  "links.manage": "Manage",
  "links.emptyTitle": "No Links Yet",
  "links.add": "Add a Link",
  "links.hidden": "Hidden",
  "links.removed": "Removed Links",
  "links.unitClicks": "clicks",

  /* recent activity */
  "recent.title": "Recent Activity",
  "recent.search": "Search activity",
  "recent.clearSearch": "Clear search",
  "recent.filter": "Filter by source",
  "recent.allSources": "All Sources",
  "recent.export": "Export",
  "recent.noMatchTitle": "No Activity Matches",
  "recent.noMatchBody": "Try a different search or source.",
  "recent.emptyTitle": "No Activity Yet",
  "recent.clearFilters": "Clear Filters",
  "recent.showingOne": "Showing {shown} of the latest {total} event",
  "recent.showingMany": "Showing {shown} of the latest {total} events",
  "action.viewed": "Viewed profile",
  "action.clicked": "Clicked link",
  "action.saved": "Saved contact",
  "action.exchanged": "Exchanged contact",

  /* time */
  "ago.now": "just now",
  "ago.minutes": "{count} min ago",
  "ago.hours": "{count} h ago",
  "ago.days": "{count} d ago",
  "date.dayMonth": "{day} {month}",
  "date.weekdayDayMonth": "{weekday} {day} {month}",
  "date.dayMonthTime": "{day} {month}, {time}",
  "hour.clock": "{hour} {period}",
  "period.lateNight": "AM",
  "period.morning": "AM",
  "period.afternoon": "PM",
  "period.evening": "PM",
  "period.night": "PM",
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
  "weekday.0": "Sun",
  "weekday.1": "Mon",
  "weekday.2": "Tue",
  "weekday.3": "Wed",
  "weekday.4": "Thu",
  "weekday.5": "Fri",
  "weekday.6": "Sat",
}
