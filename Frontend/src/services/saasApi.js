import { API_URL, getHeaders, publicHeaders } from "@/config/api"
import { ownerHeaders, ownerSettled } from "@/lib/owner-mark"
import { reportPlanRefusal } from "@/components/app/plans/upgrade-prompt-store"

/**
 * The error thrown for a failed request. A refusal because of the account's plan (PLAN_LIMIT,
 * PLAN_CAP, PLAN_FEATURE) opens the upgrade prompt here, once, for every caller; the error then
 * carries `planRefusal: true` so a page does not also show a toast of its own.
 */
function failure(json, status, fallback) {
  const err = new Error(json.message || fallback)
  err.status = status
  // The whole answer, for callers that read more than the message (a refusal's `code`).
  err.body = json
  if (reportPlanRefusal(json)) err.planRefusal = true
  return err
}

async function request(path, { method = "GET", body, auth = true, headers: extra } = {}) {
  const headers = { ...(auth ? getHeaders() : publicHeaders()), ...extra }
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))
  // An admin action that asks for the acting admin's password also asks for a code when that
  // admin has two-step sign-in. Asked for here, once, for every such dialog: the code travels
  // in a header (X-Two-Step-Code), so no dialog's own body changes.
  if (res.status === 400 && json.code === "TWO_STEP_CODE_REQUIRED" && path.startsWith("/admin/") && !extra?.["X-Two-Step-Code"] && typeof window !== "undefined") {
    const typed = window.prompt("Your account uses two-step sign-in.\nEnter the 6-digit code from your authenticator app (or a recovery code) to confirm this change.")
    if (typed && typed.trim()) return request(path, { method, body, auth, headers: { ...extra, "X-Two-Step-Code": typed.trim().slice(0, 40) } })
  }
  if (!res.ok) throw failure(json, res.status, `Request failed (${res.status})`)
  return json.data !== undefined ? json.data : json
}

export const hasAuthToken = () => {
  try { return Boolean(localStorage.getItem("token")) } catch { return false }
}

export const linksApi = {
  list: () => request("/links"),
  create: (payload) => request("/links", { method: "POST", body: payload }),
  update: (id, payload) => request(`/links/${id}`, { method: "PUT", body: payload }),
  remove: (id) => request(`/links/${id}`, { method: "DELETE" }),
  reorder: (ids) => request("/links/reorder", { method: "PUT", body: { ids } }),
}

export const contactsApi = {
  list: () => request("/contacts"),
  create: (payload) => request("/contacts", { method: "POST", body: payload }),
  update: (id, payload) => request(`/contacts/${id}`, { method: "PATCH", body: payload }),
  remove: (id) => request(`/contacts/${id}`, { method: "DELETE" }),
  bulk: (payload) => request("/contacts/bulk", { method: "POST", body: payload }),
  // Sends a photo of a paper visiting card to be read. Returns the fields found; saves nothing.
  scanCard: async (image) => {
    const form = new FormData()
    form.append("image", image, "card.jpg")
    // No Content-Type here: the browser sets the multipart boundary itself.
    const res = await fetch(`${API_URL}/contacts/scan-card`, { method: "POST", headers: getHeaders(null), body: form })
    const json = await res.json().catch(() => ({}))
    // A plan refusal (PLAN_LIMIT) opens the upgrade prompt in failure().
    if (!res.ok) throw failure(json, res.status, `Request failed (${res.status})`)
    return json.data
  },
  submitPublic: (username, payload, src) =>
    request(`/contacts/public/${encodeURIComponent(username)}${src ? `?src=${encodeURIComponent(src)}` : ""}`, {
      method: "POST",
      // Sent with the sign-in when there is one (and, in split mode, with the owner token this
      // browser holds for the profile), so the owner trying their own form is not counted.
      body: payload,
      headers: ownerHeaders(username),
    }),
}

export const analyticsApi = {
  get: (range = 30) => request(`/analytics?range=${range}`),
}

export const cardsApi = {
  list: () => request("/cards"),
  create: (payload) => request("/cards", { method: "POST", body: payload }),
  update: (id, payload) => request(`/cards/${id}`, { method: "PATCH", body: payload }),
  remove: (id) => request(`/cards/${id}`, { method: "DELETE" }),
  /** Switches a card's own public page on or off. Resolves the whole list again. */
  activate: (id, active = true) => request(`/cards/${id}/activate`, { method: "POST", body: { active } }),
  /** The card's page as a visitor would get it with these unsaved values. Stores nothing. */
  preview: (payload) => request("/cards/preview", { method: "POST", body: payload }),
  /** { username, url, nfc_url, online: { qr_data_url, url }, offline: { qr_data_url, vcard_content } } for one card. */
  qr: (id) => request(`/cards/${id}/qr`),
}

export const teamsApi = {
  get: () => request("/teams"),
  create: (payload) => request("/teams", { method: "POST", body: payload }),
  update: (id, payload) => request(`/teams/${id}`, { method: "PATCH", body: payload }),
  addMember: (teamId, payload) => request(`/teams/${teamId}/members`, { method: "POST", body: payload }),
  bulkMembers: (teamId, members) => request(`/teams/${teamId}/members/bulk`, { method: "POST", body: { members } }),
  updateMember: (teamId, memberId, payload) =>
    request(`/teams/${teamId}/members/${memberId}`, { method: "PATCH", body: payload }),
  removeMember: (teamId, memberId) =>
    request(`/teams/${teamId}/members/${memberId}`, { method: "DELETE" }),
  /** "Resend Invite": a new link replaces the old one. Resolves { member, invite_token, email_sent }. */
  resendInvite: (teamId, memberId) => request(`/teams/${teamId}/members/${memberId}/invite`, { method: "POST" }),
  uploadLogo: (teamId, file) => upload(`/teams/${teamId}/logo`, file),
  /** The signed-in user's own membership ({ team, role, status, locked, is_owner }), or null. */
  membership: () => request("/teams/membership"),
  leave: () => request("/teams/leave", { method: "POST" }),
  /** An invitation as its link shows it. Readable signed out; `viewer` is filled in when signed in. */
  invite: (token) => request(`/teams/invites/${encodeURIComponent(token)}`, { auth: hasAuthToken() }),
  acceptInvite: (token, confirmDifferentEmail = false) =>
    request(`/teams/invites/${encodeURIComponent(token)}/accept`, { method: "POST", body: { confirm_different_email: confirmDifferentEmail } }),
  declineInvite: (token) => request(`/teams/invites/${encodeURIComponent(token)}/decline`, { method: "POST", auth: false }),
}

