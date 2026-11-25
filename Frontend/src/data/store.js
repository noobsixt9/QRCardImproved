import { useCallback, useEffect, useSyncExternalStore } from "react"
import { cardsApi, contactsApi, hasAuthToken, linksApi } from "@/services/saasApi"
import { DEFAULT_APPEARANCE, saveAppearanceDraft, useDraft } from "./draft-store"
import { CARDS, CONTACTS, LINKS } from "./sample"

/*
 * Shared reactive store.
 * - On the unauthenticated landing-page preview, serves local/sample data.
 * - When signed in, hydrates from the live PostgreSQL API (/api/links,
 *   /api/contacts, /api/cards, /api/profile) and shares updates across
 *   the sidebar badge, CardSwitcher, Dashboard, and every feature page.
 */

const PREFIX = "qrcard.demo."

const listeners = new Set()
const cache = new Map()
const hydrated = new Set()

function emit() {
  listeners.forEach((listener) => listener())
}

function readLocal(key, initial) {
  if (cache.has(key)) return cache.get(key)
  let value = initial
  try {
    const raw = localStorage.getItem(PREFIX + key)
    if (raw !== null) value = JSON.parse(raw)
  } catch { /* unreadable or unavailable: fall back to the sample */ }
  cache.set(key, value)
  return value
}

function writeCache(key, value, persistLocal = false) {
  cache.set(key, value)
  if (persistLocal) {
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)) } catch { /* private mode */ }
  }
  emit()
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Like useState, shared by every component using the same key and saved in the browser. */
export function useStored(key, initial) {
  const value = useSyncExternalStore(subscribe, () => readLocal(key, initial), () => initial)
  const set = useCallback(
    (next) => writeCache(key, typeof next === "function" ? next(readLocal(key, initial)) : next, true),
    [key, initial],
  )
  return [value, set]
}

/** Resets local preview keys and forces a re-sync from backend on next read. */
export function resetDemoData() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k))
  } catch { /* nothing to clear */ }
  cache.clear()
  hydrated.clear()
  emit()
}

let owner = null

/**
 * Server data is cached for the signed-in account only. When the account changes
 * (log out, log in as someone else) the cache is dropped, so one person never
 * sees another's contacts, links or cards on a shared browser.
 */
function syncOwner() {
  let token = null
  try { token = localStorage.getItem("token") } catch { /* storage unavailable */ }
  if (token === owner) return
  owner = token
  for (const key of [...cache.keys()]) if (key.startsWith("live:")) cache.delete(key)
  hydrated.clear()
}

function useLiveResource(key, sampleFallback, fetcher, { emptyWhenAuthed = [], enabled = true } = {}) {
  syncOwner()
  const authed = hasAuthToken()
  const initial = authed ? emptyWhenAuthed : sampleFallback
  const value = useSyncExternalStore(
    subscribe,
    () => (cache.has(key) ? cache.get(key) : authed ? emptyWhenAuthed : readLocal(key, sampleFallback)),
    () => initial,
  )

  useEffect(() => {
    syncOwner()
    if (!enabled || !hasAuthToken() || hydrated.has(key)) return
    hydrated.add(key)
    const startedFor = owner
    // The result goes into the shared cache, not component state, so it is kept even if this
    // component unmounts first (React's development double-mount would otherwise discard it).
    fetcher()
      .then((data) => { if (owner === startedFor) writeCache(key, data, false) })
      .catch(() => {
        hydrated.delete(key)
      })
  }, [key, fetcher, enabled])

  const set = useCallback(
    (next) => {
      const current = cache.has(key) ? cache.get(key) : initial
      const resolved = typeof next === "function" ? next(current) : next
      writeCache(key, resolved, !hasAuthToken())
    },
    [key, initial],
  )

  return [value, set]
}

/**
 * The cards on this account and which one is being worked on. "Being worked on" is this
 * browser's own choice (it switches nothing on the server): whether a card's public page is
 * on is the card's `enabled`, changed on the All Cards page.
 */
export function useCards() {
  const [cards, setCards] = useLiveResource("live:cards", CARDS, cardsApi.list, { emptyWhenAuthed: CARDS.slice(0, 1) })
  const [selected, setSelected] = useStored("cards.selected", "")
  const list = Array.isArray(cards) && cards.length > 0 ? cards : CARDS
  const active = list.find((c) => c.id === selected) || list.find((c) => c.primary) || list[0]
  const setActiveId = useCallback((id) => setSelected(id), [setSelected])

  return { cards: list, setCards, active, setActiveId }
}

/**
 * People who left their details (live PostgreSQL when signed in). `enabled: false` skips the
 * request: the admin panel's shell has no contacts to show, and in split mode an admin session
 * is not accepted by the user area's routes at all.
 */
export function useContacts({ enabled = true } = {}) {
  return useLiveResource("live:contacts", CONTACTS, contactsApi.list, { emptyWhenAuthed: [], enabled })
}

/** The buttons on the public profile, in order (live PostgreSQL when signed in). */
export function useLinks() {
  return useLiveResource("live:links", LINKS, linksApi.list, { emptyWhenAuthed: [] })
}

/**
 * The public profile's look: { themeId, accent, button, showAvatar, showBio }.
 * Signed in, this is the live look with the unpublished draft on top, and setting
 * it saves to the draft (see draft-store.js). Signed out, it is the sample look.
 */
export function useAppearance() {
  const [sample, setSample] = useStored("live:appearance", DEFAULT_APPEARANCE)
  const { appearance } = useDraft()
  return hasAuthToken() ? [appearance, saveAppearanceDraft] : [sample, setSample]
}
