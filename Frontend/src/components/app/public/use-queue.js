import { useCallback, useEffect, useState } from "react"
import { queuesApi } from "@/services/saasApi"
import {
  buzz, clearTicketToken, pollDelay, readQueues, readTicket, readTicketToken, saveTicketToken, ticketEnded, wasJustCalled,
} from "./queue-utils"

const sameUser = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase()

/** The ticket this browser holds for the profile, or null. A token that is not (or no longer) one is forgotten. */
async function loadTicket(username) {
  const token = readTicketToken(username)
  if (!token) return null
  try {
    const ticket = readTicket(await queuesApi.ticket(token))
    // A ticket link opened on the wrong profile's page is not this profile's ticket.
    if (ticket && sameUser(ticket.username, username)) return ticket
  } catch (err) {
    if (err?.status !== 404 && err?.status !== 410) throw err
  }
  clearTicketToken(username)
  return null
}

/**
 * Queue tokens on a public profile: the business's open queues, and this visitor's own
 * ticket when their browser holds one (or the page was opened from a ticket link).
 *
 * While the tab is visible it asks again every 12 seconds; it stops while the tab is hidden
 * and asks at once when it comes back; after a failure it waits longer each time. Nothing is
 * fetched when `active` is false (a preview). `stale` is true while the last try failed.
 *
 * - `join(queueId, { name, phone })` — resolves the new ticket; rejects with the request error
 * - `leave()` — gives the place up
 * - `dismiss()` — forgets a ticket that is over
 * - `token()` — the ticket's token, for the "open on another device" link
 */
export function useQueue(username, active) {
  const [state, setState] = useState({ key: "", ready: false, queues: [], ticket: null, stale: false })
  const [version, setVersion] = useState(0)
  const key = active ? username : ""

  useEffect(() => {
    if (!key) return undefined
    let cancelled = false
    let timer = null
    let failures = 0
    let busy = false
    let last = null

    const tick = async () => {
      if (cancelled || busy || document.visibilityState !== "visible") return
      busy = true
      let wait = null
      try {
        const ticket = await loadTicket(key)
        const queues = ticket ? [] : readQueues(await queuesApi.publicStatus(key))
        if (cancelled) return
        failures = 0
        if (wasJustCalled(last, ticket)) buzz()
        last = ticket
        setState({ key, ready: true, queues, ticket, stale: false })
        // A ticket that is over, or a business with no open queue, is not asked about again
        // until the visitor comes back to the tab.
        if (ticket ? !ticketEnded(ticket) : queues.length > 0) wait = pollDelay(0)
      } catch {
        if (cancelled) return
        failures += 1
        setState((current) => (current.key === key ? { ...current, stale: true } : { key, ready: true, queues: [], ticket: null, stale: true }))
        wait = pollDelay(failures)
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
  }, [key, version])

  const mine = key && state.key === key
  const restart = useCallback(() => setVersion((n) => n + 1), [])

  const join = useCallback(async (queueId, { name = "", phone = "" } = {}) => {
    if (!key) throw new Error("")
    const held = readTicketToken(key)
    const result = await queuesApi.join(key, queueId, {
      ...(name.trim() ? { name: name.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(held ? { ticket: held } : {}),
    })
    const ticket = readTicket(result)
    if (result?.token) saveTicketToken(key, result.token)
    if (ticket) setState({ key, ready: true, queues: [], ticket, stale: false })
    restart()
    return ticket
  }, [key, restart])

  const leave = useCallback(async () => {
    const token = readTicketToken(key)
    if (!key || !token) throw new Error("")
    await queuesApi.leave(token)
    clearTicketToken(key)
    setState((current) => (current.key === key ? { ...current, ticket: null } : current))
    restart()
  }, [key, restart])

  const dismiss = useCallback(() => {
    if (!key) return
    clearTicketToken(key)
    setState((current) => (current.key === key ? { ...current, ticket: null } : current))
    restart()
  }, [key, restart])

  const token = useCallback(() => (key ? readTicketToken(key) : ""), [key])

  return {
    ready: Boolean(mine) && state.ready,
    queues: mine ? state.queues : [],
    ticket: mine ? state.ticket : null,
    stale: Boolean(mine) && state.stale,
    join,
    leave,
    dismiss,
    token,
  }
}
