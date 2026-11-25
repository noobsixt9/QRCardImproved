import { useCallback, useEffect, useState } from "react"

/**
 * Loads `fetcher(arg)` whenever `arg` changes (nothing is loaded while it is empty) and
 * again on `reload()`. `fetcher` must be a stable function (a module-level one).
 *
 *   data     the last answer for this `arg`; kept on screen while a reload is running
 *   error    why the last load failed, or ""
 *   loading  true until the current load has answered
 *   setData  replaces the data in place, after an action that returned the new state
 *
 * With `keepPrevious` the answer for the previous `arg` stays on screen until the new one
 * arrives (a list being searched or paged), instead of going back to the loading state.
 */
export function useAdminResource(fetcher, arg, { keepPrevious = false } = {}) {
  const [state, setState] = useState({ arg: null, stamp: "", data: null, error: "" })
  const [round, setRound] = useState(0)
  const stamp = arg ? `${arg}#${round}` : ""

  useEffect(() => {
    if (!arg) return undefined
    let live = true
    const done = `${arg}#${round}`
    fetcher(arg)
      .then((data) => { if (live) setState({ arg, stamp: done, data, error: "" }) })
      .catch((err) => { if (live) setState((current) => ({ arg, stamp: done, data: current.arg === arg || keepPrevious ? current.data : null, error: err.message || "Request failed" })) })
    return () => { live = false }
  }, [fetcher, arg, round, keepPrevious])

  const reload = useCallback(() => setRound((current) => current + 1), [])
  const setData = useCallback((data) => setState((current) => ({ ...current, data, error: "" })), [])

  const current = Boolean(arg) && state.arg === arg
  return {
    data: current || (keepPrevious && Boolean(arg)) ? state.data : null,
    error: current && state.stamp === stamp ? state.error : "",
    loading: Boolean(arg) && state.stamp !== stamp,
    reload,
    setData,
  }
}