/**
 * A team's plan, for the team's owner. Amounts are worked out by the server. A purchase made
 * here is then paid, cancelled and receipted like any plan purchase (planPurchasesApi).
 */
export const teamPlanApi = {
  /** { state, plan, expires_at, days_left, seats, enforced, min_seats, max_seats, renew, add_seats, plans[{ terms[], relation }], methods, pending, purchases }. */
  get: (teamId) => request(`/teams/${encodeURIComponent(teamId)}/plan`),
  /** `body`: { action: "BUY", plan_id, seats, billing_period, months } | { action: "ADD_SEATS", seats }. Resolves the server's figures. */
  quote: (teamId, body) => request(`/teams/${encodeURIComponent(teamId)}/plan/quote`, { method: "POST", body }),
  /** The same body + payment_method. Resolves the new PENDING purchase. */
  purchase: (teamId, body) => request(`/teams/${encodeURIComponent(teamId)}/plan/purchases`, { method: "POST", body }),
  purchases: (teamId) => request(`/teams/${encodeURIComponent(teamId)}/plan/purchases`),
}

export const aiApi = {
  generateFollowUp: (payload) => request("/ai/followup", { method: "POST", body: payload }),
}

/** Sends one file as multipart form data (field name "file"). */
async function upload(path, file) {
  const form = new FormData()
  form.append("file", file)
  const res = await fetch(`${API_URL}${path}`, { method: "POST", headers: getHeaders(null), body: form })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw failure(json, res.status, `Upload failed (${res.status})`)
  return json.data !== undefined ? json.data : json
}

/** Numbers kept "on request": the owner's inbox of people asking to see their phone number. */
export const accessApi = {
  list: () => request("/profile/access-requests"),
  decide: (id, status) => request(`/profile/access-requests/${id}`, { method: "PATCH", body: { status } }),
  remove: (id) => request(`/profile/access-requests/${id}`, { method: "DELETE" }),
  submitPublic: (username, payload) =>
    request(`/profile/public/${encodeURIComponent(username)}/access-request`, { method: "POST", body: payload, auth: false }),
  statusPublic: (username, token) =>
    request(`/profile/public/${encodeURIComponent(username)}/access-request/${encodeURIComponent(token)}`, { auth: false }),
}

export const profileSaasApi = {
  get: () => request("/profile"),
  update: (payload) => request("/profile", { method: "PUT", body: payload }),
  /** Adds content fields to the draft. Nothing reaches the public page until `publish`. */
  saveDraft: (payload) => request("/profile/draft", { method: "PUT", body: payload }),
  discardDraft: () => request("/profile/draft", { method: "DELETE" }),
  /** Makes the draft live. Resolves the profile plus `published_fields`. */
  publish: () => request("/profile/publish", { method: "POST" }),
  /** The owner's page in the public shape with the draft applied. Records no scan. */
  preview: () => request("/profile/preview"),
  /** Whether the newest printed order still matches the profile. */
  printedCard: () => request("/profile/printed-card"),
  uploadPaymentQr: (file) => upload("/profile/payment-qr", file),
  removePaymentQr: () => request("/profile/payment-qr", { method: "DELETE" }),
  uploadCv: (file) => upload("/profile/cv", file),
  removeCv: () => request("/profile/cv", { method: "DELETE" }),
  /**
   * Reports one visit to a public profile: { src, vid }. The server decides whether it
   * counts. The sign-in token goes along when there is one, so the owner is never counted.
   */
  // In split mode the public page has no sign-in; the owner token this browser holds for the
  // profile goes along instead (lib/owner-mark.js). A marker that arrived with this very page
  // load is handed in first, so that visit is already the owner's.
  recordView: (username, payload) =>
    ownerSettled()
      .then(() => request(`/profile/public/${encodeURIComponent(username)}/view`, { method: "POST", body: payload, headers: ownerHeaders(username) }))
      .catch(() => {}),
  /** A link click or a saved contact: { event_type, link_id?, src, vid }. */
  trackPublicEvent: (username, payload) =>
    ownerSettled()
      .then(() => request(`/profile/public/${encodeURIComponent(username)}/event`, { method: "POST", body: payload, headers: ownerHeaders(username) }))
      .catch(() => {}),
  /** Split mode: a one-use marker for the signed-in owner's "View My Profile" link. */
  ownerMarker: () => request("/profile/owner-marker", { method: "POST" }),
  /** The first-run "Get started" guide: { dismissed?: boolean, steps?: { shared?: boolean } }. */
  saveOnboarding: (patch) => request("/profile/onboarding", { method: "PUT", body: patch }),
}

/** The two codes, and the account-wide style they are drawn with. */
export const qrApi = {
  /** The saved QR style, or the default when none is set. */
  getDesign: () => request("/qr/design"),
  /** Saves the QR style; the server cleans it to a safe subset and returns the result. */
  saveDesign: (design) => request("/qr/design", { method: "PUT", body: design }),
  /** Stores a centre-logo image and answers with { url }. */
  uploadLogo: (file) => upload("/qr/design/logo", file),
}

/** Print order prices, always worked out by the server. Amounts are in paisa. */
export const ordersApi = {
  /** The price rules, for describing them. */
  pricing: () => request("/orders/pricing"),
  /** What `quantity` cards of `product_type` cost: the sum an order is charged. */
  quote: (payload) => request("/orders/quote", { method: "POST", body: payload }),
  /** Saves or replaces the photo of the bank transfer slip. Resolves the updated order. */
  uploadPaymentProof: (orderId, file) => upload(`/orders/${encodeURIComponent(orderId)}/payment-proof`, file),
}

/** What only an admin may do to a print order. Each resolves the updated order. */
export const adminOrdersApi = {
  /** Blank values clear the tracking details. */
  setTracking: (orderId, payload) => request(`/admin/orders/${encodeURIComponent(orderId)}/tracking`, { method: "PATCH", body: payload }),
  /** Cash on delivery and bank transfer orders only. */
  markPaid: (orderId) => request(`/admin/orders/${encodeURIComponent(orderId)}/mark-paid`, { method: "POST" }),
}

/** Paying for a print order online. The server decides the amount and whether it was paid. */
export const paymentsApi = {
  /** [{ id, label, available, mode, test_mode }], plus { manual, details? } for bank transfer. */
  providers: () => request("/payments/providers"),
  /** Starts a payment: resolves a form to post (eSewa) or an address to open (Khalti). */
  initiate: (orderId, provider) => request("/payments/initiate", { method: "POST", body: { order_id: orderId, provider } }),
  verifyEsewa: (reference, data) => request("/payments/esewa/verify", { method: "POST", body: { reference, data } }),
  verifyKhalti: (reference, pidx) => request("/payments/khalti/verify", { method: "POST", body: { reference, pidx } }),
  /** Asks the provider again: pass { order_id } or { reference, abandoned? }. */
  recheck: (payload) => request("/payments/recheck", { method: "POST", body: payload }),
}

