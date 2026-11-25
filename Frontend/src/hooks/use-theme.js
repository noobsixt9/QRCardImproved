import { useCallback, useSyncExternalStore } from "react"

/*
 * One theme for the whole app. The value lives in localStorage("theme") and on
 * <html data-theme="…">; every component that calls useTheme() sees the same
 * value and updates together, in this tab and in others.
 */

const listeners = new Set()
let fallback = "light" // used only when storage is unavailable (private mode)

function read() {
  try { return localStorage.getItem("theme") === "dark" ? "dark" : "light" }
  catch { return fallback }
}

function notify() {
  document.documentElement.setAttribute("data-theme", read())
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  // Another tab changed the theme.
  if (listeners.size === 1) window.addEventListener("storage", notify)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener("storage", notify)
  }
}

export function setTheme(next) {
  fallback = next === "dark" ? "dark" : "light"
  try { localStorage.setItem("theme", fallback) } catch { /* private mode */ }
  notify()
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, read, () => "light")
  const toggle = useCallback(() => setTheme(read() === "dark" ? "light" : "dark"), [])
  return { theme, toggle, setTheme }
}
