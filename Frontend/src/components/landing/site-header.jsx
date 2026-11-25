import { SurfaceLink } from "@/components/surface/surface-link"
import { useEffect, useState } from "react"
import { Link, useLocation } from "react-router-dom"
import { motion, useScroll, useSpring } from "motion/react"
import { Menu, Moon, Sun } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { LanguageSwitch } from "@/components/app/language-switch"
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { useTheme } from "@/hooks/use-theme"
import { useLandingText } from "@/i18n/use-landing-text"
import { cn } from "@/lib/utils"
import { Logo } from "./primitives"
import { useCta } from "./shared"

// Log In and Get Started open in a new tab, so the landing page stays open behind them.
const NEW_TAB = { target: "_blank", rel: "noopener" }

/* `label` is a key of the `landing` namespace. */
const NAV = [
  { href: "#features", label: "nav.features" },
  { href: "#studio", label: "nav.studio" },
  { href: "#codes", label: "nav.codes" },
  { href: "#pricing", label: "nav.pricing" },
  { href: "#faq", label: "nav.faq" },
  // `wide`: the bar only has room for it from 1024px up; on a phone it is in the menu.
  { href: "#contact", label: "nav.contact", wide: true },
]
/*
 * Pages of the site itself (not sections of the landing page). `wide` marks a link the bar
 * only has room for from 1024px up: between 768px and 1023px the bar already holds six
 * links, the language switch and both buttons, so that link is left out there (it is in the
 * footer of every page, and in the menu on a phone).
 */
const PAGES = [{ to: "/blog", label: "nav.blog" }]

