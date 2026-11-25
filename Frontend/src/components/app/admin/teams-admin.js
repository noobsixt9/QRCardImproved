import { useEffect, useState } from "react"
import { adminTeamsApi } from "@/services/saasApi"

/* Helpers for the admin Teams page. English only. */

export const TEAM_PLANS = ["STARTER", "GROWTH", "ENTERPRISE"]

export const PLAN_LABELS = { STARTER: "Starter", GROWTH: "Growth", ENTERPRISE: "Enterprise" }

export const PLAN_FILTERS = [
  { value: "all", label: "All" },
  ...TEAM_PLANS.map((plan) => ({ value: plan, label: PLAN_LABELS[plan] })),
]

/** Every status the teams module gives a member, with the badge it is shown as. */
export const MEMBER_STATUS = {
  ACTIVE: { label: "Active", variant: "outline" },
  INVITED: { label: "Invited", variant: "secondary" },
  DEACTIVATED: { label: "Deactivated", variant: "destructive" },
  DECLINED: { label: "Declined", variant: "secondary" },
  LEFT: { label: "Left", variant: "secondary" },
}

export const MEMBER_ROLE = { OWNER: "Owner", ADMIN: "Team Admin", MEMBER: "Member" }

/** "3 active · 1 invited · 1 left": only the statuses that have someone, in a fixed order. */
export function seatSummary(seats) {
  if (!seats) return ""
  const parts = [
    ["active", "active"], ["invited", "invited"], ["deactivated", "deactivated"], ["declined", "declined"], ["left", "left"], ["other", "other"],
  ].filter(([key]) => seats[key] > 0).map(([key, word]) => `${seats[key]} ${word}`)
  return parts.join(" · ") || "No members"
}

export const ownerName = (owner) => owner?.full_name || (owner?.username ? `@${owner.username}` : "No owner")

/** `key` is "<page>|<plan>|<search text>". */
export function loadTeams(key) {
  const [page, plan, ...rest] = key.split("|")
  return adminTeamsApi.list({ page: Number(page) || 1, plan: plan === "all" ? "" : plan, q: rest.join("|") })
}

/** `value`, a moment after it stops changing: a search box does not ask the server on every key. */
export function useDebounced(value, delay = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
