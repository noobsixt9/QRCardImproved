import { Link } from "react-router-dom"
import { Building2, Info, Mail, PowerOff } from "lucide-react"
import { Logo } from "@/components/landing/primitives"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { resolveTheme } from "@/data/theme"
import { useTeamsText } from "@/i18n/use-teams-text"
import { cn } from "@/lib/utils"
import { buildTone, clean, getInitials, resolveUploadUrl } from "./helpers"
import { LanguageSwitch } from "./language-switch"

/*
 * What a team adds to the public profile (the payload's `team`, `inactive` and `unclaimed`;
 * Backend/src/modules/teams/team.public.js): the team line and footer note on a member's
 * card, the reduced card of someone who was invited but has not joined, and the page shown
 * for a card the team switched off.
 */

const PAGE = "relative flex min-h-svh flex-col items-center overflow-hidden bg-background px-5 py-10 font-sans text-foreground antialiased"

/** The team's logo (when it is shown) and a modest "Part of <Team>". `showName` is false when the company line already names the team. */
export function TeamLine({ team, tone, showName = true, className }) {
  const { t, containerProps } = useTeamsText()
  const name = clean(team?.name)
  const logoUrl = resolveUploadUrl(team?.logo_url)
  if (!name || (!logoUrl && !showName)) return null
  return (
    <div className={cn("flex flex-col items-center gap-2 text-center", className)} {...containerProps()}>
      {logoUrl && <img src={logoUrl} alt={t("public.logoAlt", { team: name })} className="h-9 max-w-36 object-contain" />}
      {showName && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground" style={tone?.muted}>
          <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
          {t("public.partOf", { team: name })}
        </p>
      )}
    </div>
  )
}

/** The team's footer note, as small print at the foot of the card. */
export function TeamDisclaimer({ team, tone, borderColor }) {
  const note = clean(team?.disclaimer)
  if (!note) return null
  return (
    <p className="border-t pt-4 text-center text-[11px] leading-relaxed text-pretty text-muted-foreground" style={{ ...tone?.muted, ...(borderColor ? { borderColor } : {}) }}>
      {note}
    </p>
  )
}

/** Told to the owner on their own draft preview while the team has their card switched off. */
export function CardOffPreviewNote({ team }) {
  const { t, containerProps } = useTeamsText()
  return (
    <Alert className="relative w-full max-w-md" {...containerProps()}>
      <Info />
      <AlertDescription>{t("public.previewOff", { team: clean(team?.name) })}</AlertDescription>
    </Alert>
  )
}

/** The whole page for a card its team switched off: the team's name and nothing about the person. */
export function InactiveCard({ team }) {
  const { t, isNepali, containerProps } = useTeamsText()
  const name = clean(team?.name)
  return (
    <div className={cn(PAGE, "justify-center text-center")} {...containerProps()}>
      <div className="flex max-w-sm flex-col items-center gap-4">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground" aria-hidden="true">
          <PowerOff className="size-5" />
        </span>
        <h1 className={isNepali ? "text-3xl leading-snug font-medium" : "font-sans text-3xl font-medium tracking-tight"}>{t("public.inactiveTitle")}</h1>
        <p className="text-pretty text-muted-foreground">
          {name ? t("public.inactiveBody", { team: name }) : t("public.inactiveBodyPlain")}
        </p>
        <Link to="/" className="mt-2 flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
          <Logo className="text-xs" />
        </Link>
      </div>
    </div>
  )
}

/**
 * The company card of someone who was invited to a team and has not joined yet: their name,
 * job title and the team, in the team's look. No saving, exchanging or number requests, and
 * the email only when the team owner chose to show it.
 */
export function UnclaimedCard({ profile }) {
  const { t, containerProps } = useTeamsText()
  const theme = profile.appearance ? resolveTheme(profile.appearance) : null
  const tone = buildTone(theme)
  const team = profile.team || {}
  const name = clean(profile.full_name)
  const email = clean(profile.public_email)
  const role = [clean(profile.job_title), clean(profile.company)].filter(Boolean).join(" · ")

  return (
    <div className={PAGE} {...containerProps(theme ? { backgroundColor: theme.background, color: theme.text } : undefined)}>
      <main
        className="relative mt-4 flex w-full max-w-md flex-col gap-6 rounded-3xl bg-card p-6 shadow-2xl shadow-black/10 ring-1 ring-foreground/10 sm:mt-10 sm:p-8"
        style={theme ? { backgroundColor: theme.surface, color: theme.text } : undefined}
      >
        <div className="flex justify-end"><LanguageSwitch tone={tone} /></div>
        <TeamLine team={team} tone={tone} showName={false} />
        <div className="flex flex-col items-center gap-4 text-center">
          <Avatar className="size-24">
            <AvatarFallback className="bg-primary text-2xl font-medium text-primary-foreground" style={tone.primaryButton}>
              {getInitials(name)}
            </AvatarFallback>
          </Avatar>
          <div className="flex max-w-full flex-col gap-1">
            <h1 className="font-sans text-3xl font-medium tracking-tight break-words">{name}</h1>
            {role && <p className="break-words text-muted-foreground" style={tone.muted}>{role}</p>}
          </div>
        </div>
        {email && (
          <Button size="lg" className="h-11 rounded-full" style={tone.primaryButton} asChild>
            <a href={`mailto:${email}`}>
              <Mail data-icon="inline-start" />
              <span className="truncate">{email}</span>
            </a>
          </Button>
        )}
        <p className="text-center text-xs text-pretty text-muted-foreground" style={tone.muted}>
          {t("public.unclaimedNote", { team: clean(team.name), name })}
        </p>
        <TeamDisclaimer team={team} tone={tone} borderColor={theme ? `${theme.text}18` : undefined} />
      </main>
      <Link to="/" className="relative mt-7 flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
        <Logo className="text-xs" />
      </Link>
    </div>
  )
}