export function SiteHeader() {
  const { theme, toggle } = useTheme()
  const { t } = useLandingText()
  const cta = useCta()
  const [scrolled, setScrolled] = useState(false)
  // Section links only resolve on the landing page; elsewhere they go back to it.
  const { pathname } = useLocation()
  const prefix = pathname === "/" ? "" : "/"
  const onLanding = prefix === ""
  const onPage = (item) => (pathname === item.to || pathname.startsWith(`${item.to}/`) ? "page" : undefined)
  // The nav section currently crossing the middle of the screen, if any.
  const [active, setActive] = useState("")
  const { scrollYProgress } = useScroll()
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 30, restDelta: 0.001 })

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  // Scroll-spy: a section is current while it crosses a line just above mid-screen.
  useEffect(() => {
    if (!onLanding || typeof IntersectionObserver === "undefined") return
    const visible = new Set()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id)
          else visible.delete(entry.target.id)
        }
        // If two overlap the line, the later one in the page wins.
        const hit = NAV.findLast((item) => visible.has(item.href.slice(1)))
        setActive(hit?.href ?? "")
      },
      { rootMargin: "-45% 0px -55% 0px", threshold: 0 },
    )
    for (const item of NAV) {
      const section = document.getElementById(item.href.slice(1))
      if (section) observer.observe(section)
    }
    return () => observer.disconnect()
  }, [onLanding])

  const current = (item) => (onLanding && active === item.href ? "location" : undefined)

  const themeLabel = t(theme === "dark" ? "header.themeToLight" : "header.themeToDark")

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b border-transparent transition-colors duration-500",
        scrolled && "border-border bg-background/70 backdrop-blur-xl",
      )}
    >
      {/* Between md and lg the full menu, the language switch and both buttons share the bar, so it is set a little tighter there. */}
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-6 px-6 md:max-lg:gap-2">
        <a href={prefix ? "/" : "#top"} aria-label={t("header.home")} className="shrink-0">
          <Logo />
        </a>

        <nav
          aria-label={t("header.mainNav")}
          className={cn(
            "hidden items-center gap-1 rounded-full border border-transparent p-1 transition-[background-color,border-color,box-shadow] duration-500 md:flex md:max-lg:gap-0",
            scrolled && "border-border bg-card/60 shadow-sm backdrop-blur-xl",
          )}
        >
          {NAV.map((item) => (
            <Button
              key={item.href}
              variant="ghost"
              size="sm"
              className={cn("rounded-full px-3 text-muted-foreground aria-[current]:bg-muted aria-[current]:text-foreground md:max-lg:px-2", item.wide && "md:max-lg:hidden")}
              asChild
            >
              <a href={prefix + item.href} aria-current={current(item)}>{t(item.label)}</a>
            </Button>
          ))}
          {PAGES.map((item) => (
            <Button
              key={item.to}
              variant="ghost"
              size="sm"
              className={cn("rounded-full px-3 text-muted-foreground aria-[current]:bg-muted aria-[current]:text-foreground md:max-lg:px-2", item.wide && "md:max-lg:hidden")}
              asChild
            >
              <Link to={item.to} aria-current={onPage(item)}>{t(item.label)}</Link>
            </Button>
          ))}
        </nav>

        <div className="flex items-center gap-1.5">
          {/* In the bar from 640px up; on a phone it is the first thing in the menu. */}
          <LanguageSwitch className="hidden sm:flex" />
          <Button variant="ghost" size="icon" className="rounded-full" onClick={toggle} aria-label={themeLabel}>
            {theme === "dark" ? <Sun /> : <Moon />}
          </Button>

          {!cta.loggedIn && (
            <Button variant="ghost" className="hidden rounded-full px-3 md:inline-flex md:max-lg:px-2" asChild>
              <SurfaceLink surface="app" to="/login" {...NEW_TAB}>{t("header.login")}</SurfaceLink>
            </Button>
          )}
          {/* Always visible, so there is a way to sign up from any scroll position on a phone. */}
          <Button className="rounded-full px-4 md:max-lg:px-3" asChild>
            <SurfaceLink to={cta.href} {...(cta.loggedIn ? {} : NEW_TAB)}>{cta.loggedIn ? t("header.dashboard") : t("header.getStarted")}</SurfaceLink>
          </Button>

          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="rounded-full md:hidden" aria-label={t("header.openMenu")}>
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="font-sans">
              <SheetHeader>
                <SheetTitle><Logo /></SheetTitle>
                <SheetDescription>{t("header.tagline")}</SheetDescription>
              </SheetHeader>
              <div className="flex items-center justify-between gap-3 px-4 sm:hidden">
                <span className="text-sm text-muted-foreground">{t("header.language")}</span>
                <LanguageSwitch />
              </div>
              <nav aria-label={t("header.mobileNav")} className="flex flex-col px-4">
                {NAV.map((item) => (
                  <SheetClose key={item.href} asChild>
                    <Button variant="ghost" size="lg" className="justify-start text-base aria-[current]:bg-muted aria-[current]:text-foreground" asChild>
                      <a href={prefix + item.href} aria-current={current(item)}>{t(item.label)}</a>
                    </Button>
                  </SheetClose>
                ))}
                {PAGES.map((item) => (
                  <SheetClose key={item.to} asChild>
                    <Button variant="ghost" size="lg" className="justify-start text-base aria-[current]:bg-muted aria-[current]:text-foreground" asChild>
                      <Link to={item.to} aria-current={onPage(item)}>{t(item.label)}</Link>
                    </Button>
                  </SheetClose>
                ))}
              </nav>
              <Separator />
              <div className="flex flex-col gap-2 px-4">
                {!cta.loggedIn && (
                  <Button variant="outline" size="lg" className="rounded-full" asChild>
                    <SurfaceLink surface="app" to="/login" {...NEW_TAB}>{t("header.login")}</SurfaceLink>
                  </Button>
                )}
                <Button size="lg" className="rounded-full" asChild>
                  <SurfaceLink to={cta.href} {...(cta.loggedIn ? {} : NEW_TAB)}>{cta.loggedIn ? t("header.dashboard") : t("header.getStarted")}</SurfaceLink>
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>

      {/* How far down the page you are. */}
      {onLanding && (
        <motion.div aria-hidden="true" className="absolute inset-x-0 -bottom-px h-0.5 origin-left bg-signal" style={{ scaleX: progress }} />
      )}
    </header>
  )
}