/** The bell: the owner's notifications, and which kinds are also sent by email. */
export const notificationsApi = {
  /** { items, unread_count }, newest first. */
  list: (limit = 30) => request(`/notifications?limit=${limit}`),
  markRead: (id) => request(`/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" }),
  markAllRead: () => request("/notifications/read-all", { method: "POST" }),
  remove: (id) => request(`/notifications/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Deletes everything already read. */
  clearRead: () => request("/notifications/read", { method: "DELETE" }),
  /** { preferences: { contact, number_request, order, payment, follow_up, summary }, email_configured } */
  getPreferences: () => request("/notifications/preferences"),
  /** Send only the switches that changed. */
  updatePreferences: (changes) => request("/notifications/preferences", { method: "PUT", body: changes }),
}

/** The admin panel's own bell: work waiting for an admin. Same shapes as `notificationsApi`, admins only. */
export const adminNotificationsApi = {
  list: (limit = 30) => request(`/admin/notifications?limit=${limit}`),
  markRead: (id) => request(`/admin/notifications/${encodeURIComponent(id)}/read`, { method: "PATCH" }),
  markAllRead: () => request("/admin/notifications/read-all", { method: "POST" }),
  remove: (id) => request(`/admin/notifications/${encodeURIComponent(id)}`, { method: "DELETE" }),
  clearRead: () => request("/admin/notifications/read", { method: "DELETE" }),
  /** { preferences: { order, payment, plan_purchase, message } }: which kinds the bell tells this admin about. */
  getPreferences: () => request("/admin/notification-preferences"),
  /** Send only the switches that changed. */
  updatePreferences: (changes) => request("/admin/notification-preferences", { method: "PUT", body: changes }),
}

/**
 * The "verified email" badge. Each call resolves the state for both kinds:
 * { work, student } with { available, subject, verified: { domain, for, at, active } | null,
 * pending: { email_masked, domain, expires_at, resend_at, attempts_left } | null }.
 * A refusal carries the server's short code in `err.body.code`.
 */
export const verificationApi = {
  get: () => request("/verification"),
  /** Sends a code to `email`; `kind` is "WORK" or "STUDENT". Resolves { kind, pending, email_sent }. */
  request: (kind, email) => request("/verification/request", { method: "POST", body: { kind, email } }),
  confirm: (kind, code) => request("/verification/confirm", { method: "POST", body: { kind, code } }),
  /** Removes the badge of that kind, and any code still waiting for it. */
  remove: (kind) => request(`/verification/${encodeURIComponent(String(kind).toLowerCase())}`, { method: "DELETE" }),
}

/**
 * Pictures and the PDF on a Business profile. The brochure works like the CV: it resolves
 * the profile row and is live at once. The two photo uploads resolve `{ url }` only; the
 * editor saves that address inside `business`, so it reaches the public page on publish.
 * `release*` deletes an upload nothing uses any more (the server keeps one that is still
 * on the live page or in the draft) and resolves `{ deleted }`.
 */
export const businessMediaApi = {
  uploadBrochure: (file) => upload("/profile/brochure", file),
  removeBrochure: () => request("/profile/brochure", { method: "DELETE" }),
  uploadItemPhoto: (file) => upload("/profile/item-photo", file),
  releaseItemPhoto: (url) => request("/profile/item-photo", { method: "DELETE", body: { url } }),
  uploadGalleryPhoto: (file) => upload("/profile/gallery-photo", file),
  releaseGalleryPhoto: (url) => request("/profile/gallery-photo", { method: "DELETE", body: { url } }),
}

/**
 * The owner's team dashboard: counts per joined member for the last `range` days (7, 30 or
 * 90), the team's totals and its visits day by day. Counts only, never who visited.
 */
export const teamDashboardApi = {
  get: (teamId, range = 30) => request(`/teams/${teamId}/dashboard?range=${range}`),
}

/**
 * Appointment requests and private feedback. The first group is the visitor's side on a
 * public profile (no sign-in; `token` is the one kept in their browser); the rest is the
 * owner's Requests page. A refusal carries the server's short code in `err.body.code`.
 */
export const requestsApi = {
  submitAppointment: (username, payload) =>
    request(`/appointments/public/${encodeURIComponent(username)}`, { method: "POST", body: payload, auth: false }),
  appointmentStatus: (username, token) =>
    request(`/appointments/public/${encodeURIComponent(username)}/${encodeURIComponent(token)}`, { auth: false }),
  /** `action` is "accept" or "decline" (a time the owner suggested) or "cancel". */
  answerAppointment: (username, token, action) =>
    request(`/appointments/public/${encodeURIComponent(username)}/${encodeURIComponent(token)}/${action}`, { method: "POST", auth: false }),
  submitFeedback: (username, payload) =>
    request(`/feedback/public/${encodeURIComponent(username)}`, { method: "POST", body: payload, auth: false }),

  /** { pending_appointments, unread_feedback, is_business, appointments_enabled, feedback_enabled } */
  summary: () => request("/appointments/summary"),
  /** { items, counts, business_name, is_business, enabled }; each item has its `group`. */
  appointments: () => request("/appointments"),
  /** `body` is { action: "confirm" | "decline" | "propose", proposed_at?, note? }. Resolves the updated request. */
  decideAppointment: (id, body) => request(`/appointments/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  removeAppointment: (id) => request(`/appointments/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** { items, unread_count, summary, summary_min, summary_days, is_business, enabled, meta } */
  feedback: (page = 1, limit = 20) => request(`/feedback?page=${page}&limit=${limit}`),
  markFeedbackRead: (id) => request(`/feedback/${encodeURIComponent(id)}/read`, { method: "PATCH" }),
  markAllFeedbackRead: () => request("/feedback/read-all", { method: "POST" }),
  removeFeedback: (id) => request(`/feedback/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** Shows feedback on the public profile or hides it. Refused (403 no_consent, 400 no_comment, 409 testimonial_limit) unless the customer allowed it. */
  publishFeedback: (id, published) => request(`/feedback/${encodeURIComponent(id)}/publish`, { method: "PATCH", body: { published } }),
}

/**
 * Custom inquiry forms: the visitor's side of a business's own form, and the owner's
 * Inquiries tab on the Requests page. A refusal carries the server's short code in
 * `err.body.code`; a refused submission also carries `err.body.errors` per question.
 */
export const formsApi = {
  /** `payload` is { name, contact, answers: { [question id]: value } }. */
  submitInquiry: (username, payload) =>
    request(`/inquiries/public/${encodeURIComponent(username)}`, { method: "POST", body: payload, auth: false }),

  /** { unread_inquiries } */
  summary: () => request("/inquiries/summary"),
  /** { items, unread_count, counts, all_count, is_business, enabled, meta }; `status` and `q` narrow the list. */
  inquiries: ({ page = 1, limit = 20, status = "", q = "" } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) })
    if (status) params.set("status", status)
    if (q) params.set("q", q)
    return request(`/inquiries?${params.toString()}`)
  },
  inquiry: (id) => request(`/inquiries/${encodeURIComponent(id)}`),
  /** `body` may carry status ("NEW" | "CONTACTED" | "CLOSED"), owner_note and is_read. Resolves the updated inquiry. */
  updateInquiry: (id, body) => request(`/inquiries/${encodeURIComponent(id)}`, { method: "PATCH", body }),
  removeInquiry: (id) => request(`/inquiries/${encodeURIComponent(id)}`, { method: "DELETE" }),
  markAllInquiriesRead: () => request("/inquiries/read-all", { method: "POST" }),
  /** { count, csv }: every inquiry as one CSV file, made on the server. */
  exportInquiries: () => request("/inquiries/export"),
}

/** Admin: the testimonials on one account's public card, and taking one down (never putting one up). */
export const adminFeedbackApi = {
  /** { items: [{ id, rating, comment, display_name, created_at, published_at }] } */
  published: (userId) => request(`/admin/feedback/published?user_id=${encodeURIComponent(userId)}`),
  unpublish: (id) => request(`/admin/feedback/${encodeURIComponent(id)}/unpublish`, { method: "PATCH" }),
}

/** Repeating an order, and ordering cards for a whole team. Prices always come from the server. */
export const reorderApi = {
  /** What the checkout needs to repeat one of the user's own orders: { reorderable, reason, design_config, quantity, delivery, outdated, changed, … }. No prices. */
  template: (orderId) => request(`/orders/${encodeURIComponent(orderId)}/reorder`),
}

export const teamOrdersApi = {
  /** { team_id, members: [{ member_id, quantity }], product_type, delivery_zone?, coupon_code?, use_credit? } → the quote plus `lines`. */
  quote: (payload) => request("/orders/team/quote", { method: "POST", body: payload }),
  /** Places one order for the listed members. Team owner only. Resolves the order. */
  create: (payload) => request("/orders/team", { method: "POST", body: payload }),
}

/** Referral code, credit balance and history of the signed-in user. Amounts are in paisa. */
export const rewardsApi = {
  get: () => request("/rewards"),
}

/** The admin panel's coupon codes. Amounts are in paisa. */
export const adminCouponsApi = {
  list: () => request("/admin/coupons"),
  create: (payload) => request("/admin/coupons", { method: "POST", body: payload }),
  /** { is_active?, note? }: the terms of a code cannot be changed after it is made. */
  update: (id, payload) => request(`/admin/coupons/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  /** Only a code that was never used. */
  remove: (id) => request(`/admin/coupons/${encodeURIComponent(id)}`, { method: "DELETE" }),
}

/**
 * The admin panel's accounts: one user's detail, role and status, store credit and
 * verifications. Amounts are in paisa. A refusal's message is ready to show as it is.
 */
export const adminUsersApi = {
  /** { username, email, password, role } with the same rules as public sign-up. */
  create: (payload) => request("/admin/users", { method: "POST", body: payload }),
  get: (id) => request(`/admin/users/${encodeURIComponent(id)}`),
  setStatus: (id, isActive) => request(`/admin/users/${encodeURIComponent(id)}/status`, { method: "PATCH", body: { is_active: isActive } }),
  /** `confirmation` is the acting admin's own { password } or, for a Google-only admin, { username }. */
  setRole: (id, role, confirmation) => request(`/admin/users/${encodeURIComponent(id)}/role`, { method: "PATCH", body: { role, ...confirmation } }),
  /** Turns two-step sign-in off for an account whose owner lost their device and recovery codes. Resolves { changed }. */
  resetTwoStep: (id, confirmation) => request(`/admin/users/${encodeURIComponent(id)}/two-step/reset`, { method: "POST", body: { ...confirmation } }),
  /** { balance, invited_count, rewarded_count, max_adjustment, items, meta } */
  credit: (id, page = 1) => request(`/admin/users/${encodeURIComponent(id)}/credit?page=${page}&limit=8`),
  /** { type: "ADD" | "DEDUCT", amount (paisa), note } → { balance, ... } */
  adjustCredit: (id, payload) => request(`/admin/users/${encodeURIComponent(id)}/credit/adjust`, { method: "POST", body: payload }),
  /** { items: [{ kind, subject, verified, pending_code, revoked_at }], checked_options } */
  verifications: (id) => request(`/admin/users/${encodeURIComponent(id)}/verification`),
  /** { kind: "WORK" | "STUDENT", checked, note } */
  grantVerification: (id, payload) => request(`/admin/users/${encodeURIComponent(id)}/verification/grant`, { method: "POST", body: payload }),
  revokeVerification: (id, kind) => request(`/admin/users/${encodeURIComponent(id)}/verification/${encodeURIComponent(kind)}`, { method: "DELETE" }),
}

/** The admin panel's team workspaces. */
export const adminTeamsApi = {
  /** { items, totals: { teams, by_plan }, meta } */
  list: ({ q = "", plan = "", page = 1 } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: "20" })
    if (q) params.set("q", q)
    if (plan) params.set("plan", plan)
    return request(`/admin/teams?${params}`)
  },
  get: (id) => request(`/admin/teams/${encodeURIComponent(id)}`),
  /** "STARTER" | "GROWTH" | "ENTERPRISE" → the team's detail. */
  setPlan: (id, plan) => request(`/admin/teams/${encodeURIComponent(id)}/plan`, { method: "PATCH", body: { plan } }),
  /** The team's real plan, by hand: { plan_id | null, expires_at | null, seat_limit | null, note, password | username } → the team's detail. */
  setTeamPlan: (id, payload) => request(`/admin/teams/${encodeURIComponent(id)}/team-plan`, { method: "PUT", body: payload }),
}

/* ── Admin order desk (Agent "Orders & Vendors") ─────────────────────────── */

/* Like request(), but keeps the whole answer: lists need `meta`, and some actions a `message`. */
async function requestFull(path, { method = "GET", body } = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: getHeaders(),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    // A validation answer names the field; its own sentence is more use than "Validation failed".
    const err = new Error(json.errors?.[0]?.message || json.message || `Request failed (${res.status})`)
    err.status = res.status
    err.body = json
    throw err
  }
  return json
}

