import { CreditCard, Download, ImageUp, Receipt, RefreshCw, ShoppingBag, X } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { PlanIncludes } from "@/components/app/plans/plan-includes"
import { canCancel, canResume, canUploadSlip, hasDiscounts, isYearly, noPaymentKey, planWords, PURCHASE_STATE, purchaseState, refundState, termOf } from "@/components/app/plans/purchase"
import { PriceBreakdown } from "@/components/app/plans/purchase-discounts"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { purchaseLine } from "@/components/app/teams/team-plan"
import { shortId } from "@/components/app/print/order-status"
import { formatPaisa, methodLabelKey } from "@/components/app/print/payment"
import { TestModeBadge } from "@/components/app/print/payment-parts"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { usePlansText } from "@/i18n/use-plans-text"
import { usePrintText } from "@/i18n/use-print-text"
import { cn } from "@/lib/utils"

/** How a purchase stands, as a badge. */
export function PurchaseStateBadge({ purchase, className }) {
  const { t } = usePlansText()
  const state = PURCHASE_STATE[purchaseState(purchase)]
  return <Badge variant={state.variant} className={className}>{t(state.labelKey)}</Badge>
}

const termWords = (t, months) => (months === 1 ? t("buy.months.one") : t("buy.months.many", { count: months }))
/** "12 Months · Yearly": the term of a purchase, with its billing period when it was yearly. */
const purchaseTerm = (t, purchase) => `${termWords(t, purchase.months)}${isYearly(purchase) ? ` · ${t("checkout.term.yearlyBadge")}` : ""}`
/** What was bought, in one line. A team plan purchase is named with its seats and its team (teams/team-plan.js). */
function purchaseTitle(t, purchase) {
  if (!purchase.team) return `${purchase.plan.name} · ${purchaseTerm(t, purchase)}`
  const line = purchaseLine(purchase)
  return `${t(line.key, line.values)} · ${t("teamplan.line.team", { team: purchase.team.name || "" })}`
}
/** The payment method of a purchase in words; one that needed no payment says so. */
const methodWords = (t, print, method) => (noPaymentKey(method) ? t(noPaymentKey(method)) : print(methodLabelKey(method)) || method)

/**
 * One plan on sale: its name, its price per month, what it includes and the Buy button.
 * The plain panel look of the app, not the landing page's glow. `blocked` says why it cannot
 * be bought right now ("" when it can).
 */
