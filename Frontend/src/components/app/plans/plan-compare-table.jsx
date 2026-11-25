import { Fragment } from "react"
import { Check, Minus } from "lucide-react"
import { compareTable, hasComparison, leftOut } from "@/components/app/plans/plan-compare"
import { isComingSoon, periodKeyOf, planText, priceOf } from "@/components/landing/pricing-plans"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useLandingText } from "@/i18n/use-landing-text"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

const GROUPS = ["counter", "cap", "feature"]

/**
 * "Compare Plans": one column per account plan, one row per limit and switch of the server's
 * config, from the public plan list (GET /api/plans/public → { plans, config }). Used inside
 * the Upgrade Account window and under the landing page's pricing cards.
 *   audience      "individuals" | "teams" (the tab the cards are on)
 *   currentKey    the key of the plan the signed-in account is on, to mark its column
 *   stickyClassName  the background of the first column, which stays put while the rest scrolls
 * Products and team tiers are not account plans: they are left out.
 * Renders nothing when there is nothing to compare and nothing to say.
 */
export function PlanCompareTable({ plans, config, audience = "individuals", currentKey, className, stickyClassName = "bg-background" }) {
  const { t, isNepali, containerProps } = usePlansText()
  const { t: landing } = useLandingText()
  const table = compareTable(plans, config, audience)
  const out = leftOut(plans, audience)

  if (!hasComparison(table)) {
    return out.teams ? <p className={cn("text-center text-sm text-pretty text-muted-foreground", className)} {...containerProps()}>{t("compare.caption.teams")}</p> : null
  }

  const rowLabel = (row) => {
    for (const key of [`feature.${row.key}`, `compare.row.${row.key}`]) {
      const text = t(key)
      if (text !== key) return text
    }
    // A limit added on the server before this page has words for it: the server's own label.
    return row.label
  }

  const cell = (value) => {
    if (value.type === "yes" || value.type === "no") {
      const Icon = value.type === "yes" ? Check : Minus
      return (
        <>
          <Icon className={cn("mx-auto size-4", value.type === "yes" ? "text-signal" : "text-muted-foreground")} aria-hidden="true" />
          <span className="sr-only">{t(value.type === "yes" ? "compare.included" : "compare.notIncluded")}</span>
        </>
      )
    }
    if (value.type === "any") return t("compare.noLimit")
    if (value.count === 0) return <span className="text-muted-foreground">{t("compare.zero")}</span>
    return t(value.per === "month" ? "compare.perMonth" : "compare.upTo", { count: value.count })
  }

  const sticky = cn("sticky left-0 z-10", stickyClassName)

  return (
    <div className={cn("overflow-hidden rounded-xl border", className)} {...containerProps()}>
      <Table className="text-sm" aria-label={t("compare.title")}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(sticky, "w-40 min-w-36 align-bottom")}>{t("compare.feature")}</TableHead>
            {table.plans.map((plan) => {
              const price = priceOf(plan, false)
              const period = periodKeyOf(plan, false)
              return (
                <TableHead key={plan.key} scope="col" className="h-auto min-w-32 py-3 text-center align-bottom whitespace-normal">
                  <span className="flex flex-col items-center gap-1">
                    {plan.key === currentKey
                      ? <Badge>{t("compare.yourPlan")}</Badge>
                      : isComingSoon(plan) && <Badge variant="secondary">{t("compare.soon")}</Badge>}
                    <span className="[overflow-wrap:anywhere]">{planText(plan, isNepali).name}</span>
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">
                      {price ?? landing("pricing.custom")}{period ? ` ${landing(period)}` : ""}
                    </span>
                  </span>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {GROUPS.map((group) => {
            const rows = table.rows.filter((row) => row.kind === group)
            if (!rows.length) return null
            return (
              <Fragment key={group}>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead scope="colgroup" colSpan={table.plans.length + 1} className="h-8 text-xs font-medium text-muted-foreground">
                    <span className="sticky left-2">{t(`compare.group.${group}`)}</span>
                  </TableHead>
                </TableRow>
                {rows.map((row) => (
                  <TableRow key={row.key} className="hover:bg-transparent">
                    <TableHead scope="row" className={cn(sticky, "h-auto py-2.5 font-normal whitespace-normal")}>{rowLabel(row)}</TableHead>
                    {row.cells.map((value, index) => (
                      <TableCell key={table.plans[index].key} className={cn("text-center tabular-nums", table.plans[index].key === currentKey && "bg-signal/5")}>
                        {cell(value)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </Fragment>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
