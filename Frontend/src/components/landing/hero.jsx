import { SurfaceLink } from "@/components/surface/surface-link"
import { openOn } from "@/config/surfaces"
import { useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from "motion/react"
import { ArrowRight, Globe, Mail, Phone } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput, InputGroupText } from "@/components/ui/input-group"
import { useLandingText } from "@/i18n/use-landing-text"
import { useIdentityText } from "@/i18n/use-identity-text"
import { useUsernameCheck } from "@/components/app/auth/use-username-check"
import { cleanUsernameInput } from "@/lib/username-rules"
import { cn } from "@/lib/utils"
import { Logo } from "./primitives"
import { EASE, useCta } from "./shared"
import { DashboardFrame } from "./dashboard-frame"
import { QrMatrix } from "./qr-matrix"

/* What the card is doing at each stretch of the scroll. The text is `scene.<id>.title` / `.body`. */
const SCENES = [
  { from: 0, to: 0.17, id: "card" },
  { from: 0.2, to: 0.36, id: "front" },
  { from: 0.52, to: 0.7, id: "back" },
  { from: 0.8, to: 1, id: "scan" },
]

/** Copy on the left, the product itself on the right. */
export function Hero() {
  const cta = useCta()
  const { t, isNepali } = useLandingText()
  // The headline rises word by word (split at spaces only); the closing words take the brand colour.
  const start = t("hero.headline.start").split(" ")
  const accent = t("hero.headline.accent").split(" ")
  const headline = [...start, ...accent]
  const navigate = useNavigate()
  const [handle, setHandle] = useState("")
  // The same check sign-up makes: the name's own rules, then whether it is reserved or taken.
  const { t: identityText } = useIdentityText()
  const handleCheck = useUsernameCheck(handle)
  const [claimTried, setClaimTried] = useState(false)
  const handleRefused = handleCheck.state === "unavailable" || (handleCheck.state === "invalid" && (!handleCheck.quiet || claimTried))
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] })

  // Carry the chosen username into sign-up; with none, just start sign-up.
  const claim = (e) => {
    e.preventDefault()
    // A name that cannot be taken stays here, with the reason under the box.
    if (handle && (handleCheck.state === "invalid" || handleCheck.state === "unavailable")) { setClaimTried(true); return }
    openOn("app", handle ? `/register?username=${encodeURIComponent(handle)}` : "/register", navigate)
  }

  // The dashboard sits at an angle and swings round to face you as you scroll.
  const rotateY = useTransform(scrollYProgress, [0, 0.6], [-16, -4])
  const rotateX = useTransform(scrollYProgress, [0, 0.6], [7, 1])
  const drift = useTransform(scrollYProgress, [0, 1], [0, -50])

  return (
    <section id="top" ref={ref} className="relative overflow-hidden pt-14">
      <div aria-hidden="true" className="bg-grid pointer-events-none absolute inset-0" />
      <div aria-hidden="true" className="light-pool absolute top-1/4 right-[-10%] h-[70vh] w-[min(90vw,56rem)] opacity-70" />

      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 py-16 sm:py-20 lg:min-h-[calc(100svh-3.5rem)] lg:grid-cols-[1fr_1fr] lg:gap-12 lg:py-12">
        {/* Copy */}
        <div className="flex min-w-0 flex-col items-start gap-7">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE }}
          >
            <Badge variant="outline" className="h-7 border-signal/30 bg-signal/8 px-3 text-sm text-signal">
              {t("hero.badge")}
            </Badge>
          </motion.div>

          <h1
            // Devanagari needs a looser line and a little padding, or the mask cuts its matras.
            className={cn("font-sans text-5xl leading-[1.03] font-medium tracking-tighter text-balance sm:text-6xl", isNepali && "leading-[1.45] tracking-normal")}
            aria-label={headline.join(" ")}
          >
            {headline.map((word, i) => (
              <span key={i} className="inline-block overflow-hidden pb-[0.14em] align-bottom" aria-hidden="true">
                <motion.span
                  className={cn("inline-block", i >= start.length ? "text-signal" : "text-fade", isNepali && "py-[0.1em]")}
                  initial={{ y: "110%" }}
                  animate={{ y: 0 }}
                  transition={{ duration: 1, ease: EASE, delay: 0.1 + i * 0.07 }}
                >
                  {word}&nbsp;
                </motion.span>
              </span>
            ))}
          </h1>

          <motion.p
            className="max-w-lg text-lg text-pretty text-muted-foreground"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: EASE, delay: 0.7 }}
          >
            {t("hero.lede")}
          </motion.p>

          <motion.div
            className={cn("flex gap-3", cta.loggedIn ? "flex-wrap items-center" : "w-full max-w-md flex-col items-start")}
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, ease: EASE, delay: 0.82 }}
          >
            {cta.loggedIn ? (
              <Button size="lg" className="group/cta h-12 rounded-full px-6 text-base" asChild>
                <SurfaceLink to={cta.href}>
                  {t("hero.openDashboard")}
                  <ArrowRight data-icon="inline-end" className="transition-transform duration-300 group-hover/cta:translate-x-1" />
                </SurfaceLink>
              </Button>
            ) : (
              <form onSubmit={claim} className="w-full" aria-label={t("hero.claimAria")}>
                <InputGroup className="h-12 rounded-full bg-card/70 backdrop-blur-sm dark:bg-card/70">
                  <InputGroupAddon className="pl-4">
                    <InputGroupText className="font-mono">qrcard.dev/u/</InputGroupText>
                  </InputGroupAddon>
                  <InputGroupInput
                    name="username"
                    value={handle}
                    onChange={(e) => { setHandle(cleanUsernameInput(e.target.value)); setClaimTried(false) }}
                    placeholder={t("hero.usernamePlaceholder")}
                    maxLength={20}
                    aria-invalid={handleRefused || undefined}
                    aria-describedby="hero-username-status"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-label={t("hero.usernameAria")}
                    className="h-full min-w-0 pl-0.5! font-mono"
                  />
                  <InputGroupAddon align="inline-end" className="pr-1.5 has-[>button]:mr-0">
                    <InputGroupButton type="submit" variant="default" size="sm" className="group/cta h-9 rounded-full px-4">
                      {t("hero.claim")}
                      <ArrowRight data-icon="inline-end" className="transition-transform duration-300 group-hover/cta:translate-x-1" />
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
                <p id="hero-username-status" aria-live="polite" className={cn("min-h-5 px-4 pt-1.5 text-sm", handleRefused ? "text-destructive" : "text-muted-foreground")}>
                  {handleRefused && identityText(`username.${handleCheck.reason}`)}
                  {handleCheck.state === "available" && <span className="text-signal">{identityText("username.available")}</span>}
                </p>
              </form>
            )}
            <Button size="lg" variant="ghost" className={cn("h-12 rounded-full text-base", cta.loggedIn ? "px-6" : "h-10 px-4")} asChild>
              <a href="#studio">{t("hero.tryStudio")}</a>
            </Button>
          </motion.div>

          <motion.p
            className="text-sm text-muted-foreground"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1, delay: 1.1 }}
          >
            {t("hero.note")}
          </motion.p>
        </div>

        {/* The product, running off the right edge on wide screens */}
        <div className="min-w-0 [perspective:2200px]">
          <motion.div
            initial={{ opacity: 0, x: 80 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 1.3, ease: EASE, delay: 0.6 }}
          >
            <motion.div className="origin-left will-change-transform lg:w-[150%]" style={{ rotateY, rotateX, y: drift }}>
              <DashboardFrame />
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>
  )
}

