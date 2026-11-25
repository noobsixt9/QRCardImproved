import { useEffect, useState } from "react"

/**
 * Seconds counting down to zero: `[seconds, start]`. `start(n)` begins a new count.
 * Used for the pause before another email or code may be asked for.
 */
export function useCountdown(initial = 0) {
  const [seconds, setSeconds] = useState(initial)
  useEffect(() => {
    if (seconds <= 0) return undefined
    const timer = setTimeout(() => setSeconds((n) => n - 1), 1000)
    return () => clearTimeout(timer)
  }, [seconds])
  return [seconds, setSeconds]
}
