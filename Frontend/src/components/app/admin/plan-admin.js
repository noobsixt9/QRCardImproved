/* Helpers for the admin Plans page and the Plan section of the user sheet (plans for individual accounts). English only. */

export const MAX_COUNTER = 100000
export const MAX_OPEN_CAP = 1000

/** The largest number a limit accepts: the product's own ceiling for a capped one. */
export const limitMax = (limit) => (limit.kind === "counter" ? MAX_COUNTER : limit.ceiling ?? MAX_OPEN_CAP)

/** What an empty limit means, in words. */
export const emptyLimitText = (limit) =>
  limit.kind === "counter" ? "No limit" : limit.ceiling === null ? "No limit" : `${limit.ceiling} (the most the product allows)`

/** One resolved limit as it reads on a plan card: "10 bios per month", "No limit", "Up to 8 photos". */
export function limitText(limit, value) {
  if (value === null || value === undefined) return "No limit"
  if (limit.kind === "counter") return `${value.toLocaleString("en-US")} ${limit.unit}`
  return `Up to ${value} ${limit.unit}`
}

const rupeesText = (paisa) => (paisa ? String(paisa / 100) : "")

/** The landing page text limits, used until the server's own (`config.marketing_max`) have loaded. */
export const MARKETING_MAX = { name: 60, description: 160, feature: 80, features: 8, cta: 40, href: 120 }

export const NO_BADGE = "none" // the select's value for "no badge"
export const CUSTOM_TARGET = "custom" // the select's value for "another in-app path"

/** A path inside the app: one leading "/", then ordinary path, query and fragment characters. The server checks the same. */
const IN_APP_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%]*$/
export const isInAppPath = (value) => typeof value === "string" && value.length <= MARKETING_MAX.href && IN_APP_PATH.test(value)

export const isAccountKind = (kind) => kind === "ACCOUNT"

/** The dialog's form for a new entry of `kind`, or for editing `plan`. Numbers are kept as typed text. */
export function planForm(config, plan, kind = "ACCOUNT") {
  const limits = {}
  for (const limit of config.limits) {
    const stored = plan?.limits?.[limit.key]
    const set = Number.isInteger(stored)
    limits[limit.key] = { unlimited: !set, value: set ? String(stored) : "" }
  }
  const features = {}
  for (const feature of config.features) features[feature.key] = plan ? plan.resolved_features?.[feature.key] !== false : true
  const m = plan?.marketing || {}
  const href = m.cta_href || ""
  const listed = (config.cta_targets || []).some((target) => target.href === href)
  return {
    key: plan?.key || "",
    name: plan?.name || "",
    description: plan?.description || "",
    price_monthly: rupeesText(plan?.price_monthly),
    price_yearly: rupeesText(plan?.price_yearly),
    limits,
    features,
    kind: plan?.kind || kind,
    billing: plan?.billing || (kind === "PRODUCT" ? "ONE_TIME" : kind === "TEAM" ? "PER_MEMBER" : "MONTHLY"),
    badge: plan?.badge || NO_BADGE,
    show_on_landing: plan ? Boolean(plan.show_on_landing) : !isAccountKind(kind),
    sort_order: plan ? String(plan.sort_order) : "",
    name_ne: m.name_ne || "",
    description_ne: m.description_ne || "",
    features_en: [...(m.features_en || [])],
    features_ne: [...(m.features_ne || [])],
    cta_en: m.cta_en || "",
    cta_ne: m.cta_ne || "",
    // "" = no target chosen: the button then leads to sign-up.
    cta_href: href || "/register",
    cta_custom: Boolean(href) && !listed,
  }
}

/** Rupees as typed → paisa, 0 for empty, or null when it is not an amount. */
export function priceToPaisa(text) {
  const clean = String(text || "").trim().replace(/,/g, "")
  if (!clean) return 0
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(clean)) return null
  return Math.round(Number(clean) * 100)
}

const KEY = /^[A-Z][A-Z0-9_]{1,23}$/
const tidyLines = (lines) => lines.map((line) => line.trim()).filter(Boolean)

