import { useEffect, useState } from "react"
import { CreditCard, FlaskConical, Info, Landmark, Minus, Plus } from "lucide-react"
import { toast } from "sonner"
import { ONLINE_METHODS, planWords, usableMethods } from "@/components/app/plans/purchase"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { Choice } from "@/components/app/print/choice"
import { formatPaisa, methodLabelKey, openProviderPage, providerNoteKey } from "@/components/app/print/payment"
import { ProviderOptionLabel, TestModeBadge } from "@/components/app/print/payment-parts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { usePlansText } from "@/i18n/use-plans-text"
import { usePrintText } from "@/i18n/use-print-text"
import { planPurchasesApi, teamPlanApi } from "@/services/saasApi"
import { buyablePlans, checkoutBody, clampSeats, startingTerm, termKey, termOf } from "./team-plan"
import { useTeamPlanErrorText } from "./use-team-plan-text"

function SummaryRow({ label, children, strong = false }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className={strong ? "min-w-0 text-right font-sans text-xl font-semibold tracking-tight tabular-nums" : "min-w-0 text-right text-sm font-medium tabular-nums [overflow-wrap:anywhere]"}>{children}</dd>
    </div>
  )
}

/** How many seats: minus, a number, plus. Kept whole and between `min` and `max`. */
function SeatStepper({ id, value, min, max, disabled, onChange }) {
  const { t } = usePlansText()
  const [draft, setDraft] = useState(null) // what is being typed, until the field is left
  const set = (next) => { setDraft(null); onChange(clampSeats(next, min, max)) }
  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="outline" size="icon" className="size-10 shrink-0 rounded-full" disabled={disabled || value <= min} aria-label={t("teamplan.checkout.fewer")} onClick={() => set(value - 1)}>
        <Minus />
      </Button>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        disabled={disabled}
        className="h-10 w-24 text-center font-sans text-base tabular-nums"
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => { if (draft !== null) set(draft) }}
        onKeyDown={(event) => { if (event.key === "Enter" && draft !== null) { event.preventDefault(); set(draft) } }}
      />
      <Button type="button" variant="outline" size="icon" className="size-10 shrink-0 rounded-full" disabled={disabled || value >= max} aria-label={t("teamplan.checkout.more")} onClick={() => set(value + 1)}>
        <Plus />
      </Button>
    </div>
  )
}

const termLabel = (t, term) => (term.billing_period === "YEARLY" ? t("teamplan.term.year") : term.months === 1 ? t("buy.months.one") : t("buy.months.many", { count: term.months }))

