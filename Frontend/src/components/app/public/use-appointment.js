import { useCallback, useEffect, useState } from "react"
import { requestsApi } from "@/services/saasApi"
import { clearAppointmentToken, readAppointmentToken, saveAppointmentToken } from "./appointment-utils"

const STATUSES = ["PENDING", "CONFIRMED", "DECLINED", "PROPOSED", "CANCELLED"]

/** The server's answer as the page uses it, or null when it is not a request. */
function readRequest(result) {
  const status = String(result?.status || "").toUpperCase()
  if (!STATUSES.includes(status)) return null
  return {
    status,
    service: typeof result.service === "string" ? result.service : "",
    preferred_at: result.preferred_at || null,
    proposed_at: result.proposed_at || null,
    owner_note: typeof result.owner_note === "string" ? result.owner_note : "",
    actions: Array.isArray(result.actions) ? result.actions : [],
  }
}

/**
 * This visitor's appointment request at one profile, found through the token kept in their
 * browser. `request` is null until one is known. `active` is false for a preview or when
 * the business does not take requests: nothing is fetched then.
 *
 * - `remember(token, result)` — called after sending a new request
 * - `answer(action)` — "accept" | "decline" | "cancel"; rejects with the request error
 */
export function useAppointment(username, active) {
  const [state, setState] = useState({ key: "", request: null })
  const key = active ? username : ""

  useEffect(() => {
    if (!key) return undefined
    const token = readAppointmentToken(key)
    if (!token) return undefined
    let cancelled = false
    requestsApi.appointmentStatus(key, token)
      .then((result) => { if (!cancelled) setState({ key, request: readRequest(result) }) })
      .catch((err) => {
        // The request was removed, or the token is not one: stop asking about it.
        if (err?.status === 404) clearAppointmentToken(key)
      })
    return () => { cancelled = true }
  }, [key])

  const request = key && state.key === key ? state.request : null
  const waiting = request?.status === "PENDING" || request?.status === "PROPOSED"

  // A visitor who left the tab open while waiting sees the answer when they come back to it.
  useEffect(() => {
    if (!waiting || !key) return undefined
    const recheck = async () => {
      if (document.visibilityState !== "visible") return
      const token = readAppointmentToken(key)
      if (!token) return
      const next = readRequest(await requestsApi.appointmentStatus(key, token).catch(() => null))
      if (next) setState((current) => (current.key === key ? { key, request: next } : current))
    }
    document.addEventListener("visibilitychange", recheck)
    return () => document.removeEventListener("visibilitychange", recheck)
  }, [waiting, key])

  const remember = useCallback((token, result) => {
    if (!key) return
    if (token) saveAppointmentToken(key, token)
    setState({ key, request: readRequest(result) })
  }, [key])

  const answer = useCallback(async (action) => {
    const token = readAppointmentToken(key)
    if (!key || !token) throw new Error("")
    const next = readRequest(await requestsApi.answerAppointment(key, token, action))
    if (next) setState({ key, request: next })
    return next
  }, [key])

  return { request, remember, answer }
}
