import { Link } from "react-router-dom"
import { Lock, PowerOff } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useTeamsText } from "@/i18n/use-teams-text"
import { cn } from "@/lib/utils"
import { isCardSwitchedOff } from "./use-team-membership"

/**
 * Shown at the top of the profile editor while the member's team has switched their card
 * off: says who did it, what visitors see, and that leaving the team restores a personal card.
 * Renders nothing for anyone else.
 */
export function TeamCardOffNotice({ membership, className }) {
  const { t, containerProps } = useTeamsText()
  if (!isCardSwitchedOff(membership)) return null
  const team = membership.team?.name || ""
  return (
    <Alert variant="destructive" className={className} {...containerProps()}>
      <PowerOff />
      <AlertTitle>{t("notice.offTitle")}</AlertTitle>
      <AlertDescription>
        {t("notice.offBody", { team })}{" "}
        <Link to="/team">{t("notice.manage")}</Link>
      </AlertDescription>
    </Alert>
  )
}

/** The small "Set by <Team>" line under a field or section the team has locked. `team` is the team's name. */
export function TeamLockNote({ team, children, className }) {
  const { t, containerProps } = useTeamsText()
  if (!team) return null
  return (
    <p className={cn("flex items-start gap-1.5 text-xs text-pretty text-muted-foreground", className)} {...containerProps()}>
      <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span>
        <span className="font-medium text-foreground">{t("notice.setBy", { team })}</span>
        {children ? <> · {children}</> : null}
      </span>
    </p>
  )
}
