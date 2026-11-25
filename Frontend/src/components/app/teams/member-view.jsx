import { useState } from "react"
import { Check, LogOut, Users } from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { useTeamsErrorText, useTeamsText } from "@/i18n/use-teams-text"
import { teamsApi } from "@/services/saasApi"
import { MemberId } from "./member-id"
import { TeamCardOffNotice } from "./team-notice"
import { TeamPlanMemberCard } from "./team-plan-parts"

const LOCKS = ["company", "theme", "logo", "disclaimer"]

/**
 * The Teams page for someone who is a member, not the owner: which team they are in,
 * what it controls on their card, and the way out. `onLeft()` runs after they leave.
 */
export function MemberView({ membership, onLeft }) {
  const { t } = useTeamsText()
  const errorText = useTeamsErrorText()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const team = membership.team?.name || ""
  const locked = LOCKS.filter((key) => membership.locked?.[key])
  const switchedOff = membership.status === "DEACTIVATED"

  const leave = async () => {
    try {
      setLeaving(true)
      await teamsApi.leave()
      toast.success(t("member.left", { team }))
      onLeft()
    } catch (err) {
      toast.error(errorText(err, "member.leaveFailed"))
    } finally {
      setLeaving(false)
      setConfirmOpen(false)
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <TeamCardOffNotice membership={membership} />
      <Card className={PANEL}>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="size-5 text-signal" aria-hidden="true" />
              {team}
            </CardTitle>
            <Badge variant={switchedOff ? "destructive" : "secondary"}>{t(`status.${membership.status}`)}</Badge>
          </div>
          <CardDescription>{t("member.partOf", { team })}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="font-medium">{t("member.controlsTitle", { team })}</p>
          <ul className="flex flex-col gap-2">
            {locked.map((key) => (
              <li key={key} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                <span className="text-pretty">{t(`member.control.${key}`, { team })}</span>
              </li>
            ))}
            {locked.length === 0 && <li className="text-pretty text-muted-foreground">{t("member.control.none")}</li>}
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
              <span className="text-pretty">{t("member.control.off")}</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
              <span className="text-pretty">{t("member.control.counts")}</span>
            </li>
          </ul>
        </CardContent>
        <CardFooter>
          <Button variant="outline" className="rounded-full px-5" onClick={() => setConfirmOpen(true)}>
            <LogOut data-icon="inline-start" />
            {t("member.leave")}
          </Button>
        </CardFooter>
      </Card>

      {/* Their own staff or student ID, while the team has the public ID check on. */}
      <MemberId />

      {/* The team's plan and seats, read-only: only the owner can buy or change it. */}
      <TeamPlanMemberCard plan={membership.team_plan} />

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("member.leaveTitle", { team })}</AlertDialogTitle>
            <AlertDialogDescription>{t("member.leaveBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={leaving}>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={leaving}
              onClick={(event) => { event.preventDefault(); leave() }}
            >
              {leaving ? t("member.leaving") : t("member.leaveConfirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
