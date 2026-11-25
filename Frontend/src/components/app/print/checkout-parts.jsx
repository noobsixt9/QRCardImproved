import { Check } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { usePrintText } from "@/i18n/use-print-text"
import { cn } from "@/lib/utils"

/** One numbered step of the checkout. The number becomes a tick once `done`. */
export function CheckoutSection({ step, title, done = false, children }) {
  const { t } = usePrintText()
  return (
    <Card className={PANEL}>
      <CardHeader className="grid-cols-[auto_1fr] items-center gap-x-3">
        <span
          className={cn(
            "flex size-8 items-center justify-center rounded-full text-sm font-semibold tabular-nums",
            done ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
          )}
        >
          {done ? <Check className="size-4" aria-hidden="true" /> : step}
          <span className="sr-only">{done ? t("checkout.stepDone", { step }) : ""}</span>
        </span>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}

/** A label and an amount on one line of the order summary. */
export function SummaryRow({ label, muted = false, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("text-right font-medium tabular-nums", muted && "font-normal text-muted-foreground")}>{children}</dd>
    </div>
  )
}
