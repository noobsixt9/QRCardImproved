import { useEffect, useState } from "react"
import { useDraft } from "@/data/draft-store"
import { hasAuthToken, verificationApi } from "@/services/saasApi"

const text = (value) => (typeof value === "string" ? value.trim() : "")

/** True when the state from GET /verification has a verification that visitors can see now. */
export function hasActiveVerification(state) {
  return Boolean(state?.work?.verified?.active || (state?.student?.available && state?.student?.verified?.active))
}

/**
 * The owner's verifications from the server, with the calls that change them.
 * Whether a verification shows depends on the published company, institution and profile
 * type, and on a team's company lock (pass the locking team's name as `teamLock`), so the
 * state is read again whenever one of those changes.
 * Each action resolves its result and throws the request's error for the caller to word.
 * `hasActive` turns true the moment a code is confirmed, with no reload.
 */
export function useVerifications(teamLock = "") {
  const { profile } = useDraft()
  const watch = [profile?.company, profile?.profile_type, profile?.student?.institution, teamLock].map(text).join("|")
  const [result, setResult] = useState({ state: null, error: null, loadedFor: null })
  const [attempt, setAttempt] = useState(0)
  const key = `${watch}|${attempt}`

  useEffect(() => {
    let cancelled = false
    verificationApi.get()
      .then((state) => { if (!cancelled) setResult({ state, error: null, loadedFor: key }) })
      .catch((error) => { if (!cancelled) setResult((prev) => ({ state: prev.state, error, loadedFor: key })) })
    return () => { cancelled = true }
  }, [key])

  const setState = (state) => setResult((prev) => ({ ...prev, state, error: null }))

  return {
    state: result.state,
    hasActive: hasActiveVerification(result.state),
    // Only a failed first load is an error worth a panel; a failed refresh keeps what is shown.
    error: result.state ? null : result.error,
    loading: !result.state && result.loadedFor !== key,
    retry: () => setAttempt((n) => n + 1),
    /** Sends a code. Resolves { pending, email_sent }. */
    request: async (kind, email) => {
      const sent = await verificationApi.request(kind, email)
      setResult((prev) => {
        const slot = kind === "STUDENT" ? "student" : "work"
        if (!prev.state) return prev
        return { ...prev, state: { ...prev.state, [slot]: { ...prev.state[slot], pending: sent.pending } } }
      })
      return sent
    },
    confirm: async (kind, code) => {
      try {
        const state = await verificationApi.confirm(kind, code)
        setState(state)
        return state
      } catch (err) {
        // A request that expired or ran out of tries is gone on the server: show that here too.
        if (["EXPIRED", "TOO_MANY_ATTEMPTS", "NO_PENDING"].includes(err?.body?.code)) setAttempt((n) => n + 1)
        throw err
      }
    },
    remove: async (kind) => {
      const state = await verificationApi.remove(kind)
      setState(state)
      return state
    },
  }
}

/** Whether the signed-in owner has a verification visitors can see, for previews elsewhere in the app. False until known. */
export function useHasActiveVerification() {
  const [active, setActive] = useState(false)
  useEffect(() => {
    if (!hasAuthToken()) return undefined
    let cancelled = false
    verificationApi.get()
      .then((state) => { if (!cancelled) setActive(hasActiveVerification(state)) })
      .catch(() => { /* the preview simply shows no icon */ })
    return () => { cancelled = true }
  }, [])
  return active
}

/** Whole seconds until `iso`, counted down once a second; 0 when it has passed or there is none. */
export function useSecondsUntil(iso) {
  const target = iso ? new Date(iso).getTime() : 0
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!target) return undefined
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const timer = setInterval(tick, 1000)
    return () => { clearTimeout(first); clearInterval(timer) }
  }, [target])

  return target ? Math.max(0, Math.ceil((target - now) / 1000)) : 0
}
