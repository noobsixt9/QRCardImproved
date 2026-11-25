import { useEffect, useState } from "react"
import { CircleAlert, CircleCheck, CreditCard, FlaskConical, Info, Landmark, TriangleAlert } from "lucide-react"
import { toast } from "sonner"
import { Choice } from "@/components/app/print/choice"
import { formatPaisa, methodLabelKey, openProviderPage, providerNoteKey } from "@/components/app/print/payment"
import { ProviderOptionLabel, TestModeBadge } from "@/components/app/print/payment-parts"
import { refreshPlan } from "@/components/app/plans/plan-store"
import { isCouponRefusal, isYearly, ONLINE_METHODS, planWords, purchaseRequest, quoteRequest, startingTerm, termOf, usableMethods } from "@/components/app/plans/purchase"
import { CouponField, CreditSwitch, PriceBreakdown } from "@/components/app/plans/purchase-discounts"
import { usePurchasePrice } from "@/components/app/plans/use-purchase-price"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { usePlansErrorText, usePlansText } from "@/i18n/use-plans-text"
import { usePrintText } from "@/i18n/use-print-text"
import { cn } from "@/lib/utils"
import { planPurchasesApi } from "@/services/saasApi"

function SummaryRow({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium tabular-nums [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/*
 * The inside of the checkout. Mounted fresh for each plan, so its choices start from that plan.
 * The term, a coupon and the store credit switch are sent to the server, which answers with the
 * price (usePurchasePrice); the total, and everything that came off it, is the server's.
 */
function PurchaseBody({ plan, quote, startMonths, onClose, onStarted }) {
  const { t, isNepali } = usePlansText()
  const { t: print } = usePrintText()
  const errorText = usePlansErrorText()
  const words = planWords(plan, isNepali)
  const methods = usableMethods(quote.methods)
  const [months, setMonths] = useState(() => startingTerm(plan, startMonths)?.months ?? null)
  const [picked, setPicked] = useState(null)
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [coupon, setCoupon] = useState("")
  const [couponRefusal, setCouponRefusal] = useState("")
  const [useCredit, setUseCredit] = useState(false)

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setBusy(false) }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  const term = termOf(plan, months)
  const price = usePurchasePrice(quoteRequest({ plan, term, coupon, useCredit }))
  // While a new price is on its way the last one stays on screen, dimmed, and cannot be paid.
  const shown = price.quote || price.last
  const exact = price.quote
  const free = Boolean(exact) && !exact.needs_payment
  const method = methods.find((item) => item.id === picked) || methods[0] || null
  const online = !free && Boolean(method) && ONLINE_METHODS.includes(method.id)
  const switching = plan.relation === "switch"
  const current = quote.current
  const methodName = method ? print(methodLabelKey(method.id)) || method.label : ""
  const canBuy = Boolean(exact) && (free || Boolean(method)) && !busy && (!switching || agreed)
  const termName = (item) => (isYearly(item) ? t("checkout.term.yearly") : item.months === 1 ? t("buy.months.one") : t("buy.months.many", { count: item.months }))

  const buy = async () => {
    if (!canBuy) return
    setBusy(true)
    setCouponRefusal("")
    let purchase = null
    try {
      purchase = await planPurchasesApi.create(purchaseRequest({ plan, term, quote: exact, method: method?.id, useCredit }))
      if (purchase.completed) {
        // Covered in full: nothing was paid and the plan is already on the account.
        toast.success(purchase.store_credit_added > 0
          ? t("checkout.free.doneCredit", { plan: words.name, amount: formatPaisa(purchase.store_credit_added) })
          : t("checkout.free.done", { plan: words.name }))
        refreshPlan()
        onStarted(purchase, { openSlip: false })
        return
      }
      if (!online) {
        toast.success(t("buy.bankStarted"))
        onStarted(purchase, { openSlip: true })
        return
      }
      const started = await planPurchasesApi.startPayment(purchase.id, method.id)
      openProviderPage(method.id, started)
      // The browser is leaving for the provider's page: the dialog stays as it is.
    } catch (err) {
      setBusy(false)
      // The purchase exists but its payment did not start: the page shows it, ready to be resumed.
      if (purchase) {
        toast.error(errorText(err, "error.paymentNotStarted"))
        onStarted(purchase, { openSlip: false })
        return
      }
      const code = err?.body?.code
      // Nothing was stored. A price that moved or a coupon that stopped applying is asked for again.
      if (code === "PRICE_CHANGED") { toast.error(t("checkout.price.changed")); price.refresh(); return }
      if (isCouponRefusal(err)) { setCouponRefusal(code); price.refresh(); return }
      toast.error(errorText(err, "error.purchaseNotStarted"))
    }
  }

  return (
    <>
      <div className="flex flex-col gap-5">
        {switching && (
          <Alert variant={shown?.proration?.credit > 0 ? "default" : "destructive"}>
            {shown?.proration?.credit > 0 ? <Info aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
            <AlertTitle>{t("checkout.change.title", { current: current.name, plan: words.name })}</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <span>
                {shown?.proration?.credit > 0
                  ? t("checkout.change.body", { current: current.name, plan: words.name, days: shown.proration.days_left, amount: formatPaisa(shown.proration.credit + shown.proration.to_store_credit) })
                  : t("checkout.change.noCredit", { current: current.name, plan: words.name })}
                {shown?.proration?.to_store_credit > 0 && <> {t("checkout.change.toCredit", { amount: formatPaisa(shown.proration.to_store_credit) })}</>}
              </span>
              <Field orientation="horizontal">
                <Checkbox id="plan-switch-agree" checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} />
                <FieldLabel htmlFor="plan-switch-agree" className="font-normal text-foreground">{t("checkout.change.agree", { current: current.name, plan: words.name })}</FieldLabel>
              </Field>
            </AlertDescription>
          </Alert>
        )}
        {plan.relation === "extend" && current.expires_at && (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("buy.extend.title", { date: planDate(current.expires_at, isNepali) })}</AlertTitle>
            <AlertDescription>{t("buy.extend.body")}</AlertDescription>
          </Alert>
        )}

        <FieldGroup>
          <Field>
            <FieldLabel id="plan-buy-term">{t("buy.term")}</FieldLabel>
            <Choice
              value={term ? String(term.months) : undefined}
              onChange={(value) => setMonths(Number(value))}
              options={plan.terms.map((item) => ({
                value: String(item.months),
                label: (
                  <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                    <span className="flex flex-wrap items-center gap-1.5">
                      {termName(item)}
                      {item.saving > 0 && <Badge variant="outline" className="border-signal/30 text-signal">{t("buy.save", { amount: formatPaisa(item.saving) })}</Badge>}
                    </span>
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">{t("buy.perMonth", { amount: formatPaisa(item.unit_price) })}</span>
                  </span>
                ),
              }))}
              labelledBy="plan-buy-term"
              className="flex-col items-stretch sm:flex-row"
              itemClassName="h-auto justify-start py-2.5 sm:flex-1"
            />
          </Field>

          <CouponField
            code={coupon}
            quote={exact}
            loading={price.loading}
            refusal={couponRefusal}
            disabled={busy}
            onApply={(code) => { setCouponRefusal(""); setCoupon(code) }}
            onRemove={() => { setCouponRefusal(""); setCoupon("") }}
          />
          <CreditSwitch available={shown?.credit?.available ?? quote.credit?.balance ?? 0} checked={useCredit} disabled={busy} onChange={setUseCredit} />

          {free ? (
            <Alert>
              <CircleCheck aria-hidden="true" />
              <AlertTitle>{t("checkout.free.title")}</AlertTitle>
              <AlertDescription>{t("checkout.free.body")}</AlertDescription>
            </Alert>
          ) : (
            <Field>
              <FieldLabel id="plan-buy-method">{t("buy.method")}</FieldLabel>
              {methods.length === 0 ? (
                <Alert>
                  <Info aria-hidden="true" />
                  <AlertTitle>{t("buy.noMethods.title")}</AlertTitle>
                  <AlertDescription>{t("buy.noMethods.body")}</AlertDescription>
                </Alert>
              ) : (
                <Choice
                  value={method?.id}
                  onChange={setPicked}
                  // Only the methods that are set up on the server are offered.
                  options={methods.map((item) => ({
                    value: item.id,
                    label: <ProviderOptionLabel label={print(methodLabelKey(item.id)) || item.label} note={item.manual && item.available ? t("buy.bankNote") : print(providerNoteKey(item, false))} />,
                    icon: item.manual ? Landmark : CreditCard,
                    disabled: !item.available,
                  }))}
                  labelledBy="plan-buy-method"
                  className="flex-col items-stretch"
                  itemClassName="h-auto justify-start gap-2.5 py-2.5"
                />
              )}
            </Field>
          )}
        </FieldGroup>

        {online && method.test_mode && (
          <Alert>
            <FlaskConical aria-hidden="true" />
            <AlertTitle className="flex flex-wrap items-center gap-2">{print("testMode.title")} <TestModeBadge localized /></AlertTitle>
            <AlertDescription>{t("buy.testMode", { provider: methodName })}</AlertDescription>
          </Alert>
        )}

        {price.error ? (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{t("checkout.price.failed.title")}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {errorText(price.error, "checkout.price.failed.body")}
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={price.refresh}>{t("checkout.price.retry")}</Button>
            </AlertDescription>
          </Alert>
        ) : shown ? (
          <div className={cn("flex flex-col rounded-xl bg-muted/50 px-4", price.loading && "opacity-60")} aria-busy={price.loading}>
            <dl className="flex flex-col divide-y border-b">
              <SummaryRow label={t("buy.summary.plan")}>{words.name}</SummaryRow>
              <SummaryRow label={t("buy.summary.term")}>{shown.months === 1 ? t("buy.months.one") : t("buy.months.many", { count: shown.months })}{isYearly(shown) ? ` · ${t("checkout.term.yearlyBadge")}` : ""}</SummaryRow>
              <SummaryRow label={t("buy.summary.perMonth")}>{formatPaisa(shown.unit_price)}</SummaryRow>
              {shown.period?.ends_at && <SummaryRow label={t("checkout.summary.period")}>{t("history.period", { from: planDate(shown.period.starts_at, isNepali), to: planDate(shown.period.ends_at, isNepali) })}</SummaryRow>}
            </dl>
            <PriceBreakdown source={shown} totalLabel={t("buy.summary.total")} />
          </div>
        ) : (
          <Skeleton className="h-44 rounded-xl" role="status" aria-label={t("checkout.price.loading")} />
        )}

        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-pretty text-muted-foreground">
          <li>{t("buy.note.noRenewal")}</li>
          {!quote.enforced && <li className="font-medium text-foreground">{t("buy.note.notEnforced")}</li>}
        </ul>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("buy.cancel")}</Button>
        <Button type="button" disabled={!canBuy} onClick={buy}>
          {busy || price.loading ? <Spinner data-icon="inline-start" /> : free ? <CircleCheck data-icon="inline-start" /> : online ? <CreditCard data-icon="inline-start" /> : <Landmark data-icon="inline-start" />}
          {!exact ? t("buy.button")
            : free ? (busy ? t("checkout.free.confirming") : t("checkout.free.button"))
            : !method ? t("buy.button")
            : busy ? (online ? t("buy.opening", { provider: methodName }) : t("buy.starting"))
            : online ? t("buy.payWith", { amount: formatPaisa(exact.amount), provider: methodName })
            : t("buy.continueBank")}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * The checkout for one plan: the term (monthly terms, or yearly), a coupon, the store credit
 * switch, the payment method, the price and the Buy button. `plan` is one of the quote's plans
 * (null while closed); every amount shown came from the server. `startMonths` is the term it
 * opens on (a renewal starts on the one last paid for). `onStarted(purchase, { openSlip })` is
 * called once a purchase exists and the browser is NOT leaving for a provider's page (a bank
 * transfer, a purchase that needed no payment, or an online payment that did not start).
 */
export function PurchaseDialog({ plan, shown, quote, startMonths, onOpenChange, onStarted }) {
  const { t, isNepali, containerProps } = usePlansText()
  const drawn = plan || shown
  const name = drawn ? planWords(drawn, isNepali).name : ""
  const titleKey = drawn?.relation === "extend" ? "checkout.title.extend" : drawn?.relation === "switch" ? "checkout.title.change" : "buy.title"
  return (
    <Dialog open={Boolean(plan)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">{t(titleKey, { plan: name })}</DialogTitle>
          <DialogDescription>{t("buy.description")}</DialogDescription>
        </DialogHeader>
        {drawn && quote && <PurchaseBody key={drawn.id} plan={drawn} quote={quote} startMonths={startMonths} onClose={() => onOpenChange(false)} onStarted={onStarted} />}
      </DialogContent>
    </Dialog>
  )
}
