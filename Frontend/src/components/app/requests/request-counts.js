import { useEffect, useSyncExternalStore } from "react"
import { formsApi, hasAuthToken, requestsApi } from "@/services/saasApi"

/*
 * The number on the sidebar's Requests item: appointment requests waiting for an answer
 * plus unread feedback plus unread inquiries. Kept outside React so every page's shell shares one fetch, and the
 * Requests page can correct it the moment something is answered or read.
 */

const STALE_MS = 60 * 1000
const listeners = new Set()
let state = { count: 0, loadedAt: 0, owner: "" }
let loading = false

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => state.count

// Whose numbers these are: another account signing in on this browser starts from nothing.
const currentOwner = () => {
  try { return localStorage.getItem("token") || "" } catch { return "" }
}

function setState(next) {
  state = next
  listeners.forEach((listener) => listener())
}

/** Asks the server again. Failures are silent: the badge simply stays as it was. */
export async function refreshRequestCounts() {
  if (loading || !hasAuthToken()) return
  loading = true
  const owner = currentOwner()
  try {
    // Inquiries are counted by their own module; if that answer fails, the other two still show.
    const [summary, inquiries] = await Promise.all([requestsApi.summary(), formsApi.summary().catch(() => null)])
    const count = (Number(summary?.pending_appointments) || 0) + (Number(summary?.unread_feedback) || 0) + (Number(inquiries?.unread_inquiries) || 0)
    setState({ count, loadedAt: Date.now(), owner })
  } catch {
    setState({ count: state.owner === owner ? state.count : 0, loadedAt: Date.now(), owner })
  } finally {
    loading = false
  }
}

/** The badge number. Fetched when a shell mounts, at most once a minute. 0 while `enabled` is false. */
export function useRequestCount(enabled = true) {
  const count = useSyncExternalStore(subscribe, snapshot, () => 0)
  useEffect(() => {
    if (!enabled) return
    if (state.owner !== currentOwner() || Date.now() - state.loadedAt > STALE_MS) refreshRequestCounts()
  }, [enabled])
  return enabled && state.owner === currentOwner() ? count : 0
}
