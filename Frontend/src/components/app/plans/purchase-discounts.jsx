import { useState } from "react"
import { BadgePercent, Gift, X } from "lucide-react"
import { breakdownRows, cleanCoupon, couponProblemKey } from "@/components/app/plans/purchase"
import { formatPaisa } from "@/components/app/print/payment"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

/**
 * The coupon field of the plan checkout. `code` is the code being asked about ("" for none);
 * `quote` is the server's newest price, which says whether the code applies and why not.
 * `refusal` is the server's reason when starting the purchase was refused because of the code.
 */
export function CouponField({ code, quote, loading, refusal = "", disabled = false, onApply, onRemove }) {
  const { t } = usePlansText()
  const [typed, setTyped] = useState("")
  const answer = quote?.coupon && quote.coupon.code === code ? quote.coupon : null
  const applied = answer?.applied ? answer : null
  const checking = Boolean(code) && loading
  const problemCode = refusal || (answer && !answer.applied ? answer.problem : "")
  const problem = problemCode
    ? `${t(couponProblemKey(problemCode))}${problemCode === "COUPON_MIN_AMOUNT" && answer?.min_amount ? ` ${t("checkout.coupon.minAmount", { amount: formatPaisa(answer.min_amount) })}` : ""}`
    : ""

  const apply = () => {
    const next = cleanCoupon(typed)
    if (next) onApply(next)
  }

  if (applied) {
    return (
      <div className="flex items-start justify-between gap-3 rounded-xl bg-muted/50 px-3 py-2.5">
        <p className="flex min-w-0 items-start gap-2 text-sm">
          <BadgePercent className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
          <span className="min-w-0 [overflow-wrap:anywhere]">{t("checkout.coupon.applied", { code: applied.code, amount: formatPaisa(quote.coupon_discount) })}</span>
        </p>
        <Button type="button" variant="ghost" size="xs" className="shrink-0 rounded-full" disabled={disabled} onClick={() => { setTyped(""); onRemove() }}>
          <X data-icon="inline-start" />
          {t("checkout.coupon.remove")}
        </Button>
      </div>
    )
  }

  return (
    <Field data-invalid={Boolean(problem) || undefined}>
      <FieldLabel htmlFor="plan-buy-coupon">{t("checkout.coupon.label")}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id="plan-buy-coupon"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          disabled={disabled}
          className="h-10 min-w-0 flex-1 font-mono uppercase placeholder:font-sans placeholder:normal-case"
          value={typed}
          onChange={(event) => { setTyped(cleanCoupon(event.target.value)); if (code) onRemove() }}
          // Enter applies the code; it must not start the purchase.
          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); apply() } }}
          placeholder={t("checkout.coupon.placeholder")}
          aria-invalid={Boolean(problem) || undefined}
        />
        <Button type="button" variant="outline" className="h-10 shrink-0 rounded-full px-4" disabled={!typed || checking || disabled} onClick={apply}>
          {t("checkout.coupon.apply")}
        </Button>
      </div>
      {problem && !checking && <FieldError>{problem}</FieldError>}
    </Field>
  )
}

/** "Use My Store Credit": shown only when the account has credit. `available` is its balance in paisa. */
export function CreditSwitch({ available, checked, disabled = false, onChange }) {
  const { t } = usePlansText()
  if (!(available > 0)) return null
  return (
    <Field orientation="horizontal" className="items-start justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <FieldLabel htmlFor="plan-buy-credit" className="items-center gap-2">
          <Gift className="size-4 shrink-0 text-signal" aria-hidden="true" />
          {t("checkout.credit.label")}
        </FieldLabel>
        <FieldDescription>{t("checkout.credit.available", { amount: formatPaisa(available) })}</FieldDescription>
      </div>
      <Switch id="plan-buy-credit" checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
    </Field>
  )
}

const ROW_LABEL = { list: "checkout.row.list", change: "checkout.row.change", credit: "checkout.row.credit", refunded: "checkout.row.refunded" }

/**
 * How an amount was reached, one line each: the list price, what came off it, the total and any
 * refund. `source` is a server quote or a stored purchase; `totalLabel` names the total line.
 * `compact` is the small version under a purchase in the history.
 */
export function PriceBreakdown({ source, totalLabel, compact = false, className }) {
  const { t } = usePlansText()
  const rows = breakdownRows(source)
  if (rows.length === 0) return null
  const label = (row) => {
    if (row.key === "total") return totalLabel
    if (row.key === "coupon") return row.code ? t("checkout.row.coupon", { code: row.code }) : t("checkout.row.couponPlain")
    return t(ROW_LABEL[row.key])
  }
  return (
    <dl className={cn("flex flex-col", compact ? "gap-1 text-xs" : "divide-y", className)}>
      {rows.map((row) => {
        const total = row.key === "total"
        return (
          <div key={row.key} className={cn("flex items-baseline justify-between gap-4", !compact && "py-2")}>
            <dt className={cn("min-w-0 text-muted-foreground [overflow-wrap:anywhere]", !compact && "text-sm")}>{label(row)}</dt>
            <dd className={cn(
              "shrink-0 text-right tabular-nums",
              total && !compact ? "font-sans text-xl font-semibold tracking-tight" : "font-medium",
              !compact && !total && "text-sm",
              row.key === "refunded" && "text-destructive",
            )}>
              {row.amount < 0 ? `- ${formatPaisa(-row.amount)}` : formatPaisa(row.amount)}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
