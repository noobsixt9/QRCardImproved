/*
 * English text for business info: offers and notices, holiday closures, branches and
 * Bikram Sambat dates, in the editor and on the public page. bizinfo.ne.js carries the
 * same keys. Titles, labels and buttons are in Title Case; descriptions are in sentence case.
 */
export default {
  /* ── how a date is written (see describeDays in public/business-days.js) ── */
  "date.ad": "{day} {month}",
  "date.adYear": "{date} {year}",
  "date.bs": "{month} {day}",
  "date.bsYear": "{date}, {year}",
  "date.both": "{bs} ({ad})",
  "date.range": "{from} – {to}",
  "ad.month.1": "Jan",
  "ad.month.2": "Feb",
  "ad.month.3": "Mar",
  "ad.month.4": "Apr",
  "ad.month.5": "May",
  "ad.month.6": "Jun",
  "ad.month.7": "Jul",
  "ad.month.8": "Aug",
  "ad.month.9": "Sep",
  "ad.month.10": "Oct",
  "ad.month.11": "Nov",
  "ad.month.12": "Dec",

  /* ── public page: offers and notices ── */
  "notices.aria": "Offers and notices",
  "notice.offer": "Offer",
  "notice.notice": "Notice",
  "notice.until": "Until {date}",

  /* ── public page: closures and the next opening ── */
  "closure.today": "Closed today",
  "closure.todayReason": "Closed today — {reason}",
  "closure.upcoming": "Closed {dates}",
  "closure.upcomingReason": "Closed {dates} for {reason}",
  "closure.upcomingAria": "Upcoming closures",
  "open.at": "Opens {when} at {time}",
  "open.on": "Opens {when}",
  "when.today": "today",
  "when.tomorrow": "tomorrow",

  /* ── public page: branches ── */
  "branches.title": "Branches",
  "branch.callAria": "Call {name}",
  "branch.directions": "Get Directions",
  "branch.directionsAria": "Get directions to {name}",
  "branch.open": "Open Now",
  "branch.closed": "Closed Now",
  "branch.today": "Today: {hours}",
  "branch.showAll": "Show All {count}",
  "branch.showLess": "Show Less",

  /* ── editor: date style ── */
  "dateStyle.title": "Date Style",
  "dateStyle.BOTH": "Both",
  "dateStyle.BS": "Bikram Sambat",
  "dateStyle.AD": "English (AD)",
  "dateStyle.example": "Today reads: {date}",
  "hint.bs": "BS {date}",
  "hint.noBs": "No Bikram Sambat date is available for this day yet, so it is shown in AD.",

  /* ── editor: statuses ── */
  "status.active": "Active",
  "status.scheduled": "Scheduled",
  "status.ended": "Ended",
  "status.incomplete": "Incomplete",

  /* ── editor: offers and notices ── */
  "notices.title": "Offers & Notices",
  "notices.help": "Banners at the top of your page.",
  "notices.add": "Add Notice",
  "notices.limit": "You can keep up to {max} at a time.",
  "notices.removeEnded": "Remove Ended ({count})",
  "notices.none": "Nothing added yet.",
  "notice.heading": "Notice {n}",
  "notice.kindLabel": "Type",
  "notice.titleLabel": "Title",
  "notice.titlePlaceholder": "Dashain Offer",
  "notice.textLabel": "Details (Optional)",
  "notice.textPlaceholder": "15% off on everything until Tika",
  "notice.startsLabel": "Starts On (Optional)",
  "notice.endsLabel": "Ends On",
  "notice.remove": "Remove",
  "notice.removeAria": "Remove notice {n}",

  /* ── editor: holiday closures ── */
  "closures.title": "Holiday Closures",
  "closures.help": "Dates your business is closed even if your regular weekly hours say open.",
  "closures.add": "Add Closure",
  "closures.limit": "You can keep up to {max} closures.",
  "closures.removePast": "Remove Past ({count})",
  "closure.heading": "Closure {n}",
  "closure.fromLabel": "First Closed Day",
  "closure.toLabel": "Last Closed Day",
  "closure.reasonLabel": "Reason (Optional)",
  "closure.reasonPlaceholder": "Tihar",
  "closure.removeAria": "Remove closure {n}",

  /* ── editor: branches ── */
  "branches.help": "Add other locations with their own address, phone number, map link, and opening hours.",
  "branches.add": "Add Branch",
  "branches.limit": "You can add up to {max} branches.",
  "branch.heading": "Branch {n}",
  "branch.nameLabel": "Branch Name",
  "branch.namePlaceholder": "Patan Branch",
  "branch.addressLabel": "Address",
  "branch.addressPlaceholder": "Pulchowk, Lalitpur",
  "branch.phoneLabel": "Phone (Optional)",
  "branch.mapLabel": "Google Maps Link (Optional)",
  "branch.ownHours": "Use Different Hours",
  "branch.removeAria": "Remove branch {n}",

  /* ── editor: problems ── */
  "error.titleRequired": "Add a title.",
  "error.endRequired": "Choose the end date.",
  "error.dateOrder": "The end date cannot be before the start date.",
  "error.closureDates": "Choose the first and the last closed day.",
  "error.closureOrder": "The last closed day cannot be before the first.",
  "error.branchName": "Add the branch name.",
  "error.branchAddress": "Add the branch address.",
  "error.branchPhone": "Enter a phone number of 7 to 15 digits.",
  "error.branchMap": "Use a Google Maps link, such as the Share link of the place.",
  "error.hoursTimes": "Set both the opening and closing time, or mark the day as closed.",
  "error.hoursSame": "Opening and closing time cannot be the same.",
}