const queryString = (params) => {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ""
}

/** The admin Orders page: paged list, counts, sending to a vendor, team artwork, CSV export. */
export const adminOrderDeskApi = {
  /** One page. `params`: page, q, status, payment_status, payment_method, queue. Resolves { data, meta }. */
  list: (params) => requestFull(`/admin/orders${queryString(params)}`),
  /** Counts over ALL orders: { by_status, queues }. */
  summary: () => request("/admin/orders/summary"),
  /** One order with everything its detail panel shows: customer, delivery, payments, price, refund, team, previews. */
  get: (orderId) => request(`/admin/orders/${encodeURIComponent(orderId)}`),
  setStatus: (orderId, status) => request(`/admin/orders/${encodeURIComponent(orderId)}/status`, { method: "PATCH", body: { status } }),
  /** Sends, moves or re-sends an order. Resolves { data: order, message, meta: { action, ... } }. */
  sendToVendor: (orderId, vendorId, notifyPreviousVendor = false) =>
    requestFull(`/admin/orders/${encodeURIComponent(orderId)}/send-to-vendor`, {
      method: "POST",
      body: { vendor_id: vendorId, notify_previous_vendor: notifyPreviousVendor },
    }),
  /**
   * Records a refund that was ALREADY sent by hand; moves no money. `amount` is paisa.
   * Resolves the updated order, with `refund_note` and `refunded_by_name`.
   */
  markRefunded: (orderId, payload) =>
    requestFull(`/admin/orders/${encodeURIComponent(orderId)}/mark-refunded`, { method: "POST", body: payload }).then((json) => json.data),
  /** Rejects an unreadable or wrong-amount bank transfer slip so the customer can upload a new one. */
  rejectProof: (orderId, payload) =>
    requestFull(`/admin/orders/${encodeURIComponent(orderId)}/reject-proof`, { method: "POST", body: payload }).then((json) => json.data),
  /** The print-ready PDF of a team order (replaces an earlier one). Resolves { data: order, message }. */
  uploadArtwork: async (orderId, file) => {
    const form = new FormData()
    form.append("file", file)
    const res = await fetch(`${API_URL}/admin/orders/${encodeURIComponent(orderId)}/print-file`, { method: "POST", headers: getHeaders(null), body: form })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json.message || `Upload failed (${res.status})`)
    return json
  },
  /** Every order matching the filters, as a CSV file. Resolves { blob, filename, rows, total, truncated }. */
  exportCsv: async (params) => {
    const res = await fetch(`${API_URL}/admin/orders/export.csv${queryString(params)}`, { headers: getHeaders(null) })
    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      throw new Error(json.errors?.[0]?.message || json.message || "The export could not be made.")
    }
    const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")
    return {
      blob: await res.blob(),
      filename: named ? named[1] : "qrcard-orders.csv",
      rows: Number(res.headers.get("X-Export-Rows")) || 0,
      total: Number(res.headers.get("X-Export-Total")) || 0,
      truncated: res.headers.get("X-Export-Truncated") === "1",
    }
  },
}

