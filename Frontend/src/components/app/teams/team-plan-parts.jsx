import { Armchair, CalendarClock, Check, FlaskConical, Info, MessageSquare, Plus, RefreshCw, ShoppingBag, TriangleAlert } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { planWords } from "@/components/app/plans/purchase"
import { planDate } from "@/components/app/plans/use-plan-limit"
import { formatPaisa } from "@/components/app/print/payment"
import { SurfaceLink } from "@/components/surface/surface-link"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"
import { bestRate, planActions, seatNotice, seatPercent, TEAM_CONTACT_PATH } from "./team-plan"

const STATE_BADGE = { active: "default", lapsed: "destructive", none: "secondary" }

/** Seats in use against the allowance, with a bar. Used by the owner's card and a member's read-only view. */
export function SeatUsage({ seats, className }) {
  const { t } = usePlansText()
  const capped = Number.isInteger(seats.limit)
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium">
          <Armchair className="size-4 text-signal" aria-hidden="true" />
          {t("teamplan.seats.title")}
        </span>
        <span className="font-sans text-sm font-semibold tabular-nums">
          {capped ? t("teamplan.seats.of", { used: seats.used, limit: seats.limit }) : t("teamplan.seats.noCap", { used: seats.used })}
        </span>
      </div>
      {capped && <Progress value={seatPercent(seats)} className="h-2" aria-label={t("teamplan.seats.of", { used: seats.used, limit: seats.limit })} />}
      {(!capped || seats.source === "plan") && (
        <p className="text-xs text-pretty text-muted-foreground">
          {!capped ? t("teamplan.seats.noCapHelp") : t("teamplan.seats.planHelp")}
        </p>
      )}
    </div>
  )
}

/**
 * The owner's Team Plan card: the plan the team is on, how its seats stand, when it ends, and
 * Buy / Renew / Add Seats. `view` is GET /teams/:id/plan.
 */
