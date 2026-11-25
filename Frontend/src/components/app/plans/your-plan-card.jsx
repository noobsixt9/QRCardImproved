import { CreditCard, Layers, TriangleAlert } from "lucide-react"
import { Link } from "react-router-dom"
import { PANEL } from "@/components/app/page"
import { loadPlan, usePlan } from "@/components/app/plans/plan-store"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

/**
 * "Your Plan": the plan the account is on, when it ends, and this month's use of each
 * monthly allowance. Buying or extending a plan happens on the Plans & Billing page: the card
 * links there (`billingLink`; that page itself passes false). Every button is `type="button"`:
 * the card sits inside the Settings form.
 */
export function YourPlanCard({ className, billingLink = true }) {
  const { t, isNepali, containerProps } = usePlansText()
  const { status, data: plan } = usePlan()
  const noPlan = plan?.plan.source === "fallback"

  return (
    <Card className={cn(PANEL, className)} {...containerProps()}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Layers className="size-4 text-signal" aria-hidden="true" />
          {t("card.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {!plan && status !== "error" ? (
          <div className="flex flex-col gap-3" role="status" aria-label={t("card.loading")}>
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-24 rounded-xl" />
          </div>
        ) : !plan ? (
          <Alert variant="destructive">
            <TriangleAlert aria-hidden="true" />
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {t("card.loadFailed")}
              <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => loadPlan(true)}>
                {t("card.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <>
            <div className="flex flex-col gap-1.5 rounded-xl border p-4">
              {/* The name and description are written by QRCard's admins and shown as they are. */}
              <span className="font-sans text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
                {noPlan ? t("card.noPlan") : plan.plan.name}
              </span>
              {!noPlan && plan.plan.description && (
                <p className="text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{plan.plan.description}</p>
              )}
              {plan.plan.expires_at && (
                <p className="text-sm text-pretty text-muted-foreground">{t("card.expires", { date: planDate(plan.plan.expires_at, isNepali) })}</p>
              )}
            </div>

            {plan.exempt && <p className="text-sm text-pretty text-muted-foreground">{t("card.exempt")}</p>}

            <div className="flex flex-col gap-3">
              <h3 className="font-sans text-sm font-semibold tracking-tight">{t("card.allowances")}</h3>
              <ul className="flex flex-col gap-4">
                {plan.allowances.map((item) => {
                  const feature = t(`feature.${item.key}`)
                  return (
                    <li key={item.key} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <span className="text-sm font-medium">{feature}</span>
                        <span className="flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
                          {item.limit === null ? t("usage.noLimit", { used: item.used }) : t("usage.of", { used: item.used, limit: item.limit })}
                          {item.limit === null && <Badge variant="secondary">{t("usage.noLimitBadge")}</Badge>}
                        </span>
                      </div>
                      {item.limit !== null && (
                        <Progress
                          className="h-1.5"
                          value={item.limit > 0 ? Math.min(100, (item.used / item.limit) * 100) : 100}
                          aria-label={t("usage.progress", { feature, used: item.used, limit: item.limit })}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
              <p className="text-xs text-pretty text-muted-foreground">{t("card.resets", { date: planDate(plan.resets_at, isNepali) })}</p>
            </div>

            {billingLink && (
              <Button type="button" variant="outline" className="h-9 self-start rounded-full px-4" asChild>
                <Link to="/plans">
                  <CreditCard data-icon="inline-start" />
                  {plan.exempt ? t("card.billing") : t("card.upgrade")}
                </Link>
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
