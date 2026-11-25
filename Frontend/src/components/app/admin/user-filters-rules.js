/*
 * The admin Users page: its filters as they live in the page address, as the API takes
 * them and as words on the screen. English only. The server does all the filtering
 * (Backend admin.users.filters.js); nothing here looks at the loaded rows.
 */

export const PAGE_SIZE = 20

/** The most rows one CSV export holds (the server's own cap). */
export const EXPORT_MAX_ROWS = 10000

export const MIN_AGE = 13
export const MAX_AGE = 120
const TEXT_MAX = 100

const ANY = "all"
const option = (value, label) => ({ value, label })

export const PROFILE_TYPE_OPTIONS = [option(ANY, "Any Profile Type"), option("PERSONAL", "Personal"), option("BUSINESS", "Business"), option("STUDENT", "Student")]
export const GENDER_OPTIONS = [
  option(ANY, "Any Gender"), option("FEMALE", "Female"), option("MALE", "Male"), option("OTHER", "Other"),
  option("UNDISCLOSED", "Prefer Not to Say"), option("NOT_GIVEN", "Not Given"),
]
export const ROLE_OPTIONS = [option(ANY, "Any Role"), option("USER", "Users"), option("ADMIN", "Admins")]
export const STATUS_OPTIONS = [option(ANY, "Any Status"), option("active", "Active"), option("deactivated", "Deactivated")]
export const EMAIL_OPTIONS = [option(ANY, "Email: Any"), option("yes", "Email Verified"), option("no", "Email Not Verified")]
export const BADGE_OPTIONS = [option(ANY, "Badge: Any"), option("yes", "Has a Verified Badge"), option("no", "No Verified Badge")]
export const OPEN_OPTIONS = [option(ANY, "Open to Work: Any"), option("yes", "Open to Work"), option("no", "Not Open to Work")]
export const ORDER_OPTIONS = [option(ANY, "Orders: Any"), option("yes", "Has Placed an Order"), option("no", "No Orders Yet")]
export const TEAM_OPTIONS = [option(ANY, "Team: Any"), option("in", "In a Team"), option("none", "Not in a Team")]
export const SORT_OPTIONS = [option("newest", "Newest First"), option("oldest", "Oldest First"), option("name", "Name (A to Z)")]

/** The plans a filter can name: the server's list, with "Default / None" for accounts on no plan of their own. */
export const planOptions = (plans = []) => [
  option(ANY, "Any Plan"),
  option("default", "Default / None"),
  ...plans.map((plan) => option(plan.id, plan.is_active === false ? `${plan.name} (Inactive)` : plan.name)),
]

/** Each filter: its name in the address and the API, and how it is read from the address. */
const TEXT_KEYS = ["q", "profession", "company", "city"]
const CHOICE_KEYS = {
  profile_type: PROFILE_TYPE_OPTIONS, gender: GENDER_OPTIONS, role: ROLE_OPTIONS, status: STATUS_OPTIONS,
  email_verified: EMAIL_OPTIONS, badge: BADGE_OPTIONS, open_to_work: OPEN_OPTIONS, has_order: ORDER_OPTIONS, team: TEAM_OPTIONS,
}
const AGE_KEYS = ["age_min", "age_max"]
const DAY_KEYS = ["joined_from", "joined_to"]
export const FILTER_KEYS = [...TEXT_KEYS, ...Object.keys(CHOICE_KEYS), ...AGE_KEYS, "plan", ...DAY_KEYS]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isRealDay = (text) => DAY.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text

const pick = (options, value) => {
  const wanted = String(value || "")
  const found = options.find((item) => item.value !== ANY && item.value.toLowerCase() === wanted.toLowerCase())
  return found ? found.value : ANY
}

const readAge = (value) => {
  const number = Number.parseInt(String(value || ""), 10)
  return /^\d{1,3}$/.test(String(value || "").trim()) && number >= MIN_AGE && number <= MAX_AGE ? String(number) : ""
}

/**
 * The filters named in the page address, e.g. /admin-users?gender=FEMALE&age_min=18&page=2.
 * Anything not understood reads as "no filter", so a mistyped or old link still opens the page.
 * Text and number filters are strings ("" when unset); choices are their value or "all".
 */
export function filtersFromParams(params) {
  const filters = {}
  for (const key of TEXT_KEYS) filters[key] = (params.get(key) || "").slice(0, TEXT_MAX)
  for (const [key, options] of Object.entries(CHOICE_KEYS)) filters[key] = pick(options, params.get(key))
  for (const key of AGE_KEYS) filters[key] = readAge(params.get(key))
  if (filters.age_min && filters.age_max && Number(filters.age_min) > Number(filters.age_max)) filters.age_max = ""
  const plan = String(params.get("plan") || "").trim().toLowerCase()
  filters.plan = plan === "default" || UUID.test(plan) ? plan : ANY
  for (const key of DAY_KEYS) filters[key] = isRealDay(params.get(key) || "") ? params.get(key) : ""
  if (filters.joined_from && filters.joined_to && filters.joined_from > filters.joined_to) filters.joined_to = ""
  filters.sort = pick(SORT_OPTIONS, params.get("sort")) === ANY ? "newest" : pick(SORT_OPTIONS, params.get("sort"))
  const page = Number.parseInt(params.get("page") || "1", 10)
  filters.page = Number.isInteger(page) && page > 0 ? page : 1
  return filters
}

