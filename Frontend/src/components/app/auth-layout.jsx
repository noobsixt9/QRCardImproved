import { SurfaceLink } from "@/components/surface/surface-link"
import { useEffect, useRef, useState } from "react"
import { GoogleLogin } from "@react-oauth/google"
import { MotionConfig, motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from "motion/react"
import { ArrowLeft, Check, Globe, Mail, Moon, Phone, Sun } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldDescription, FieldSeparator } from "@/components/ui/field"
import { Logo } from "@/components/landing/primitives"
import { QrMatrix } from "@/components/landing/qr-matrix"
import { RECAPTCHA_INVISIBLE } from "@/config/recaptcha"
import { authEnglish, useAuthText } from "@/i18n/use-auth-text"
import { useTheme } from "@/hooks/use-theme"
import { cn } from "@/lib/utils"

const EASE = [0.16, 1, 0.3, 1]

/**
 * The frame for every signed-out form. The form sits on the left; on the right
 * is a stage holding one card that reacts to what the visitor is doing:
 * it fills in as they type, turns over for the password, shows the code.
 *
 * `stage`: { heading, body?, points?, steps?, current?, stepLabel?, card?, flipped?, code? }
 * `textProps` (optional): `lang` and font for the title, description and footer, from a
 * translated page's `containerProps()`. `headerActions` (optional): controls shown beside the
 * theme button, such as the language switch.
 *
 * The frame's own words (Back to Home, the terms line, the sample card) follow the chosen
 * language (the `auth` namespace).
 */
export function AuthLayout({ title, description, children, footer, stage, textProps, headerActions }) {
  const { theme, toggle } = useTheme()
  const { t, containerProps } = useAuthText()

  // Each form gets its own tab title.
  useEffect(() => {
    const previous = document.title
    document.title = `${title} — QRCard`
    return () => { document.title = previous }
  }, [title])

  return (
    <MotionConfig reducedMotion="user">
      <div className="grid min-h-svh bg-background font-sans text-foreground antialiased selection:bg-signal selection:text-signal-foreground lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-foreground focus:ring-2 focus:ring-signal">{t("layout.skipMain")}</a>
        {/* Form */}
        <div className="flex min-w-0 flex-col">
          <header className="flex items-center justify-between px-4 py-4 sm:px-6">
            <Button variant="ghost" className="rounded-full px-3 text-muted-foreground" asChild>
              <SurfaceLink surface="site" to="/" {...containerProps()}>
                <ArrowLeft data-icon="inline-start" />
                {t("layout.backHome")}
              </SurfaceLink>
            </Button>
            <div className="flex items-center gap-2">
              {headerActions}
              <Button variant="ghost" size="icon" className="rounded-full" onClick={toggle} aria-label={t(theme === "dark" ? "layout.toLight" : "layout.toDark")}>
                {theme === "dark" ? <Sun /> : <Moon />}
              </Button>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex flex-1 items-center justify-center px-6 pt-4 pb-10">
            <motion.div
              className="flex w-full max-w-sm flex-col gap-8"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE }}
            >
              <div className="flex flex-col gap-5">
                <SurfaceLink surface="site" to="/" className="w-fit lg:hidden" aria-label={t("layout.home")}>
                  <Logo className="text-lg" />
                </SurfaceLink>
                {stage.steps && <StepBar steps={stage.steps} current={stage.current} label={stage.stepLabel || t("layout.step", { current: stage.current + 1, total: stage.steps.length })} textProps={textProps || containerProps()} />}
                <div className="flex flex-col gap-2" {...textProps}>
                  <h1 className="text-fade font-sans text-4xl font-medium tracking-tighter">{title}</h1>
                  {description && <p className="text-pretty text-muted-foreground">{description}</p>}
                </div>
              </div>

              {children}

              {footer && <FieldDescription className="text-center" {...textProps}>{footer}</FieldDescription>}
            </motion.div>
          </main>

          <FieldDescription className="px-6 pb-6 text-center text-xs" {...containerProps()}>
            {t("layout.agreeBefore")}<SurfaceLink surface="site" to="/terms">{t("layout.agreeTerms")}</SurfaceLink>{t("layout.agreeAnd")}<SurfaceLink surface="site" to="/privacy">{t("layout.agreePrivacy")}</SurfaceLink>{t("layout.agreeAfter")}
          </FieldDescription>
        </div>

        {/* Stage */}
        <AuthStage {...stage} />
      </div>
    </MotionConfig>
  )
}

