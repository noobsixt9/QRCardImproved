import { useCallback, useEffect, useState } from "react"
import { hasAuthToken, teamsApi } from "@/services/saasApi"

/** Statuses in which a team has a say over the account's card. */
const UNDER_TEAM = ["ACTIVE", "DEACTIVATED"]

/**
 * The signed-in user's team membership: `{ team, role, status, locked, is_owner }`, or null
 * when they are in no team (or it could not be loaded: the editor then behaves as usual).
 * `reload()` fetches it again, for after joining or leaving.
 */
export function useTeamMembership() {
  const [state, setState] = useState({ membership: null, loaded: false, round: 0 })

  useEffect(() => {
    let alive = true
    const finish = (membership) => {
      if (alive) setState((current) => ({ ...current, membership: membership || null, loaded: true }))
    }
    if (hasAuthToken()) teamsApi.membership().then(finish).catch(() => finish(null))
    else Promise.resolve(null).then(finish)
    return () => { alive = false }
  }, [state.round])

  const reload = useCallback(() => setState((current) => ({ ...current, round: current.round + 1 })), [])

  return { membership: state.membership, loading: !state.loaded, reload }
}

/** The team's name when it has locked `field` ("company", "theme", "logo", "disclaimer") on this account's card, otherwise "". */
export function lockedByTeam(membership, field) {
  if (!membership || !UNDER_TEAM.includes(membership.status)) return ""
  return membership.locked?.[field] === true ? membership.team?.name || "" : ""
}

/** True when the team has switched this account's card off. */
export const isCardSwitchedOff = (membership) => membership?.status === "DEACTIVATED"
