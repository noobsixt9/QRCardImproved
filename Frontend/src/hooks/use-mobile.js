import { useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768
const QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

function subscribe(listener) {
  const mql = window.matchMedia(QUERY)
  mql.addEventListener("change", listener)
  return () => mql.removeEventListener("change", listener)
}

/** True while the viewport is narrower than the tablet breakpoint. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches, () => false)
}
