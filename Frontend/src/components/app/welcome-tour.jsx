import { useEffect, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router-dom"
import { Button } from "@/components/ui/button"
import { useShellText } from "@/i18n/use-shell-text"
import { hasAuthToken, profileSaasApi } from "@/services/saasApi"

/*
 * The first-run guided tour. It walks the person through the app one section at a time: each
 * step moves to that page, spotlights its item in the sidebar and shows a short note of what it
 * does. It lives above the routes so it survives the navigation between steps. It is shown once
 * and remembered on the server, and quietly does nothing on a touch layout where the sidebar is
 * hidden behind a menu (the spotlight has nothing to point at) — there the note is centred.
 */

// Each step: the page it visits (`to`), the element it points at (`target`, a data-tour value;
// defaults to the sidebar item for `to`), and its text keys. The Share step points at the
// "Share QR" button in the header rather than a sidebar item.
const STEPS = [
  { to: "/dashboard", key: "dashboard" },
  { to: "/analytics", key: "analytics" },
  { to: "/digital-profile", key: "profile" },
  { to: "/qr-codes", target: "share-qr", key: "share" },
  { to: "/card-design", key: "design" },
  { to: "/orders", key: "orders" },
]

const targetOf = (step) => step.target || step.to

/** The visible element for a step's target (some targets have a desktop and a mobile copy). */
function findTarget(step) {
  const nodes = document.querySelectorAll(`[data-tour="${targetOf(step)}"]`)
  for (const node of nodes) {
    const rect = node.getBoundingClientRect()
    if (rect.width > 0 && rect.height > 0) return node
  }
  return null
}

const POPOVER_W = 320
const GAP = 14

// Set once the tour has opened in this tab, so it does not restart on a later navigation.
let shownThisSession = false

/**
 * Where to put the popover: to the right of the spotlit item when it fits (a sidebar item), or
 * below it when it does not (a button in the top bar), or centred when there is nothing to point at.
 */
function placePopover(rect) {
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (!rect) {
    return { left: Math.max(16, (vw - POPOVER_W) / 2), top: Math.max(16, vh / 3) }
  }
  const clampLeft = (x) => Math.min(Math.max(16, x), vw - POPOVER_W - 16)
  const clampTop = (y) => Math.min(Math.max(16, y), vh - 16 - 220)
  // Prefer the right of the item; if that overflows, drop the note below the item instead.
  if (rect.right + GAP + POPOVER_W <= vw - 16) {
    return { left: rect.right + GAP, top: clampTop(rect.top) }
  }
  return { left: clampLeft(rect.right - POPOVER_W), top: clampTop(rect.bottom + GAP) }
}

export function WelcomeTour() {
  const { t } = useShellText()
  const navigate = useNavigate()
  const location = useLocation()
  const [step, setStep] = useState(-1)
  const [rect, setRect] = useState(null)
  const checked = useRef(false)

  // Decide once per session whether to run: signed in, and the tour not already finished.
  useEffect(() => {
    if (checked.current || shownThisSession || !hasAuthToken()) return
    checked.current = true
    profileSaasApi.get()
      .then((data) => {
        const onboarding = (data?.profile || data)?.onboarding
        if (!onboarding?.tour_done && !shownThisSession) {
          shownThisSession = true
          setStep(0)
          navigate(STEPS[0].to)
        }
      })
      .catch(() => {})
    // Re-checks only until it has run once (the guard above).
  }, [location.pathname, navigate])

  // Find and follow the current step's target (it appears after the page navigates in).
  useEffect(() => {
    if (step < 0) return undefined
    const current = STEPS[step]
    let tries = 0
    let timer
    const locate = () => {
      const el = findTarget(current)
      if (el) {
        el.scrollIntoView({ block: "nearest" })
        setRect(el.getBoundingClientRect())
      } else if (tries++ < 40) {
        timer = setTimeout(locate, 50)
      } else {
        setRect(null)
      }
    }
    locate()
    const follow = () => {
      const el = findTarget(current)
      setRect(el ? el.getBoundingClientRect() : null)
    }
    window.addEventListener("resize", follow)
    window.addEventListener("scroll", follow, true)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("resize", follow)
      window.removeEventListener("scroll", follow, true)
    }
  }, [step])

  if (step < 0) return null

  const total = STEPS.length
  const last = step === total - 1
  const go = (index) => { setRect(null); setStep(index); navigate(STEPS[index].to) }
  const finish = () => {
    setStep(-1)
    setRect(null)
    profileSaasApi.saveOnboarding({ tour: true }).catch(() => {})
    // The tour ends on the last section, so send the person back to the dashboard to start.
    navigate("/dashboard")
  }

  const pos = placePopover(rect)

  return (
    <div className="fixed inset-0 z-[200]">
      {/* Blocks clicks on the app while the tour runs. The spotlight below dims the rest when
          there is an item to point at; without one (a touch layout) this backdrop dims instead. */}
      <div className="absolute inset-0" style={rect ? undefined : { background: "rgba(2, 6, 23, 0.55)" }} />
      {/* The spotlight: a ring around the item with a large shadow that dims everything else. */}
      {rect && (
        <div
          className="pointer-events-none absolute rounded-lg ring-2 ring-background"
          style={{
            left: rect.left - 4,
            top: rect.top - 4,
            width: rect.width + 8,
            height: rect.height + 8,
            boxShadow: "0 0 0 9999px rgba(2, 6, 23, 0.55)",
          }}
        />
      )}
      {/* The note. */}
      <div
        role="dialog"
        aria-label={t("tour.aria")}
        className="absolute w-[20rem] max-w-[calc(100vw-2rem)] rounded-xl border bg-popover p-4 text-popover-foreground shadow-xl"
        style={{ left: pos.left, top: pos.top }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium tabular-nums text-muted-foreground">{t("tour.counter", { step: step + 1, total })}</span>
          <button type="button" onClick={finish} className="rounded-sm text-xs text-muted-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            {t("tour.skip")}
          </button>
        </div>
        <div className="mt-2 flex flex-col gap-1">
          <p className="text-sm font-semibold tracking-tight">{t(`tour.step.${STEPS[step].key}.title`)}</p>
          <p className="text-sm text-muted-foreground">{t(`tour.step.${STEPS[step].key}.body`)}</p>
        </div>
        <div className="mt-3 flex items-center justify-end gap-2">
          {step > 0 && (
            <Button type="button" variant="ghost" size="sm" className="rounded-full" onClick={() => go(step - 1)}>{t("tour.back")}</Button>
          )}
          <Button type="button" size="sm" className="rounded-full px-4" onClick={() => (last ? finish() : go(step + 1))}>
            {last ? t("tour.done") : t("tour.next")}
          </Button>
        </div>
      </div>
    </div>
  )
}