/* The inside of the checkout. Mounted fresh each time it opens, so its choices start from what was asked for. */
function CheckoutBody({ teamId, mode, view, planId, onClose, onStarted }) {
  const { t, isNepali } = usePlansText()
  const { t: print } = usePrintText()
  const errorText = useTeamPlanErrorText()
  const adding = mode === "ADD_SEATS"
  const renewing = mode === "RENEW"
  const plans = buyablePlans(view)
  const methods = usableMethods(view.methods)

  // Renewing keeps the seats the running period has; buying starts at the people the team has now.
  const fixedSeats = renewing && Number.isInteger(view.renew?.seats) ? view.renew.seats : null
  const min = adding ? 1 : view.min_seats
  const max = adding ? view.add_seats?.max || 1 : view.max_seats
  const [chosenPlan, setChosenPlan] = useState(planId || (renewing ? view.renew?.plan_id : null) || plans[0]?.id || null)
  const [chosenTerm, setChosenTerm] = useState("")
  const [seats, setSeats] = useState(fixedSeats ?? (adding ? 1 : clampSeats(view.min_seats, min, max)))
  const [picked, setPicked] = useState(null)
  const [busy, setBusy] = useState(false)
  const [quoted, setQuoted] = useState({ key: "", data: null, error: null })

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setBusy(false) }
    window.addEventListener("pageshow", onShow)
    return () => window.removeEventListener("pageshow", onShow)
  }, [])

  const plan = adding ? null : plans.find((item) => item.id === chosenPlan) || plans[0] || null
  const term = adding ? null : termOf(plan, chosenTerm) || startingTerm(plan)
  const method = methods.find((item) => item.id === picked) || methods[0] || null
  const online = Boolean(method) && ONLINE_METHODS.includes(method.id)
  const methodName = method ? print(methodLabelKey(method.id)) || method.label : ""
  const body = checkoutBody({ mode, plan, term, seats })
  const bodyKey = body ? JSON.stringify(body) : ""

  // Every figure shown is the server's: asked for again, a moment after the choices stop changing.
  useEffect(() => {
    if (!bodyKey) return undefined
    let live = true
    const timer = setTimeout(() => {
      teamPlanApi
        .quote(teamId, JSON.parse(bodyKey))
        .then((data) => { if (live) setQuoted({ key: bodyKey, data, error: null }) })
        .catch((error) => { if (live) setQuoted({ key: bodyKey, data: null, error }) })
    }, 250)
    return () => { live = false; clearTimeout(timer) }
  }, [teamId, bodyKey])

  const fresh = quoted.key === bodyKey
  const quote = fresh ? quoted.data : null
  const quoteError = fresh ? quoted.error : null
  const quoting = Boolean(bodyKey) && !fresh
  const planName = adding ? planWords(view.plan, isNepali).name : plan ? planWords(plan, isNepali).name : ""

  const buy = async () => {
    if (!quote || !method || busy) return
    setBusy(true)
    let purchase = null
    try {
      purchase = await teamPlanApi.purchase(teamId, { ...body, payment_method: method.id })
      if (!online) {
        toast.success(t("buy.bankStarted"))
        onStarted(purchase, { openSlip: true })
        return
      }
      const started = await planPurchasesApi.startPayment(purchase.id, method.id)
      openProviderPage(method.id, started)
      // The browser is leaving for the provider's page: the dialog stays as it is.
    } catch (err) {
      toast.error(errorText(err, purchase ? "teamplan.error.paymentNotStarted" : "error.purchaseNotStarted"))
      setBusy(false)
      // The purchase exists but its payment did not start: the page shows it, ready to be resumed.
      if (purchase) onStarted(purchase, { openSlip: false })
    }
  }

  return (
    <>
      <div className="flex flex-col gap-5">
        {renewing && view.expires_at && (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("teamplan.checkout.renew.title", { date: planDate(view.expires_at, isNepali) })}</AlertTitle>
            <AlertDescription>{t("teamplan.checkout.renew.body")}</AlertDescription>
          </Alert>
        )}
        {adding && (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("teamplan.checkout.add.title", { date: planDate(view.expires_at, isNepali), days: view.add_seats.days_left })}</AlertTitle>
            <AlertDescription>{t("teamplan.checkout.add.body")}</AlertDescription>
          </Alert>
        )}

        <FieldGroup>
          {!adding && !renewing && plans.length > 1 && (
            <Field>
              <FieldLabel id="team-plan-choice">{t("buy.summary.plan")}</FieldLabel>
              <Choice
                value={plan?.id}
                onChange={(value) => { setChosenPlan(value); setChosenTerm("") }}
                options={plans.map((item) => ({
                  value: item.id,
                  label: (
                    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                      <span className="[overflow-wrap:anywhere]">{planWords(item, isNepali).name}</span>
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">{t("teamplan.perMember", { amount: formatPaisa(item.price_monthly) })}</span>
                    </span>
                  ),
                }))}
                labelledBy="team-plan-choice"
                className="flex-col items-stretch sm:flex-row"
                itemClassName="h-auto justify-start py-2.5 sm:flex-1"
              />
            </Field>
          )}

          <Field>
            <FieldLabel htmlFor="team-plan-seats">{adding ? t("teamplan.checkout.extraSeats") : t("teamplan.checkout.seats")}</FieldLabel>
            <SeatStepper id="team-plan-seats" value={seats} min={fixedSeats ?? min} max={fixedSeats ?? max} disabled={busy || fixedSeats !== null} onChange={setSeats} />
            {(fixedSeats !== null || !adding) && (
              <FieldDescription>
                {fixedSeats !== null ? t("teamplan.checkout.seatsFixed", { seats: fixedSeats })
                  : t("teamplan.checkout.seatsHelp", { used: view.seats.used, min: view.min_seats })}
              </FieldDescription>
            )}
          </Field>

          {!adding && plan && (
            <Field>
              <FieldLabel id="team-plan-term">{t("buy.term")}</FieldLabel>
              <Choice
                value={termKey(term)}
                onChange={setChosenTerm}
                options={plan.terms.map((item) => ({
                  value: termKey(item),
                  label: (
                    <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
                      <span className="flex flex-wrap items-center gap-1.5">
                        {termLabel(t, item)}
                        {item.unit_price < plan.price_monthly && <Badge variant="outline" className="border-signal/30 text-signal">{t("teamplan.term.lowerRate")}</Badge>}
                      </span>
                      <span className="text-xs font-normal text-muted-foreground tabular-nums">{t("teamplan.perMember", { amount: formatPaisa(item.unit_price) })}</span>
                    </span>
                  ),
                }))}
                labelledBy="team-plan-term"
                className="flex-col items-stretch sm:flex-row"
                itemClassName="h-auto justify-start py-2.5 sm:flex-1"
              />
            </Field>
          )}

          <Field>
            <FieldLabel id="team-plan-method">{t("buy.method")}</FieldLabel>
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
                options={view.methods.map((item) => ({
                  value: item.id,
                  label: <ProviderOptionLabel label={print(methodLabelKey(item.id)) || item.label} note={item.manual && item.available ? t("buy.bankNote") : print(providerNoteKey(item, false))} />,
                  icon: item.manual ? Landmark : CreditCard,
                  disabled: !item.available,
                }))}
                labelledBy="team-plan-method"
                className="flex-col items-stretch"
                itemClassName="h-auto justify-start gap-2.5 py-2.5"
              />
            )}
          </Field>
        </FieldGroup>

        {online && method.test_mode && (
          <Alert>
            <FlaskConical aria-hidden="true" />
            <AlertTitle className="flex flex-wrap items-center gap-2">{print("testMode.title")} <TestModeBadge localized /></AlertTitle>
            <AlertDescription>{t("buy.testMode", { provider: methodName })}</AlertDescription>
          </Alert>
        )}

        {quoteError ? (
          <Alert variant="destructive">
            <Info aria-hidden="true" />
            <AlertTitle>{t("teamplan.checkout.noQuote")}</AlertTitle>
            <AlertDescription>{errorText(quoteError, "teamplan.error.quote")}</AlertDescription>
          </Alert>
        ) : quote ? (
          <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4" aria-live="polite">
            <SummaryRow label={t("buy.summary.plan")}>{planName}</SummaryRow>
            <SummaryRow label={adding ? t("teamplan.checkout.extraSeats") : t("teamplan.checkout.seats")}>{quote.seats}</SummaryRow>
            <SummaryRow label={t("teamplan.summary.perMember")}>{formatPaisa(quote.unit_price)}</SummaryRow>
            {adding
              ? <SummaryRow label={t("teamplan.summary.days")}>{t("teamplan.summary.daysValue", { days: quote.days_left })}</SummaryRow>
              : <SummaryRow label={t("buy.summary.term")}>{termLabel(t, quote)}</SummaryRow>}
            {quote.saving > 0 && <SummaryRow label={t("buy.summary.saving")}>- {formatPaisa(quote.saving)}</SummaryRow>}
            {!adding && quote.ends_at && <SummaryRow label={t("teamplan.summary.until")}>{planDate(quote.ends_at, isNepali)}</SummaryRow>}
            <SummaryRow label={t("teamplan.summary.seatsAfter")}>{quote.seat_limit_after}</SummaryRow>
            <SummaryRow label={t("buy.summary.total")} strong>{formatPaisa(quote.amount)}</SummaryRow>
          </dl>
        ) : (
          <Skeleton className="h-48 rounded-xl" role="status" aria-label={t("teamplan.checkout.quoting")} />
        )}

        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-pretty text-muted-foreground">
          {!adding && <li>{t("teamplan.note.noRenewal")}</li>}
          {!view.enforced && <li className="font-medium text-foreground">{t("teamplan.note.notEnforced")}</li>}
        </ul>
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("buy.cancel")}</Button>
        <Button type="button" disabled={!quote || quoting || !method || busy} onClick={buy}>
          {busy || quoting ? <Spinner data-icon="inline-start" /> : online ? <CreditCard data-icon="inline-start" /> : <Landmark data-icon="inline-start" />}
          {!quote || !method ? t("teamplan.checkout.button")
            : busy ? (online ? t("buy.opening", { provider: methodName }) : t("buy.starting"))
            : online ? t("buy.payWith", { amount: formatPaisa(quote.amount), provider: methodName })
            : t("buy.continueBank")}
        </Button>
      </DialogFooter>
    </>
  )
}

