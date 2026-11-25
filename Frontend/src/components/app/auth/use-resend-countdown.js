import { useEffect, useState } from "react"

/**
 * Seconds left before another code may be asked for.
 * Returns [seconds, start]: `start(60)` begins a countdown; it ticks by the clock, so it stays
 * right when the tab was in the background.
 */
export function useResendCountdown() {
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!until) return undefined
    const timer = setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= until) clearInterval(timer)
    }, 500)
    return () => clearInterval(timer)
  }, [until])

  const start = (seconds) => {
    const current = Date.now()
    setNow(current)
    setUntil(current + Math.max(0, Number(seconds) || 0) * 1000)
  }
  const seconds = until > now ? Math.ceil((until - now) / 1000) : 0
  return [seconds, start]
}
