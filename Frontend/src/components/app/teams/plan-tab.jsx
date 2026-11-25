import { useEffect, useRef, useState } from "react"
import { CircleAlert, Info } from "lucide-react"
import { toast } from "sonner"
import { purchaseState } from "@/components/app/plans/purchase"
import { downloadPurchaseReceipt } from "@/components/app/plans/purchase-files"
import { PendingPurchase, PurchaseHistory } from "@/components/app/plans/purchase-parts"
import { PurchaseSlipDialog } from "@/components/app/plans/purchase-slip"
import { openProviderPage } from "@/components/app/print/payment"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { usePlansErrorText, usePlansText } from "@/i18n/use-plans-text"
import { planPurchasesApi } from "@/services/saasApi"
import { teamPlanFromQuery } from "./team-plan"
import { TeamPlanCheckout } from "./team-plan-checkout"
import { TeamPlanCard, TeamPlanOffers } from "./team-plan-parts"

/**
 * The owner's Team Plan tab: the plan the team is on with its seats and expiry, the purchase
 * that is waiting for its payment, the team plans on sale, and the team's purchases with their
 * receipts. `plan` is useTeamPlan(team.id); `ask` is a plan key from the address
 * (/team?plan=KEY) whose checkout is opened once, then `onAsked()` is called.
 * Every amount comes from the server. There is no automatic renewal.
 */
export function PlanTab({ team, plan, ask, onAsked }) {
  const { t, isNepali, containerProps } = usePlansText()
  const errorText = usePlansErrorText()
  const { view, loading, error, reload } = plan
  const [checkout, setCheckout] = useState(null) // { mode, planId } while the checkout is open
  const [lastMode, setLastMode] = useState(null) // kept while the checkout closes
  const [slipOpen, setSlipOpen] = useState(false)
  const [busy, setBusy] = useState("") // "" | "pay" | "check" | "cancel"
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [downloading, setDownloading] = useState("")
  const [notOnSale, setNotOnSale] = useState("")
  const asked = useRef(ask)
  const checkedOnce = useRef(false)

  const open = (mode, planId = null) => { setLastMode(mode); setCheckout({ mode, planId }) }

  // On opening the tab: the newest figures, a payment that never came back is asked about once,
  // and the plan named in the address gets its checkout.
  useEffect(() => {
    let live = true
    reload().then(async (fresh) => {
      if (!live || !fresh) return
      if (!checkedOnce.current && fresh.pending && purchaseState(fresh.pending) === "CONFIRMING") {
        checkedOnce.current = true
        const result = await planPurchasesApi.recheck(fresh.pending.id).catch(() => null)
        if (live && result) await reload()
        return
      }
      const wanted = asked.current
      asked.current = null
      if (!wanted) return
      onAsked?.()
      const chosen = teamPlanFromQuery(fresh.plans, wanted)
      if (!chosen) setNotOnSale(String(wanted).slice(0, 24))
      else if (!fresh.pending && chosen.relation === "new") { setLastMode("BUY"); setCheckout({ mode: "BUY", planId: chosen.id }) }
      else if (!fresh.pending && chosen.relation === "extend") { setLastMode("RENEW"); setCheckout({ mode: "RENEW", planId: chosen.id }) }
    })
    return () => { live = false }
  }, [reload, onAsked])

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setBusy("") }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  if (!view) {
    return loading ? (
      <div className="flex flex-col gap-4" role="status" aria-label={t("teamplan.loading")}>
        <Skeleton className="h-56 rounded-2xl" />
        <Skeleton className="h-40 rounded-2xl" />
      </div>
    ) : (
      <Alert variant="destructive" {...containerProps()}>
        <CircleAlert aria-hidden="true" />
        <AlertTitle>{t("teamplan.loadFailed.title")}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          {errorText(error, "teamplan.loadFailed.body")}
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={reload}>{t("card.retry")}</Button>
        </AlertDescription>
      </Alert>
    )
  }

  const pending = view.pending
  const bank = view.methods.find((method) => method.id === "BANK_TRANSFER") || null

  const onStarted = (_purchase, { openSlip }) => {
    setCheckout(null)
    reload().then(() => { if (openSlip) setSlipOpen(true) })
  }

  const pay = async () => {
    if (!pending || busy) return
    setBusy("pay")
    try {
      const provider = pending.payment_method
      openProviderPage(provider, await planPurchasesApi.startPayment(pending.id, provider))
      // The browser is leaving for the provider's page.
    } catch (err) {
      toast.error(errorText(err, "teamplan.error.paymentNotStarted"))
      setBusy("")
      reload()
    }
  }

  const check = async () => {
    if (!pending || busy) return
    setBusy("check")
    try {
      const result = await planPurchasesApi.recheck(pending.id)
      if (result.outcome === "PAID") toast.success(t("teamplan.paidToast"))
      else toast.message(isNepali ? t("pending.notYet") : result.message || t("pending.notYet"))
    } catch (err) {
      toast.error(errorText(err, "error.checkFailed"))
    } finally {
      await reload()
      setBusy("")
    }
  }

  const cancel = async () => {
    if (!pending || busy) return
    setConfirmCancel(false)
    setBusy("cancel")
    try {
      await planPurchasesApi.cancel(pending.id)
      toast.success(t("pending.cancelledToast"))
    } catch (err) {
      toast.error(errorText(err, "error.cancelFailed"))
    } finally {
      await reload()
      setBusy("")
    }
  }

  const receipt = async (purchase) => {
    setDownloading(purchase.id)
    try {
      await downloadPurchaseReceipt(purchase.id)
    } catch (err) {
      toast.error(errorText(err, "error.receipt"))
    } finally {
      setDownloading("")
    }
  }

  return (
    <div className="flex flex-col gap-6" {...containerProps()}>
      {notOnSale && (
        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>{t("billing.notOnSale.title", { plan: notOnSale })}</AlertTitle>
          <AlertDescription>{t("billing.notOnSale.body")}</AlertDescription>
        </Alert>
      )}

      {pending && (
        <PendingPurchase
          purchase={pending}
          busy={busy}
          onPay={pay}
          onCheck={check}
          onSlip={() => setSlipOpen(true)}
          onCancel={() => setConfirmCancel(true)}
        />
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <TeamPlanCard view={view} onBuy={(planId) => open("BUY", planId)} onRenew={() => open("RENEW", view.renew?.plan_id)} onAddSeats={() => open("ADD_SEATS")} />
        <PurchaseHistory purchases={view.purchases} downloading={downloading} onReceipt={receipt} />
      </div>

      <TeamPlanOffers view={view} onBuy={(planId) => open("BUY", planId)} />

      <TeamPlanCheckout
        teamId={team.id}
        mode={checkout?.mode || null}
        shownMode={lastMode}
        view={view}
        planId={checkout?.planId || null}
        onOpenChange={(isOpen) => { if (!isOpen) setCheckout(null) }}
        onStarted={onStarted}
      />

      <PurchaseSlipDialog
        purchase={slipOpen && pending ? pending : null}
        shown={pending}
        bank={bank}
        onOpenChange={(isOpen) => { if (!isOpen) setSlipOpen(false) }}
        onUploaded={() => { reload() }}
      />

      <AlertDialog open={confirmCancel} onOpenChange={(isOpen) => { if (!isOpen) setConfirmCancel(false) }}>
        <AlertDialogContent {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pending.cancelConfirm.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pending.cancelConfirm.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("pending.cancelConfirm.keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={cancel}>{t("pending.cancel")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
