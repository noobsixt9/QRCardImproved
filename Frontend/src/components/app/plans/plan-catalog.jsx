import { useState } from "react"
import { ArrowRight, Check } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { BADGE_KEYS, audiencesOf, isComingSoon, periodKeyOf, planText, plansFor, priceOf } from "@/components/landing/pricing-plans"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useLandingText } from "@/i18n/use-landing-text"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

/**
 * Every plan the landing page's pricing section lists, under the same two tabs (Individuals,
 * Teams & Business), three cards to a row. Used by the first-sign-in plan chooser and by
 * Plans & Billing. `plans` is the public list; `actionOf(plan, { soon })` says what a card's
 * button does there: { label, note?, onClick?, disabled?, primary?, badge?, highlight? }.
 * A plan marked Coming Soon is always shown, marked, and cannot be chosen.
 * `below(audience)`, when given, draws something under the cards for the tab that is showing
 * (the plan comparison).
 */
export function PlanCatalog({ plans: all, actionOf, below }) {
  const { t, isNepali } = usePlansText()
  const { t: landing } = useLandingText()
  const [chosen, setChosen] = useState("individuals")

  // A tab with nothing on it is not offered, and cannot stay selected.
  const audiences = audiencesOf(all)
  const audience = audiences.includes(chosen) ? chosen : audiences[0] || "individuals"
  const plans = plansFor(all, audience)

  return (
    <div className="flex flex-col gap-6">
      {audiences.length > 1 && (
        <ToggleGroup type="single" variant="outline" spacing={0} className="self-center" value={audience} onValueChange={(v) => v && setChosen(v)} aria-label={landing("pricing.planType")}>
          <ToggleGroupItem value="individuals" className="px-4">{landing("pricing.individuals")}</ToggleGroupItem>
          <ToggleGroupItem value="teams" className="px-4">{landing("pricing.teams")}</ToggleGroupItem>
        </ToggleGroup>
      )}

      {/* Three to a row on a wide screen; fewer cards sit centred, not stretched. */}
      <ul className="flex flex-wrap justify-center gap-4">
        {plans.map((plan) => {
          const text = planText(plan, isNepali)
          const soon = isComingSoon(plan)
          const action = soon
            ? { label: t("welcome.notYet"), disabled: true }
            : actionOf(plan)
          const price = priceOf(plan, false)
          const period = periodKeyOf(plan, false)
          return (
            <li key={plan.key} className="flex w-full md:w-[calc(50%-0.5rem)] xl:w-[calc(33.333%-0.667rem)]">
              <Card className={cn(PANEL, "w-full gap-5", action.highlight && "ring-2 ring-signal/50", soon && "opacity-70")}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base text-muted-foreground [overflow-wrap:anywhere]">{text.name}</CardTitle>
                    {soon
                      ? <Badge variant="secondary">{landing(BADGE_KEYS.COMING_SOON)}</Badge>
                      : action.badge && <Badge>{action.badge}</Badge>}
                  </div>
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-3">
                    <span className="font-sans text-4xl font-semibold tracking-tight tabular-nums">{price ?? landing("pricing.custom")}</span>
                    {period && <span className="text-sm text-muted-foreground">{landing(period)}</span>}
                  </p>
                  {text.description && <CardDescription className="text-pretty [overflow-wrap:anywhere]">{text.description}</CardDescription>}
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-5">
                  <Separator />
                  <ul className="flex flex-col gap-2.5 text-sm">
                    {text.features.map((line, index) => (
                      <li key={index} className="flex items-start gap-2.5">
                        <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
                        <span className="[overflow-wrap:anywhere]">{line}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
                <CardFooter className="mt-auto flex-col items-stretch gap-2 border-0 bg-transparent">
                  <Button type="button" variant={action.primary ? "default" : "secondary"} className="h-11 rounded-full" disabled={action.disabled} onClick={action.onClick}>
                    {action.label}
                    {!action.disabled && <ArrowRight data-icon="inline-end" />}
                  </Button>
                  {action.note && <p className="text-center text-xs text-pretty text-muted-foreground">{action.note}</p>}
                </CardFooter>
              </Card>
            </li>
          )
        })}
      </ul>
      {below?.(audience)}
    </div>
  )
}
