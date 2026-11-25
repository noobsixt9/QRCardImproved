import { useCallback, useEffect, useState } from "react"
import { teamPlanApi } from "@/services/saasApi"

/**
 * The owner's view of their team's plan (GET /teams/:id/plan): `{ view, loading, error, reload }`.
 * `reload()` fetches it again and resolves the new view (null when it failed); the last good
 * view stays on screen meanwhile.
 */
export function useTeamPlan(teamId) {
  const [state, setState] = useState({ teamId: "", view: null, error: null, loaded: false })

  const reload = useCallback(() => {
    if (!teamId) return Promise.resolve(null)
    return teamPlanApi
      .get(teamId)
      .then((view) => { setState({ teamId, view, error: null, loaded: true }); return view })
      .catch((error) => { setState((prev) => ({ teamId, view: prev.teamId === teamId ? prev.view : null, error, loaded: true })); return null })
  }, [teamId])

  useEffect(() => { reload() }, [reload])

  const mine = state.teamId === teamId
  return { view: mine ? state.view : null, error: mine ? state.error : null, loading: !mine || !state.loaded, reload }
}