/**
 * The checkout for a team plan: seats, period, payment method and the server's total.
 * `mode`: "BUY" | "RENEW" | "ADD_SEATS" (null while closed); `view` is the team plan as the
 * server sent it; `planId` preselects a plan. `onStarted(purchase, { openSlip })` is called once
 * a purchase exists and the browser is NOT leaving for a provider's page.
 */
export function TeamPlanCheckout({ teamId, mode, shownMode, view, planId, onOpenChange, onStarted }) {
  const { t, containerProps } = usePlansText()
  const drawn = mode || shownMode
  const titleKey = drawn === "ADD_SEATS" ? "teamplan.checkout.title.add" : drawn === "RENEW" ? "teamplan.checkout.title.renew" : "teamplan.checkout.title.buy"
  return (
    <Dialog open={Boolean(mode)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" {...containerProps()}>
        <DialogHeader>
          <DialogTitle className="font-sans text-lg font-medium tracking-tight">{t(titleKey)}</DialogTitle>
          <DialogDescription>{t("teamplan.checkout.description")}</DialogDescription>
        </DialogHeader>
        {drawn && view && <CheckoutBody key={`${drawn}:${planId || ""}`} teamId={teamId} mode={drawn} view={view} planId={planId} onClose={() => onOpenChange(false)} onStarted={onStarted} />}
      </DialogContent>
    </Dialog>
  )
}
