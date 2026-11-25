import { useId } from "react"
import { ArrowDownRight, ArrowUpRight, FlaskConical, Info } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useShellText } from "@/i18n/use-shell-text"
import { cn } from "@/lib/utils"

/** The standard panel look for cards inside the app. Pass to <Card className>. */
export const PANEL = "rounded-2xl py-5 shadow-xs ring-1 ring-foreground/8 [--card-spacing:--spacing(5)]"

/** The standard width for a page's content inside the shell. */
export function PageBody({ className, children }) {
  return <div className={cn("animate-module-enter mx-auto flex w-full max-w-7xl flex-col gap-6", className)}>{children}</div>
}

/**
 * The heading at the top of every app page: an optional small `eyebrow` label,
 * the title, one line, then actions on the right.
 */
export function PageHeader({ eyebrow, title, description, sample = false, children }) {
  return (
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow && (
          <span className="flex items-center gap-2 font-mono text-[11px] font-medium tracking-[0.18em] text-muted-foreground uppercase">
            <span className="size-1.5 shrink-0 rounded-full bg-signal" aria-hidden="true" />
            {eyebrow}
          </span>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-sans text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
          {sample && <SampleBadge />}
        </div>
        {description && <p className="max-w-2xl text-pretty text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </div>
  )
}

/**
 * Marks a page or panel whose numbers are invented, because its backend
 * does not exist yet. Remove it from a page when that page is wired up.
 */
export function SampleBadge({ className }) {
  const { t } = useShellText()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="outline" className={cn("cursor-default gap-1.5", className)}>
          <FlaskConical data-icon="inline-start" />
          {t("page.sample")}
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-60 text-pretty">
        {t("page.sampleInfo")}
      </TooltipContent>
    </Tooltip>
  )
}

/** A tiny trend line for a KPI. `data` is a list of numbers. */
export function Sparkline({ data, className }) {
  const fillId = useId()
  if (!data || data.length < 2) return null
  const max = Math.max(...data)
  const min = Math.min(...data)
  const range = max - min || 1
  const points = data.map((v, i) => `${(i / (data.length - 1)) * 100},${28 - ((v - min) / range) * 24}`).join(" ")
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={cn("h-8 w-24 min-w-0 shrink text-signal", className)} aria-hidden="true">
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,30 ${points} 100,30`} fill={`url(#${fillId})`} />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/**
 * One headline number: label, value, change against the previous period,
 * and an optional trend line. `change` is a whole-number percentage or null.
 * `info` is one sentence saying what the number counts, shown from an info button.
 */
export function Kpi({ icon: Icon, label, value, change, hint, spark, info, className }) {
  const { t } = useShellText()
  const up = change > 0
  return (
    <Card className={cn(PANEL, "gap-3 transition-shadow duration-300 hover:shadow-md hover:ring-foreground/15", className)}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          {Icon && <Icon className="size-4" aria-hidden="true" />}
          {label}
          {info && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-xs" className="-my-1 ml-auto rounded-full text-muted-foreground" aria-label={t("page.kpiInfo", { label })}>
                  <Info />
                </Button>
              </TooltipTrigger>
              <TooltipContent className="max-w-60 text-pretty">{info}</TooltipContent>
            </Tooltip>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="font-sans text-3xl font-semibold tracking-tight tabular-nums">{value}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {change !== null && change !== undefined && (
              <span className={cn("inline-flex items-center gap-0.5 font-medium", up ? "text-signal" : change < 0 ? "text-destructive" : "")}>
                {up ? <ArrowUpRight className="size-3.5" aria-hidden="true" /> : change < 0 ? <ArrowDownRight className="size-3.5" aria-hidden="true" /> : null}
                {Math.abs(change)}%
              </span>
            )}
            {hint}
          </span>
        </div>
        <Sparkline data={spark} />
      </CardContent>
    </Card>
  )
}