/** "Step 1 of 3" with a segmented bar, shown above the title during sign-up. */
function StepBar({ steps, current, label, textProps }) {
  // `label` is "Step 2 of 3" in the chosen language (the page's own wording, or the frame's).
  const position = label
  return (
    <div className="flex flex-col gap-2.5" aria-label={`${position}: ${steps[current]}`} {...textProps}>
      <div className="flex gap-1.5" aria-hidden="true">
        {steps.map((step, i) => (
          <span key={step} className={cn("h-1 flex-1 rounded-full transition-colors duration-500", i <= current ? "bg-signal" : "bg-muted")} />
        ))}
      </div>
      <p className="text-sm text-muted-foreground" aria-hidden="true">
        {position} <span className="text-foreground">· {steps[current]}</span>
      </p>
    </div>
  )
}

/** The right half: a lit stage with one card on it. Hidden on phones and tablets. */
function AuthStage({ heading, body, points, card, flipped = false, code }) {
  const { t, containerProps, fontStyle } = useAuthText()
  const ref = useRef(null)
  const px = useMotionValue(0)
  const py = useMotionValue(0)
  const spring = { stiffness: 120, damping: 18, mass: 0.6 }
  const rotateX = useSpring(useTransform(py, [-0.5, 0.5], [9, -9]), spring)
  const rotateY = useSpring(useTransform(px, [-0.5, 0.5], [-12, 12]), spring)
  const sheenX = useTransform(px, [-0.5, 0.5], [15, 85])
  const sheenY = useTransform(py, [-0.5, 0.5], [10, 90])
  const sheen = useMotionTemplate`radial-gradient(22rem circle at ${sheenX}% ${sheenY}%, rgb(255 255 255 / 0.13), transparent 60%)`

  const onPointerMove = (e) => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    px.set((e.clientX - box.left) / box.width - 0.5)
    py.set((e.clientY - box.top) / box.height - 0.5)
  }
  const onPointerLeave = () => { px.set(0); py.set(0) }

  // With `card` the stage shows what the visitor is typing; otherwise a sample.
  const live = Boolean(card)
  const name = live ? card.name || t("card.yourName") : "Aarav Shrestha"
  const username = live ? card.username || "username" : "aarav"
  const role = live ? t("card.yourRole") : t("card.sampleRole")
  const email = live ? card.email || "you@example.com" : "aarav@studio.example"
  const phone = live ? card.phone || "+977 980 000 0000" : "+977 980 000 0000"
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()
  // The card is graphite stock in both themes: it is an object, not part of the page.
  const face = "backface-hidden absolute inset-0 overflow-hidden rounded-2xl bg-linear-to-br from-graphite to-ink text-paper shadow-[0_30px_50px_-28px_rgb(0_0_0/0.7),inset_0_1px_0_0_rgb(255_255_255/0.12)] ring-1 ring-white/10"

  return (
    <aside className="hidden p-3 lg:block">
      <div
        ref={ref}
        onPointerMove={onPointerMove}
        onPointerLeave={onPointerLeave}
        className="relative flex h-full min-h-[40rem] flex-col justify-between overflow-hidden rounded-[2rem] bg-card p-10 ring-1 ring-foreground/8 xl:p-12"
      >
        {/* Light and texture */}
        <div aria-hidden="true" className="light-pool absolute top-1/2 left-1/2 h-[55%] w-[85%] -translate-1/2 opacity-80" />
        <div aria-hidden="true" className="bg-dots absolute inset-0 opacity-60 [mask-image:radial-gradient(ellipse_65%_55%_at_50%_45%,black,transparent)]" />

        <SurfaceLink surface="site" to="/" className="relative w-fit" aria-label={t("layout.home")}>
          <Logo className="text-lg" />
        </SurfaceLink>

        {/* The card */}
        <div className="relative flex flex-1 flex-col items-center justify-center py-8 [perspective:1600px]" aria-hidden="true">
          <motion.div
            className="relative aspect-[7/4] w-full max-w-[27.5rem] [transform-style:preserve-3d]"
            style={{ rotateX, rotateY }}
            initial={{ opacity: 0, y: 40, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 1, ease: EASE, delay: 0.15 }}
          >
            {/* It turns over as a whole; each side hides when facing away. */}
            <motion.div
              className="absolute inset-0 [transform-style:preserve-3d]"
              animate={{ rotateY: flipped ? 180 : 0 }}
              transition={{ type: "spring", stiffness: 70, damping: 15 }}
            >
              {/* Front */}
              <div className={cn(face, "flex items-stretch gap-5 p-6")}>
                {/* Accent shapes: a disc rising behind the code, and a faint echo above it */}
                {code === undefined && <span className="absolute -right-[16%] -bottom-[62%] aspect-square w-[66%] rounded-full bg-emerald-500" />}
                <span className="absolute -top-[34%] right-[4%] aspect-square w-[30%] rounded-full bg-emerald-500 opacity-20" />
                <motion.span className="pointer-events-none absolute inset-0" style={{ background: sheen }} />

                {code !== undefined ? (
                  <div className="relative flex flex-1 flex-col justify-between">
                    <div className="flex items-center gap-2.5">
                      <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-500 text-xs font-semibold text-ink">QR</span>
                      <span className="font-mono text-[9px] font-medium tracking-[0.24em] text-paper/55 uppercase">QRCard</span>
                    </div>
                    <div className="flex flex-col gap-2.5">
                      <span className="text-xs text-paper/60" style={fontStyle}>{t("card.code")}</span>
                      <div className="flex gap-1.5">
                        {[0, 1, 2, 3, 4, 5].map((i) => (
                          <span
                            key={i}
                            className={cn(
                              "flex aspect-[4/5] flex-1 items-center justify-center rounded-md border bg-ink/60 font-mono text-xl font-medium transition-colors",
                              code[i] ? "border-emerald-400 text-paper" : "border-white/10 text-paper/30",
                            )}
                          >
                            {code[i] || "•"}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-paper/55" style={fontStyle}>{t("card.codeValid")}</span>
                  </div>
                ) : (
                  <>
                    <div className="relative flex min-w-0 flex-1 flex-col justify-between">
                      <div className="flex items-center gap-2.5">
                        <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-500 text-xs font-semibold tracking-wide text-ink">{initials || "QR"}</span>
                        <span className="font-mono text-[9px] font-medium tracking-[0.24em] text-paper/55 uppercase">QRCard</span>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="truncate text-xl leading-tight font-semibold tracking-tight" style={fontStyle}>{name}</span>
                        <span className="flex items-center gap-2 truncate text-xs text-paper/65" style={fontStyle}>
                          <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" />
                          {role}
                        </span>
                      </div>
                      <ul className="flex flex-col gap-1 font-mono text-[10px] text-paper/70">
                        <li className="flex items-center gap-2"><Phone className="size-3 shrink-0 text-emerald-400" /><span className="truncate">{phone}</span></li>
                        <li className="flex items-center gap-2"><Mail className="size-3 shrink-0 text-emerald-400" /><span className="truncate">{email}</span></li>
                        <li className="flex items-center gap-2"><Globe className="size-3 shrink-0 text-emerald-400" /><span className="truncate">qrcard.dev/u/{username}</span></li>
                      </ul>
                    </div>
                    <div className="relative flex w-[33%] shrink-0 flex-col items-center justify-center gap-2">
                      <div className="w-full rounded-xl bg-paper p-1.5 text-ink shadow-lg shadow-black/25">
                        <QrMatrix value={`https://qrcard.dev/u/${username}`} eye="currentColor" className="w-full" />
                      </div>
                      {/* english-ok: artwork printed on the sample card */}
                      <span className="font-mono text-[7px] font-medium tracking-[0.2em] whitespace-nowrap text-ink uppercase">Scan to connect</span>
                    </div>
                  </>
                )}
              </div>

              {/* Back */}
              <div className={cn(face, "flex flex-col items-center justify-center gap-3 p-6 [transform:rotateY(180deg)]")}>
                <span className="absolute -right-[16%] -bottom-[62%] aspect-square w-[66%] rounded-full bg-emerald-500" />
                <span className="absolute -top-[34%] left-[4%] aspect-square w-[30%] rounded-full bg-emerald-500 opacity-20" />
                <div className="relative h-[68%] overflow-hidden rounded-xl bg-paper p-2 text-ink shadow-lg shadow-black/30">
                  <QrMatrix value={`https://qrcard.dev/u/${username}`} eye="currentColor" className="h-full w-auto" />
                  <span className="animate-scan absolute inset-x-0 h-0.5 bg-emerald-500 shadow-[0_0_14px_2px_rgb(16_185_129)]" />
                </div>
                {/* english-ok: artwork printed on the sample card */}
                <span className="relative font-mono text-[9px] font-medium tracking-[0.3em] text-paper/70 uppercase">Scan me</span>
              </div>
            </motion.div>
          </motion.div>

        </div>

        {/* What this is */}
        <div className="relative flex max-w-md flex-col gap-3" {...containerProps()}>
          <h2 className="text-fade font-sans text-3xl font-medium tracking-tighter text-balance xl:text-4xl">{heading}</h2>
          {body && <p className="text-pretty text-muted-foreground">{body}</p>}
          {points && (
            <ul className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-sm">
              {points.map((point) => (
                <li key={point} className="flex items-center gap-2">
                  <Check className="size-4 text-signal" aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  )
}

/** An error or confirmation shown inside a form. Renders nothing when empty. */
export function FormMessage({ error, success }) {
  if (!error && !success) return null
  return (
    <Alert variant={error ? "destructive" : "default"} aria-live="polite">
      <AlertDescription>{error || success}</AlertDescription>
    </Alert>
  )
}

/** The line between the Google button and the email form. Goes inside a FieldGroup. */
export function OrDivider() {
  const { t } = useAuthText()
  return <FieldSeparator>{t("layout.orEmail")}</FieldSeparator>
}

/** Google's sign-in button, matched to the current theme and the form's width. */
export function GoogleButton(props) {
  if (import.meta.env.DEV && window.location.hostname === "app.localhost") {
    return <LocalGoogleButton {...props} />
  }
  return <GoogleIdentityButton {...props} />
}

function LocalGoogleButton({ onSuccess, onError }) {
  const { t } = useAuthText()
  const popup = useRef(null)
  const origin = new URL(window.location.origin)
  origin.hostname = "localhost"
  const site = origin.origin

  useEffect(() => {
    const receive = (event) => {
      if (!popup.current || event.origin !== site || event.source !== popup.current || event.data?.type !== "qrcard-local-google") return
      popup.current = null
      if (typeof event.data.credential === "string") onSuccess({ credential: event.data.credential })
      else onError()
    }
    window.addEventListener("message", receive)
    return () => window.removeEventListener("message", receive)
  }, [site, onSuccess, onError])

  const open = () => {
    if (popup.current && !popup.current.closed) return popup.current.focus()
    popup.current = window.open(site + "/local-google", "_blank", "popup,width=480,height=600")
    if (!popup.current) onError()
  }
  return <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={open}>{t("login.googleContinue")}</Button>
}

function GoogleIdentityButton({ onSuccess, onError }) {
  const { theme } = useTheme()
  // Google draws its own label ("Continue with Google"): in the page's language.
  const { lang } = useAuthText()
  const box = useRef(null)
  const [width, setWidth] = useState(320)

  // Google draws the button at a fixed pixel width, so measure the form.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setWidth(Math.max(200, Math.min(400, Math.floor(el.clientWidth))))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={box} className="flex min-h-11 w-full justify-center">
      <GoogleLogin
        key={`${theme}-${width}-${lang}`}
        onSuccess={onSuccess}
        onError={onError}
        theme={theme === "dark" ? "filled_black" : "outline"}
        text="continue_with"
        shape="pill"
        size="large"
        width={String(width)}
        locale={lang}
      />
    </div>
  )
}

/**
 * Holds the reCAPTCHA widget inside a form.
 * Checkbox mode: centres Google's box (drawn at a fixed 304px, so it is
 * scaled down on a small phone). Invisible mode: there is no box, and the
 * notice Google requires in place of its badge is shown instead.
 *
 * `localized` shows that notice in the chosen language; without it the notice is English
 * (the admin sign-in page, which is English by design).
 */
export function CaptchaRow({ children, localized = false }) {
  const { t: translated, containerProps } = useAuthText()
  const t = localized ? translated : authEnglish
  if (RECAPTCHA_INVISIBLE) {
    return (
      <FieldDescription className="text-center text-xs" {...(localized ? containerProps() : {})}>
        {children}
        {t("captcha.before")}
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">{t("captcha.privacy")}</a>{t("captcha.and")}
        <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">{t("captcha.terms")}</a>{t("captcha.after")}
      </FieldDescription>
    )
  }
  return <div className="flex min-h-[78px] justify-center max-sm:-mx-4 max-sm:scale-[0.86]">{children}</div>
}