/** Checks the form. Returns { errors } or { payload } ready for the API. */
export function checkPlanForm(form, config, { editing }) {
  const max = config.marketing_max || MARKETING_MAX
  const errors = {}
  const key = form.key.trim().toUpperCase()
  const name = form.name.trim()
  const account = isAccountKind(form.kind)
  if (!editing && !KEY.test(key)) errors.key = "2 to 24 letters, digits or underscores, starting with a letter."
  if (!name) errors.name = "Give it a name."
  if (form.description.trim().length > max.description) errors.description = `At most ${max.description} characters.`
  if (form.description_ne.trim().length > max.description) errors.description_ne = `At most ${max.description} characters.`

  // The dialog disables the price boxes a billing does not use, and what they held is not sent:
  // Free and Custom carry no figure, and only monthly and per-member billing have an annual one.
  const priced = form.billing !== "FREE" && form.billing !== "CUSTOM"
  const recurring = form.billing === "MONTHLY" || form.billing === "PER_MEMBER"
  const monthly = priced ? priceToPaisa(form.price_monthly) : 0
  const yearly = recurring ? priceToPaisa(form.price_yearly) : 0
  if (monthly === null) errors.price_monthly = "Enter an amount in rupees, or leave it empty."
  if (yearly === null) errors.price_yearly = "Enter an amount in rupees, or leave it empty."

  const order = form.sort_order.trim()
  if (order && (!/^\d{1,3}$/.test(order))) errors.sort_order = "A whole number from 0 to 999."

  const limits = {}
  if (account) {
    for (const limit of config.limits) {
      const field = form.limits[limit.key]
      if (field.unlimited) continue
      const text = field.value.trim()
      const top = limitMax(limit)
      if (!/^\d+$/.test(text)) errors[`limit.${limit.key}`] = "Enter a whole number, or switch the limit off."
      else if (Number(text) > top) {
        errors[`limit.${limit.key}`] = limit.kind === "cap" && limit.ceiling !== null
          ? `At most ${top}: that is the most the product allows.`
          : `At most ${top.toLocaleString("en-US")}.`
      } else limits[limit.key] = Number(text)
    }
  }

  for (const lang of ["en", "ne"]) {
    const lines = tidyLines(form[`features_${lang}`])
    if (lines.length > max.features) errors[`features_${lang}`] = `At most ${max.features} lines.`
    else if (lines.some((line) => line.length > max.feature)) errors[`features_${lang}`] = `Each line can be at most ${max.feature} characters.`
  }
  const href = form.cta_href.trim()
  if (!isInAppPath(href)) errors.cta_href = 'An in-app path that starts with a single "/", such as /register. Outside links are not allowed.'
  if (Object.keys(errors).length) return { errors }

  const payload = {
    name,
    description: form.description.trim() || null,
    price_monthly: monthly,
    price_yearly: yearly,
    kind: form.kind,
    billing: form.billing,
    badge: form.badge === NO_BADGE ? null : form.badge,
    show_on_landing: form.show_on_landing,
    limits: account ? limits : {},
    features: account ? { ...form.features } : {},
    marketing: {
      name_ne: form.name_ne.trim(),
      description_ne: form.description_ne.trim(),
      features_en: tidyLines(form.features_en),
      features_ne: tidyLines(form.features_ne),
      cta_en: form.cta_en.trim(),
      cta_ne: form.cta_ne.trim(),
      cta_href: href,
    },
  }
  if (order) payload.sort_order = Number(order)
  if (!editing) payload.key = key
  return { payload }
}

/**
 * The form as the landing page would receive it (the public endpoint's shape), for the live
 * preview. Prices that are not amounts yet read as 0.
 */
export function previewPlan(form) {
  return {
    key: form.key || "PREVIEW",
    kind: form.kind,
    billing: form.billing,
    name: form.name.trim() || "Plan Name",
    description: form.description.trim(),
    price_monthly: form.billing === "FREE" || form.billing === "CUSTOM" ? 0 : priceToPaisa(form.price_monthly) || 0,
    price_yearly: form.billing === "MONTHLY" || form.billing === "PER_MEMBER" ? priceToPaisa(form.price_yearly) || 0 : 0,
    badge: form.badge === NO_BADGE ? null : form.badge,
    marketing: {
      name_ne: form.name_ne.trim(),
      description_ne: form.description_ne.trim(),
      features_en: tidyLines(form.features_en),
      features_ne: tidyLines(form.features_ne),
      cta_en: form.cta_en.trim(),
      cta_ne: form.cta_ne.trim(),
      cta_href: form.cta_href.trim(),
    },
  }
}

/* ── Order ────────────────────────────────────────────────────────────────── */

/**
 * Moves one plan a step up (-1) or down (+1) among the plans on screen and returns the id of
 * EVERY plan in its new order, or null when it cannot move. `all` is every plan in its current
 * order; `shown` is the subset on screen (a kind filter), in the same order. The plan swaps
 * places with its neighbour on screen; plans that are not on screen keep their places.
 */