/** Print vendors. `list` is every vendor (active and blocked); `assignable` only those an order may be sent to. */
export const adminVendorsApi = {
  list: () => request("/admin/vendors"),
  assignable: () => request("/admin/vendors/assignable"),
  get: (id) => request(`/admin/vendors/${encodeURIComponent(id)}`),
  create: (payload) => requestFull("/admin/vendors", { method: "POST", body: payload }).then((json) => json.data),
  update: (id, payload) => requestFull(`/admin/vendors/${encodeURIComponent(id)}`, { method: "PUT", body: payload }).then((json) => json.data),
  block: (id) => request(`/admin/vendors/${encodeURIComponent(id)}`, { method: "DELETE" }),
  activate: (id) => request(`/admin/vendors/${encodeURIComponent(id)}`, { method: "PUT", body: { is_active: true } }),
}

/** The admin dashboard's numbers: users, orders by status, action queues and money. */
export const adminDashboardApi = {
  get: () => request("/admin/dashboard"),
}

/** Platform-wide analytics for the Admin Analytics page. */
export const adminAnalyticsApi = {
  /** `selection` is a quick range (7, 30 or 90 days) or `{ from, to }`: Nepal calendar days as YYYY-MM-DD, both included. */
  get: (selection = 30) =>
    request(
      selection && typeof selection === "object"
        ? `/admin/analytics?from=${encodeURIComponent(selection.from)}&to=${encodeURIComponent(selection.to)}`
        : `/admin/analytics?range=${encodeURIComponent(selection)}`,
    ),
}

/** Admin payment & settlement management: summary, online gateway attempts, and live provider rechecks. */
export const adminPaymentsApi = {
  summary: () => request("/admin/payments/summary"),
  attempts: (params) => requestFull(`/admin/payments/attempts${queryString(params)}`),
  recheckAttempt: (reference) =>
    requestFull(`/admin/payments/attempts/${encodeURIComponent(reference)}/recheck`, { method: "POST" }),
}

/* ── Plans for individual accounts (not team plans) ──────────────────────── */

/** The signed-in account's plan, its monthly allowances and use, and whether limits are applied. */
export const plansApi = {
  me: () => request("/plans/me"),
  /**
   * No sign-in: the entries of the landing page's pricing section, public fields only. Resolves
   * { plans, config }: an account plan carries its `limits` and `features`, and `config` lists
   * the rows of the comparison table ({ limits[{ key, kind, label, unit }], features[{ key, label }] }).
   */
  public: () => request("/plans/public", { auth: false }),
}

/**
 * Buying a plan (Plans & Billing). Amounts are worked out by the server; there is no
 * automatic renewal. A purchase is paid like a print order: startPayment answers with a form
 * to post (eSewa) or an address to open (Khalti); a bank transfer waits for its slip.
 */
export const planPurchasesApi = {
  /** { enforced, terms, current, plans[{ terms[], relation, limits, features }], config, methods, pending }. */
  quote: () => request("/plans/purchasable"),
  list: () => request("/plans/purchases"),
  /**
   * What a purchase would cost right now: { kind, list_amount, proration, coupon, credit, amount,
   * needs_payment, period, ... }. `payload` is { plan_id, months, billing_period?, coupon_code?, use_credit? }.
   * Nothing is stored or reserved.
   */
  price: (payload) => request("/plans/quote", { method: "POST", body: payload }),
  /** `payload` adds payment_method (unless nothing is left to pay) and expected_amount. A covered purchase comes back PAID (`completed`). */
  create: (payload) => request("/plans/purchases", { method: "POST", body: payload }),
  /** Ends the caller's own plan now. Nothing is refunded. */
  endNow: () => request("/plans/end-now", { method: "POST", body: { confirm: true } }),
  cancel: (id) => request(`/plans/purchases/${encodeURIComponent(id)}/cancel`, { method: "PATCH" }),
  uploadPaymentProof: (id, file) => upload(`/plans/purchases/${encodeURIComponent(id)}/payment-proof`, file),
  startPayment: (id, provider) => request("/payments/initiate", { method: "POST", body: { plan_purchase_id: id, provider } }),
  recheck: (id) => request("/payments/recheck", { method: "POST", body: { plan_purchase_id: id } }),
}

