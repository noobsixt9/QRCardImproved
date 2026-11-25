import { useEffect, useSyncExternalStore } from "react"
import { adminMessagesApi, hasAuthToken } from "@/services/saasApi"

/*
 * The number on the admin sidebar's Messages item: messages from the Contact page still
 * marked New. Kept outside React so every page's shell shares one fetch, and the Messages
 * page can correct it the moment a status changes.
 */

const STALE_MS = 60 * 1000
const listeners = new Set()
let state = { count: 0, loadedAt: 0 }
let loading = false

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const snapshot = () => state.count

function setState(next) {
  state = next
  listeners.forEach((listener) => listener())
}

/** Sets the number from an answer the page already has (the list's `counts.new`). */
export function setNewMessageCount(count) {
  setState({ count: Math.max(0, Number(count) || 0), loadedAt: Date.now() })
}

/** Asks the server again. Failures are silent: the badge simply stays as it was. */
export async function refreshNewMessageCount() {
  if (loading || !hasAuthToken()) return
  loading = true
  try {
    const counts = await adminMessagesApi.counts()
    setState({ count: Math.max(0, Number(counts?.new) || 0), loadedAt: Date.now() })
  } catch {
    setState({ count: state.count, loadedAt: Date.now() })
  } finally {
    loading = false
  }
}

/** The badge number. Fetched when an admin shell mounts, at most once a minute. 0 while `enabled` is false. */
export function useNewMessageCount(enabled = true) {
  const count = useSyncExternalStore(subscribe, snapshot, () => 0)
  useEffect(() => {
    if (!enabled) return
    if (Date.now() - state.loadedAt > STALE_MS) refreshNewMessageCount()
  }, [enabled])
  return enabled ? count : 0
}
