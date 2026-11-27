import { SurfaceLink } from "@/components/surface/surface-link"
import { useEffect, useRef, useState } from "react"
import { AnimatePresence, animate, motion, useInView, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react"
import { Activity, ArrowRight, Briefcase, CalendarDays, Check, ChevronRight, CircleCheck, CodeXml, Globe, GraduationCap, Handshake, Lock, Mail, Minus, Palette, Phone, Printer, QrCode, Quote, Send, Smartphone, Sparkles, UserRound, Wifi, WifiOff } from "lucide-react"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useLandingText } from "@/i18n/use-landing-text"
import { cn } from "@/lib/utils"
import { Heading, Reveal, ScrollStatement, Section, SectionIntro } from "./primitives"
import { PricingCard, PricingCardSkeleton } from "./pricing-card"
import { PricingCompare } from "./pricing-compare"
import { annualSaving, anyComingSoon, audiencesOf, hasAnnualToggle, hrefOf, plansFor } from "./pricing-plans"
import { EASE, TILE, trackPointer, useCta } from "./shared"
import { usePricingPlans } from "./use-pricing-plans"
import { QrMatrix } from "./qr-matrix"

const VCARD = "BEGIN:VCARD\nVERSION:3.0\nFN:Aarav Shrestha\nTEL:+9779800000000\nEND:VCARD"
/* Throughout this file, text in module-level lists is stored as keys of the `landing` namespace. */

/* ── Trust strip ────────────────────────────────────────────── */

const FACTS = [
  { icon: CircleCheck, text: "trust.free" },
  { icon: Smartphone, text: "trust.noApp" },
  { icon: WifiOff, text: "trust.offline" },
  { icon: Lock, text: "trust.privacy" },
  { icon: CodeXml, text: "trust.openSource", href: "https://github.com/noobsixt9/QRCard" },
]

export function TrustStrip() {
  const { t } = useLandingText()
  return (
    <div className="border-y">
      <ul className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-6 py-6">
        {FACTS.map((fact, i) => (
          <motion.li
            key={fact.text}
            className="flex items-center gap-2.5 text-sm text-muted-foreground"
            initial={{ opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, ease: EASE, delay: i * 0.08 }}
          >
            <fact.icon className="size-4 text-signal" aria-hidden="true" />
            {fact.href ? (
              <a href={fact.href} target="_blank" rel="noreferrer" className="underline-offset-4 transition-colors hover:text-foreground hover:underline">
                {t(fact.text)}
              </a>
            ) : (
              t(fact.text)
            )}
          </motion.li>
        ))}
      </ul>
    </div>
  )
}

/* ── Who it is for ──────────────────────────────────────────── */

const USES = [
  { icon: Briefcase, id: "freelancers" },
  { icon: Handshake, id: "sales" },
  { icon: GraduationCap, id: "students" },
  { icon: CalendarDays, id: "events" },
]

export function UseCases() {
  const { t } = useLandingText()
  return (
    <Section id="uses">
      <SectionIntro eyebrow={t("uses.eyebrow")} title={t("uses.title")} />

      <div className="mt-10 grid gap-3 sm:mt-14 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        {USES.map((use, i) => (
          <Reveal key={use.id} delay={i * 0.1} className="h-full">
            <Card onPointerMove={trackPointer} className={cn(TILE, "group/use gap-5")}>
              <CardHeader>
                <span className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-muted text-signal ring-1 ring-foreground/8 transition-all duration-500 group-hover/use:-translate-y-1 group-hover/use:bg-signal group-hover/use:text-signal-foreground">
                  <use.icon className="size-5" aria-hidden="true" />
                </span>
                <CardTitle className="text-xl tracking-tight">{t(`uses.${use.id}.title`)}</CardTitle>
                <CardDescription className="text-base text-pretty">{t(`uses.${use.id}.body`)}</CardDescription>
              </CardHeader>
            </Card>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}

/* ── Statement ──────────────────────────────────────────────── */

export function Statement() {
  const { t } = useLandingText()
  return (
    <Section className="hidden sm:block sm:py-32">
      <ScrollStatement
        className="text-4xl leading-[1.08] sm:text-6xl"
        text={t("statement.text")}
      />
    </Section>
  )
}

/* ── Features ───────────────────────────────────────────────── */

export function Features() {
  const { t } = useLandingText()
  return (
    <Section id="features">
      <SectionIntro
        eyebrow={t("features.eyebrow")}
        title={t("features.title")}
        description={t("features.description")}
      />

      <div className="mt-10 grid gap-4 sm:mt-14 md:grid-cols-6">
        <Tile icon={UserRound} className="md:col-span-4" title={t("features.profile.title")} description={t("features.profile.description")}>
          <ProfileVisual />
        </Tile>
        <Tile icon={Activity} className="md:col-span-2" delay={0.08} title={t("features.scan.title")} description={t("features.scan.description")}>
          <ScanBars />
        </Tile>
        <Tile icon={QrCode} className="md:col-span-3" title={t("features.qr.title")} description={t("features.qr.description")}>
          <div className="grid grid-cols-2 gap-4">
            <QrTile icon={Wifi} label={t("features.qr.online")} note={t("features.qr.onlineNote")} value="https://qrcard.dev" />
            <QrTile icon={WifiOff} label={t("features.qr.offline")} note={t("features.qr.offlineNote")} value={VCARD} level="L" delay="-1.6s" />
          </div>
        </Tile>
        <Tile icon={Sparkles} className="md:col-span-3" delay={0.08} title={t("features.bio.title")} description={t("features.bio.description")}>
          <BioVisual />
        </Tile>
        <Tile icon={Printer} className="md:col-span-6" title={t("features.print.title")} description={t("features.print.description")}>
          <OrderTrack />
        </Tile>
      </div>
    </Section>
  )
}

function Tile({ icon: Icon, title, description, className, delay = 0, children }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 36, scale: 0.97 }}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      whileHover={{ y: -6 }}
      viewport={{ once: true, margin: "-80px" }}
      transition={{ duration: 0.8, ease: EASE, delay, y: { type: "spring", stiffness: 260, damping: 24 } }}
    >
      <Card onPointerMove={trackPointer} className={cn(TILE, "group/tile")}>
        {/* A field of dots that fades in from the corner */}
        <span
          aria-hidden="true"
          className="bg-dots pointer-events-none absolute inset-0 opacity-60 transition-opacity duration-500 [mask-image:radial-gradient(ellipse_60%_70%_at_100%_0%,black,transparent)] group-hover/tile:opacity-100"
        />
        <CardHeader className="relative">
          <span className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-muted text-signal ring-1 ring-foreground/8 transition-all duration-500 group-hover/tile:-rotate-6 group-hover/tile:scale-110 group-hover/tile:bg-signal group-hover/tile:text-signal-foreground">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <CardTitle className="text-2xl tracking-tight">{title}</CardTitle>
          <CardDescription className="max-w-md text-base text-pretty">{description}</CardDescription>
        </CardHeader>
        <CardContent className="relative mt-auto pt-8">{children}</CardContent>
      </Card>
    </motion.div>
  )
}

