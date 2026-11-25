import { useEffect } from "react"
import { useLocation } from "react-router-dom"
import { surfaces } from "@/config/surfaces"
import { robotsForPage } from "@/config/robots-meta"

const MARK = "data-qrcard-robots"

function apply(content, owner) {
  if (typeof document === "undefined") return
  const own = document.head.querySelector(`meta[name="robots"][${MARK}="${owner}"]`)
  if (!content) { own?.remove(); return }
  const meta = own || document.createElement("meta")
  meta.setAttribute("name", "robots")
  meta.setAttribute(MARK, owner)
  meta.setAttribute("content", content)
  if (!own) document.head.appendChild(meta)
}

/**
 * Keeps <meta name="robots" content="noindex"> on every page that is not a public one
 * (config/robots-meta.js), on every navigation. Mounted once, in SurfaceGate.
 */
export function useRobotsMeta() {
  const location = useLocation()
  const content = robotsForPage(surfaces, location)
  useEffect(() => {
    apply(content, "route")
  }, [content])
}

/**
 * For a page whose address is public but whose state is not (a card its team switched off,
 * a card that has moved, a profile that does not exist): noindex while `active` is true.
 */
export function useNoIndex(active = true) {
  useEffect(() => {
    if (!active) return undefined
    apply("noindex", "state")
    return () => apply("", "state")
  }, [active])
}
