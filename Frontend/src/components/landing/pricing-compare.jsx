import { lazy, Suspense, useState } from "react"
import { ChevronDown } from "lucide-react"
import { compareTable, hasComparison } from "@/components/app/plans/plan-compare"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"

// The table and its words are fetched when a visitor opens it, not with the landing page.
const PlanCompareTable = lazy(() => import("@/components/app/plans/plan-compare-table").then((module) => ({ default: module.PlanCompareTable })))

/**
 * "Compare All Features", under the pricing cards: closed until asked for. `plans` and `config`
 * are the live answer of the Plans module; with the built-in fallback plans (no limits known)
 * or on the Teams tab there is nothing to compare, and nothing is drawn.
 * `t` is the `landing` text.
 */
export function PricingCompare({ plans, config, audience, t }) {
  const [open, setOpen] = useState(false)
  if (audience !== "individuals" || !hasComparison(compareTable(plans, config, audience))) return null
  return (
    <div className="mt-8 flex flex-col items-center gap-5">
      <Button type="button" variant="outline" className="rounded-full" aria-expanded={open} aria-controls="pricing-compare" onClick={() => setOpen((shown) => !shown)}>
        {t(open ? "pricing.compare.hide" : "pricing.compare.show")}
        <ChevronDown data-icon="inline-end" className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      <div id="pricing-compare" className="w-full max-w-4xl">
        {open && (
          <Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
            <PlanCompareTable plans={plans} config={config} audience={audience} />
          </Suspense>
        )}
      </div>
    </div>
  )
}