/* Sample data: the sample person's roles stay as they are in every language. */
const ROLES = ["Product Designer", "Design Lead", "Head of Design"]

/** A profile being edited: the role changes, and the page saves itself. */
function ProfileVisual() {
  const { t } = useLandingText()
  const [index, setIndex] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setIndex((i) => (i + 1) % ROLES.length), 2800)
    return () => clearInterval(id)
  }, [])

  return (
    <div aria-hidden="true" className="flex flex-col gap-4 rounded-2xl border bg-background p-4">
      <div className="flex items-center gap-2 rounded-full bg-muted px-4 py-2 font-mono text-xs">
        <span className="size-1.5 rounded-full bg-signal" />
        <span><span className="text-muted-foreground">qrcard.dev/u/</span>you<span className="animate-blink text-signal">▍</span></span>
        <AnimatePresence mode="wait">
          <motion.span
            key={index}
            className="ml-auto flex items-center gap-1 text-signal"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: [0, 1, 1, 0], scale: 1 }}
            transition={{ duration: 2.4, times: [0, 0.15, 0.7, 1] }}
          >
            <Check className="size-3" /> {t("features.profile.saved")}
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="flex items-center gap-4">
        <div className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-sm text-primary-foreground">
          <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-20 [animation-duration:2.8s]" />
          AS
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="font-semibold tracking-tight">Aarav Shrestha</span>
          <span className="relative h-5 overflow-hidden text-sm text-muted-foreground">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={ROLES[index]}
                className="absolute left-0 whitespace-nowrap"
                initial={{ y: "100%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: "-100%", opacity: 0 }}
                transition={{ duration: 0.5, ease: EASE }}
              >
                {ROLES[index]} · Kathmandu
              </motion.span>
            </AnimatePresence>
          </span>
        </div>
        <div className="hidden gap-1.5 sm:flex">
          {[0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="size-8 rounded-full border"
              animate={{ borderColor: ["var(--border)", "var(--signal)", "var(--border)"] }}
              transition={{ duration: 2.8, repeat: Infinity, delay: i * 0.35 }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function QrTile({ icon: Icon, label, note, value, level, delay }) {
  const { t } = useLandingText()
  return (
    <figure className="group/qr flex flex-col gap-4 rounded-2xl border bg-background p-4 transition-colors duration-300 hover:border-signal/40">
      <div className="relative mx-auto w-full max-w-44 overflow-hidden rounded-xl bg-paper p-3 text-ink transition-transform duration-500 group-hover/qr:scale-[1.03]">
        <QrMatrix value={value} level={level} className="w-full" aria-label={t("features.qr.sampleAria", { label })} />
        <span aria-hidden="true" className="animate-scan absolute inset-x-0 h-0.5 bg-signal shadow-[0_0_12px_2px_var(--signal)]" style={{ animationDelay: delay }} />
      </div>
      <figcaption className="flex items-center gap-3">
        <span className="hidden size-9 shrink-0 items-center justify-center rounded-full bg-muted text-signal sm:flex">
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-pretty text-muted-foreground">{note}</span>
        </span>
      </figcaption>
    </figure>
  )
}

/* Sample output of the bio writer for the sample person: kept as it is. The tone names are translated. */
const BIOS = {
  Professional: "Aarav Shrestha is a product designer in Kathmandu who turns complicated workflows into interfaces people enjoy using.",
  Friendly: "Hi, I’m Aarav! I design products in Kathmandu and love making tricky things feel simple and a little bit fun.",
  Short: "Product designer in Kathmandu. Makes complicated things simple.",
}
const TONE_KEYS = { Professional: "features.bio.professional", Friendly: "features.bio.friendly", Short: "features.bio.short" }

/** The bio rewrites itself as the tone changes. */
function BioVisual() {
  const { t } = useLandingText()
  const tones = Object.keys(BIOS)
  const [tone, setTone] = useState(tones[0])
  useEffect(() => {
    const id = setInterval(() => setTone((current) => tones[(tones.indexOf(current) + 1) % tones.length]), 6500)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2" aria-hidden="true">
        {tones.map((name) => (
          <Badge key={name} variant={name === tone ? "default" : "outline"} className="h-6 px-2.5 transition-colors duration-500">
            {t(TONE_KEYS[name])}
          </Badge>
        ))}
      </div>
      <div className="grid">
        {/* The longest bio reserves the height so the tile never jumps. */}
        <div className="invisible col-start-1 row-start-1 rounded-2xl border p-5 text-base" aria-hidden="true">{BIOS.Professional}▍</div>
        <div className="col-start-1 row-start-1">
          <Typewriter key={tone} text={BIOS[tone]} />
        </div>
      </div>
    </div>
  )
}

function Typewriter({ text }) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: "-40px" })
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (!inView) return
    // With reduced motion the whole text lands on the first tick.
    const step = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? text.length : 1
    const id = setInterval(() => {
      setCount((n) => {
        if (n >= text.length) { clearInterval(id); return n }
        return Math.min(text.length, n + step)
      })
    }, 22)
    return () => clearInterval(id)
  }, [inView, text])

  return (
    <div ref={ref} className="grid h-full rounded-2xl border bg-background p-5 text-base leading-relaxed">
      {/* The full text reserves the height so nothing shifts while typing. */}
      <p className="invisible col-start-1 row-start-1" aria-hidden="true">{text}▍</p>
      <p className="col-start-1 row-start-1" aria-label={text}>
        <span aria-hidden="true">{text.slice(0, count)}</span>
        <span aria-hidden="true" className="animate-blink text-signal">▍</span>
      </p>
    </div>
  )
}

const ORDER_STEPS = ["pending", "confirmed", "processing", "delivered", "completed"]

function OrderTrack() {
  const { t } = useLandingText()
  return (
    <div className="relative pt-1">
      <div className="absolute top-[9px] right-[10%] left-[10%] h-px bg-border" aria-hidden="true">
        <motion.div
          className="h-full origin-left bg-signal"
          initial={{ scaleX: 0 }}
          whileInView={{ scaleX: 0.75 }}
          viewport={{ once: true, margin: "-60px" }}
          transition={{ duration: 1.8, ease: EASE, delay: 0.3 }}
        />
      </div>
      <ol className="relative grid grid-cols-5">
        {ORDER_STEPS.map((step, i) => (
          <li key={step} className="flex flex-col items-center gap-3 text-center">
            <motion.span
              className={cn("relative size-4 rounded-full border-2 bg-card", i < 4 ? "border-signal" : "border-border", i === 3 && "bg-signal shadow-[0_0_16px_0_var(--signal)]")}
              initial={{ scale: 0 }}
              whileInView={{ scale: 1 }}
              viewport={{ once: true, margin: "-60px" }}
              transition={{ duration: 0.4, ease: EASE, delay: 0.3 + i * 0.3 }}
            >
              {i === 3 && <span aria-hidden="true" className="absolute -inset-1 animate-ping rounded-full bg-signal opacity-50" />}
            </motion.span>
            <span className={cn("text-xs sm:text-sm", i === 3 ? "text-foreground" : "text-muted-foreground")}>{t(`features.order.${step}`)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

const BARS = [28, 44, 36, 62, 50, 78, 100]

function ScanBars() {
  const { t } = useLandingText()
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: "-60px" })
  const count = useMotionValue(0)
  const shown = useTransform(count, (v) => Math.round(v))

  useEffect(() => {
    if (!inView) return
    const controls = animate(count, 128, { duration: 2.2, ease: EASE })
    return () => controls.stop()
  }, [inView, count])

  return (
    <div ref={ref} aria-hidden="true" className="flex flex-col gap-5">
      <div className="flex items-end justify-between">
        <div className="flex flex-col">
          <motion.span className="text-fade text-5xl font-medium tracking-tighter tabular-nums">{shown}</motion.span>
          <span className="text-xs text-muted-foreground">{t("features.scan.note")}</span>
        </div>
        <span className="flex items-center gap-2 text-xs text-signal">
          <span className="relative flex size-2">
            <span className="absolute inset-0 animate-ping rounded-full bg-signal opacity-70" />
            <span className="relative size-2 rounded-full bg-signal" />
          </span>
          {t("features.scan.live")}
        </span>
      </div>
      <div className="flex h-24 items-end gap-2">
        {BARS.map((h, i) => (
          <motion.span
            key={i}
            className={cn("flex-1 origin-bottom rounded-full", i === BARS.length - 1 ? "bg-signal" : "bg-foreground/10")}
            style={{ height: `${h}%` }}
            initial={{ scaleY: 0 }}
            animate={inView ? { scaleY: i === BARS.length - 1 ? [1, 0.82, 1] : 1 } : undefined}
            transition={
              i === BARS.length - 1
                ? { scaleY: { duration: 2.4, repeat: Infinity, ease: "easeInOut", delay: 1 } }
                : { duration: 0.8, ease: EASE, delay: 0.1 + i * 0.07 }
            }
          />
        ))}
      </div>
    </div>
  )
}

/* ── Studio: a working miniature of the card designer ───────── */

/* Accent presets from the design studio. */
const ACCENTS = [
  { value: "#10b981", name: "studio.accent.emerald" },
  { value: "#4f46e5", name: "studio.accent.indigo" },
  { value: "#0ea5e9", name: "studio.accent.sky" },
  { value: "#f59e0b", name: "studio.accent.amber" },
  { value: "#ef4444", name: "studio.accent.red" },
  { value: "#0f172a", name: "studio.accent.slate" },
]

/* Each label is a sample of its own typeface, so it stays in Latin letters in every language. */
const FACES = {
  sans: { label: "Sans", family: "'Geist Variable', sans-serif" },
  serif: { label: "Serif", family: "Georgia, 'Times New Roman', serif" },
  mono: { label: "Mono", family: "'Geist Mono Variable', monospace" },
}

export function Studio() {
  const cta = useCta()
  const { t } = useLandingText()
  const [name, setName] = useState("Aarav Shrestha")
  const [role, setRole] = useState("Product Designer")
  const [accent, setAccent] = useState(ACCENTS[0].value)
  const [face, setFace] = useState("sans")
  const [radius, setRadius] = useState(14)
  const [mark, setMark] = useState(true)
  const [finish, setFinish] = useState("graphite")
  const [side, setSide] = useState("front")

  // Carry this design into the real studio, through sign-up if need be.
  const keepDraft = () => {
    try {
      localStorage.setItem("qrcardStudioDraft", JSON.stringify({ accent, face, radius, mark }))
      localStorage.setItem("afterLoginRedirect", "/card-design")
    } catch { /* storage unavailable */ }
  }

  return (
    <Section id="studio">
      <SectionIntro
        align="center"
        eyebrow={t("studio.eyebrow")}
        title={t("studio.title")}
        description={t("studio.description")}
      />

      <Reveal onPointerMove={trackPointer} className="spotlight mt-10 grid rounded-3xl bg-card ring-1 ring-foreground/8 transition-[box-shadow] duration-500 hover:ring-foreground/20 sm:mt-16 lg:grid-cols-[22rem_1fr] lg:overflow-hidden">
        <div className="flex flex-col gap-8 p-6 sm:p-8">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="studio-name">{t("studio.name")}</FieldLabel>
              <Input id="studio-name" value={name} maxLength={28} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="studio-role">{t("studio.role")}</FieldLabel>
              <Input id="studio-role" value={role} maxLength={32} onChange={(e) => setRole(e.target.value)} />
            </Field>

            <Field>
              <FieldLabel id="studio-accent">{t("studio.accent")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" value={accent} onValueChange={(v) => v && setAccent(v)} aria-labelledby="studio-accent">
                {ACCENTS.map((a) => (
                  <ToggleGroupItem key={a.value} value={a.value} aria-label={t(a.name)} title={t(a.name)} className="rounded-full px-2">
                    <span className="size-4 rounded-full ring-1 ring-foreground/20" style={{ backgroundColor: a.value }} />
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel id="studio-finish">{t("studio.finish")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" spacing={0} value={finish} onValueChange={(v) => v && setFinish(v)} aria-labelledby="studio-finish">
                <ToggleGroupItem value="graphite" className="px-4">{t("studio.finish.graphite")}</ToggleGroupItem>
                <ToggleGroupItem value="paper" className="px-4">{t("studio.finish.paper")}</ToggleGroupItem>
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel id="studio-face">{t("studio.typeface")}</FieldLabel>
              <ToggleGroup type="single" variant="outline" spacing={0} value={face} onValueChange={(v) => v && setFace(v)} aria-labelledby="studio-face">
                {Object.entries(FACES).map(([key, f]) => (
                  <ToggleGroupItem key={key} value={key} className="px-4" style={{ fontFamily: f.family }}>
                    {f.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>

            <Field>
              <FieldLabel id="studio-radius">
                {t("studio.corners")}
                <span className="ml-auto font-mono text-xs text-muted-foreground">{radius}px</span>
              </FieldLabel>
              <Slider min={0} max={28} step={1} value={[radius]} onValueChange={([v]) => setRadius(v)} aria-labelledby="studio-radius" />
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="studio-mark">{t("studio.mark")}</FieldLabel>
                <FieldDescription>{t("studio.markHelp")}</FieldDescription>
              </FieldContent>
              <Switch id="studio-mark" checked={mark} onCheckedChange={setMark} />
            </Field>
          </FieldGroup>

          <Button size="lg" className="h-11 rounded-full px-5" asChild>
            <SurfaceLink to={cta.loggedIn ? "/card-design" : cta.href} onClick={keepDraft}>
              {t("studio.continue")}
              <ArrowRight data-icon="inline-end" />
            </SurfaceLink>
          </Button>
          <p className="-mt-4 text-center text-xs text-muted-foreground">{t("studio.carry")}</p>
        </div>

        <div className="sticky top-14 z-10 order-first flex flex-col items-center justify-center gap-5 overflow-hidden rounded-t-3xl border-b bg-background px-5 py-6 sm:px-14 sm:py-16 lg:relative lg:top-auto lg:z-auto lg:order-none lg:min-h-96 lg:rounded-none lg:border-b-0 lg:border-l">
          {/* The panel must stay positioned so this glow is clipped to it; it must never take clicks. */}
          <motion.div aria-hidden="true" className="pointer-events-none absolute h-2/3 w-4/5 rounded-full opacity-40 blur-3xl" animate={{ backgroundColor: accent }} transition={{ duration: 0.8 }} />
          <StudioCard name={name} role={role} accent={accent} family={FACES[face].family} radius={radius} mark={mark} finish={finish} flipped={side === "back"} />
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            spacing={0}
            value={side}
            onValueChange={(v) => v && setSide(v)}
            aria-label={t("studio.sideAria")}
            className="relative rounded-lg bg-background"
          >
            <ToggleGroupItem value="front" className="px-3">{t("studio.front")}</ToggleGroupItem>
            <ToggleGroupItem value="back" className="px-3">{t("studio.back")}</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </Reveal>
    </Section>
  )
}

/* Relative luminance of a #rrggbb colour, 0 (black) to 1 (white). */
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/* A profile handle made from the typed name, within the username rules (a-z, 0-9, _). */
const slugify = (name) => name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "you"

const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "QR"

/** The card being designed. It leans towards the pointer, and turns over to show its live code. */
function StudioCard({ name, role, accent, family, radius, mark, finish, flipped }) {
  const { t } = useLandingText()
  const still = useReducedMotion()
  const ref = useRef(null)
  const px = useMotionValue(0)
  const py = useMotionValue(0)
  const spring = { stiffness: 150, damping: 18, mass: 0.6 }
  const rotateX = useSpring(useTransform(py, [-0.5, 0.5], [10, -10]), spring)
  const rotateY = useSpring(useTransform(px, [-0.5, 0.5], [-14, 14]), spring)

  const onPointerMove = (e) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    px.set((e.clientX - box.left) / box.width - 0.5)
    py.set((e.clientY - box.top) / box.height - 0.5)
  }
  const onPointerLeave = () => { px.set(0); py.set(0) }

  const dark = finish === "graphite"
  // A near-black accent would vanish on the graphite finish, so lift it there.
  const tone = dark && luminance(accent) < 0.03 ? "#64748b" : accent
  const onTone = luminance(tone) > 0.45 ? "#0b0f0d" : "#ffffff"
  const fade = { duration: 0.45 }
  const slug = slugify(name)
  // Each face clips its own artwork; clipping the turning element would flatten the 3D.
  const faceClass = cn(
    "backface-hidden absolute inset-0 flex overflow-hidden p-5 shadow-2xl shadow-black/60 ring-1 transition-colors duration-500 sm:p-7",
    dark ? "bg-linear-to-br from-graphite to-ink text-paper ring-white/10" : "bg-paper text-ink ring-black/5",
  )
  const corners = { type: "spring", stiffness: 260, damping: 24 }

  return (
    <div ref={ref} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} className="relative w-full max-w-lg [perspective:1400px]">
      {/* Leans towards the pointer. */}
      <motion.div className="[transform-style:preserve-3d]" style={{ rotateX, rotateY, fontFamily: family }}>
      {/* Turns over. */}
      <motion.div
        className="relative aspect-[7/4] w-full [transform-style:preserve-3d]"
        initial={false}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={still ? { duration: 0 } : { type: "spring", stiffness: 120, damping: 18 }}
      >
      <motion.div
        className={cn(faceClass, "items-stretch gap-5 sm:gap-7")}
        animate={{ borderRadius: radius }}
        transition={corners}
        aria-hidden={flipped || undefined}
      >
        {/* Accent shapes: a disc rising behind the code, and a faint echo above it. */}
        <motion.span aria-hidden="true" className="absolute -right-[16%] -bottom-[62%] aspect-square w-[66%] rounded-full" animate={{ backgroundColor: tone }} transition={fade} />
        <motion.span aria-hidden="true" className="absolute -top-[34%] right-[4%] aspect-square w-[30%] rounded-full opacity-20" animate={{ backgroundColor: tone }} transition={fade} />

        <div className="relative flex min-w-0 flex-1 flex-col justify-between">
          <div className="flex items-center gap-2.5">
            <motion.span
              className="flex size-9 items-center justify-center rounded-lg text-xs font-semibold tracking-wide sm:size-10 sm:text-sm"
              animate={{ backgroundColor: tone, color: onTone }}
              transition={fade}
            >
              {initials(name)}
            </motion.span>
            <AnimatePresence initial={false}>
              {mark && (
                <motion.span
                  key="mark"
                  className="font-mono text-[9px] font-medium tracking-[0.24em] uppercase"
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 0.55, x: 0 }}
                  exit={{ opacity: 0, x: -8 }}
                >
                  QRCard
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <div className="flex flex-col gap-1">
            <p className="truncate text-xl leading-tight font-semibold tracking-tight sm:text-[1.75rem]">{name || t("studio.yourName")}</p>
            <p className="flex items-center gap-2 truncate text-xs opacity-65 sm:text-sm">
              <motion.span aria-hidden="true" className="size-1.5 shrink-0 rounded-full" animate={{ backgroundColor: tone }} transition={fade} />
              {role || t("studio.yourRole")}
            </p>
          </div>

          <motion.ul className="flex flex-col gap-1 font-mono text-[9px] sm:text-[11px]" animate={{ color: tone }} transition={fade}>
            <li className="flex items-center gap-2"><Phone className="size-3 shrink-0" aria-hidden="true" /><span className={dark ? "text-paper/70" : "text-ink/70"}>+977 980 000 0000</span></li>
            <li className="flex items-center gap-2"><Mail className="size-3 shrink-0" aria-hidden="true" /><span className={dark ? "text-paper/70" : "text-ink/70"}>you@example.com</span></li>
            <li className="hidden items-center gap-2 sm:flex"><Globe className="size-3 shrink-0" aria-hidden="true" /><span className={dark ? "text-paper/70" : "text-ink/70"}>qrcard.dev/u/you</span></li>
          </motion.ul>
        </div>

        <div className="relative flex w-[33%] shrink-0 flex-col items-center justify-center gap-2.5">
          <div className="w-full rounded-xl bg-paper p-2 text-ink shadow-lg shadow-black/25">
            <QrMatrix value="https://qrcard.dev" eye="currentColor" className="w-full" />
          </div>
          <span className="hidden font-mono text-[8px] font-medium tracking-[0.22em] whitespace-nowrap uppercase sm:block" style={{ color: onTone }}>Scan to connect</span>
        </div>
      </motion.div>

      {/* The back: one code that opens the live profile. */}
      <motion.div
        className={cn(faceClass, "flex-col items-center justify-center gap-2.5 [transform:rotateY(180deg)] sm:gap-3.5")}
        animate={{ borderRadius: radius }}
        transition={corners}
        aria-hidden={!flipped || undefined}
      >
        <motion.span aria-hidden="true" className="absolute -bottom-[70%] left-1/2 aspect-square w-[70%] -translate-x-1/2 rounded-full opacity-25" animate={{ backgroundColor: tone }} transition={fade} />
        <div className="relative aspect-square min-h-0 flex-1 overflow-hidden rounded-xl bg-paper p-2 text-ink shadow-lg shadow-black/25 sm:p-2.5">
          <QrMatrix value={`https://qrcard.dev/u/${slug}`} eye="currentColor" className="size-full" />
          <motion.span
            aria-hidden="true"
            className="motion-safe:animate-scan absolute inset-x-0 hidden h-0.5 motion-safe:block"
            animate={{ backgroundColor: tone }}
            transition={fade}
          />
        </div>
        <div className="relative flex max-w-full flex-col items-center gap-1">
          <span className="max-w-full truncate font-mono text-[10px] sm:text-sm">
            <span className="opacity-60">qrcard.dev/u/</span>{slug}
          </span>
          <span className="hidden font-mono text-[8px] font-medium tracking-[0.22em] whitespace-nowrap uppercase opacity-60 sm:block">Live QR · Scan to open</span>
        </div>
      </motion.div>
      </motion.div>
      </motion.div>
    </div>
  )
}

/* ── Signal test: why there are two codes ───────────────────── */

export function SignalTest() {
  const { t } = useLandingText()
  const [online, setOnline] = useState(true)

  return (
    <Section id="codes">
      <div className="flex flex-col justify-between gap-10 lg:flex-row lg:items-end">
        <SectionIntro
          eyebrow={t("codes.eyebrow")}
          title={t("codes.title")}
          description={t("codes.description")}
        />

        <Reveal delay={0.15} className="w-full max-w-sm rounded-2xl bg-card p-5 ring-1 ring-foreground/8">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="signal">
                {online ? <Wifi className="size-4" aria-hidden="true" /> : <WifiOff className="size-4" aria-hidden="true" />}
                {t("codes.connection")}
              </FieldLabel>
              <FieldDescription>{online ? t("codes.scannerOnline") : t("codes.scannerOffline")}</FieldDescription>
            </FieldContent>
            <Switch id="signal" checked={online} onCheckedChange={setOnline} />
          </Field>
        </Reveal>
      </div>

      <div className="mt-14 grid gap-4 md:grid-cols-2">
        <Reveal>
          <CodeResult
            title={t("codes.online.title")}
            summary={t("codes.online.summary")}
            value="https://qrcard.dev"
            works={online}
            ok={<ProfileResult />}
            fail={t("codes.online.fail")}
          />
        </Reveal>
        <Reveal delay={0.1}>
          <CodeResult
            title={t("codes.offline.title")}
            summary={t("codes.offline.summary")}
            value={VCARD}
            works
            ok={<ContactResult />}
          />
        </Reveal>
      </div>
    </Section>
  )
}

function CodeResult({ title, summary, value, works, ok, fail }) {
  const { t } = useLandingText()
  return (
    <Card onPointerMove={trackPointer} className={cn(TILE, "gap-8")}>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle className="text-2xl tracking-tight">{title}</CardTitle>
          <Badge variant={works ? "default" : "destructive"} aria-live="polite">{works ? t("codes.works") : t("codes.noSignal")}</Badge>
        </div>
        <CardDescription className="text-base text-pretty">{summary}</CardDescription>
      </CardHeader>
      <CardContent className="grid items-center gap-6 sm:grid-cols-[9rem_1fr]">
        <div className="relative w-32 overflow-hidden rounded-xl bg-paper p-2 text-ink sm:w-auto">
          <QrMatrix value={value} level={value === VCARD ? "L" : "M"} className="w-full" />
          <span aria-hidden="true" className="animate-scan absolute inset-x-0 h-0.5 bg-signal" />
        </div>
        <div className="min-h-28 sm:min-h-36">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={works ? "ok" : "fail"}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -16 }}
              transition={{ duration: 0.35, ease: EASE }}
            >
              {works ? ok : (
                <div className="flex flex-col gap-3">
                  <WifiOff className="size-6 text-destructive" aria-hidden="true" />
                  <p className="text-sm text-pretty text-muted-foreground">{fail}</p>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </CardContent>
    </Card>
  )
}

function ProfileResult() {
  const { t } = useLandingText()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-full bg-primary font-mono text-xs text-primary-foreground">AS</span>
        <div className="flex flex-col">
          <span className="text-sm font-semibold">Aarav Shrestha</span>
          <span className="text-xs text-muted-foreground">Product Designer · Kathmandu</span>
        </div>
      </div>
      <p className="text-sm text-pretty text-muted-foreground">{t("codes.profileOpened")}</p>
      <span className="font-mono text-xs text-muted-foreground">qrcard.dev/u/aarav</span>
    </div>
  )
}

function ContactResult() {
  const { t } = useLandingText()
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <CircleCheck className="size-5 text-signal" aria-hidden="true" />
        {t("codes.contactReady")}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
        <dt className="text-muted-foreground">{t("codes.field.name")}</dt><dd>Aarav Shrestha</dd>
        <dt className="text-muted-foreground">{t("codes.field.mobile")}</dt><dd>+977 980 000 0000</dd>
        <dt className="text-muted-foreground">{t("codes.field.email")}</dt><dd className="truncate">aarav@studio.example</dd>
      </dl>
    </div>
  )
}

/* ── Paper vs QRCard ────────────────────────────────────────── */

/* `paper` and `qr` are a key, or true / false for a plain tick or dash. */
const COMPARE = [
  { point: "compare.change.point", paper: "compare.change.paper", qr: "compare.change.qr" },
  { point: "compare.save.point", paper: "compare.save.paper", qr: "compare.save.qr" },
  { point: "compare.room.point", paper: false, qr: true },
  { point: "compare.offline.point", paper: true, qr: "compare.offline.qr" },
  { point: "compare.usage.point", paper: false, qr: "compare.usage.qr" },
  { point: "compare.cost.point", paper: "compare.cost.paper", qr: "compare.cost.qr" },
]

function CompareCell({ value, strong }) {
  const { t } = useLandingText()
  if (value === true) return <Check className={cn("size-5", strong ? "text-signal" : "text-muted-foreground")} aria-label={t("compare.yes")} />
  if (value === false) return <Minus className="size-5 text-muted-foreground/50" aria-label={t("compare.no")} />
  return <span className={strong ? "font-medium text-foreground" : "text-muted-foreground"}>{t(value)}</span>
}

export function Compare() {
  const { t } = useLandingText()
  return (
    <Section id="compare">
      <SectionIntro align="center" eyebrow={t("compare.eyebrow")} title={t("compare.title")} />

      <Reveal className="mt-14 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/8">
        <Table className="text-sm sm:text-base">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="h-14 px-4 sm:px-8"><span className="sr-only">{t("compare.header")}</span></TableHead>
              <TableHead className="h-14 px-3 text-muted-foreground sm:px-6">{t("compare.paper")}</TableHead>
              <TableHead className="h-14 bg-signal/8 px-3 text-foreground sm:px-6">
                <span className="flex items-center gap-2"><QrCode className="size-4 text-signal" aria-hidden="true" />QRCard</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {COMPARE.map((row) => (
              <TableRow key={row.point}>
                <TableCell className="w-[34%] px-4 py-4 font-medium whitespace-normal sm:w-auto sm:px-8 sm:py-5">{t(row.point)}</TableCell>
                <TableCell className="px-3 py-4 whitespace-normal sm:px-6 sm:py-5"><CompareCell value={row.paper} /></TableCell>
                <TableCell className="bg-signal/8 px-3 py-4 whitespace-normal sm:px-6 sm:py-5"><CompareCell value={row.qr} strong /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Reveal>
    </Section>
  )
}

/* ── Process ────────────────────────────────────────────────── */

const STEPS = [
  { icon: UserRound, id: "profile" },
  { icon: QrCode, id: "codes" },
  { icon: Palette, id: "design" },
  { icon: Send, id: "share" },
]

export function Process() {
  const { t } = useLandingText()
  return (
    <Section id="how">
      <SectionIntro eyebrow={t("process.eyebrow")} title={t("process.title")} />

      <ol className="mt-10 grid grid-cols-2 gap-3 sm:mt-14 sm:gap-4 lg:grid-cols-4">
        {STEPS.map((step, i) => (
          <li key={step.id} className="relative">
            <Reveal delay={i * 0.14} className="h-full">
              <Card onPointerMove={trackPointer} className={cn(TILE, "group/step gap-5")}>
                <CardHeader>
                  <div className="mb-3 flex items-center justify-between sm:mb-6">
                    <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-signal ring-1 ring-foreground/8 transition-all duration-500 group-hover/step:bg-signal group-hover/step:text-signal-foreground">
                      <step.icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="text-fade text-3xl font-medium tracking-tighter opacity-40 transition-opacity duration-500 group-hover/step:opacity-100 sm:text-5xl">0{i + 1}</span>
                  </div>
                  <CardTitle className="text-base tracking-tight sm:text-xl">{t(`process.${step.id}.title`)}</CardTitle>
                  <CardDescription className="hidden text-base text-pretty sm:block">{t(`process.${step.id}.body`)}</CardDescription>
                </CardHeader>
                <div className="mx-(--card-spacing) mt-auto h-px bg-border">
                  <motion.div
                    className="h-full origin-left bg-signal"
                    initial={{ scaleX: 0 }}
                    whileInView={{ scaleX: 1 }}
                    viewport={{ once: true, margin: "-80px" }}
                    transition={{ duration: 1.1, ease: EASE, delay: 0.3 + i * 0.25 }}
                  />
                </div>
              </Card>
            </Reveal>
            {i < STEPS.length - 1 && (
              <span aria-hidden="true" className="absolute top-1/2 -right-[1.15rem] z-10 hidden size-7 -translate-y-1/2 items-center justify-center rounded-full bg-background text-signal ring-1 ring-foreground/10 lg:flex">
                <ChevronRight className="size-4" />
              </span>
            )}
          </li>
        ))}
      </ol>
    </Section>
  )
}

/* ── Testimonials ───────────────────────────────────────────── */

/* Add real quotes here as { quote, name, role }. The section stays hidden
   until there is at least one: invented praise is worse than none. */
const TESTIMONIALS = []

export function Testimonials() {
  const { t: text } = useLandingText()
  if (TESTIMONIALS.length === 0) return null
  return (
    <Section id="stories">
      <SectionIntro align="center" eyebrow={text("stories.eyebrow")} title={text("stories.title")} />
      <div className="mt-14 grid gap-4 md:grid-cols-3">
        {TESTIMONIALS.map((t, i) => (
          <Reveal key={t.name} delay={i * 0.1} className="h-full">
            <Card className={cn(TILE, "gap-6")}>
              <CardContent className="flex flex-col gap-5">
                <Quote className="size-6 text-signal" aria-hidden="true" />
                <blockquote className="text-lg text-pretty">{t.quote}</blockquote>
              </CardContent>
              <CardFooter className="mt-auto flex-col items-start border-0 bg-transparent">
                <span className="font-medium">{t.name}</span>
                <span className="text-sm text-muted-foreground">{t.role}</span>
              </CardFooter>
            </Card>
          </Reveal>
        ))}
      </div>
    </Section>
  )
}

/* ── Pricing ────────────────────────────────────────────────── */

/*
 * The plans come from the Plans module (an admin edits them at /admin-plans) through
 * usePricingPlans. Account plans and products are on the
 * Individuals tab, team tiers on the Teams & Business tab.
 */
export function Pricing() {
  const cta = useCta()
  const { t, isNepali } = useLandingText()
  const { plans: all, config, loading, source, retry } = usePricingPlans()
  const [chosen, setChosen] = useState("individuals")
  const [billing, setBilling] = useState("monthly")

  // A tab with nothing on it is not offered, and cannot stay selected.
  const unavailable = !loading && source !== "live"
  const audiences = loading || unavailable ? ["individuals"] : audiencesOf(all)
  const audience = audiences.includes(chosen) ? chosen : audiences[0] || "individuals"
  const teams = audience === "teams"
  const plans = loading || unavailable ? [] : plansFor(all, audience)
  const annualOffered = hasAnnualToggle(plans)
  const annual = annualOffered && billing === "annual"
  const saving = annualSaving(plans)

  return (
    <Section id="pricing">
      <SectionIntro
        align="center"
        eyebrow={t("pricing.eyebrow")}
        title={t("pricing.title")}
        description={t("pricing.description")}
      />

      {(loading || audiences.length > 1 || annualOffered) && (
        <Reveal delay={0.1} className="mt-8 flex flex-col items-center gap-3 sm:mt-10">
          {/* While the plans load, the toggle's place is held so the cards do not jump down. */}
          {loading && <Skeleton className="h-9 w-64 max-w-full rounded-md" />}
          {audiences.length > 1 && (
            <ToggleGroup type="single" variant="outline" spacing={0} value={audience} onValueChange={(v) => v && setChosen(v)} aria-label={t("pricing.planType")}>
              <ToggleGroupItem value="individuals" className="px-4">{t("pricing.individuals")}</ToggleGroupItem>
              <ToggleGroupItem value="teams" className="px-4">{t("pricing.teams")}</ToggleGroupItem>
            </ToggleGroup>
          )}
          {annualOffered && (
            <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={billing} onValueChange={(v) => v && setBilling(v)} aria-label={t("pricing.billingPeriod")}>
              <ToggleGroupItem value="monthly" className="px-3">{t("pricing.monthly")}</ToggleGroupItem>
              <ToggleGroupItem value="annual" className="px-3">
                {t("pricing.annual")}
                {saving > 0 && <Badge variant="outline" className="border-signal/30 text-signal">-{saving}%</Badge>}
              </ToggleGroupItem>
            </ToggleGroup>
          )}
        </Reveal>
      )}

      {loading ? (
        <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-3" role="status" aria-label={t("pricing.loading")}>
          {[0, 1, 2].map((i) => <PricingCardSkeleton key={i} />)}
        </div>
      ) : unavailable ? (
        <Card className="mx-auto mt-8 max-w-xl text-center sm:mt-10" role="status">
          <CardHeader>
            <CardTitle>{t("pricing.unavailable.title")}</CardTitle>
            <CardDescription>{t("pricing.unavailable.body")}</CardDescription>
          </CardHeader>
          <CardFooter className="justify-center">
            <Button variant="outline" onClick={retry}>{t("pricing.unavailable.retry")}</Button>
          </CardFooter>
        </Card>
      ) : (
        <div className="mt-8 grid gap-4 sm:mt-10 lg:grid-cols-3">
          {plans.map((plan, i) => (
            <Reveal key={plan.key} delay={i * 0.1} className="h-full">
              <PricingCard plan={plan} featured={i === 1} annual={annual} t={t} isNepali={isNepali} href={hrefOf(plan, cta)} newTab={!cta.loggedIn} />
            </Reveal>
          ))}
        </div>
      )}
      {/* Closed until asked for; account plans only (printed cards and team tiers are not columns). */}
      {!loading && !unavailable && <PricingCompare plans={all} config={config} audience={audience} t={t} />}
      {!unavailable && <Reveal delay={0.2}>
        <p className="mt-8 text-center text-sm text-pretty text-muted-foreground">
          {t("pricing.note.currency")}
          {anyComingSoon(plans) && ` ${teams ? t("pricing.note.soon.teams") : t("pricing.note.soon.individuals")}`}
        </p>
      </Reveal>}
    </Section>
  )
}

/* ── FAQ ────────────────────────────────────────────────────── */

const FAQS = ["what", "pay", "codes", "bio", "print", "update", "public"]

export function Faq() {
  const { t } = useLandingText()
  return (
    <Section id="faq" className="grid gap-12 lg:grid-cols-[1fr_1.4fr]">
      <div className="flex flex-col gap-10">
        <SectionIntro eyebrow={t("faq.eyebrow")} title={t("faq.title")} />
        <Reveal delay={0.15} className="flex max-w-sm flex-col gap-4 rounded-3xl bg-card p-6 ring-1 ring-foreground/8">
          <div className="flex flex-col gap-1">
            <p className="font-medium">{t("faq.stillTitle")}</p>
            <p className="text-sm text-pretty text-muted-foreground">{t("faq.stillBody")}</p>
          </div>
          <Button variant="secondary" className="h-10 w-fit rounded-full px-4" asChild>
            <a href="#contact">
              <Mail data-icon="inline-start" />
              {t("nav.contact")}
            </a>
          </Button>
        </Reveal>
      </div>
      <Reveal delay={0.1}>
        <Accordion type="single" collapsible defaultValue="faq-0">
          {FAQS.map((id, i) => (
            <AccordionItem key={id} value={`faq-${i}`}>
              <AccordionTrigger className="gap-6 py-6 text-lg">{t(`faq.${id}.q`)}</AccordionTrigger>
              <AccordionContent className="pb-6 text-base text-pretty text-muted-foreground">{t(`faq.${id}.a`)}</AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </Reveal>
    </Section>
  )
}

/* ── Closing call to action ─────────────────────────────────── */

export function FinalCta() {
  const cta = useCta()
  const { t } = useLandingText()
  return (
    <Section className="relative flex flex-col items-center gap-9 overflow-hidden text-center">
      <div aria-hidden="true" className="light-pool absolute top-1/2 left-1/2 h-72 w-[min(90vw,46rem)] -translate-1/2 opacity-70" />
      <Heading className="relative text-5xl leading-[1.02] sm:text-8xl">{t("final.title")}</Heading>
      <Reveal delay={0.2} className="relative flex flex-col items-center gap-9">
        <p className="max-w-md text-lg text-pretty text-muted-foreground">
          {t("final.body")}
        </p>
        <Button size="lg" className="group/cta h-14 rounded-full px-8 text-lg" asChild>
          <SurfaceLink to={cta.href}>
            {cta.loggedIn ? t("hero.openDashboard") : t("final.create")}
            <ArrowRight data-icon="inline-end" className="transition-transform duration-300 group-hover/cta:translate-x-1" />
          </SurfaceLink>
        </Button>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Lock className="size-4 text-signal" aria-hidden="true" />
          {t("final.privacy")}
        </p>
      </Reveal>
    </Section>
  )
}