/**
 * A stage for the card. It starts lying back, then as the page scrolls it
 * stands up, turns over to show its code, and is scanned.
 */
// The card has real thickness: the two faces sit CARD_DEPTH apart in Z, and a short stack of
// panels fills the gap, so the turn shows a solid edge at 90° instead of a vanishing line.
const CARD_DEPTH = 11
const EDGE_PANELS = [-10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10]

export function CardScene() {
  const still = useReducedMotion()
  const { t } = useLandingText()
  const ref = useRef(null)
  // The page itself is smooth-scrolled (see LandingPage), so the scene follows
  // the scroll position directly, with no extra spring lagging behind it.
  const { scrollYProgress: p } = useScroll({ target: ref, offset: ["start start", "end end"] })

  // The card: lies back → stands → turns over → lifts to make room for the scan.
  const y = useTransform(p, [0, 0.2, 0.76, 0.9], ["16vh", "2vh", "2vh", "-3vh"])
  const rotateX = useTransform(p, [0, 0.2], [62, 0])
  const rotateZ = useTransform(p, [0, 0.2], [-10, 0])
  const rotateY = useTransform(p, [0.33, 0.61], [0, 180])
  const scale = useTransform(p, [0, 0.2, 0.76, 0.9], [0.9, 1, 1, 0.76])
  // The turn reads as a card tossed in space, not a flat billboard spin: it swells toward the
  // viewer and leans back through the mid-turn, so it never thins to an edge and "sticks" at 90°.
  const flipLift = useTransform(p, [0.33, 0.47, 0.61], [1, 1.06, 1])
  const flipTilt = useTransform(p, [0.33, 0.47, 0.61], [0, -8, 0])
  const sheen = useTransform(p, [0, 1], ["120%", "-60%"])
  const pool = useTransform(p, [0, 0.2, 1], [0.35, 0.9, 0.7])

  // The scanned profile rises from under the card.
  const resultOpacity = useTransform(p, [0.82, 0.92], [0, 1])
  const resultY = useTransform(p, [0.82, 0.94], [70, 0])

  // The card also leans toward the pointer, with a soft highlight that tracks it. The lean is a
  // small, springy delta added on top of whatever the scroll choreography is already doing.
  const px = useMotionValue(0.5)
  const py = useMotionValue(0.5)
  const spring = { stiffness: 140, damping: 18, mass: 0.5 }
  const tiltX = useSpring(useTransform(py, [0, 1], [7, -7]), spring)
  const tiltY = useSpring(useTransform(px, [0, 1], [-9, 9]), spring)
  const rotateXc = useTransform([rotateX, tiltX, flipTilt], ([a, b, c]) => a + b + c)
  const rotateYc = useTransform([rotateY, tiltY], ([a, b]) => a + b)
  const scaleC = useTransform([scale, flipLift], ([a, b]) => a * b)
  const glareX = useTransform(px, (v) => `${v * 100}%`)
  const glareY = useTransform(py, (v) => `${v * 100}%`)
  const glare = useMotionTemplate`radial-gradient(240px circle at ${glareX} ${glareY}, rgb(255 255 255 / 0.16), transparent 55%)`
  const track = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    px.set((e.clientX - r.left) / r.width)
    py.set((e.clientY - r.top) / r.height)
  }
  const untrack = () => { px.set(0.5); py.set(0.5) }

  return (
    <section id="card" ref={ref} className={cn("relative scroll-mt-14", still ? "" : "h-[220vh] sm:h-[300vh]")}>
      <div className={cn("flex flex-col items-center overflow-hidden", still ? "gap-16 px-6 py-24" : "sticky top-0 h-svh")}>
        {/* Scene captions */}
        {!still && SCENES.map((scene) => (
          <SceneCaption key={scene.id} progress={p} from={scene.from} to={scene.to} title={t(`scene.${scene.id}.title`)} body={t(`scene.${scene.id}.body`)} />
        ))}

        {/* The card */}
        <div className={cn("flex w-full items-center justify-center px-6 [perspective:1600px]", !still && "absolute inset-0")}>
          <motion.div
            aria-hidden="true"
            className="light-pool absolute h-[46vh] w-[min(90vw,52rem)] will-change-[opacity]"
            style={{ opacity: still ? 0.7 : pool }}
            animate={still ? undefined : { scale: [1, 1.05, 1] }}
            transition={still ? undefined : { repeat: Infinity, duration: 7, ease: "easeInOut" }}
          />

          <motion.div
            className="relative w-[min(86vw,38rem)]"
            onPointerMove={still ? undefined : track}
            onPointerLeave={still ? undefined : untrack}
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 1.2, ease: EASE }}
          >
            <motion.div
              className="relative aspect-[7/4] w-full will-change-transform [transform-style:preserve-3d]"
              style={still ? undefined : { y, rotateX: rotateXc, rotateY: rotateYc, rotateZ, scale: scaleC }}
            >
              {/* The card's thickness: a short stack of panels between the two faces, so the turn
                  shows a solid edge instead of thinning to a line at 90°. */}
              {!still && EDGE_PANELS.map((z) => (
                <div
                  key={z}
                  aria-hidden="true"
                  className="absolute inset-0 rounded-2xl bg-linear-to-b from-secondary via-foreground/12 to-secondary"
                  style={{ transform: `translateZ(${z}px)` }}
                />
              ))}

              <CardFace sheen={sheen} glare={still ? undefined : glare} depth={still ? 0 : CARD_DEPTH}>
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <Logo className="text-sm" />
                  <div className="flex flex-col gap-1">
                    <p className="truncate text-lg font-semibold tracking-tight sm:text-3xl">Aarav Shrestha</p>
                    <p className="truncate text-sm text-muted-foreground">Product Designer · Kathmandu</p>
                  </div>
                  <ul className="flex flex-col gap-1.5 font-mono text-[10px] text-muted-foreground sm:text-xs">
                    <li className="flex items-center gap-2"><Phone className="size-3 text-signal" />+977 980 000 0000</li>
                    <li className="flex items-center gap-2"><Mail className="size-3 text-signal" />aarav@studio.example</li>
                    <li className="flex items-center gap-2"><Globe className="size-3 text-signal" />qrcard.dev/u/aarav</li>
                  </ul>
                </div>
                <span className="h-full w-px bg-linear-to-b from-transparent via-signal/60 to-transparent" />
                <div className="flex w-[30%] shrink-0 flex-col items-center justify-center gap-2">
                  <div className="w-full rounded-lg bg-paper p-1.5 text-ink">
                    <QrMatrix value={"BEGIN:VCARD\nVERSION:3.0\nFN:Aarav Shrestha\nTEL:+9779800000000\nEND:VCARD"} level="L" className="w-full" />
                  </div>
                  <span className="font-mono text-[8px] tracking-[0.2em] text-muted-foreground uppercase">Offline</span>
                </div>
              </CardFace>

              <CardFace sheen={sheen} back depth={still ? 0 : CARD_DEPTH}>
                <div className="flex flex-1 flex-col items-center justify-center gap-3">
                  <div className="relative h-[72%] rounded-xl bg-paper p-2.5 text-ink shadow-[0_0_60px_-10px_var(--signal)]">
                    <QrMatrix value="https://qrcard.dev" animate className="h-full w-auto" />
                    <span className="animate-scan absolute inset-x-0 h-0.5 bg-signal shadow-[0_0_14px_2px_var(--signal)]" />
                  </div>
                  <span className="font-mono text-[10px] tracking-[0.3em] text-muted-foreground uppercase">Scan me</span>
                </div>
              </CardFace>
            </motion.div>
          </motion.div>
        </div>

        {/* What the scanner sees */}
        {!still && (
          <motion.div className="absolute bottom-[13vh] z-10 w-[min(86vw,24rem)]" style={{ opacity: resultOpacity, y: resultY }} aria-hidden="true">
            <div className="flex items-center gap-4 rounded-2xl border bg-card/80 p-4 shadow-2xl backdrop-blur-xl">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-sm text-primary-foreground">AS</span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">Aarav Shrestha</span>
                <span className="truncate text-sm text-muted-foreground">qrcard.dev/u/aarav</span>
              </div>
              <span className="rounded-full bg-primary px-3.5 py-1.5 text-sm font-medium text-primary-foreground">{t("scene.save")}</span>
            </div>
          </motion.div>
        )}

      </div>
    </section>
  )
}

