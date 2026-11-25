import { useState } from "react"

/**
 * Remembers the last non-empty value, so a dialog keeps its content while it
 * animates closed after its target has been cleared.
 */
export function useLastValue(value) {
  const [last, setLast] = useState(value)
  if (value != null && value !== last) setLast(value)
  return value ?? last
}
