import { useCallback, useEffect, useState } from "react"
import { accessApi } from "@/services/saasApi"

/*
 * A visitor's own request for a CV that is kept "on request". The token the server gave when
 * they asked stays in this browser (apart from the one for a phone number); the CV link only
 * ever comes back from the server, on that token, once the owner has approved it.
 */

const STATUSES = ["PENDING", "APPROVED", "DENIED"]
const storageKey = (username) => `qrcard.cv-access.${username}`

function readToken(username) {
  try { return localStorage.getItem(storageKey(username)) || "" } catch { return "" }
}

function saveToken(username, token) {
  try { localStorage.setItem(storageKey(username), token) } catch { /* private mode: the request still went through */ }
}

async function fetchStatus(username) {
  const token = readToken(username)
  if (!token) return null
  const result = await accessApi.statusPublic(username, token).catch(() => null)
  const status = String(result?.status || "").toUpperCase()
  if (result?.kind !== "CV" || !STATUSES.includes(status)) return null
  return { status, url: status === "APPROVED" && result.cv_url ? String(result.cv_url) : "" }
}

/**
 * `enabled` is true while the profile offers its CV on request. Returns
 * { status: "NONE" | "PENDING" | "APPROVED" | "DENIED", url, ready, markRequested(token) }.
 */
export function useCvAccess(username, enabled) {
  const [state, setState] = useState({ key: "", status: "NONE", url: "" })
  const key = enabled ? username : ""

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    fetchStatus(key).then((found) => {
      if (!cancelled) setState({ key, status: found?.status || "NONE", url: found?.url || "" })
    })
    return () => { cancelled = true }
  }, [key])

  const loaded = Boolean(key) && state.key === key
  const pending = loaded && state.status === "PENDING"

  // A visitor who left the tab open while waiting sees the answer when they come back to it.
  useEffect(() => {
    if (!pending) return undefined
    const recheck = async () => {
      if (document.visibilityState !== "visible") return
      const found = await fetchStatus(key)
      if (found) setState((current) => (current.key === key ? { key, ...found } : current))
    }
    document.addEventListener("visibilitychange", recheck)
    return () => document.removeEventListener("visibilitychange", recheck)
  }, [pending, key])

  const markRequested = useCallback((token) => {
    if (token) saveToken(username, token)
    setState({ key: username, status: "PENDING", url: "" })
  }, [username])

  return {
    ready: loaded,
    status: loaded ? state.status : "NONE",
    url: loaded ? state.url : "",
    markRequested,
  }
}