/** One side of the card: dark, glossy, with a highlight that slides as it turns. `depth` pushes
 * it out along Z so the two faces form a solid card with a visible edge. */
function CardFace({ back, sheen, glare, depth = 0, children }) {
  const transform = [back && "rotateY(180deg)", depth && `translateZ(${depth}px)`].filter(Boolean).join(" ") || undefined
  return (
    <div
      className="backface-hidden absolute inset-0 flex items-stretch gap-5 overflow-hidden rounded-2xl bg-linear-to-br from-secondary to-background p-6 shadow-[0_40px_80px_-20px_rgb(0_0_0/0.8),inset_0_1px_0_0_rgb(255_255_255/0.14)] ring-1 ring-foreground/10 sm:gap-6 sm:p-8"
      style={transform ? { transform } : undefined}
      aria-hidden={back || undefined}
    >
      {/* A soft highlight that follows the pointer across the face. */}
      {glare && <motion.span aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: glare }} />}
      <motion.span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,transparent_38%,rgb(255_255_255/0.13)_50%,transparent_62%)] bg-[length:260%_100%] bg-no-repeat"
        style={{ backgroundPositionX: sheen }}
      />
      {children}
    </div>
  )
}

function SceneCaption({ progress, from, to, title, body }) {
  const { isNepali } = useLandingText()
  // The last scene stays on screen; the others fade out before the next.
  // (Offsets must stay within 0–1: the browser runs these on the scroll timeline.)
  // The first is already there when the section arrives.
  const first = from <= 0
  const last = to >= 1
  const opacity = useTransform(
    progress,
    first ? [0, to - 0.05, to] : last ? [from, from + 0.05, 1] : [from, from + 0.05, to - 0.05, to],
    first ? [1, 1, 0] : last ? [0, 1, 1] : [0, 1, 1, 0],
  )
  const y = useTransform(progress, first ? [0, 1] : [from, from + 0.05], first ? [0, 0] : [24, 0])
  return (
    <motion.div className="absolute top-[13vh] z-10 flex max-w-xl flex-col items-center gap-3 px-6 text-center" style={{ opacity, y }}>
      <h2 className={cn("text-fade font-sans text-4xl font-medium tracking-tighter sm:text-6xl", isNepali && "py-[0.1em] leading-[1.4] tracking-normal")}>{title}</h2>
      <p className="text-lg text-pretty text-muted-foreground">{body}</p>
    </motion.div>
  )
}