/** Admin: the plan purchases list, and checking bank transfers. */
export const adminPurchasesApi = {
  /** Resolves { data: purchases, meta, summary, enforced, stale_days }. */
  list: (params) => requestFull(`/admin/plan-purchases${queryString(params)}`),
  markPaid: (id) => requestFull(`/admin/plan-purchases/${encodeURIComponent(id)}/mark-paid`, { method: "POST" }).then((json) => json.data),
  rejectProof: (id, payload) => requestFull(`/admin/plan-purchases/${encodeURIComponent(id)}/reject-proof`, { method: "POST", body: payload }).then((json) => json.data),
  /** Records a refund: { amount (paisa), note, end_plan, password | username }. The money itself is sent outside the app. */
  refund: (id, payload) => requestFull(`/admin/plan-purchases/${encodeURIComponent(id)}/refund`, { method: "POST", body: payload }).then((json) => json.data),
}

/** Admin: plans, who is on them, assignment and the AI usage report. */
export const adminPlansApi = {
  list: () => request("/admin/plans"),
  create: (payload) => requestFull("/admin/plans", { method: "POST", body: payload }).then((json) => json.data),
  update: (id, payload) => requestFull(`/admin/plans/${encodeURIComponent(id)}`, { method: "PUT", body: payload }).then((json) => json.data),
  setDefault: (id) => request(`/admin/plans/${encodeURIComponent(id)}/default`, { method: "POST" }),
  setActive: (id, isActive) => request(`/admin/plans/${encodeURIComponent(id)}/active`, { method: "PATCH", body: { is_active: isActive } }),
  remove: (id) => request(`/admin/plans/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** The six landing page plans. Only when no plans exist. */
  createLandingPlans: () => request("/admin/plans/landing-seed", { method: "POST" }),
  /** `ids`: every plan id, in the order wanted. Resolves the new list. */
  reorder: (ids) => request("/admin/plans/reorder", { method: "PUT", body: { ids } }),
  usage: (period) => request(`/admin/plans/usage${queryString({ period })}`),
  /** Read-only: enforcement, payment methods set up or not, plans on sale, mail, warnings. No secret values. */
  readiness: () => request("/admin/plans/readiness"),
  userPlan: (userId) => request(`/admin/users/${encodeURIComponent(userId)}/plan`),
  assign: (userId, payload) => requestFull(`/admin/users/${encodeURIComponent(userId)}/plan`, { method: "PATCH", body: payload }).then((json) => json.data),
  assignMany: (payload) => requestFull("/admin/plans/assign", { method: "POST", body: payload }).then((json) => json.data),
}

/* ── Private details and the admin Users list (Agent "User filters") ─────── */

/** The owner's private date of birth and gender: saved at once, never part of the draft or of anything public. */
export const privateDetailsApi = {
  /** `payload`: { date_of_birth: "YYYY-MM-DD" | null, gender: "FEMALE" | "MALE" | "OTHER" | "UNDISCLOSED" | null }. Resolves the profile. */
  save: (payload) => request("/profile/private-details", { method: "PUT", body: payload }),
}

/** The admin Users page: one filtered page, the Audience counts and the CSV export. */
export const adminUserListApi = {
  /** `params`: the filters plus page, limit and sort. Resolves { data, meta }. */
  list: (params) => requestFull(`/admin/users${queryString(params)}`),
  /** Counts over the accounts matching the filters, the plans, and totals over every account. */
  facets: (params) => request(`/admin/users/facets${queryString(params)}`),
  /** Every account matching the filters, as a CSV file. Resolves { blob, filename, rows, total, truncated }. */
  exportCsv: async (params) => {
    const res = await fetch(`${API_URL}/admin/users/export.csv${queryString(params)}`, { headers: getHeaders(null) })
    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      throw new Error(json.errors?.[0]?.message || json.message || "The export could not be made.")
    }
    const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")
    return {
      blob: await res.blob(),
      filename: named ? named[1] : "qrcard-users.csv",
      rows: Number(res.headers.get("X-Export-Rows")) || 0,
      total: Number(res.headers.get("X-Export-Total")) || 0,
      truncated: res.headers.get("X-Export-Truncated") === "1",
    }
  },
}

/** The signed-in session itself (Settings → Security). */
export const sessionApi = {
  /** The account as the server knows it: { id, email, username, role, has_password, password_changed_at }. */
  me: () => request("/auth/me"),
  /** Ends every other session of the account. Resolves { token, kept_this_device }: `token` replaces this device's. */
  signOutOtherDevices: () => request("/auth/logout-all", { method: "POST", body: {} }),
}

/* ── The site's blog ─────────────────────────────────────────────────────── */

/** Published articles. No sign-in, and none is sent. */
export const blogApi = {
  /** Resolves { posts, page, page_size, total, has_more }: newest first, 10 a page, no bodies. */
  list: ({ page = 1, tag = "" } = {}) => request(`/blog${queryString({ page, tag })}`, { auth: false }),
  /** Resolves { tags: [{ tag, count }] }. */
  tags: () => request("/blog/tags", { auth: false }),
  /** Resolves { post, newer, older, image_prefixes }; a draft or an unknown slug rejects with status 404. */
  get: (slug) => request(`/blog/${encodeURIComponent(slug)}`, { auth: false }),
}

/** Admin: writing and publishing the blog. A refusal's message is ready to show as it is. */
export const adminBlogApi = {
  /** `params`: { status, q, page }. Resolves { posts, total, has_more, counts, image_prefixes }. */
  list: (params) => request(`/admin/blog${queryString(params)}`),
  /** Resolves { post, image_prefixes }. */
  get: (id) => request(`/admin/blog/${encodeURIComponent(id)}`),
  create: (payload) => request("/admin/blog", { method: "POST", body: payload }),
  update: (id, payload) => request(`/admin/blog/${encodeURIComponent(id)}`, { method: "PUT", body: payload }),
  publish: (id) => request(`/admin/blog/${encodeURIComponent(id)}/publish`, { method: "POST" }),
  unpublish: (id) => request(`/admin/blog/${encodeURIComponent(id)}/unpublish`, { method: "POST" }),
  remove: (id) => request(`/admin/blog/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** One image for a cover or the article. Resolves { url }. */
  uploadImage: (file) => upload("/admin/blog/images", file),
}

/* ── The site's Contact page ─────────────────────────────────────────────── */

export const siteContactApi = {
  /**
   * Sends a message to QRCard. Sent with the sign-in when this browser has one, so the team
   * can see which account wrote. Resolves { received, duplicate? }; a refusal carries
   * `status` and `body` (400 with the fields, 403 for the bot check, 429 for the rate limit).
   */
  send: (payload) => request("/site/contact", { method: "POST", body: payload, auth: hasAuthToken() }),
}

/** Admin: the inbox of messages sent from the Contact page. */
export const adminMessagesApi = {
  /** `{ status, topic, q, page }` → { messages, total, page, page_size, has_more, counts, notify }. */
  list: (params) => request(`/admin/site-messages${queryString(params)}`),
  /** { all, new, replied, closed, notify } */
  counts: () => request("/admin/site-messages/counts"),
  get: (id) => request(`/admin/site-messages/${encodeURIComponent(id)}`),
  /** `{ status?, admin_note? }` → the message as it is now. */
  update: (id, changes) => request(`/admin/site-messages/${encodeURIComponent(id)}`, { method: "PATCH", body: changes }),
  remove: (id) => request(`/admin/site-messages/${encodeURIComponent(id)}`, { method: "DELETE" }),
}

/**
 * Queue tokens (the `queues` API). The first block is the owner's console; the `public…`,
 * `join`, `ticket` and `leave` calls are the visitor's and carry no sign-in.
 */
export const queuesApi = {
  /** { is_business, username, max_queues, queues: [{ id, name, is_open, note, minutes_per_person, max_waiting, waiting, now_serving }] } */
  list: () => request("/queues"),
  create: (payload) => request("/queues", { method: "POST", body: payload }),
  /** The console: { queue, day, current, waiting, skipped, next, served, total }. */
  state: (id) => request(`/queues/${encodeURIComponent(id)}`),
  update: (id, payload) => request(`/queues/${encodeURIComponent(id)}`, { method: "PATCH", body: payload }),
  remove: (id) => request(`/queues/${encodeURIComponent(id)}`, { method: "DELETE" }),
  addPerson: (id, payload) => request(`/queues/${encodeURIComponent(id)}/tickets`, { method: "POST", body: payload }),
  /** `body` is { action, current?, ticket_id?, steps? }. Resolves the new console state plus `called` and `undo`. */
  act: (id, body) => request(`/queues/${encodeURIComponent(id)}/action`, { method: "POST", body }),

  /** { queues: [...] }: the open queues of a business, as numbers and counts. */
  publicStatus: (username) => request(`/queues/public/${encodeURIComponent(username)}`, { auth: false }),
  join: (username, queueId, payload) =>
    request(`/queues/public/${encodeURIComponent(username)}/${encodeURIComponent(queueId)}/join`, { method: "POST", body: payload, auth: false }),
  ticket: (token) => request(`/queues/public/ticket/${encodeURIComponent(token)}`, { auth: false }),
  leave: (token) => request(`/queues/public/ticket/${encodeURIComponent(token)}/leave`, { method: "POST", auth: false }),
}

/** "Save to My QRCard": keeping someone's public card in the signed-in person's own contacts. */
export const savedCardsApi = {
  /** The card as any visitor is sent it (public fields only). */
  card: (username) => request(`/profile/public/${encodeURIComponent(username)}`, { auth: false }),
  /** { username, met_at?, note? } → { already, contact } */
  save: (payload) => request("/contacts/save-card", { method: "POST", body: payload }),
}

/**
 * Signing in with a mobile number and an SMS code. `phone` is always the stored form
 * (+9779XXXXXXXXX). The "request" calls resolve { phone, expires_at, resend_after, dev_note? }
 * and never the code; a refusal carries `body.code` and, for a limit, `body.retry_after`.
 */
export const phoneAuthApi = {
  requestLogin: (phone, recaptchaToken) =>
    request("/auth/login/phone/request-otp", { method: "POST", auth: false, body: { phone, recaptchaToken } }),
  /** Resolves { token, user }. */
  verifyLogin: (phone, otp) =>
    request("/auth/login/phone/verify-otp", { method: "POST", auth: false, body: { phone, otp } }),
  /** `password` is optional: leave it out for an account that signs in with a code every time. */
  requestSignup: ({ phone, username, password }, recaptchaToken) =>
    request("/auth/register/phone/request-otp", { method: "POST", auth: false, body: { phone, username, password: password || undefined, recaptchaToken } }),
  /** Resolves { token, user }. `ref` is the referral code kept by the Register page, if any. */
  verifySignup: (phone, otp, ref) =>
    request("/auth/register/phone/verify-otp", { method: "POST", auth: false, body: { phone, otp, ref: ref || undefined } }),
  /** "Forgot password" for an account with a mobile number: the reset code goes by SMS. */
  requestReset: (phone, recaptchaToken) =>
    request("/auth/forgot-password", { method: "POST", auth: false, body: { phone, recaptchaToken } }),
  /** The number on the signed-in account: a code goes to the NEW number. */
  requestLink: (phone) => request("/auth/phone/request-otp", { method: "POST", body: { phone } }),
  /** Resolves { phone, phone_masked, phone_verified_at, change: "added" | "changed" }. */
  verifyLink: (phone, otp) => request("/auth/phone/verify-otp", { method: "POST", body: { phone, otp } }),
  /** Refused (409 LAST_SIGN_IN_METHOD) when the account has no email address. */
  remove: () => request("/auth/phone", { method: "DELETE" }),
}

/**
 * Usernames (Backend/src/utils/identity.js). Public: whether a name can be taken, by the same
 * check sign-up makes. Resolves { available: true, username } or { available: false, reason, message }
 * with reason "taken" | "reserved" | "characters" | "too_short" | "too_long" | "underscores" | "digits" | "empty".
 */
export const identityApi = {
  usernameAvailable: (username) => request(`/auth/username-available?username=${encodeURIComponent(username)}`, { auth: false }),
}

/**
 * Signing up with an email address (Backend/src/modules/auth/auth.signup.service.js). The
 * Register form asks for a confirmation link; the page that link opens POSTs its token. None
 * of these returns a session: the account signs in afterwards.
 */
export const signupApi = {
  /** A new link for a sign-up that is waiting. The answer is the same whether or not one is. */
  resendLink: (email, ref) =>
    request("/auth/register/resend-link", { method: "POST", auth: false, body: { email, ref: ref || undefined } }),
  /** What the link would create: { email, username, expires_at }. Creates nothing. */
  preview: (token) => request("/auth/register/link-preview", { method: "POST", auth: false, body: { token } }),
  /** Creates the account. Resolves { email } only. */
  confirm: (token, ref) =>
    request("/auth/register/confirm", { method: "POST", auth: false, body: { token, ref: ref || undefined } }),
  /** The signed-in account answered the plan chooser (chose Free, skipped, or started paying). */
  planPromptDone: () => request("/auth/plan-prompt-done", { method: "POST", body: {} }),
}

/* ── Order history and the admin audit log (Agent "Admin ops") ───────────── */

/** An order's history lines. */
export const orderHistoryApi = {
  /** The PUBLIC lines of one of the caller's own orders, oldest first: [{ id, kind, code, status, at, by, data, note, reconstructed }]. */
  mine: (orderId) => request(`/orders/${encodeURIComponent(orderId)}/events`),
  /** Admin: every line, with who did it: [{ id, kind, code, status, summary, detail, actor_type, actor_name, is_public, reconstructed, at }]. */
  all: (orderId) => request(`/admin/orders/${encodeURIComponent(orderId)}/events`),
  /** Admin: adds a note (`{ text, is_public }`, private unless is_public is true). Resolves every line again. */
  addNote: (orderId, payload) => request(`/admin/orders/${encodeURIComponent(orderId)}/notes`, { method: "POST", body: payload }),
}

/** Admin: the audit log. Read-only: there is nothing here that changes a line. */
export const adminAuditApi = {
  /** One page, newest first. `params`: page, limit, actor, action, target_type, target_id, from, to, q. Resolves { data, meta }. */
  list: (params) => requestFull(`/admin/audit-log${queryString(params)}`),
  /** { actions, target_types, actors: [{ id, email }] } for the filters. */
  facets: () => request("/admin/audit-log/facets"),
  /** One line with its `detail`. */
  get: (id) => request(`/admin/audit-log/${encodeURIComponent(id)}`),
  /** Every line matching the filters, as a CSV file. Resolves { blob, filename, rows, total, truncated }. */
  exportCsv: async (params) => {
    const res = await fetch(`${API_URL}/admin/audit-log/export.csv${queryString(params)}`, { headers: getHeaders(null) })
    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      throw new Error(json.errors?.[0]?.message || json.message || "The export could not be made.")
    }
    const named = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "")
    return {
      blob: await res.blob(),
      filename: named ? named[1] : "qrcard-audit-log.csv",
      rows: Number(res.headers.get("X-Export-Rows")) || 0,
      total: Number(res.headers.get("X-Export-Total")) || 0,
      truncated: res.headers.get("X-Export-Truncated") === "1",
    }
  },
}

