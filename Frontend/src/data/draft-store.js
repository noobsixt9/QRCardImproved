import { useEffect, useSyncExternalStore } from "react"
import { hasAuthToken, profileSaasApi } from "@/services/saasApi"
import { CACHE, invalidate } from "@/utils/cache"

/*
 * The signed-in owner's profile and its unpublished draft, shared by the
 * Unpublished Changes bar, the Profile editor and Appearance. It is fetched
 * once per account; every save, publish and discard puts the server's answer
 * back here, so nothing has to refetch to stay in step.
 */

export const DEFAULT_APPEARANCE = { themeId: "graphite", accent: null, button: null, showAvatar: true, showBio: true }
const APPEARANCE_KEYS = Object.keys(DEFAULT_APPEARANCE)

/**
 * status: "idle" | "loading" | "ready" | "error"
 * profile: the live row. draft: only the fields waiting to be published, or null.
 * effective: live with the draft on top, which is what the editors show.
 * version: goes up when the editors must start again from the server (a discard).
 */
const EMPTY = {
  status: "idle",
  profile: null,
  draft: null,
  draftUpdatedAt: null,
  effective: null,
  appearance: DEFAULT_APPEARANCE,
  error: null,
  version: 0,
}

let state = EMPTY
let owner = null
let loading = null
let queue = Promise.resolve()
let pendingLook = null
let lookSeq = 0
const listeners = new Set()

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v)
const withDefaults = (appearance) => ({ ...DEFAULT_APPEARANCE, ...(isObject(appearance) ? appearance : {}) })
const sameLook = (a, b) => APPEARANCE_KEYS.every((key) => (a[key] ?? null) === (b[key] ?? null))

function readToken() {
  try { return localStorage.getItem("token") } catch { return null }
}

/** A draft belongs to one account: when the token changes, everything is dropped. */
function syncOwner() {
  const token = readToken()
  if (token === owner) return
  owner = token
  loading = null
  pendingLook = null
  queue = Promise.resolve()
  state = { ...EMPTY, version: state.version + 1 }
}

function emit() {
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

/** The profile row from any response envelope, or null when it is not one. */
function rowFrom(data) {
  const row = data?.profile || data
  return isObject(row) && row.user_id ? row : null
}

function setProfile(data, { reset = false } = {}) {
  const profile = rowFrom(data)
  if (!profile) return null
  const draft = isObject(profile.draft) && Object.keys(profile.draft).length ? profile.draft : null
  const effective = draft ? { ...profile, ...draft } : profile
  state = {
    status: "ready",
    profile,
    draft,
    draftUpdatedAt: draft ? profile.draft_updated_at || null : null,
    effective,
    appearance: pendingLook || withDefaults(effective.appearance),
    error: null,
    version: reset ? state.version + 1 : state.version,
  }
  emit()
  return profile
}

/** Runs `task` for the current account and stores the profile it resolves. */
async function run(task, options) {
  syncOwner()
  const startedFor = owner
  const data = await task()
  if (owner !== startedFor) return rowFrom(data)
  return setProfile(data, options) || rowFrom(data)
}

/** Loads the profile and draft. Calls made while one is in flight share it. */
export function loadDraft() {
  syncOwner()
  if (!owner) return Promise.resolve(null)
  if (loading) return loading
  const startedFor = owner
  if (state.status !== "ready") { state = { ...state, status: "loading", error: null }; emit() }
  const request = profileSaasApi.get()
    .then((data) => (owner === startedFor ? setProfile(data) : null))
    .catch((err) => {
      if (owner !== startedFor) return null
      state = { ...state, status: "error", error: { message: err?.message || "Unable to load profile.", status: err?.status || 0 } }
      emit()
      return null
    })
    .finally(() => { if (loading === request) loading = null })
  loading = request
  return request
}

/**
 * Saves content fields to the draft. Saves run one after another, so two quick
 * edits are merged by the server in the order they were made. Resolves the row.
 */
export function saveDraft(patch) {
  const result = queue.then(() => run(() => profileSaasApi.saveDraft(patch)))
  queue = result.catch(() => {})
  return result
}

/** Makes the draft live. Resolves the profile with `published_fields`. */
export async function publishDraft() {
  const data = await profileSaasApi.publish()
  // Pages that keep their own copy of the profile fetch it again next time.
  invalidate(CACHE.PROFILE)
  invalidate(CACHE.COMPLETENESS)
  invalidate(CACHE.ME)
  pendingLook = null
  await run(() => data)
  return data
}

/** Throws the draft away. The editors restart from the live values. */
export function discardDraft() {
  pendingLook = null
  return run(() => profileSaasApi.discardDraft(), { reset: true })
}

/** Keeps the store in step with a response from a live save or an upload. */
export function syncLiveProfile(data) {
  syncOwner()
  if (state.status === "ready" && rowFrom(data)?.user_id === state.profile?.user_id) setProfile(data)
}

/**
 * Saves the look to the draft, showing it at once. When the look is back to
 * what is live, the live value itself is sent so the server drops it from the draft.
 */
export function saveAppearanceDraft(next) {
  syncOwner()
  const look = withDefaults(next)
  const seq = ++lookSeq
  pendingLook = look
  state = { ...state, appearance: look }
  emit()

  const live = state.profile?.appearance ?? null
  const payload = state.profile && sameLook(look, withDefaults(live)) ? live : look
  return saveDraft({ appearance: payload }).finally(() => {
    if (seq !== lookSeq) return
    pendingLook = null
    if (state.effective) { state = { ...state, appearance: withDefaults(state.effective.appearance) }; emit() }
  })
}

/** The shared draft state. Signed out, it stays empty and nothing is fetched. */
export function useDraft() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY)
  const idle = snapshot.status === "idle"
  useEffect(() => {
    if (idle && hasAuthToken()) loadDraft()
  }, [idle])
  return snapshot
}
