import { Link } from "react-router-dom"
import { usePlanLimit } from "@/components/app/plans/use-plan-limit"
import { planCheckoutPath } from "@/components/app/plans/purchase"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

/**
 * "3 of 10 left this month", beside a button that uses a monthly allowance. Renders nothing
 * unless limits are enforced and the account's plan has a limit for this feature.
 * With one use left it says so more firmly, and from then on it links to the plan that gives
 * more (or to the plans page when no such plan is on sale).
 */
export function PlanRemaining({ feature, className }) {
  const { t, isNepali, containerProps } = usePlansText()
  const { remaining, level, upgrade } = usePlanLimit(feature)
  if (!remaining) return null
  const running = level === "low" || level === "none"
  return (
    <p className={cn("text-xs text-muted-foreground tabular-nums", running && "font-medium text-foreground", className)} {...containerProps()}>
      {remaining}
      {running && (
        <>
          {" · "}
          <Link to={planCheckoutPath(upgrade?.key)} className="underline underline-offset-4">
            {upgrade ? t("limit.prompt.upgradeTo", { plan: (isNepali && upgrade.name_ne) || upgrade.name }) : t("limit.prompt.seePlans")}
          </Link>
        </>
      )}
    </p>
  )
}
