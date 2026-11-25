import { useState } from "react"
import { isDay, nepalNow, readDateStyle } from "@/components/app/public/business-days"
import { isGooglePlaceUrl } from "@/components/app/public/helpers"

/*
 * Offers and notices, holiday closures, branches and the date style, as the editor
 * holds them. All four live inside the business JSON; profile-extras.js calls the
 * read / clean / check functions here for these keys only.
 *
 * Shapes while editing (the same shapes are sent, so a saved value equals a loaded one):
 *   notice  { id, kind: "OFFER" | "NOTICE", title, text, starts_on, ends_on }   dates "YYYY-MM-DD" or ""
 *   closure { from, to, reason }
 *   branch  { id, name, address, phone, map_url, hours }   hours: null (main hours apply) or seven day rows
 */

export const MAX_NOTICES = 3
export const MAX_CLOSURES = 20
export const MAX_BRANCHES = 6
export const NOTICE_KINDS = ["OFFER", "NOTICE"]
export const MAX_NOTICE_TITLE = 60
export const MAX_NOTICE_TEXT = 200
export const MAX_REASON = 60
export const MAX_BRANCH_NAME = 60
export const MAX_BRANCH_ADDRESS = 160

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v))
const list = (v) => (Array.isArray(v) ? v : [])
const day = (v) => (isDay(str(v)) ? str(v) : "")

/** A short id for a new notice or branch (letters and digits only, as the API expects). */
export function newId() {
  try {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 12)
  } catch {
    return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  }
}

export const defaultBranchHours = () =>
  [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, closed: d === 6, open: "10:00", close: "18:00" }))

export const blankNotice = () => ({ id: newId(), kind: "OFFER", title: "", text: "", starts_on: "", ends_on: "" })
export const blankClosure = () => ({ from: "", to: "", reason: "" })
export const blankBranch = () => ({ id: newId(), name: "", address: "", phone: "", map_url: "", hours: null })

function readHours(raw) {
  const saved = list(raw)
  if (saved.length === 0) return null
  return defaultBranchHours().map((fallback) => {
    const h = saved.find((x) => Number(x?.day) === fallback.day)
    // A day the branch did not list is shown as closed, not given invented times.
    if (!h) return { ...fallback, closed: true }
    return { day: fallback.day, closed: Boolean(h.closed), open: TIME.test(h.open) ? h.open : "", close: TIME.test(h.close) ? h.close : "" }
  })
}

/** The four keys from a stored business object. Every field tolerates being absent. */
export function readBusinessInfo(b) {
  return {
    date_style: readDateStyle(b?.date_style),
    notices: list(b?.notices).slice(0, MAX_NOTICES).map((n) => ({
      id: str(n?.id) || newId(),
      kind: NOTICE_KINDS.includes(n?.kind) ? n.kind : "NOTICE",
      title: str(n?.title),
      text: str(n?.text),
      starts_on: day(n?.starts_on),
      ends_on: day(n?.ends_on),
    })),
    closures: list(b?.closures).slice(0, MAX_CLOSURES).map((c) => ({ from: day(c?.from), to: day(c?.to), reason: str(c?.reason) })),
    branches: list(b?.branches).slice(0, MAX_BRANCHES).map((br) => ({
      id: str(br?.id) || newId(),
      name: str(br?.name),
      address: str(br?.address),
      phone: str(br?.phone),
      map_url: str(br?.map_url),
      hours: readHours(br?.hours),
    })),
  }
}

const withHttps = (value) => {
  const t = str(value).trim()
  if (!t || /^[a-z][a-z0-9+.-]*:/i.test(t)) return t
  return `https://${t}`
}

const blankNoticeRow = (n) => !n.title.trim() && !n.text.trim() && !n.starts_on && !n.ends_on
const blankClosureRow = (c) => !c.from && !c.to && !c.reason.trim()
const blankBranchRow = (b) => !b.name.trim() && !b.address.trim() && !b.phone.trim() && !b.map_url.trim()

/** The four keys as they are sent and kept after a save: trimmed, with untouched rows left out. */
export function cleanBusinessInfo(b) {
  return {
    date_style: readDateStyle(b.date_style),
    notices: b.notices
      .filter((n) => !blankNoticeRow(n))
      .map((n) => ({ id: n.id, kind: n.kind, title: n.title.trim(), text: n.text.trim(), starts_on: n.starts_on, ends_on: n.ends_on })),
    // In date order, which is how the server stores them.
    closures: b.closures
      .filter((c) => !blankClosureRow(c))
      .map((c) => ({ from: c.from, to: c.to, reason: c.reason.trim() }))
      .sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0)),
    branches: b.branches
      .filter((br) => !blankBranchRow(br))
      .map((br) => ({
        id: br.id,
        name: br.name.trim(),
        address: br.address.trim(),
        phone: br.phone.trim(),
        map_url: withHttps(br.map_url),
        hours: br.hours ? br.hours.map((h) => ({ day: h.day, closed: h.closed, open: h.open, close: h.close })) : null,
      })),
  }
}

const isPhone = (value) => {
  const digits = value.replace(/\D/g, "")
  return /^\+?[\d\s().-]+$/.test(value) && digits.length >= 7 && digits.length <= 15
}

/**
 * What is wrong with the four keys, as codes: each code is a key in the `bizinfo`
 * text namespace (the editors translate it), so this file needs no language.
 *   { notices: { [id]: { title, ends_on } }, closures: { [index]: code },
 *     branches: { [id]: { name, address, phone, map_url, hours: { [day]: code } } } }
 * Null when there is nothing to fix. Rows the owner never filled in are ignored.
 */
export function businessInfoProblems(b) {
  const notices = {}
  b.notices.forEach((n) => {
    if (blankNoticeRow(n)) return
    const problem = {}
    if (!n.title.trim()) problem.title = "error.titleRequired"
    if (!n.ends_on) problem.ends_on = "error.endRequired"
    else if (n.starts_on && n.starts_on > n.ends_on) problem.ends_on = "error.dateOrder"
    if (Object.keys(problem).length) notices[n.id] = problem
  })

  const closures = {}
  b.closures.forEach((c, index) => {
    if (blankClosureRow(c)) return
    if (!c.from || !c.to) closures[index] = "error.closureDates"
    else if (c.from > c.to) closures[index] = "error.closureOrder"
  })

  const branches = {}
  b.branches.forEach((br) => {
    if (blankBranchRow(br)) return
    const problem = {}
    if (!br.name.trim()) problem.name = "error.branchName"
    if (!br.address.trim()) problem.address = "error.branchAddress"
    if (br.phone.trim() && !isPhone(br.phone.trim())) problem.phone = "error.branchPhone"
    const map = withHttps(br.map_url)
    if (map && !isGooglePlaceUrl(map)) problem.map_url = "error.branchMap"
    const hours = {}
    for (const h of br.hours || []) {
      if (h.closed) continue
      if (!TIME.test(h.open) || !TIME.test(h.close)) hours[h.day] = "error.hoursTimes"
      else if (h.open === h.close) hours[h.day] = "error.hoursSame"
    }
    if (Object.keys(hours).length) problem.hours = hours
    if (Object.keys(problem).length) branches[br.id] = problem
  })

  const out = {}
  if (Object.keys(notices).length) out.notices = notices
  if (Object.keys(closures).length) out.closures = closures
  if (Object.keys(branches).length) out.branches = branches
  return Object.keys(out).length ? out : null
}

/** Today's date in Nepal ("YYYY-MM-DD"), read once when the editor opens. */
export function useNepalToday() {
  const [today] = useState(() => nepalNow(Date.now()).date)
  return today
}
