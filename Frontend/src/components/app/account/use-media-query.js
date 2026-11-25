import { useCallback, useSyncExternalStore } from "react"

/** True while the viewport matches the CSS media query, e.g. "(min-width: 1024px)". */
export function useMediaQuery(query) {
  const subscribe = useCallback((listener) => {
    const mql = window.matchMedia(query)
    mql.addEventListener("change", listener)
    return () => mql.removeEventListener("change", listener)
  }, [query])
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false)
}
