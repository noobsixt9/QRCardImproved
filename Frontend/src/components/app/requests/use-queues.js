import { useCallback, useEffect, useRef, useState } from "react"
import { CONSOLE_POLL_MS, pollDelay } from "@/components/app/public/queue-utils"
import { hasAuthToken, queuesApi } from "@/services/saasApi"

const list = (value) => (Array.isArray(value) ? value : [])

/**
 * The owner's queues. `status` is "loading" | "ready" | "error".
 * `create(name)` adds one and resolves it; `sync(queue)` puts a changed queue back in the
 * list; `drop(id)` takes a deleted one out. `create` rejects with the request error.
 */
export function useQueues() {
  const [state, setState] = useState(() => ({ status: hasAuthToken() ? "loading" : "ready", isBusiness: false, maxQueues: 3, queues: [] }))
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!hasAuthToken()) return undefined
    let alive = true
    queuesApi.list()
      .then((data) => {
        if (!alive) return
        setState({ status: "ready", isBusiness: data?.is_business === true, maxQueues: Number(data?.max_queues) || 3, queues: list(data?.queues) })
      })
      .catch(() => { if (alive) setState((s) => ({ ...s, status: "error" })) })
    return () => { alive = false }
  }, [attempt])

  const retry = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }))
    setAttempt((n) => n + 1)
  }, [])

  const create = useCallback(async (name) => {
    const queue = await queuesApi.create({ name })
    if (queue?.id) setState((s) => ({ ...s, queues: [...s.queues, queue] }))
    return queue
  }, [])

  const sync = useCallback((queue) => {
    if (!queue?.id) return
    setState((s) => ({ ...s, queues: s.queues.map((item) => (item.id === queue.id ? { ...item, ...queue } : item)) }))
  }, [])

  const drop = useCallback((id) => {
    setState((s) => ({ ...s, queues: s.queues.filter((item) => item.id !== id) }))
  }, [])

  return { ...state, retry, create, sync, drop }
}

const isState = (data) => Boolean(data?.queue?.id) && Array.isArray(data.waiting)

/**
 * One queue's console: today's line, refreshed every few seconds while the tab is visible
 * (not while it is hidden; more slowly after a failure). Used by the Queue tab and by the
 * display screen.
 *
 * `status` is "loading" | "ready" | "missing" (not found, or not the caller's) | "error".
 * `stale` is true while the last refresh failed and older numbers are still on screen.
 * `act(body)`, `addPerson(payload)` and `update(payload)` send a change and show the state
 * the server answers with; each rejects with the request error. `remove()` deletes the queue.
 */
export function useQueueConsole(queueId, interval = CONSOLE_POLL_MS) {
  const [state, setState] = useState({ id: "", status: "loading", data: null, stale: false })
  // Goes up whenever a newer state is known, so a slower refresh that started earlier is dropped.
  const seq = useRef(0)

  useEffect(() => {
    if (!queueId || !hasAuthToken()) return undefined
    let cancelled = false
    let timer = null
    let failures = 0
    let busy = false

    const tick = async () => {
      if (cancelled || busy || document.visibilityState !== "visible") return
      busy = true
      const started = seq.current
      let wait = interval
      try {
        const data = await queuesApi.state(queueId)
        if (cancelled) return
        failures = 0
        if (started === seq.current && isState(data)) setState({ id: queueId, status: "ready", data, stale: false })
      } catch (err) {
        if (cancelled) return
        if (err?.status === 404) {
          setState({ id: queueId, status: "missing", data: null, stale: false })
          wait = null
        } else {
          failures += 1
          setState((current) => (current.id === queueId && current.data ? { ...current, stale: true } : { id: queueId, status: "error", data: null, stale: true }))
          wait = pollDelay(failures, interval, 60000)
        }
      } finally {
        busy = false
      }
      if (!cancelled && wait !== null) timer = setTimeout(tick, wait)
    }

    const onVisibility = () => {
      clearTimeout(timer)
      if (document.visibilityState === "visible") tick()
    }
    document.addEventListener("visibilitychange", onVisibility)
    tick()
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [queueId, interval])

  const show = useCallback((data) => {
    if (!isState(data)) return
    seq.current += 1
    setState({ id: data.queue.id, status: "ready", data, stale: false })
  }, [])

  const act = useCallback(async (body) => {
    const data = await queuesApi.act(queueId, body)
    show(data)
    return data
  }, [queueId, show])

  const addPerson = useCallback(async (payload) => {
    const data = await queuesApi.addPerson(queueId, payload)
    show(data)
    return data
  }, [queueId, show])

  const update = useCallback(async (payload) => {
    const data = await queuesApi.update(queueId, payload)
    show(data)
    return data
  }, [queueId, show])

  const remove = useCallback(() => queuesApi.remove(queueId), [queueId])

  const mine = state.id === queueId
  return {
    status: mine ? state.status : "loading",
    data: mine ? state.data : null,
    stale: mine && state.stale,
    act,
    addPerson,
    update,
    remove,
  }
}
