import { useEffect, useState } from "react"
import { CreditCard, FlaskConical, Info, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Choice } from "@/components/app/print/choice"
import { ONLINE_PROVIDERS, PAYMENT_STATE, formatPaisa, paymentState, providerNoteKey, startPayment } from "@/components/app/print/payment"
import { shortId } from "@/components/app/print/order-status"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { usePrintErrorText, usePrintText } from "@/i18n/use-print-text"
import { cn } from "@/lib/utils"

/*
 * TestModeBadge and PaymentStatusBadge are also drawn on the admin orders page, which stays
 * English: they follow the language switch only when `localized` is passed.
 */

/** Shown wherever a provider's sandbox is used, so nobody mistakes it for real money. */
export function TestModeBadge({ className, localized = false }) {
  const { t } = usePrintText({ localized })
  return (
    <Badge variant="outline" className={cn("border-dashed", className)}>
      <FlaskConical data-icon="inline-start" />
      {t("testMode.badge")}
    </Badge>
  )
}

/** How an order's payment stands: Paid, Confirming, Unpaid or Pay on Delivery. */
export function PaymentStatusBadge({ order, className, localized = false }) {
  const { t } = usePrintText({ localized })
  const state = PAYMENT_STATE[paymentState(order)]
  return <Badge variant={state.variant} className={className}>{t(state.labelKey)}</Badge>
}

/** A provider's name in a list of payment choices, with a line under it when there is something to say. */
export function ProviderOptionLabel({ label, note }) {
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
      <span>{label}</span>
      {note && <span className="text-xs font-normal text-muted-foreground">{note}</span>}
    </span>
  )
}

/**
 * Pay for an unpaid online order: pick eSewa or Khalti and go to its page.
 * `providers` is the list from the API; `order` may be null while the dialog is closed.
 */
export function PayNowDialog({ order, open, onOpenChange, providers: allMethods, loading = false }) {
  const { t } = usePrintText()
  const errorText = usePrintErrorText()
  // Bank transfer is in the same list but is not paid on a provider's page.
  const providers = allMethods.filter((provider) => ONLINE_PROVIDERS.includes(provider.id))
  const usable = providers.filter((provider) => provider.available)
  const preferred = usable.find((provider) => provider.id === order?.payment_method) || usable[0]
  const [picked, setPicked] = useState(null)
  const [starting, setStarting] = useState(false)
  const chosen = usable.find((provider) => provider.id === picked) || preferred

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setStarting(false) }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  const pay = async () => {
    if (!order?.id || !chosen?.id || starting) return
    setStarting(true)
    try {
      await startPayment(order.id, chosen.id)
      // The browser is leaving for the provider's page: the dialog stays as it is.
    } catch (err) {
      toast.error(errorText(err, "error.paymentNotStarted"))
      setStarting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!starting) onOpenChange(next) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2 font-sans text-lg font-medium tracking-tight">
            {t("pay.title", { id: order ? shortId(order.id) : "" })}
            {chosen?.test_mode && <TestModeBadge localized />}
          </DialogTitle>
          <DialogDescription>{t("pay.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex items-baseline justify-between gap-4 rounded-xl bg-muted/50 px-4 py-3">
            <span className="text-sm text-muted-foreground">{t("pay.amount")}</span>
            <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatPaisa(order?.total_amount)}</span>
          </div>

          {loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> {t("pay.checkingMethods")}</p>
          ) : usable.length === 0 ? (
            <Alert>
              <Info aria-hidden="true" />
              <AlertTitle>{t("pay.notSetUpTitle")}</AlertTitle>
              <AlertDescription>{t("pay.notSetUpBody")}</AlertDescription>
            </Alert>
          ) : (
            <Field>
              <FieldLabel id="pay-now-method">{t("pay.method")}</FieldLabel>
              <Choice
                value={chosen?.id}
                onChange={setPicked}
                // Only the providers that are set up on the server are offered.
                options={usable.map((provider) => ({
                  value: provider.id,
                  label: <ProviderOptionLabel label={provider.label} note={t(providerNoteKey(provider, false))} />,
                  icon: CreditCard,
                  disabled: !provider.available,
                }))}
                labelledBy="pay-now-method"
                className="flex-col items-stretch sm:flex-row"
                itemClassName="h-auto justify-start gap-2.5 py-2.5 sm:flex-1"
              />
            </Field>
          )}

          {chosen?.test_mode && (
            <Alert>
              <TriangleAlert aria-hidden="true" />
              <AlertTitle>{t("testMode.title")}</AlertTitle>
              <AlertDescription>
                {t("testMode.body", { provider: chosen.label })}
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" disabled={starting} onClick={() => onOpenChange(false)}>{t("pay.notNow")}</Button>
          <Button type="button" disabled={!chosen || starting || !order?.total_amount} onClick={pay}>
            {starting ? <Spinner data-icon="inline-start" /> : <CreditCard data-icon="inline-start" />}
            {starting
              ? chosen?.label ? t("pay.opening", { provider: chosen.label }) : t("pay.openingPayment")
              : chosen ? t("pay.payWith", { provider: chosen.label }) : t("pay.payNow")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