const isSet = (value) => value !== undefined && value !== null && String(value).trim() !== "" && value !== ANY

/** The filters as the API takes them (no page or sort: the list adds those, the export has none). */
export function apiFilters(filters) {
  const out = {}
  for (const key of FILTER_KEYS) if (isSet(filters[key])) out[key] = String(filters[key]).trim()
  return out
}

/** The page address for a set of filters: only what differs from "show everyone, newest first". */
export function paramsFromFilters(filters) {
  const params = apiFilters(filters)
  if (filters.sort && filters.sort !== "newest") params.sort = filters.sort
  if (filters.page > 1) params.page = String(filters.page)
  return params
}

/** A stable text for one request, so a hook can tell when the filters really changed. */
export const requestKey = (filters) => JSON.stringify({ ...apiFilters(filters), sort: filters.sort, page: filters.page, limit: PAGE_SIZE })

export const hasFilters = (filters) => FILTER_KEYS.some((key) => isSet(filters[key]))

/** True while an age bound is set: accounts with no date of birth are then left out. */
export const hasAgeFilter = (filters) => isSet(filters.age_min) || isSet(filters.age_max)

/** What "no filter" looks like, for Clear All. The sort is kept. */
export const CLEARED = {
  ...Object.fromEntries(TEXT_KEYS.map((key) => [key, ""])),
  ...Object.fromEntries(Object.keys(CHOICE_KEYS).map((key) => [key, ANY])),
  age_min: "", age_max: "", plan: ANY, joined_from: "", joined_to: "",
}

const labelOf = (options, value) => options.find((item) => item.value === value)?.label || value

/**
 * The filters in use as short labels, each with the change that removes it:
 * [{ key, label, clear }]. `plans` is the server's plan list, for a plan's name.
 */
export function activeFilterChips(filters, plans = []) {
  const chips = []
  const add = (key, label, clear) => chips.push({ key, label, clear })
  if (isSet(filters.q)) add("q", `Search: ${filters.q}`, { q: "" })
  if (isSet(filters.profession)) add("profession", `Profession: ${filters.profession}`, { profession: "" })
  if (isSet(filters.company)) add("company", `Company: ${filters.company}`, { company: "" })
  if (isSet(filters.city)) add("city", `City/Address: ${filters.city}`, { city: "" })
  for (const [key, options] of Object.entries(CHOICE_KEYS)) {
    if (!isSet(filters[key])) continue
    const label = labelOf(options, filters[key])
    add(key, key === "gender" ? `Gender: ${label}` : label, { [key]: ANY })
  }
  if (isSet(filters.age_min) || isSet(filters.age_max)) {
    const label = isSet(filters.age_min) && isSet(filters.age_max)
      ? (filters.age_min === filters.age_max ? `Age ${filters.age_min}` : `Age ${filters.age_min} to ${filters.age_max}`)
      : isSet(filters.age_min) ? `Age ${filters.age_min} or Older` : `Age ${filters.age_max} or Younger`
    add("age", label, { age_min: "", age_max: "" })
  }
  if (isSet(filters.plan)) add("plan", `Plan: ${labelOf(planOptions(plans), filters.plan) === filters.plan ? "Selected Plan" : labelOf(planOptions(plans), filters.plan)}`, { plan: ANY })
  if (isSet(filters.joined_from) || isSet(filters.joined_to)) {
    const label = isSet(filters.joined_from) && isSet(filters.joined_to)
      ? `Joined ${filters.joined_from} to ${filters.joined_to}`
      : isSet(filters.joined_from) ? `Joined From ${filters.joined_from}` : `Joined Until ${filters.joined_to}`
    add("joined", label, { joined_from: "", joined_to: "" })
  }
  return chips
}

/**
 * Checks the typed (not yet applied) text filters. Resolves { errors, values }: `errors` has
 * a sentence per wrong field; `values` is what to apply when there are none.
 */
export function checkTypedFilters(draft) {
  const errors = {}
  const values = {}
  for (const key of ["profession", "company", "city"]) values[key] = String(draft[key] || "").trim().slice(0, TEXT_MAX)
  for (const key of AGE_KEYS) {
    const text = String(draft[key] ?? "").trim()
    values[key] = text
    if (text === "") continue
    const number = Number(text)
    if (!/^\d+$/.test(text) || number < MIN_AGE || number > MAX_AGE) errors[key] = `Enter a whole number from ${MIN_AGE} to ${MAX_AGE}.`
    else values[key] = String(number)
  }
  if (!errors.age_min && !errors.age_max && values.age_min && values.age_max && Number(values.age_min) > Number(values.age_max)) {
    errors.age_max = "The maximum age cannot be below the minimum."
  }
  for (const key of DAY_KEYS) {
    const text = String(draft[key] || "").trim()
    values[key] = text
    if (text && !isRealDay(text)) errors[key] = "Enter a real date."
  }
  if (!errors.joined_from && !errors.joined_to && values.joined_from && values.joined_to && values.joined_from > values.joined_to) {
    errors.joined_to = "This date cannot be before the first one."
  }
  return { errors, values }
}

/** "1,234" */
export const count = (value) => (Number(value) || 0).toLocaleString("en-US")

/** A share of a total as a whole percentage, 0 when there is nothing to divide by. */
export const share = (part, total) => (total > 0 ? Math.round((part / total) * 100) : 0)

/** "12 Mar 2026" */
export const joinedDate = (value) => (value ? new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—")
