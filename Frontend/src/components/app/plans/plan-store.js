import { useEffect, useSyncExternalStore } from "react"
import { plansApi } from "@/services/saasApi"

/*
 * The signed-in account's plan (GET /plans/me), loaded once and shared by everything that
 * shows it: the "Your Plan" card, the hints beside the AI buttons, the feature gates.
 * It belongs to one sign-in: a different token starts again from nothing.
 */

const EMPTY = { status: "idle", data: null, token: "" }
let state = EMPTY
const listeners = new Set()

const readToken = () => {
  try { return localStorage.getItem("token") || "" } catch { return "" }
}

function set(next) {
  state = next
  for (const listener of listeners) listener()
}

/** Loads the plan unless it is already loaded (or loading) for this sign-in. `force` loads it again. */
export function loadPlan(force = false) {
  const token = readToken()
  if (!token) {
    if (state !== EMPTY) set(EMPTY)
    return
  }
  const sameUser = state.token === token
  if (!force && sameUser && (state.status === "ready" || state.status === "loading")) return
  // A reload keeps what is on screen; another account's plan is never shown.
  set({ status: "loading", data: sameUser ? state.data : null, token })
  plansApi
    .me()
    .then((data) => { if (state.token === token) set({ status: "ready", data, token }) })
    .catch(() => { if (state.token === token) set({ status: "error", data: state.data, token }) })
}

/** After a counted action (a bio, a follow-up, a scan): fetch the new counts. */
export const refreshPlan = () => loadPlan(true)

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => state

/** { status: idle | loading | ready | error, data } for the signed-in account. */
export function usePlan() {
  const current = useSyncExternalStore(subscribe, snapshot)
  useEffect(() => { loadPlan() }, [])
  return current
}

/** One monthly allowance of a loaded plan, or null. */
export const allowanceOf = (plan, feature) => plan?.allowances?.find((item) => item.key === feature) || null

/** Is the answer (an error's `body`, or the JSON itself) a refusal for a used-up monthly allowance? */
export const isPlanLimit = (body) => body?.code === "PLAN_LIMIT"

/** The plan to suggest for one limit or switch ({ key, name, name_ne, … }), or null: GET /plans/me `upgrades`. */
export const upgradeOf = (plan, feature) => plan?.upgrades?.[feature] || null

/** Is a switch off for this account right now? Only ever true while limits are enforced. */
export const isFeatureOff = (plan, feature) => Boolean(plan?.enforced && !plan.exempt && plan.features?.[feature] === false)
