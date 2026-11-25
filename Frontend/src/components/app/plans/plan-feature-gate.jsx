import { ArrowUpCircle, Lock } from "lucide-react"
import { Link } from "react-router-dom"
import { planCheckoutPath } from "@/components/app/plans/purchase"
import { usePlanFeatureOff, usePlanUpgrade } from "@/components/app/plans/use-plan-limit"
import { Button } from "@/components/ui/button"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { usePlansText } from "@/i18n/use-plans-text"

/**
 * Shows its children unless the account's plan has this switch off AND limits are enforced;
 * then it says so instead. For features that run in the browser, where the server has nothing to refuse.
 * It offers the same way out as the upgrade prompt: the checkout of the cheapest plan on sale
 * that includes the feature, or the plans page when there is none.
 */
export function PlanFeatureGate({ feature, children }) {
  const { t, isNepali, containerProps } = usePlansText()
  const off = usePlanFeatureOff(feature)
  const upgrade = usePlanUpgrade(feature)
  if (!off) return children
  const thingKey = `limit.thing.${feature}`
  const thing = t(thingKey)
  const planName = upgrade ? (isNepali && upgrade.name_ne) || upgrade.name : ""
  return (
    <Empty className="border" {...containerProps()}>
      <EmptyHeader>
        <EmptyMedia variant="icon"><Lock aria-hidden="true" /></EmptyMedia>
        <EmptyTitle>{t("gate.title")}</EmptyTitle>
        <EmptyDescription>
          {thing === thingKey ? t("gate.description") : t("limit.prompt.feature", { thing })}{" "}
          {upgrade ? t("limit.prompt.more.feature", { plan: planName }) : t("limit.prompt.more.none")}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button asChild className="rounded-full">
          <Link to={planCheckoutPath(upgrade?.key)}>
            <ArrowUpCircle data-icon="inline-start" />
            {upgrade ? t("limit.prompt.upgradeTo", { plan: planName }) : t("limit.prompt.seePlans")}
          </Link>
        </Button>
      </EmptyContent>
    </Empty>
  )
}
