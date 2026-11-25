import { useState } from "react"
import { surfaces } from "@/config/surfaces"
import { homePath } from "@/config/surface-routes"

export const EASE = [0.16, 1, 0.3, 1]

/** The landing page's card: rounded, ringed, lit under the pointer (with `trackPointer`). */
export const TILE = "spotlight h-full rounded-3xl py-6 ring-1 ring-foreground/8 transition-[box-shadow] duration-500 [--card-spacing:--spacing(6)] hover:ring-foreground/20 sm:py-8 sm:[--card-spacing:--spacing(8)]"

/**
 * Where the main call to action should send this visitor. Always a path of the APP surface:
 * render it with <SurfaceLink surface="app">. In split mode the site cannot see the app's
 * session (storage is per address), so the visitor is always offered sign-up and log-in; the
 * app's own /login sends someone who is already signed in straight to their dashboard.
 */
export function useCta() {
  const [cta] = useState(() => {
    let token = null
    let role = ""
    try {
      token = localStorage.getItem("token")
      role = (localStorage.getItem("userRole") || "").toUpperCase()
    } catch { /* storage unavailable */ }
    if (!token || surfaces.split) return { loggedIn: false, href: "/register" }
    return { loggedIn: true, href: homePath(role) }
  })
  return cta
}

/** Feeds the pointer position to the `.spotlight` utility. */
export function trackPointer(e) {
  const box = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty("--mx", `${e.clientX - box.left}px`)
  e.currentTarget.style.setProperty("--my", `${e.clientY - box.top}px`)
}
