import { useEffect, useSyncExternalStore } from "react"
import { adminNotificationsApi, hasAuthToken, notificationsApi } from "@/services/saasApi"
import { readLanguage } from "@/i18n/language"
import { useLanguage } from "@/i18n/use-language"

/*
 * The signed-in owner's notifications, shared by the bell wherever it is mounted.
 * The list lives here, not in the component, so moving between pages does not refetch
 * it or lose it. It belongs to one account: when the token changes it is dropped.
 *
 * There are two lists, each with its own store: the owner's own (the app's bell) and the
 * admin panel's (work waiting for an admin, from /api/admin/notifications). The functions
 * exported by name work on the owner's; the admin bell passes `adminNotifications`.
 */

const POLL_MS = 60 * 1000
const LIST_SIZE = 30

/**
 * status: "idle" | "loading" | "ready" | "error"
 * items: newest first. unread: the server's count, which can be more than the list shows.
 * now: when the list was last touched, for "5 min ago" without reading the clock in render.
 */
const EMPTY = { status: "idle", items: [], unread: 0, now: 0 }

function readToken() {
  try { return localStorage.getItem("token") } catch { return null }
}

/** One list and everything that changes it. `api` has list, markRead, markAllRead, remove and clearRead. */
function createNotificationStore(api) {
  let state = EMPTY
  let owner = null
  let loading = null
  let fetchedAt = 0
  // The language the list on screen was fetched in ("en" | "ne").
  let fetchedLang = null
  // Changes the owner made that the server has not answered yet, and a count of all of them:
  // a list that was requested before a change is out of date and is not shown.
  let pending = 0
  let changes = 0
  // Set when the server refuses the token, so a signed-out tab stops asking.
  let refused = null
  const listeners = new Set()

  /** Notifications belong to one account: when the token changes, everything is dropped. */
  function syncOwner() {
    const token = readToken()
    if (token === owner) return
    owner = token
    loading = null
    fetchedAt = 0
    pending = 0
    refused = null
    state = EMPTY
  }

  function set(next) {
    state = { ...state, ...next, now: Date.now() }
    listeners.forEach((listener) => listener())
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function getSnapshot() {
    syncOwner()
    return state
  }

  /**
   * Fetches the list. Calls made while one is in flight share it, and with `maxAge` a list
   * newer than that many milliseconds is kept as it is.
   */
  function refreshNotifications({ maxAge = 0 } = {}) {
    syncOwner()
    if (!owner || refused === owner) return Promise.resolve()
    if (loading) return loading
    // The server words the list in the page's language: a list fetched in the other one is stale.
    const lang = readLanguage()
    if (maxAge > 0 && state.status === "ready" && fetchedLang === lang && Date.now() - fetchedAt < maxAge) return Promise.resolve()

    const startedFor = owner
    const startedAt = changes
    if (state.status === "idle" || state.status === "error") set({ status: "loading" })
    const request = api.list(LIST_SIZE)
      .then((data) => {
        if (owner !== startedFor) return
        // The owner changed something meanwhile: this answer is older than what is on screen.
        if (pending > 0 || changes !== startedAt) return
        fetchedAt = Date.now()
        fetchedLang = lang
        set({
          status: "ready",
          items: Array.isArray(data?.items) ? data.items : [],
          unread: Number.isInteger(data?.unread_count) ? data.unread_count : 0,
        })
      })
      .catch((err) => {
        if (owner !== startedFor) return
        if (err?.status === 401 || err?.status === 403) refused = startedFor
        set({ status: "error" })
      })
      .finally(() => { if (loading === request) loading = null })
    loading = request
    return request
  }

  /** Shows `change` at once, sends it, then takes the server's list as the truth. */
  async function mutate(change, send) {
    syncOwner()
    if (!owner) return
    const startedFor = owner
    changes += 1
    pending += 1
    set(change(state))
    try {
      await send()
    } catch { /* the refresh below puts back what the server still has */ }
    if (owner !== startedFor) return
    pending -= 1
    if (pending === 0) {
      loading = null
      await refreshNotifications()
    }
  }

  function markNotificationRead(id) {
    const item = state.items.find((n) => n.id === id)
    if (!item || item.read) return Promise.resolve()
    return mutate(
      (s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)), unread: Math.max(0, s.unread - 1) }),
      () => api.markRead(id),
    )
  }

  function markAllNotificationsRead() {
    return mutate(
      (s) => ({ items: s.items.map((n) => (n.read ? n : { ...n, read: true })), unread: 0 }),
      () => api.markAllRead(),
    )
  }

  function removeNotification(id) {
    return mutate(
      (s) => {
        const item = s.items.find((n) => n.id === id)
        return { items: s.items.filter((n) => n.id !== id), unread: item && !item.read ? Math.max(0, s.unread - 1) : s.unread }
      },
      () => api.remove(id),
    )
  }

  function clearReadNotifications() {
    return mutate(
      (s) => ({ items: s.items.filter((n) => !n.read) }),
      () => api.clearRead(),
    )
  }

  return {
    subscribe, getSnapshot, refresh: refreshNotifications,
    markRead: markNotificationRead, markAllRead: markAllNotificationsRead, remove: removeNotification, clearRead: clearReadNotifications,
  }
}

/** The owner's own list (the app's bell). */
export const userNotifications = createNotificationStore(notificationsApi)
/** The admin panel's list: only what is waiting for an admin. */
export const adminNotifications = createNotificationStore(adminNotificationsApi)

// The owner's list by name, as the app has always used it.
export const refreshNotifications = userNotifications.refresh
export const markNotificationRead = userNotifications.markRead
export const markAllNotificationsRead = userNotifications.markAllRead
export const removeNotification = userNotifications.remove
export const clearReadNotifications = userNotifications.clearRead

/** The shared list. Signed out, it stays empty and nothing is fetched. */
export function useNotifications(store = userNotifications) {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, () => EMPTY)
}

/**
 * Keeps the list fresh while the tab is on screen: when it mounts, when the tab becomes
 * visible again, and about once a minute in between. A hidden tab and a signed-out one
 * ask for nothing.
 */
export function useNotificationPolling(enabled = true, store = userNotifications) {
  // Switching the language asks for the list again, so it is read in the language just chosen.
  const { lang } = useLanguage()
  useEffect(() => {
    if (!enabled) return undefined
    let timer = null
    const stop = () => {
      if (timer !== null) { clearInterval(timer); timer = null }
    }
    const tick = () => {
      if (!hasAuthToken() || document.visibilityState !== "visible") { stop(); return }
      store.refresh()
    }
    const sync = () => {
      stop()
      if (document.visibilityState !== "visible" || !hasAuthToken()) return
      // Each page mounts its own bell: a list fetched moments ago is not fetched again.
      store.refresh({ maxAge: POLL_MS / 2 })
      timer = setInterval(tick, POLL_MS)
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      stop()
      document.removeEventListener("visibilitychange", sync)
    }
  }, [enabled, lang, store])
}
