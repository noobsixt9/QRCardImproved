import { useEffect, useRef, useState } from "react"
import { Lock } from "lucide-react"
import { DashboardView } from "@/components/app/dashboard-view"
import { NAV_GROUPS } from "@/components/app/nav"
import { useLandingText } from "@/i18n/use-landing-text"
import { cn } from "@/lib/utils"
import { Logo } from "./primitives"

/* Sample account shown in the preview. Nothing here is fetched. */
const DEMO = {
  user: { username: "aarav", email: "aarav@studio.example" },
  profile: {
    full_name: "Aarav Shrestha",
    job_title: "Product Designer",
    company: "Studio",
    bio: "Turns complicated workflows into interfaces people enjoy using.",
    phone: "+977 980 000 0000",
    public_email: "aarav@studio.example",
    avatar_url: "set",
    website: "",
    social_links: { linkedin: "linkedin.com/in/aarav" },
    completeness_score: 95,
  },
  qr: { online: { scan_count: 128 }, offline: {} },
  orders: [
    { id: "a3f91c20", quantity: 200, status: "PROCESSING", created_at: "2026-11-14T09:00:00Z" },
    { id: "7be04d15", quantity: 100, status: "COMPLETED", created_at: "2026-09-02T09:00:00Z" },
  ],
}

/*
 * The side navigation comes from the app's own list, whose labels are English. The preview
 * shows them through the `landing` namespace: groups by their English label, items by their
 * address. Anything not listed here is shown with its English label.
 */
const GROUP_KEYS = {
  Overview: "demo.group.overview",
  "Your Card": "demo.group.yourCard",
  Print: "demo.group.print",
  Account: "demo.group.account",
}
const ITEM_KEYS = {
  "/dashboard": "demo.nav.dashboard",
  "/analytics": "demo.nav.analytics",
  "/contacts": "demo.nav.contacts",
  "/digital-profile": "demo.nav.profile",
  "/qr-codes": "demo.nav.qr",
  "/card-design": "demo.nav.cardDesign",
  "/orders": "demo.nav.orders",
  "/team": "demo.nav.team",
  "/settings": "demo.nav.settings",
}

/* The virtual screen the dashboard is laid out on before being scaled down. */
const DESKTOP = { width: 1360, height: 800 }
/* On a phone, show the dashboard as it looks on a phone, at a readable size. */
const PHONE = { width: 430, height: 560 }

/**
 * The real dashboard, rendered with sample data inside a browser frame and
 * scaled to fit its container. It is the same component the signed-in page
 * uses, so it can never drift from the product.
 */
export function DashboardFrame({ className }) {
  const { t, isNepali } = useLandingText()
  // In English the app's own label is shown as it is, so the preview cannot drift from the app.
  const label = (key, fallback) => (isNepali && key ? t(key) : fallback)
  const frame = useRef(null)
  const [view, setView] = useState({ ...DESKTOP, scale: 0.8, phone: false })

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const fit = () => {
      const phone = el.clientWidth < 560
      const screen = phone ? PHONE : DESKTOP
      setView({ ...screen, phone, scale: el.clientWidth / screen.width })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      ref={frame}
      className={cn("relative overflow-hidden rounded-2xl bg-background shadow-[0_60px_120px_-40px_rgb(0_0_0/0.7)] ring-1 ring-foreground/12", className)}
    >
      {/* Browser chrome */}
      <div className="flex h-9 items-center gap-2 border-b bg-card px-4 sm:h-10" aria-hidden="true">
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="size-2.5 rounded-full bg-foreground/15" />
        <span className="mx-auto flex h-5 w-1/2 max-w-xs items-center justify-center gap-1.5 rounded-full bg-muted font-mono text-[10px] text-muted-foreground sm:h-6 sm:text-xs">
          <Lock className="size-2.5" />
          qrcard.dev/dashboard
        </span>
      </div>

      {/* The product, inert: it is a picture of the app, not the app. */}
      <div inert aria-hidden="true" style={{ height: view.height * view.scale }} className="overflow-hidden">
        <div className="flex origin-top-left" style={{ width: view.width, height: view.height, transform: `scale(${view.scale})` }}>
          <aside className={cn("w-60 shrink-0 flex-col gap-6 border-r bg-card px-3 py-4", view.phone ? "hidden" : "flex")}>
            <Logo className="px-2" />
            {NAV_GROUPS.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                <span className="px-2 pb-1 text-xs text-muted-foreground">{label(GROUP_KEYS[group.label], group.label)}</span>
                {group.items.map((item) => (
                  <span
                    key={item.to}
                    className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm", item.to === "/dashboard" ? "bg-muted font-medium" : "text-muted-foreground")}
                  >
                    <item.icon className="size-4" />
                    {label(ITEM_KEYS[item.to], item.label)}
                  </span>
                ))}
              </div>
            ))}
            <div className="mt-auto flex items-center gap-2.5 rounded-lg px-2 py-1.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-medium text-primary-foreground">AS</span>
              <span className="flex flex-col leading-tight">
                <span className="text-sm font-medium">aarav</span>
                <span className="text-xs text-muted-foreground">aarav@studio.example</span>
              </span>
            </div>
          </aside>
          <div className={cn("min-w-0 flex-1", view.phone ? "px-4 py-5" : "px-10 py-8")}>
            <DashboardView {...DEMO} />
          </div>
        </div>
      </div>

      {/* Fades the cut-off bottom edge into the page */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-linear-to-t from-background to-transparent" />
    </div>
  )
}