/** The public ID check (Verified Staff / student ID): the check itself, the owner's settings, the member's own ID. */
export const idCheckApi = {
  /** Public. Resolves the record, or throws with status 404 (no record) or 429 (too many checks). */
  check: (code) => request(`/teams/verify/${encodeURIComponent(code)}`, { auth: false }),
  /** The signed-in member's own ID with its code and QR, or null when they are in no team. */
  mine: () => request("/teams/membership/id"),
  /** Owner: { kind, public_verify, show_member_no, hide_former, verified, members }. */
  get: (teamId) => request(`/teams/${teamId}/verify`),
  update: (teamId, payload) => request(`/teams/${teamId}/verify`, { method: "PATCH", body: payload }),
  /** Owner: one last valid day ("YYYY-MM-DD", or null for none) for every member. */
  setValidity: (teamId, validUntil) => request(`/teams/${teamId}/verify/validity`, { method: "POST", body: { valid_until: validUntil } }),
  updateMember: (teamId, memberId, payload) => request(`/teams/${teamId}/verify/members/${memberId}`, { method: "PATCH", body: payload }),
  /** Owner: a new code for one member. The old one stops working at once. */
  regenerate: (teamId, memberId) => request(`/teams/${teamId}/verify/members/${memberId}/regenerate`, { method: "POST" }),
  /** Owner: one member's ID as a card shows it, with its QR. */
  card: (teamId, memberId) => request(`/teams/${teamId}/verify/members/${memberId}/card`),
}