export function TeamPlanCard({ view, onBuy, onRenew, onAddSeats }) {
  const { t, isNepali } = usePlansText()
  const can = planActions(view)
  const name = view.plan ? planWords(view.plan, isNepali).name : t("teamplan.none.name")
  const manual = view.state === "active" && view.plan && !view.plan.purchasable

  return (
    <Card className={cn(PANEL, view.state === "lapsed" && "ring-destructive/40")}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t("teamplan.card.title")}</CardTitle>
          <Badge variant={STATE_BADGE[view.state] || "secondary"}>{t(`teamplan.state.${view.state}`)}</Badge>
        </div>
        <p className="pt-1 font-sans text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{name}</p>
        <CardDescription className="flex items-start gap-2 text-pretty">
          <CalendarClock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            {view.state === "none" ? t("teamplan.card.none", { free: view.seats.free })
              : view.state === "lapsed" ? t("teamplan.card.lapsed", { date: planDate(view.expires_at, isNepali), free: view.seats.free })
              : view.expires_at ? t("teamplan.card.until", { date: planDate(view.expires_at, isNepali), days: view.days_left })
              : t("teamplan.card.noEnd")}
          </span>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SeatUsage seats={view.seats} />
        {!view.enforced && (
          <Alert>
            <FlaskConical aria-hidden="true" />
            <AlertTitle>{t("teamplan.notEnforced.title")}</AlertTitle>
            <AlertDescription>{t("teamplan.notEnforced.body")}</AlertDescription>
          </Alert>
        )}
        {manual && <p className="text-sm text-pretty text-muted-foreground">{t("teamplan.card.manual")}</p>}
        {view.state !== "none" && <p className="text-xs text-pretty text-muted-foreground">{t("teamplan.card.noRenewal")}</p>}
      </CardContent>
      {(can.buy || can.renew || can.addSeats) && (
        <CardFooter className="flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap">
          {can.buy && (
            <Button type="button" className="h-10 rounded-full px-5" onClick={() => onBuy(null)}>
              <ShoppingBag data-icon="inline-start" />
              {view.state === "lapsed" ? t("teamplan.action.buyAgain") : t("teamplan.action.buy")}
            </Button>
          )}
          {can.addSeats && (
            <Button type="button" className="h-10 rounded-full px-5" onClick={onAddSeats}>
              <Plus data-icon="inline-start" />
              {t("teamplan.action.addSeats")}
            </Button>
          )}
          {can.renew && (
            <Button type="button" variant="outline" className="h-10 rounded-full px-5" onClick={onRenew}>
              <RefreshCw data-icon="inline-start" />
              {t("teamplan.action.renew")}
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  )
}

/** The team plans on sale, each with its per-member price, and the way to an enterprise plan. */
export function TeamPlanOffers({ view, onBuy }) {
  const { t, isNepali } = usePlansText()
  const can = planActions(view)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-sans text-base font-semibold tracking-tight">{t("teamplan.offers.title")}</h3>
        <p className="text-sm text-pretty text-muted-foreground">
          {view.plans.length === 0 ? t("teamplan.offers.none") : t("teamplan.offers.description")}
        </p>
      </div>
      {view.plans.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {view.plans.map((plan) => {
            const words = planWords(plan, isNepali)
            const current = view.state === "active" && view.plan?.id === plan.id
            const lower = bestRate(plan)
            const buyable = plan.relation === "new" && can.buy
            const note = view.pending ? t("teamplan.offers.pending")
              : plan.relation === "other" ? t("teamplan.offers.other")
              : plan.relation === "indefinite" ? t("teamplan.offers.forever")
              : ""
            return (
              <Card key={plan.id} className={cn(PANEL, "h-full", current && "ring-signal/50")}>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base [overflow-wrap:anywhere]">{words.name}</CardTitle>
                    {current && <Badge variant="secondary">{t("offer.current")}</Badge>}
                  </div>
                  <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-2">
                    <span className="font-sans text-3xl font-semibold tracking-tight tabular-nums">{formatPaisa(plan.price_monthly)}</span>
                    <span className="text-sm text-muted-foreground">{t("teamplan.offers.perMemberMonth")}</span>
                  </p>
                  {lower !== null && <p className="text-sm text-muted-foreground tabular-nums">{t("teamplan.offers.yearly", { amount: formatPaisa(lower) })}</p>}
                  {words.description && <CardDescription className="pt-1 text-pretty [overflow-wrap:anywhere]">{words.description}</CardDescription>}
                </CardHeader>
                <CardFooter className="mt-auto flex-col items-stretch gap-2 border-0 bg-transparent">
                  {current ? (
                    <Button type="button" variant="secondary" className="h-10 rounded-full" disabled>
                      <Check data-icon="inline-start" />
                      {t("offer.current")}
                    </Button>
                  ) : (
                    <Button type="button" className="h-10 rounded-full" disabled={!buyable} onClick={() => onBuy(plan.id)}>
                      <ShoppingBag data-icon="inline-start" />
                      {t("teamplan.offers.buy", { plan: words.name })}
                    </Button>
                  )}
                  {note && !current && <p className="text-center text-xs text-pretty text-muted-foreground">{note}</p>}
                </CardFooter>
              </Card>
            )
          })}
        </div>
      )}
      <Alert>
        <MessageSquare aria-hidden="true" />
        <AlertTitle>{t("teamplan.enterprise.title", { max: view.max_seats })}</AlertTitle>
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          <span>{t("teamplan.enterprise.body")}</span>
          <Button variant="outline" size="sm" className="rounded-full" asChild>
            <SurfaceLink to={TEAM_CONTACT_PATH}>{t("teamplan.enterprise.contact")}</SurfaceLink>
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  )
}

/**
 * Above the team, for its owner: the plan has ended, or every seat is in use. Says plainly that
 * nobody was removed, and offers the way to the Team Plan card. Renders nothing otherwise.
 */
export function TeamPlanBanner({ view, onOpen }) {
  const { t, isNepali, containerProps } = usePlansText()
  const notice = seatNotice(view)
  if (!notice) return null
  const values = { date: planDate(view.expires_at, isNepali), used: view.seats.used, limit: view.seats.limit, free: view.seats.free }
  return (
    <Alert variant={notice === "lapsed" ? "destructive" : "default"} {...containerProps()}>
      {notice === "lapsed" ? <TriangleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
      <AlertTitle>{t(`teamplan.banner.${notice}.title`, values)}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-pretty">{t(`teamplan.banner.${notice}.${view.seats.source === "plan" ? "plan" : "free"}`, values)}</span>
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onOpen}>{t("teamplan.banner.open")}</Button>
      </AlertDescription>
    </Alert>
  )
}

/** A member's read-only view of their team's plan and seats (`plan` is membership.team_plan). Nothing about money. */
export function TeamPlanMemberCard({ plan }) {
  const { t, isNepali, containerProps } = usePlansText()
  if (!plan) return null
  const name = plan.plan ? planWords(plan.plan, isNepali).name : t("teamplan.none.name")
  return (
    <Card className={PANEL} {...containerProps()}>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">{t("teamplan.card.title")}</CardTitle>
          <Badge variant={STATE_BADGE[plan.state] || "secondary"}>{t(`teamplan.state.${plan.state}`)}</Badge>
        </div>
        <p className="pt-1 font-sans text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{name}</p>
        {plan.state !== "none" && (
          <CardDescription className="text-pretty">
            {plan.state === "active" && plan.expires_at ? t("teamplan.member.until", { date: planDate(plan.expires_at, isNepali) })
              : plan.state === "lapsed" ? t("teamplan.member.lapsed", { date: planDate(plan.expires_at, isNepali) })
              : t("teamplan.card.noEnd")}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <SeatUsage seats={plan.seats} />
      </CardContent>
    </Card>
  )
}