export function PlanOfferCard({ plan, config, current, blocked, onBuy }) {
  const { t, isNepali } = usePlansText()
  const words = planWords(plan, isNepali)
  const monthly = termOf(plan, 1) || plan.terms[0]
  const best = plan.terms.reduce((lowest, term) => (term.unit_price < lowest.unit_price ? term : lowest), monthly)
  const isCurrent = current.plan_id === plan.id && current.source === "assigned"
  const forever = plan.relation === "indefinite"

  return (
    <Card className={cn(PANEL, "h-full", isCurrent && "ring-signal/50")}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base [overflow-wrap:anywhere]">{words.name}</CardTitle>
          {isCurrent && <Badge variant="secondary">{t("offer.current")}</Badge>}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-2">
          <span className="font-sans text-3xl font-semibold tracking-tight tabular-nums">{formatPaisa(monthly.unit_price)}</span>
          <span className="text-sm text-muted-foreground">{t("offer.perMonth")}</span>
        </p>
        {best.unit_price < monthly.unit_price && (
          <p className="text-sm text-muted-foreground tabular-nums">{t("offer.yearly", { amount: formatPaisa(best.unit_price), months: best.months })}</p>
        )}
        {words.description && <CardDescription className="pt-1 text-pretty [overflow-wrap:anywhere]">{words.description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Separator />
        <h3 className="font-sans text-sm font-semibold tracking-tight">{t("offer.includes")}</h3>
        <PlanIncludes plan={plan} config={config} />
      </CardContent>
      <CardFooter className="mt-auto flex-col items-stretch gap-2 border-0 bg-transparent">
        <Button type="button" className="h-10 rounded-full" disabled={Boolean(blocked) || forever} onClick={() => onBuy(plan)}>
          <ShoppingBag data-icon="inline-start" />
          {plan.relation === "extend" ? t("offer.extend") : t("offer.buy", { plan: words.name })}
        </Button>
        {(forever || blocked) && <p className="text-center text-xs text-pretty text-muted-foreground">{forever ? t("offer.forever") : blocked}</p>}
      </CardFooter>
    </Card>
  )
}

/**
 * The purchase that is waiting for its payment: what it is, how it stands, and what can be
 * done next (pay, check with the provider, upload the transfer slip, cancel).
 * `busy` names the action that is running: "" | "pay" | "check" | "cancel".
 */
export function PendingPurchase({ purchase, busy, onPay, onCheck, onSlip, onCancel }) {
  const { t, isNepali } = usePlansText()
  const { t: print } = usePrintText()
  const state = purchaseState(purchase)
  const methodName = methodWords(t, print, purchase.payment_method)
  const bodyKey = state === "CONFIRMING" ? "pending.body.confirming" : state === "PROOF" ? "pending.body.proof" : purchase.payment_method === "BANK_TRANSFER" ? "pending.body.bank" : null

  return (
    <Card className={cn(PANEL, "ring-signal/40")}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {t("pending.title")}
          <PurchaseStateBadge purchase={purchase} />
          {purchase.payment?.test_mode && <TestModeBadge localized />}
        </CardTitle>
        {bodyKey && <CardDescription className="text-pretty">{t(bodyKey, { provider: methodName })}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="grid gap-x-6 gap-y-3 rounded-xl bg-muted/50 px-4 py-3 text-sm sm:grid-cols-4">
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{t("history.plan")}</dt>
            <dd className="font-medium [overflow-wrap:anywhere]">{purchaseTitle(t, purchase)}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{t("history.amount")}</dt>
            <dd className="font-medium tabular-nums">{formatPaisa(purchase.amount)}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{t("history.method")}</dt>
            <dd className="font-medium">{methodName}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{t("history.number")}</dt>
            <dd className="font-mono font-medium">{shortId(purchase.id)}</dd>
          </div>
        </dl>
        {hasDiscounts(purchase) && <PriceBreakdown compact className="rounded-xl bg-muted/50 px-4 py-3" source={purchase} totalLabel={t("buy.summary.total")} />}
        {purchase.closes_at && <p className="text-xs text-pretty text-muted-foreground">{t("pending.closes", { date: planDate(purchase.closes_at, isNepali) })}</p>}
      </CardContent>
      <CardFooter className="flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap">
        {canResume(purchase) && (
          <Button type="button" className="h-9 rounded-full px-4" disabled={Boolean(busy)} onClick={onPay}>
            {busy === "pay" ? <Spinner data-icon="inline-start" /> : <CreditCard data-icon="inline-start" />}
            {busy === "pay" ? t("buy.opening", { provider: methodName }) : state === "CONFIRMING" ? t("pending.payAgain", { provider: methodName }) : t("pending.pay", { provider: methodName })}
          </Button>
        )}
        {canResume(purchase) && state === "CONFIRMING" && (
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={Boolean(busy)} onClick={onCheck}>
            {busy === "check" ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
            {t("pending.check")}
          </Button>
        )}
        {canUploadSlip(purchase) && (
          <Button type="button" className="h-9 rounded-full px-4" disabled={Boolean(busy)} onClick={onSlip}>
            <ImageUp data-icon="inline-start" />
            {purchase.has_payment_proof ? t("pending.viewSlip") : t("pending.uploadSlip")}
          </Button>
        )}
        {canCancel(purchase) && (
          <Button type="button" variant="outline" className="h-9 rounded-full px-4" disabled={Boolean(busy)} onClick={onCancel}>
            {busy === "cancel" ? <Spinner data-icon="inline-start" /> : <X data-icon="inline-start" />}
            {t("pending.cancel")}
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}

/** The account's purchases, newest first, each with its period and (once paid) its receipt. */
export function PurchaseHistory({ purchases, downloading, onReceipt }) {
  const { t, isNepali } = usePlansText()
  const { t: print } = usePrintText()

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Receipt className="size-4 text-signal" aria-hidden="true" />
          {t("history.title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        {purchases.length === 0 ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Receipt aria-hidden="true" /></EmptyMedia>
              <EmptyTitle>{t("history.empty.title")}</EmptyTitle>
              <EmptyDescription>{t("history.empty.body")}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="flex flex-col divide-y">
            {purchases.map((purchase) => {
              const refunded = refundState(purchase)
              return (
                <li key={purchase.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
                        <span className="[overflow-wrap:anywhere]">{purchaseTitle(t, purchase)}</span>
                        <PurchaseStateBadge purchase={purchase} />
                        {(purchase.kind === "EXTEND" || purchase.kind === "CHANGE") && <Badge variant="outline">{t(`checkout.kind.${purchase.kind}`)}</Badge>}
                        {refunded !== "none" && (
                          <Badge variant="outline" className="border-destructive/40 text-destructive">
                            {refunded === "full" ? t("checkout.history.refundedFull") : t("checkout.history.refundedPart", { amount: formatPaisa(purchase.refunded_amount) })}
                          </Badge>
                        )}
                        {purchase.payment?.test_mode && <TestModeBadge localized />}
                      </span>
                      <span className="text-xs text-pretty text-muted-foreground">
                        <span className="font-mono">{shortId(purchase.id)}</span>
                        {" · "}{methodWords(t, print, purchase.payment_method)}
                        {" · "}
                        {purchase.status === "PAID" && purchase.starts_at && purchase.ends_at
                          ? t("history.period", { from: planDate(purchase.starts_at, isNepali), to: planDate(purchase.ends_at, isNepali) })
                          : t("history.started", { date: planDate(purchase.created_at, isNepali) })}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <span className="text-sm font-semibold tabular-nums">{formatPaisa(purchase.amount)}</span>
                      {purchase.status === "PAID" && (
                        <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={downloading === purchase.id} onClick={() => onReceipt(purchase)}>
                          {downloading === purchase.id ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
                          {t("history.receipt")}
                        </Button>
                      )}
                    </div>
                  </div>
                  {/* How the amount was reached, when anything came off the list price or was refunded. */}
                  {(hasDiscounts(purchase) || refunded !== "none") && (
                    <PriceBreakdown compact className="rounded-lg bg-muted/50 px-3 py-2 sm:max-w-sm" source={purchase} totalLabel={t(purchase.status === "PAID" ? "checkout.row.paid" : "buy.summary.total")} />
                  )}
                  {refunded !== "none" && purchase.refunded_at && (
                    <p className="text-xs text-pretty text-muted-foreground">{t("checkout.history.refundNote", { amount: formatPaisa(purchase.refunded_amount), date: planDate(purchase.refunded_at, isNepali) })}</p>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
