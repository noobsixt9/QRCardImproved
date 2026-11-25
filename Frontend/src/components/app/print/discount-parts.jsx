import { useState } from "react"
import { BadgePercent, Gift, X } from "lucide-react"
import { SummaryRow } from "@/components/app/print/checkout-parts"
import { couponProblemText, tidyCode } from "@/components/app/print/discounts"
import { formatPaisa } from "@/components/app/print/payment"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { usePrintText } from "@/i18n/use-print-text"

/**
 * "Have a Coupon?" and the "Use Credit" switch. `discounts` comes from useDiscounts;
 * `quote` is the newest server quote (null while it is being worked out). The discount
 * itself is always the server's: nothing is calculated here.
 */
export function DiscountControls({ discounts, quote, loading = false, idPrefix = "order" }) {
  const { t } = usePrintText()
  const [typed, setTyped] = useState("")
  const applied = quote?.coupon?.applied ? quote.coupon : null
  const refused = !applied && quote?.coupon && quote.coupon.code === discounts.code ? quote.coupon : null
  const problem = discounts.blocked
    ? couponProblemText(t, discounts.blocked)
    : refused ? couponProblemText(t, refused.problem, refused.min_amount) : ""
  const checking = Boolean(discounts.code) && loading
  const credit = quote?.credit
  const hasCredit = (credit?.available || 0) > 0

  const apply = () => {
    const code = tidyCode(typed)
    if (!code) return
    discounts.applyCoupon(code)
  }

  return (
    <div className="flex flex-col gap-4">
      {applied ? (
        <div className="flex items-start justify-between gap-3 rounded-xl bg-muted/50 px-3 py-2.5">
          <p className="flex min-w-0 items-start gap-2 text-sm">
            <BadgePercent className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
            <span className="min-w-0 break-words">{t("coupon.applied", { code: applied.code, amount: formatPaisa(quote.coupon_discount) })}</span>
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="shrink-0 rounded-full"
            aria-label={t("coupon.removeAria", { code: applied.code })}
            onClick={() => { discounts.removeCoupon(); setTyped("") }}
          >
            <X data-icon="inline-start" />
            {t("coupon.remove")}
          </Button>
        </div>
      ) : (
        <Field data-invalid={Boolean(problem) || undefined}>
          <FieldLabel htmlFor={`${idPrefix}-coupon`}>{t("coupon.title")}</FieldLabel>
          <div className="flex gap-2">
            <Input
              id={`${idPrefix}-coupon`}
              type="text"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={20}
              className="min-w-0 flex-1 font-mono uppercase placeholder:font-sans placeholder:normal-case"
              value={typed}
              onChange={(event) => setTyped(tidyCode(event.target.value))}
              // Enter applies the code; it must not place the order.
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); apply() } }}
              placeholder={t("coupon.placeholder")}
              aria-label={t("coupon.label")}
              aria-invalid={Boolean(problem) || undefined}
            />
            <Button type="button" variant="outline" className="shrink-0 rounded-full" disabled={!typed || checking} onClick={apply}>
              {checking ? t("coupon.checking") : t("coupon.apply")}
            </Button>
          </div>
          {problem && !checking ? <FieldError>{problem}</FieldError> : <FieldDescription>{t("coupon.note")}</FieldDescription>}
        </Field>
      )}

      {hasCredit && (
        <Field orientation="horizontal" className="items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <FieldLabel htmlFor={`${idPrefix}-credit`} className="items-center gap-2">
              <Gift className="size-4 shrink-0 text-signal" aria-hidden="true" />
              {t("credit.use")}
            </FieldLabel>
            <FieldDescription>
              {discounts.useCredit && credit.used > 0
                ? t("credit.using", { amount: formatPaisa(credit.used) })
                : discounts.useCredit && credit.usable === 0
                  ? t("credit.nothingLeft")
                  : t("credit.available", { amount: formatPaisa(credit.available) })}
              {" "}{t("credit.noCash")}
            </FieldDescription>
          </div>
          <Switch id={`${idPrefix}-credit`} checked={discounts.useCredit} onCheckedChange={discounts.setUseCredit} />
        </Field>
      )}
    </div>
  )
}

/** The coupon and credit lines of an order summary. Renders nothing when neither applies. */
export function DiscountRows({ quote }) {
  const { t } = usePrintText()
  if (!quote) return null
  return (
    <>
      {quote.coupon_discount > 0 && (
        <SummaryRow label={t("coupon.line", { code: quote.coupon_code || "" })}>
          <span className="text-signal">− {formatPaisa(quote.coupon_discount)}</span>
        </SummaryRow>
      )}
      {quote.credit_used > 0 && (
        <SummaryRow label={t("credit.line")}>
          <span className="text-signal">− {formatPaisa(quote.credit_used)}</span>
        </SummaryRow>
      )}
    </>
  )
}
