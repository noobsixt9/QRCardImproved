import { THEMES } from "@/data/sample"

/*
 * Turns a draft into the list a person reads before publishing: one row per
 * changed detail, in plain words. Text details carry the old and new value;
 * lists and colours only say that they were updated.
 */

const MAX_TEXT = 48

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v)
const isEmpty = (v) => v === null || v === undefined || v === ""
const obj = (v) => (isObject(v) ? v : {})

/** Deep comparison in which null, undefined and "" all mean "nothing there". */
export function sameValue(a, b) {
  if (isEmpty(a) && isEmpty(b)) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = Array.isArray(a) ? a : isEmpty(a) ? [] : null
    const right = Array.isArray(b) ? b : isEmpty(b) ? [] : null
    if (!left || !right || left.length !== right.length) return false
    return left.every((item, i) => sameValue(item, right[i]))
  }
  if (isObject(a) || isObject(b)) {
    const left = isObject(a) ? a : isEmpty(a) ? {} : null
    const right = isObject(b) ? b : isEmpty(b) ? {} : null
    if (!left || !right) return false
    return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => sameValue(left[key], right[key]))
  }
  return a === b
}

/** A short single-line version of a value, "" when there is nothing. */
function short(value) {
  if (isEmpty(value)) return ""
  const text = String(value).replace(/\s+/g, " ").trim()
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text
}

/*
 * Every label is listed as [English text, key in the `shell` text namespace]. The rows carry
 * both: the English text keeps older callers working, the key is what the draft bar and the
 * publish dialog pass through `t()`.
 */
const TEXT_FIELDS = [
  ["full_name", "Full Name", "change.fullName"],
  ["job_title", "Job Title", "change.jobTitle"],
  ["company", "Company", "change.company"],
  ["full_name_ne", "Name in Nepali", "change.fullNameNe"],
  ["job_title_ne", "Job Title in Nepali", "change.jobTitleNe"],
  ["company_ne", "Company in Nepali", "change.companyNe"],
  ["public_email", "Public Email", "change.publicEmail"],
  ["phone", "Phone", "change.phone"],
  ["website", "Website", "change.website"],
  ["address", "Address", "change.address"],
  ["bio", "Bio", "change.bio"],
]

const SOCIAL_LABELS = { linkedin: "LinkedIn", github: "GitHub", twitter: "Twitter / X", instagram: "Instagram", facebook: "Facebook" }
const TYPE_LABELS = { PERSONAL: "Personal", BUSINESS: "Business", STUDENT: "Student" }
const TYPE_KEYS = { PERSONAL: "change.type.personal", BUSINESS: "change.type.business", STUDENT: "change.type.student" }
const PRIVACY_LABELS = { public: "Everyone", request: "On Request", hidden: "Hidden" }
const PRIVACY_KEYS = { public: "change.privacy.public", request: "change.privacy.request", hidden: "change.privacy.hidden" }
const PRIVACY_FIELDS = [
  ["phone", "Phone Visibility", "change.phoneVisibility"],
  ["public_email", "Email Visibility", "change.emailVisibility"],
  ["website", "Website Visibility", "change.websiteVisibility"],
  ["address", "Address Visibility", "change.addressVisibility"],
  ["cv", "CV Visibility", "change.cvVisibility"],
]
const BUTTON_LABELS = { filled: "Filled", outline: "Outline", soft: "Soft" }
const BUTTON_KEYS = { filled: "change.button.filled", outline: "change.button.outline", soft: "change.button.soft" }
const DATE_STYLE_LABELS = { BOTH: "Both", BS: "Bikram Sambat", AD: "English (AD)" }
const onOff = (v) => (v === false ? "Off" : "On")
const onOffKey = (v) => (v === false ? "change.off" : "change.on")
const themeName = (id) => THEMES.find((theme) => theme.id === id)?.name || THEMES[0].name

/** Details printed on a card; a change to one means a printed card no longer matches. */
const PRINTED = [
  ["full_name", "Name", "change.name"],
  ["job_title", "Job Title", "change.jobTitle"],
  ["company", "Company", "change.company"],
  ["phone", "Phone", "change.phone"],
  ["public_email", "Email", "change.email"],
  ["website", "Website", "change.website"],
  ["full_name_ne", "Name in Nepali", "change.fullNameNe"],
  ["job_title_ne", "Job Title in Nepali", "change.jobTitleNe"],
  ["company_ne", "Company in Nepali", "change.companyNe"],
]

