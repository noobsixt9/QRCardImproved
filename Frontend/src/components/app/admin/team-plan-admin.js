/* Helpers for the admin's view of a team's real plan (team_plan). English only. Pure. */

export const TEAM_PLAN_STATE = {
  none: { label: "No Team Plan", variant: "secondary" },
  active: { label: "Active", variant: "default" },
  lapsed: { label: "Ended", variant: "destructive" },
}

/** "Starter Team" / "No Team Plan": the plan's name, whatever its state. */
export const teamPlanName = (teamPlan) => teamPlan?.plan?.name || "No Team Plan"

/** "7 / 10 seats", "7 seats, no cap", "7 / 5 (free allowance)". */
export function seatLine(teamPlan) {
  const seats = teamPlan?.seats
  if (!seats) return ""
  if (!Number.isInteger(seats.limit)) return `${seats.used} in use, no cap`
  return `${seats.used} / ${seats.limit}${seats.source === "free" ? " (free allowance)" : " seats"}`
}

/** A date input's value ("2027-03-31") for a stored instant, in Nepal time. "" for none. */
export function dateInputValue(iso) {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kathmandu", year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

/** The last moment of a chosen day in Nepal (UTC+05:45), as the instant the server stores. Null for no date or a bad one. */
export function endOfNepalDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) return null
  const date = new Date(`${value}T23:59:59.000+05:45`)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/**
 * The request for "Set Team Plan" from the form, or { error } in plain words.
 * `form`: { planId ("" = no team plan), expires ("" = no end date), seats ("" = no cap), note }.
 */
export function teamPlanRequest(form, now = Date.now()) {
  if (!form.planId) return { body: { plan_id: null, expires_at: null, seat_limit: null, note: form.note.trim() } }
  let expiresAt = null
  if (form.expires) {
    expiresAt = endOfNepalDay(form.expires)
    if (!expiresAt) return { error: "Enter a valid expiry date." }
    if (new Date(expiresAt).getTime() <= now) return { error: "The expiry date must be in the future. To end a plan now, choose No Team Plan." }
  }
  let seatLimit = null
  if (String(form.seats).trim() !== "") {
    seatLimit = Number(form.seats)
    if (!Number.isInteger(seatLimit) || seatLimit < 1 || seatLimit > 100000) return { error: "Seats must be a whole number of at least 1, or empty for no cap." }
  }
  return { body: { plan_id: form.planId, expires_at: expiresAt, seat_limit: seatLimit, note: form.note.trim() } }
}
