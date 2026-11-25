import { useState } from "react"
import { CalendarClock, CalendarX, RefreshCw } from "lucide-react"
import { toast } from "sonner"
import { refreshPlan } from "@/components/app/plans/plan-store"
import { renewalBanner } from "@/components/app/plans/purchase"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { usePlansErrorText, usePlansText } from "@/i18n/use-plans-text"
import { planPurchasesApi } from "@/services/saasApi"

/**
 * "Your plan ends on …" with a Renew button inside the reminder window, and "your plan ended on
 * …" afterwards. `renewal` is the quote's own field (null when there is nothing to say); nothing
 * renews by itself. `blocked` is why the checkout cannot be opened right
 * now ("" when it can); `onRenew(planKey)` opens it.
 */
export function RenewalBanner({ renewal, blocked = "", onRenew }) {
  const { t, isNepali } = usePlansText()
  const banner = renewalBanner(renewal)
  if (!banner) return null
  const ended = banner.state === "ended"
  const values = { plan: banner.name, date: planDate(banner.date, isNepali) }
  return (
    <Alert>
      {ended ? <CalendarX aria-hidden="true" /> : <CalendarClock aria-hidden="true" />}
      <AlertTitle>{t(banner.titleKey, values)}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <span className="text-pretty">{t(banner.bodyKey, values)}</span>
        {banner.canRenew && (
          <>
            <Button type="button" className="h-9 rounded-full px-4" disabled={Boolean(blocked)} onClick={() => onRenew(banner.planKey)}>
              <RefreshCw data-icon="inline-start" />
              {t(ended ? "renew.buyAgain" : "renew.button", { plan: banner.name })}
            </Button>
            {blocked && <span className="text-xs text-muted-foreground">{blocked}</span>}
          </>
        )}
      </AlertDescription>
    </Alert>
  )
}

/**
 * "End My Plan Now", for an account on a plan it can end (the quote's `current.can_end_now`).
 * Not renewing is all it takes to stop: this is for leaving before the last day, and the
 * confirmation says that nothing is refunded automatically. `blocked` is why it cannot be done
 * right now ("" when it can); `onEnded()` is called after the plan has ended.
 */
export function EndPlanNow({ current, blocked = "", onEnded }) {
  const { t, isNepali, containerProps } = usePlansText()
  const errorText = usePlansErrorText()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  if (!current?.can_end_now) return null

  const end = async () => {
    setConfirming(false)
    setBusy(true)
    try {
      await planPurchasesApi.endNow()
      toast.success(t("checkout.end.done"))
      refreshPlan()
    } catch (err) {
      toast.error(errorText(err, "checkout.end.failed"))
    } finally {
      setBusy(false)
      onEnded()
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={busy || Boolean(blocked)} onClick={() => setConfirming(true)}>
        {busy && <Spinner data-icon="inline-start" />}
        {busy ? t("checkout.end.ending") : t("checkout.end.button")}
      </Button>
      {blocked && <p className="text-xs text-pretty text-muted-foreground">{blocked}</p>}

      <AlertDialog open={confirming} onOpenChange={(open) => { if (!open) setConfirming(false) }}>
        <AlertDialogContent {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("checkout.end.title", { plan: current.name })}</AlertDialogTitle>
            <AlertDialogDescription>
              {current.expires_at ? t("checkout.end.body", { date: planDate(current.expires_at, isNepali) }) : t("checkout.end.bodyNoDate")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("checkout.end.keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={end}>{t("checkout.end.confirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