/**
 * Account security (Backend/src/modules/account): two-step sign-in, changing the email
 * address or the username, downloading the account's data, and the stored language.
 * Every change sends the current password (and `code` when two-step sign-in is on) with it.
 */
export const accountApi = {
  /** { enabled, enabled_at, recovery_codes_left, has_password, is_admin, recommended, required } */
  twoStep: () => request("/auth/2fa"),
  /** Resolves { secret, otpauth_uri, account }: shown once, never stored by the page. */
  twoStepSetup: (password) => request("/auth/2fa/setup", { method: "POST", body: { password } }),
  /** Resolves { recovery_codes, token }: `token` replaces this device's session. */
  twoStepEnable: (code) => request("/auth/2fa/enable", { method: "POST", body: { code } }),
  twoStepDisable: (proof) => request("/auth/2fa/disable", { method: "POST", body: proof }),
  recoveryCodes: (proof) => request("/auth/2fa/recovery-codes", { method: "POST", body: proof }),
  /** The code step of a sign-in. Resolves { token, user }. */
  twoStepVerify: (challenge, code) => request("/auth/2fa/verify", { method: "POST", auth: false, body: { challenge, code } }),

  emailChange: () => request("/auth/email-change"),
  requestEmailChange: (payload) => request("/auth/email-change", { method: "POST", body: payload }),
  resendEmailChange: () => request("/auth/email-change/resend", { method: "POST", body: {} }),
  cancelEmailChange: () => request("/auth/email-change", { method: "DELETE" }),
  previewEmailChange: (token) => request("/auth/email-change/preview", { method: "POST", auth: false, body: { token } }),
  confirmEmailChange: (token) => request("/auth/email-change/confirm", { method: "POST", auth: false, body: { token } }),

  /** Resolves a Blob (the JSON file). Refusals throw like every other request. */
  exportData: async (proof) => {
    const res = await fetch(`${API_URL}/auth/export`, { method: "POST", headers: getHeaders(), body: JSON.stringify(proof) })
    if (!res.ok) {
      const json = await res.json().catch(() => ({}))
      throw failure(json, res.status, `Request failed (${res.status})`)
    }
    return res.blob()
  },

  /** Stores the language the signed-in person reads, for emails, SMS and receipts. Never throws. */
  setLanguage: (language) => request("/auth/language", { method: "PUT", body: { language } }).catch(() => null),
}