/** Labels of the drafted details that are also printed on a card. */
export function printedDetails(draft) {
  const d = obj(draft)
  return PRINTED.filter(([key]) => key in d).map(([, label]) => label)
}

/** The same list as printedDetails(), as keys in the `shell` text namespace. */
export function printedDetailKeys(draft) {
  const d = obj(draft)
  return PRINTED.filter(([key]) => key in d).map(([, , textKey]) => textKey)
}

/**
 * [{ id, label, from, to }] for a value that changed, or [{ id, label, note }]
 * where spelling out the old and new value would not help. `from` and `to` are
 * "" when empty.
 *
 * Each row also carries text keys for the `shell` namespace, to translate at render:
 * `labelKey`, and `fromKey` / `toKey` when that side is one of the app's own words
 * (a privacy level, On / Off) and not something the owner typed, and `noteKey` beside `note`.
 * A key is undefined where the English text is all there is (a social network's name,
 * a menu title the owner wrote, a theme's name).
 */
export function describeChanges(profile, draft) {
  const live = obj(profile)
  const d = obj(draft)
  const rows = []
  const value = (id, label, labelKey, from, to, fromKey, toKey) => rows.push({ id, label, labelKey, from: short(from), to: short(to), fromKey, toKey })
  const note = (id, label, labelKey) => rows.push({ id, label, labelKey, note: "Updated", noteKey: "publish.updated" })

  for (const [key, label, labelKey] of TEXT_FIELDS) {
    if (key in d) value(key, label, labelKey, live[key], d[key])
  }

  if ("social_links" in d) {
    const before = obj(live.social_links)
    const after = obj(d.social_links)
    const start = rows.length
    for (const key of new Set([...Object.keys(SOCIAL_LABELS), ...Object.keys(before), ...Object.keys(after)])) {
      if (!sameValue(before[key], after[key])) value(`social.${key}`, SOCIAL_LABELS[key] || key, undefined, before[key], after[key])
    }
    if (rows.length === start) note("social", "Social Links", "change.socialLinks")
  }

  if ("privacy" in d) {
    const before = obj(live.privacy)
    const after = obj(d.privacy)
    const start = rows.length
    for (const [key, label, labelKey] of PRIVACY_FIELDS) {
      const from = before[key] || "public"
      const to = after[key] || "public"
      if (from !== to) value(`privacy.${key}`, label, labelKey, PRIVACY_LABELS[from] || from, PRIVACY_LABELS[to] || to, PRIVACY_KEYS[from], PRIVACY_KEYS[to])
    }
    if (rows.length === start) note("privacy", "Privacy", "change.privacy")
  }

  if ("profile_type" in d) {
    value(
      "profile_type", "Profile Type", "change.profileType",
      TYPE_LABELS[live.profile_type] || TYPE_LABELS.PERSONAL, TYPE_LABELS[d.profile_type] || d.profile_type,
      TYPE_KEYS[live.profile_type] || TYPE_KEYS.PERSONAL, TYPE_KEYS[d.profile_type],
    )
  }

  if ("business" in d) {
    const before = obj(live.business)
    const after = obj(d.business)
    const start = rows.length
    if (!sameValue(before.hours, after.hours)) note("business.hours", "Opening Hours", "change.openingHours")
    if (!sameValue(before.map_url, after.map_url)) value("business.map_url", "Map Link", "change.mapLink", before.map_url, after.map_url)
    if (!sameValue(before.items, after.items) || (before.items_title || "Menu") !== (after.items_title || "Menu")) {
      // The owner's own title for the list stays as written; only the default name is translated.
      note("business.items", after.items_title || "Menu", after.items_title ? undefined : "change.menu")
    }
    if (!sameValue(before.review_url, after.review_url)) value("business.review_url", "Review Link", "change.reviewLink", before.review_url, after.review_url)
    const wifiBefore = obj(before.wifi)
    const wifiAfter = obj(after.wifi)
    if (!sameValue(wifiBefore.ssid, wifiAfter.ssid)) value("business.wifi.ssid", "Wi-Fi Name", "change.wifiName", wifiBefore.ssid, wifiAfter.ssid)
    // The password is public once published, but the dialog has no need to spell it out.
    if (!sameValue(wifiBefore.password, wifiAfter.password)) note("business.wifi.password", "Wi-Fi Password", "change.wifiPassword")
    if (!sameValue(before.payment_label, after.payment_label)) value("business.payment_label", "Payment Label", "change.paymentLabel", before.payment_label, after.payment_label)
    // Business media.
    const ordering = (b) => b.order_on_whatsapp === true
    if (ordering(before) !== ordering(after)) {
      value("business.order_on_whatsapp", "Order on WhatsApp", "change.orderOnWhatsapp", ordering(before) ? "On" : "Off", ordering(after) ? "On" : "Off", onOffKey(ordering(before)), onOffKey(ordering(after)))
    }
    if (!sameValue(before.brochure_label, after.brochure_label)) value("business.brochure_label", "Brochure Button Label", "change.brochureLabel", before.brochure_label, after.brochure_label)
    if (!sameValue(before.gallery, after.gallery)) note("business.gallery", "Photo Gallery", "change.gallery")
    // Business info.
    if (!sameValue(before.notices, after.notices)) note("business.notices", "Offers & Notices", "change.notices")
    if (!sameValue(before.closures, after.closures)) note("business.closures", "Holiday Closures", "change.closures")
    if (!sameValue(before.branches, after.branches)) note("business.branches", "Branches", "change.branches")
    const dateStyle = (b) => DATE_STYLE_LABELS[b.date_style] || DATE_STYLE_LABELS.BOTH
    if (dateStyle(before) !== dateStyle(after)) value("business.date_style", "Date Style", "change.dateStyle", dateStyle(before), dateStyle(after))
    // Appointment requests and private feedback.
    const appointmentsBefore = obj(before.appointments)
    const appointmentsAfter = obj(after.appointments)
    const switchedOn = (v) => v === true
    if (switchedOn(appointmentsBefore.enabled) !== switchedOn(appointmentsAfter.enabled)) {
      value("business.appointments.enabled", "Appointment Requests", "change.appointmentRequests", switchedOn(appointmentsBefore.enabled) ? "On" : "Off", switchedOn(appointmentsAfter.enabled) ? "On" : "Off", onOffKey(switchedOn(appointmentsBefore.enabled)), onOffKey(switchedOn(appointmentsAfter.enabled)))
    }
    if (!sameValue(appointmentsBefore.services, appointmentsAfter.services)) note("business.appointments.services", "Appointment Services", "change.appointmentServices")
    if (!sameValue(appointmentsBefore.note, appointmentsAfter.note)) value("business.appointments.note", "Appointment Note", "change.appointmentNote", appointmentsBefore.note, appointmentsAfter.note)
    if (switchedOn(before.feedback_enabled) !== switchedOn(after.feedback_enabled)) {
      value("business.feedback_enabled", "Private Feedback", "change.privateFeedback", switchedOn(before.feedback_enabled) ? "On" : "Off", switchedOn(after.feedback_enabled) ? "On" : "Off", onOffKey(switchedOn(before.feedback_enabled)), onOffKey(switchedOn(after.feedback_enabled)))
    }
    // Testimonials and the custom inquiry form. 
    if (switchedOn(before.testimonials_enabled) !== switchedOn(after.testimonials_enabled)) {
      value("business.testimonials_enabled", "Testimonials on Profile", "change.testimonials", switchedOn(before.testimonials_enabled) ? "On" : "Off", switchedOn(after.testimonials_enabled) ? "On" : "Off", onOffKey(switchedOn(before.testimonials_enabled)), onOffKey(switchedOn(after.testimonials_enabled)))
    }
    if (switchedOn(before.testimonials_average) !== switchedOn(after.testimonials_average)) {
      value("business.testimonials_average", "Average Rating on Profile", "change.testimonialsAverage", switchedOn(before.testimonials_average) ? "On" : "Off", switchedOn(after.testimonials_average) ? "On" : "Off", onOffKey(switchedOn(before.testimonials_average)), onOffKey(switchedOn(after.testimonials_average)))
    }
    const formBefore = obj(before.inquiry_form)
    const formAfter = obj(after.inquiry_form)
    if (switchedOn(formBefore.enabled) !== switchedOn(formAfter.enabled)) {
      value("business.inquiry_form.enabled", "Inquiry Form", "change.inquiryForm", switchedOn(formBefore.enabled) ? "On" : "Off", switchedOn(formAfter.enabled) ? "On" : "Off", onOffKey(switchedOn(formBefore.enabled)), onOffKey(switchedOn(formAfter.enabled)))
    }
    if (!sameValue(formBefore.title, formAfter.title)) value("business.inquiry_form.title", "Inquiry Form Title", "change.inquiryFormTitle", formBefore.title, formAfter.title)
    if (!sameValue(formBefore.intro, formAfter.intro) || !sameValue(formBefore.submit_label, formAfter.submit_label)) note("business.inquiry_form.text", "Inquiry Form Text", "change.inquiryFormDetails")
    if (!sameValue(formBefore.fields, formAfter.fields)) note("business.inquiry_form.fields", "Inquiry Form Questions", "change.inquiryFormQuestions")
    if (!sameValue(before.tables, after.tables)) note("business.tables", "Table QR Codes", "change.tables")
    if (rows.length === start) note("business", "Business Details", "change.businessDetails")
  }

  if ("student" in d) {
    const before = obj(live.student)
    const after = obj(d.student)
    const start = rows.length
    if (!sameValue(before.institution, after.institution)) value("student.institution", "Institution", "change.institution", before.institution, after.institution)
    if (!sameValue(before.program, after.program)) value("student.program", "Program", "change.program", before.program, after.program)
    if (!sameValue(before.graduation_year, after.graduation_year)) value("student.graduation_year", "Graduation Year", "change.graduationYear", before.graduation_year, after.graduation_year)
    if (!sameValue(before.skills, after.skills)) note("student.skills", "Skills", "change.skills")
    if (!sameValue(before.projects, after.projects)) note("student.projects", "Projects", "change.projects")
    if (rows.length === start) note("student", "Student Details", "change.studentDetails")
  }

  // Open to Work.
  if ("career" in d) {
    const before = obj(live.career)
    const after = obj(d.career)
    const start = rows.length
    const open = (c) => (c.open_to_work === true ? "On" : "Off")
    const openKey = (c) => (c.open_to_work === true ? "change.on" : "change.off")
    if (open(before) !== open(after)) value("career.open", "Open to Work", "change.openToWork", open(before), open(after), openKey(before), openKey(after))
    if (!sameValue(before.roles, after.roles)) {
      value("career.roles", "Open to Work Roles", "change.openToWorkRoles", (before.roles || []).join(", "), (after.roles || []).join(", "))
    }
    if (!sameValue(before.note, after.note)) value("career.note", "Open to Work Note", "change.openToWorkNote", before.note, after.note)
    if (rows.length === start) note("career", "Open to Work", "change.openToWork")
  }

  if ("appearance" in d) {
    const before = obj(live.appearance)
    const after = obj(d.appearance)
    const start = rows.length
    if (themeName(before.themeId) !== themeName(after.themeId)) value("appearance.theme", "Theme", "change.theme", themeName(before.themeId), themeName(after.themeId))
    if ((before.accent || null) !== (after.accent || null)) note("appearance.accent", "Accent Colour", "change.accent")
    if ((before.button || null) !== (after.button || null)) {
      value(
        "appearance.button", "Button Style", "change.buttonStyle",
        BUTTON_LABELS[before.button] || "Theme Default", BUTTON_LABELS[after.button] || "Theme Default",
        BUTTON_KEYS[before.button] || "change.button.default", BUTTON_KEYS[after.button] || "change.button.default",
      )
    }
    if (onOff(before.showAvatar) !== onOff(after.showAvatar)) value("appearance.photo", "Show Photo", "change.showPhoto", onOff(before.showAvatar), onOff(after.showAvatar), onOffKey(before.showAvatar), onOffKey(after.showAvatar))
    if (onOff(before.showBio) !== onOff(after.showBio)) value("appearance.bio", "Show Bio", "change.showBio", onOff(before.showBio), onOff(after.showBio), onOffKey(before.showBio), onOffKey(after.showBio))
    if (rows.length === start) note("appearance", "Appearance", "change.appearance")
  }

  return rows
}

/** "20 Nov, 3:42 PM" in the viewer's locale, or "" when there is no usable date. */
export function formatEdited(iso) {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  try {
    return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(date)
  } catch {
    return date.toLocaleString()
  }
}
