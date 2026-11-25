import { SurfaceLink } from "@/components/surface/surface-link"
import { Check } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { cn } from "@/lib/utils"
import { BADGE_KEYS, isComingSoon, periodKeyOf, planText, priceOf } from "./pricing-plans"
import { TILE, trackPointer } from "./shared"

/**
 * One card of the pricing section, drawn from a plan of the Plans module (pricing-plans.js
 * describes its shape). `t` and `isNepali` are the `landing` text in the language to show;
 * `featured` is the highlighted (middle) card; `href` is where the button leads.
 * With `preview` (the admin's live preview) the button is drawn but leads nowhere.
 * `footer`, when given, takes the button's place (the admin's Plans page puts Edit there).
 */
export function PricingCard({ plan, featured, annual, t, isNepali, href, preview = false, footer, newTab = false }) {
  const text = planText(plan, isNepali)
  const soon = isComingSoon(plan)
  const price = priceOf(plan, annual)
  const period = periodKeyOf(plan, annual)
  const badge = BADGE_KEYS[plan.badge]
  const label = text.cta || t("pricing.cta.default")

  return (
    <Card
      onPointerMove={trackPointer}
      className={cn(TILE, "surface-sheen relative gap-8", featured && "shadow-[0_0_90px_-30px_var(--signal)] ring-signal/50 hover:ring-signal/70")}
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base text-muted-foreground">{text.name}</CardTitle>
          {badge && <Badge variant={soon ? "secondary" : featured ? "default" : "outline"}>{t(badge)}</Badge>}
        </div>
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 pt-5">
          {/* A price in Devanagari ("कस्टम") needs room above and below, or the gradient fill cuts it. */}
          <span className={cn("text-fade text-6xl font-medium tracking-tighter tabular-nums", isNepali && "inline-block py-[0.1em] leading-[1.3] tracking-normal")}>{price ?? t("pricing.custom")}</span>
          {period && <span className="text-sm text-muted-foreground">{t(period)}</span>}
        </p>
        <CardDescription className="pt-1 text-base text-pretty">{text.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-7">
        <Separator />
        <ul className={cn("flex flex-col gap-3.5", soon && "text-muted-foreground")}>
          {text.features.map((line, n) => (
            <li key={n} className="flex items-start gap-3">
              <Check className="mt-0.5 size-4 shrink-0 text-signal" aria-hidden="true" />
              {line}
            </li>
          ))}
        </ul>
      </CardContent>
      <CardFooter className="mt-auto border-0 bg-transparent">
        {footer ? footer : preview ? (
          <Button type="button" variant={featured ? "default" : "secondary"} size="lg" className="h-11 w-full rounded-full" tabIndex={-1} aria-disabled="true">
            {label}
          </Button>
        ) : (
          <Button variant={featured ? "default" : "secondary"} size="lg" className="h-11 w-full rounded-full" asChild>
            <SurfaceLink to={href} {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>{label}</SurfaceLink>
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}

/** The shape of a card while the plans load, about as tall as a real one, so the page does not jump. */
export function PricingCardSkeleton() {
  return (
    <Card className={cn(TILE, "gap-8")}>
      <CardHeader>
        <Skeleton className="h-5 w-28" />
        <Skeleton className="mt-5 h-[3.75rem] w-40" />
        <Skeleton className="mt-1 h-5 w-full" />
      </CardHeader>
      <CardContent className="flex flex-col gap-7">
        <Separator />
        <div className="flex flex-col gap-3.5">
          {[0, 1, 2, 3, 4, 5].map((n) => <Skeleton key={n} className="h-6 w-full" />)}
        </div>
      </CardContent>
      <CardFooter className="mt-auto border-0 bg-transparent">
        <Skeleton className="h-11 w-full rounded-full" />
      </CardFooter>
    </Card>
  )
}