export function movedOrder(all, shown, id, step) {
  const at = shown.findIndex((plan) => plan.id === id)
  const other = shown[at + step]
  if (at === -1 || !other) return null
  const ids = all.map((plan) => plan.id)
  const from = ids.indexOf(id)
  const to = ids.indexOf(other.id)
  if (from === -1 || to === -1) return null
  ids[from] = other.id
  ids[to] = id
  return ids
}

/** "All" plus one filter per kind that the server knows, each with how many entries it has. */
export function kindFilters(kinds, plans) {
  return [
    { value: "ALL", label: "All", count: plans.length },
    ...kinds.map((kind) => ({ value: kind.key, label: kind.plural, count: plans.filter((plan) => plan.kind === kind.key).length })),
  ]
}

/** How an entry's price reads on a card in the admin list. */
export function priceSummary(plan, billings) {
  const rs = (paisa) => `Rs. ${(paisa / 100).toLocaleString("en-US")}`
  const wording = billings.find((b) => b.key === plan.billing)?.label || plan.billing
  if (plan.billing === "CUSTOM") return { main: "Custom", note: "No figure is shown" }
  if (plan.billing === "FREE") return { main: "Rs. 0", note: wording }
  const recurring = plan.billing === "MONTHLY" || plan.billing === "PER_MEMBER"
  const per = plan.billing === "PER_MEMBER" ? " per member" : ""
  if (!recurring) return { main: plan.price_monthly > 0 ? rs(plan.price_monthly) : "No price set", note: wording }
  return {
    main: plan.price_monthly > 0 ? `${rs(plan.price_monthly)}${per} / month` : "No price set",
    note: plan.price_yearly > 0 && plan.price_yearly !== plan.price_monthly ? `${rs(plan.price_yearly)}${per} / month when billed annually` : "No annual figure",
  }
}

/** Which form field a server refusal belongs to, if it names one. */
export function planErrorField(err) {
  if (err?.body?.code === "KEY_TAKEN") return "key"
  const field = err?.body?.errors?.[0]?.field || ""
  if (field.startsWith("limits.")) return `limit.${field.slice(7)}`
  if (err?.body?.code === "FREE_HAS_PRICE") return "price_monthly"
  if (field.startsWith("marketing.features_")) return field.slice(10, 21)
  if (field.startsWith("marketing.")) return field.slice(10)
  return ["key", "name", "description", "price_monthly", "price_yearly", "sort_order"].includes(field) ? field : ""
}

/** Why an account is on its effective plan, for the user sheet. */
export function planReasonText(view) {
  const { effective, assigned } = view
  if (effective.source === "assigned") return "Assigned"
  const fallback = effective.source === "fallback"
  const landed = fallback ? "no limits" : "default plan"
  if (effective.reason === "expired") return `${assigned?.name || "Assigned plan"} expired · ${landed}`
  if (effective.reason === "inactive") return `${assigned?.name || "Assigned plan"} inactive · ${landed}`
  return fallback ? "No plan, no limits" : "Default plan"
}

/* ── Months (Nepal calendar months, as the server counts them) ────────────── */

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

/** "2026-11" → "November 2026". */
export function periodLabel(period) {
  const [year, month] = String(period || "").split("-").map(Number)
  return MONTHS[month - 1] ? `${MONTHS[month - 1]} ${year}` : String(period || "")
}

/** `current` and the `count - 1` months before it, newest first. */
export function recentPeriods(current, count = 12) {
  const [year, month] = String(current || "").split("-").map(Number)
  if (!year || !month) return []
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(Date.UTC(year, month - 1 - i, 1))
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
  })
}

const NEPAL_DATE = { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kathmandu" }

/** A moment as its date in Nepal: "1 December 2026". */
export const nepalDate = (value) => (value ? new Date(value).toLocaleDateString("en-GB", NEPAL_DATE) : "—")

/** A date input's value ("2026-12-31") → the last moment of that day in Nepal, as an ISO string. Null when empty. */
export const endOfNepalDay = (dateText) => (dateText ? new Date(`${dateText}T23:59:59+05:45`).toISOString() : null)

/** An ISO moment → the date input value of its day in Nepal. */
export const nepalDateInput = (value) =>
  (value ? new Date(new Date(value).getTime() + (5 * 60 + 45) * 60000).toISOString().slice(0, 10) : "")

/** Today's date in Nepal, as a date input value (the earliest expiry that is still in the future). */
export const todayInNepal = () => nepalDateInput(new Date())

export const accountName = (user) => user.full_name || (user.username ? `@${user.username}` : "Deleted account")
