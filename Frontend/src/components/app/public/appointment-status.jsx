import { useState } from "react"
import { CalendarCheck, CalendarClock, CalendarX, Check, Hourglass, X } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { useRequestsErrorText, useRequestsText } from "@/i18n/use-requests-text"
import { cn } from "@/lib/utils"
import { formatNepalDateTime } from "./appointment-utils"

const ICONS = { PENDING: Hourglass, CONFIRMED: CalendarCheck, PROPOSED: CalendarClock, DECLINED: CalendarX, CANCELLED: CalendarX }

/**
 * Where the visitor's own appointment request stands, with what they can still do about it:
 * accept or decline a time the business suggested, or cancel. `onAnswer(action)` resolves
 * when the server has taken it. `tone` is the owner's theme (see buildTone).
 */
export function AppointmentStatus({ request, ownerName, tone = {}, onAnswer, className }) {
  const { t, containerProps, toastOptions } = useRequestsText()
  const errorText = useRequestsErrorText()
  const [busy, setBusy] = useState("")
  const [confirmCancel, setConfirmCancel] = useState(false)

  const Icon = ICONS[request.status] || Hourglass
  const when = formatNepalDateTime(request.preferred_at, t)
  const proposed = formatNepalDateTime(request.proposed_at, t)
  const can = (action) => Boolean(onAnswer) && request.actions.includes(action)

  const run = async (action, doneKey) => {
    setBusy(action)
    try {
      await onAnswer(action)
      toast.success(t(doneKey), toastOptions)
    } catch (err) {
      toast.error(errorText(err, "visitor.answerFailed"), toastOptions)
    } finally {
      setBusy("")
    }
  }

  return (
    <div
      className={cn("flex flex-col gap-3 rounded-2xl border bg-background p-4 text-sm", className)}
      style={tone.panel}
      role="status"
    >
      <div className="flex items-start gap-3">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-signal/15 text-signal"
          style={tone.themed ? { ...tone.highlight, ...tone.accentText } : undefined}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="font-medium">{t(`visitor.status.${request.status}.title`)}</p>
          <p className="text-pretty text-muted-foreground" style={tone.muted}>
            {t(`visitor.status.${request.status}.body`, { name: ownerName, when, proposed })}
          </p>
          {request.service && (
            <p className="text-muted-foreground" style={tone.muted}>{t("visitor.service", { service: request.service })}</p>
          )}
          {request.owner_note && (
            <p className="break-words">{t("visitor.ownerNote", { name: ownerName, note: request.owner_note })}</p>
          )}
          <p className="text-xs text-muted-foreground" style={tone.muted}>{t("time.nepalNote")}</p>
        </div>
      </div>

      {(can("accept") || can("decline") || can("cancel")) && (
        <div className="flex flex-wrap gap-2">
          {can("accept") && (
            <Button type="button" className="h-10 min-w-28 flex-1 rounded-full" style={tone.primaryButton} disabled={Boolean(busy)} onClick={() => run("accept", "visitor.accepted")}>
              {busy === "accept" ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
              {t("visitor.accept")}
            </Button>
          )}
          {can("decline") && (
            <Button type="button" variant="secondary" className="h-10 min-w-28 flex-1 rounded-full" style={tone.secondaryButton} disabled={Boolean(busy)} onClick={() => run("decline", "visitor.declined")}>
              {busy === "decline" ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
              {t("visitor.decline")}
            </Button>
          )}
          {can("cancel") && !can("decline") && (
            <Button type="button" variant="secondary" className="h-10 rounded-full px-4" style={tone.secondaryButton} disabled={Boolean(busy)} onClick={() => setConfirmCancel(true)}>
              {busy === "cancel" && <Spinner data-icon="inline-start" />}
              {t(request.status === "CONFIRMED" ? "visitor.cancelAppointment" : "visitor.cancelRequest")}
            </Button>
          )}
        </div>
      )}

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent className="font-sans" {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("visitor.cancelTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("visitor.cancelBody", { name: ownerName, when })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("visitor.cancelKeep")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("cancel", "visitor.cancelled")}>{t("visitor.cancelConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
