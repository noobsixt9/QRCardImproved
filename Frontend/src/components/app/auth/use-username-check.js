import { useEffect, useState } from "react"
import { usernameCheckState } from "@/lib/username-rules"
import { identityApi } from "@/services/saasApi"

const DEBOUNCE_MS = 400

/**
 * Whether the username being typed can be taken: the form's own rules at once, then, a moment
 * after typing stops, the server's answer (GET /auth/username-available: reserved names and
 * names already taken). Returns usernameCheckState()'s { state, reason?, quiet? }.
 * A failed check is "unknown" and never blocks the form: the server checks again on submit.
 */
export function useUsernameCheck(username) {
  const [answer, setAnswer] = useState(null)
  const current = usernameCheckState(username, answer)
  const waiting = current.state === "checking"

  useEffect(() => {
    if (!waiting) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const data = await identityApi.usernameAvailable(username)
        if (!cancelled) setAnswer({ username, available: data?.available === true, reason: data?.reason || "" })
      } catch {
        if (!cancelled) setAnswer({ username, failed: true })
      }
    }, DEBOUNCE_MS)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [username, waiting])

  return current
}
