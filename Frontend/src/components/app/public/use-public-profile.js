import { useCallback, useEffect, useState } from "react"
import { API_URL } from "@/config/api"
import { accessApi, hasAuthToken, profileSaasApi } from "@/services/saasApi"
import { readAccessToken, saveAccessToken } from "./helpers"

const STATUSES = ["PENDING", "APPROVED", "DENIED"]

const readStatus = (result) => {
  const status = String(result?.status || "").toUpperCase()
  if (!STATUSES.includes(status)) return null
  return { status, phone: status === "APPROVED" && result.phone ? String(result.phone) : "" }
}

const sameUser = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase()

/**
 * The owner's draft preview: their own page with unpublished changes applied,
 * fetched with their token. Resolves { profile } when it can be shown, or
 * { notice } — a dictionary key saying why the live page is shown instead. Only the signed-in
 * owner ever gets a preview; everyone else falls through to the live profile.
 */
async function loadPreview(username) {
  if (!hasAuthToken()) return { notice: "notice.previewSignIn" }
  try {
    const profile = await profileSaasApi.preview()
    if (profile?.preview === true && sameUser(profile.username, username)) return { profile }
    return { notice: "notice.previewNotOwner" }
  } catch {
    return { notice: "notice.previewFailed" }
  }
}

/**
 * Loads the public profile and, when this visitor has asked for the phone
 * number before, the state of that request. With `wantsPreview` (the page was
 * opened with ?preview=1) the owner's draft preview is tried first; `preview`
 * is true only when that is what was loaded, and `notice` is the dictionary key
 * that explains a fallback. When loading fails, `failed` is true, `error` is the
 * server's own message ("" when it gave none) and `errorStatus` its HTTP status
 * (0 when the request never got an answer).
 * Loading records nothing: the page reports the visit itself (see visit.js).
 */
export function usePublicProfile(username, wantsPreview = false) {
  const [state, setState] = useState({ key: "", profile: null, error: "", errorStatus: 0, failed: false, access: null, preview: false, notice: "" })
  const key = `${username}|${wantsPreview ? "preview" : "live"}`

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      let notice = ""
      if (wantsPreview) {
        const result = await loadPreview(username)
        if (cancelled) return
        if (result.profile) {
          // Nothing below runs: no access request is looked up.
          setState({ key, profile: result.profile, error: "", errorStatus: 0, failed: false, access: null, preview: true, notice: "" })
          return
        }
        notice = result.notice
      }
      const token = readAccessToken(username)
      const qs = token ? `?${new URLSearchParams({ access: token })}` : ""
      const statusRequest = token ? accessApi.statusPublic(username, token).catch(() => null) : Promise.resolve(null)
      try {
        const response = await fetch(`${API_URL}/profile/public/${encodeURIComponent(username)}${qs}`)
        const result = await response.json()
        if (!response.ok) {
          const err = new Error(result.message || "")
          err.status = response.status
          throw err
        }
        const access = readStatus(await statusRequest)
        if (!cancelled) setState({ key, profile: result.data, error: "", errorStatus: 0, failed: false, access, preview: false, notice })
      } catch (err) {
        if (!cancelled) {
          setState({
            key, profile: null, error: err.message || "", errorStatus: err.status || 0, failed: true,
            access: null, preview: false, notice: "",
          })
        }
      }
    }
    load()
    return () => { cancelled = true }
  }, [username, key, wantsPreview])

  const loaded = state.key === key
  const pending = loaded && state.access?.status === "PENDING"

  // A visitor who left the tab open while waiting sees the answer when they come back to it.
  useEffect(() => {
    if (!pending) return undefined
    const recheck = async () => {
      if (document.visibilityState !== "visible") return
      const token = readAccessToken(username)
      if (!token) return
      const access = readStatus(await accessApi.statusPublic(username, token).catch(() => null))
      if (access) setState((current) => (current.key === key ? { ...current, access } : current))
    }
    document.addEventListener("visibilitychange", recheck)
    return () => document.removeEventListener("visibilitychange", recheck)
  }, [pending, username, key])

  const markRequested = useCallback((token) => {
    if (token) saveAccessToken(username, token)
    setState((current) => (current.key === key ? { ...current, access: { status: "PENDING", phone: "" } } : current))
  }, [username, key])

  return {
    loading: !loaded,
    profile: loaded ? state.profile : null,
    error: loaded ? state.error : "",
    errorStatus: loaded ? state.errorStatus : 0,
    failed: loaded && state.failed,
    access: loaded ? state.access : null,
    preview: loaded && state.preview,
    notice: loaded ? state.notice : "",
    markRequested,
  }
}

/** The current time, refreshed on an interval so "Open Now" and event end times stay true. */
export function useNow(intervalMs = 60000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}
