import { useEffect } from "react"
import { ChartNoAxesCombined, Lock, Moon, Package, ShieldCheck, Sun, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Logo } from "@/components/landing/primitives"
import { useTheme } from "@/hooks/use-theme"

/* What the console is for, in three titles. */
const AREAS = [
  { icon: Package, title: "Orders and Fulfilment" },
  { icon: Users, title: "People and Plans" },
  { icon: ChartNoAxesCombined, title: "Revenue and Analytics" },
]

/*
 * Each block eases in once, a beat after the one before it. `fill-mode-both` holds the
 * starting state during the delay, so nothing flashes; people who ask for reduced motion
 * get the page as it is, at once.
 */
const ENTER = "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:duration-700 motion-safe:ease-out motion-safe:fill-mode-both"

/**
 * The frame of the admin sign-in pages: a dark brand panel beside a quiet form column.
 * Deliberately not the customer one (components/app/auth-layout.jsx): no sample card, no
 * sign-up pitch, no way to make an account. The brand panel keeps its own dark palette in
 * both themes; the form column follows the theme.
 */
export function AdminAuthLayout({ title, description, children, footer }) {
  const { theme, toggle } = useTheme()

  useEffect(() => {
    const previous = document.title
    document.title = `${title} — QRCard Admin`
    return () => { document.title = previous }
  }, [title])

  return (
    <div className="grid min-h-svh bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Brand panel */}
      <aside className="relative isolate hidden overflow-hidden bg-[oklch(0.15_0.018_165)] text-white lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        {/* One soft light in the brand green, drifting slowly, over a faint grid. Still for anyone who prefers no motion. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-48 -left-40 -z-10 size-[44rem] rounded-full bg-[radial-gradient(closest-side,oklch(0.6_0.15_160/0.28),transparent)] motion-safe:animate-[admin-drift_18s_ease-in-out_infinite_alternate]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 opacity-30 [background-image:linear-gradient(oklch(1_0_0/0.06)_1px,transparent_1px),linear-gradient(90deg,oklch(1_0_0/0.06)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_80%_70%_at_30%_30%,black,transparent)]"
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-px bg-gradient-to-b from-transparent via-white/15 to-transparent" />

        <div className={`flex items-center gap-3 ${ENTER} [animation-delay:60ms]`}>
          <Logo className="text-xl text-white" />
          <span className="h-4 w-px bg-white/20" aria-hidden="true" />
          <span className="text-sm text-white/60">Admin Console</span>
        </div>

        <div className="flex max-w-md flex-col gap-12">
          <h2 className={`font-sans text-[2.75rem] leading-[1.08] font-medium tracking-tight text-balance xl:text-5xl ${ENTER} [animation-delay:140ms]`}>
            Everything behind QRCard, in one place.
          </h2>

          <ul className={`flex flex-col ${ENTER} [animation-delay:240ms]`}>
            {AREAS.map((area) => (
              <li key={area.title} className="flex items-center gap-4 border-t border-white/10 py-4 last:border-b">
                <area.icon className="size-[1.125rem] shrink-0 text-[oklch(0.78_0.13_160)]" aria-hidden="true" />
                <span className="min-w-0 text-sm font-medium">{area.title}</span>
              </li>
            ))}
          </ul>
        </div>

        <p className={`flex items-center gap-2 text-xs text-white/45 ${ENTER} [animation-delay:320ms]`}>
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          QRCard staff only
        </p>
      </aside>

      {/* Form column */}
      <div className="relative flex min-h-svh flex-col">
        <header className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
          {/* The brand panel carries the logo on wide screens; here it is the only one. */}
          <div className="flex min-w-0 items-center gap-2.5 lg:invisible">
            <Logo className="text-lg" />
            <span className="rounded-full border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Admin Console</span>
          </div>
          <Button variant="ghost" size="icon" className="rounded-full" onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="flex w-full max-w-sm flex-col gap-8">
            <div className={`flex flex-col gap-5 ${ENTER} [animation-delay:120ms]`}>
              <span className="flex size-11 items-center justify-center rounded-xl border bg-card text-signal shadow-xs" aria-hidden="true">
                <ShieldCheck className="size-5" />
              </span>
              <div className="flex flex-col gap-2">
                <h1 className="font-sans text-[1.75rem] leading-tight font-medium tracking-tight">{title}</h1>
                {description && <p className="text-[0.9375rem] leading-relaxed text-pretty text-muted-foreground">{description}</p>}
              </div>
            </div>

            <div className={`${ENTER} [animation-delay:200ms]`}>{children}</div>

            {footer && <div className={`flex justify-center text-sm text-muted-foreground ${ENTER} [animation-delay:260ms]`}>{footer}</div>}
          </div>
        </main>

        <footer className="flex items-center justify-center gap-1.5 px-6 pb-6 text-xs text-muted-foreground lg:hidden">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          QRCard staff only
        </footer>
      </div>
    </div>
  )
}
