import { OwnProfileLink } from "@/components/surface/own-profile-link"
import { lazy, Suspense, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import {
  ArrowRight, ArrowUpRight, Check, CircleDashed, ContactRound, ExternalLink, Eye, Globe, Link2, Mail, MousePointerClick,
  Package, Palette, Pencil, Phone, QrCode, ScanLine, Sparkles, UserPlus, Users,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import { TooltipProvider } from "@/components/ui/tooltip"
import { useShellText } from "@/i18n/use-shell-text"
import { cn } from "@/lib/utils"
import { QrMatrix } from "@/components/landing/qr-matrix"
import { StyledQr } from "@/components/app/share/styled-qr"
import { dayLabel, RECENT_SCANS, scanSeries, scanTotals } from "@/data/sample"
import { useContacts, useLinks } from "@/data/store"
import { FollowUpsPanel } from "./alerts/follow-ups-panel"
import { OutdatedCardAlert } from "./alerts/outdated-card-alert"
import { RangeTabs } from "./analytics/range-tabs"
import { RankedBars } from "./analytics/ranked-bars"
// recharts is ~100 KB and only paints here and on the Analytics page. Loading it lazily keeps it
// out of the eager entry chunk (the landing hero renders this same view as its product preview).
const ScansChart = lazy(() => import("./analytics/scans-chart").then((m) => ({ default: m.ScansChart })))
import { formatNumber } from "./analytics/util"
import { Kpi, PageBody, PageHeader, PANEL, SampleBadge } from "./page"
import { LINK_ICON } from "./profile/link-icons"

/*
 * Text in the tables below is stored as keys of the `shell` namespace (use-shell-text.js)
 * and looked up where it is rendered.
 */

/* What a complete profile is made of, with the same weights the server uses. */
const CHECKLIST = [
  { key: "full_name", label: "dashboard.checklist.fullName", points: 15 },
  { key: "job_title", label: "dashboard.checklist.jobTitle", points: 10 },
  { key: "company", label: "dashboard.checklist.company", points: 10 },
  { key: "bio", label: "dashboard.checklist.bio", points: 20 },
  { key: "phone", label: "dashboard.checklist.phone", points: 10 },
  { key: "public_email", label: "dashboard.checklist.publicEmail", points: 10 },
  { key: "avatar_url", label: "dashboard.checklist.photo", points: 10 },
  { key: "website", label: "dashboard.checklist.website", points: 5 },
  { key: "social_links", label: "dashboard.checklist.social", points: 10 },
]

const hasField = (profile, key) =>
  key === "social_links"
    ? Object.values(profile?.social_links || {}).some((v) => v && String(v).trim())
    : Boolean(profile?.[key])

const STATUS = {
  PENDING: { label: "dashboard.status.pending", variant: "outline", step: 1 },
  CONFIRMED: { label: "dashboard.status.confirmed", variant: "secondary", step: 2 },
  PROCESSING: { label: "dashboard.status.processing", variant: "secondary", step: 3 },
  DELIVERED: { label: "dashboard.status.delivered", variant: "default", step: 4 },
  COMPLETED: { label: "dashboard.status.completed", variant: "default", step: 5 },
  CANCELLED: { label: "dashboard.status.cancelled", variant: "destructive", step: 0 },
}

const ACTIONS = [
  { to: "/digital-profile", icon: Pencil, title: "dashboard.actions.editProfile" },
  { to: "/qr-codes", icon: QrCode, title: "dashboard.actions.qr" },
  { to: "/digital-profile#dp-bio", icon: Sparkles, title: "dashboard.actions.bio" },
  { to: "/card-design", icon: Palette, title: "dashboard.actions.design" },
  { to: "/printing-order", icon: Package, title: "dashboard.actions.order" },
]

/* The icon for a line in the activity feed, from how the action reads. */
const activityIcon = (action = "") =>
  action.startsWith("Saved") ? UserPlus : action.startsWith("Clicked") ? MousePointerClick : /^(Left|Exchanged)/.test(action) ? ContactRound : Eye

const formatDate = (iso) => {
  try { return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso)) }
  catch { return "" }
}

/* "just now", "4 min ago", "3 h ago", "2 d ago" for the activity feed, in the chosen language. */
function timeAgo(minutes, t) {
  if (minutes < 1) return t("time.justNowLower")
  if (minutes < 60) return t("time.minutes", { count: Math.round(minutes) })
  if (minutes < 1440) return t("time.hours", { count: Math.round(minutes / 60) })
  return t("time.days", { count: Math.round(minutes / 1440) })
}

/* "Today", "Yesterday", then the date as dayLabel() writes it. */
function contactDay(daysAgo, t) {
  if (daysAgo === 0) return t("time.today")
  if (daysAgo === 1) return t("time.yesterday")
  return dayLabel(daysAgo)
}

/* In a narrow two-column grid the trend line would squeeze the number out, so it waits for room. */
const KPI = "min-w-0 [&_[data-slot=card-content]>svg]:hidden @lg:[&_[data-slot=card-content]>svg]:block"

const initials = (name = "") => name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("") || "?"

/*
 * Layout note: this view sizes itself from its own width (container queries,
 * the @… variants), not the window's, because the landing page also renders it
 * inside a scaled-down frame whose width has nothing to do with the viewport.
 */

/**
 * The dashboard itself, with no data fetching, so the same view serves the
 * signed-in page and the product preview on the landing page.
 *
 * Real: profile, QR codes and scans of the printed code, print orders. The outdated-card
 * alert (`printedCard`) and due follow-ups (`followUps`) only appear when the
 * signed-in page passes them in.
 * Sample (marked with a badge): the visits chart, the headline numbers, the
 * activity feed, top links and newest contacts.
 */
export function DashboardView({
  user,
  profile,
  qr,
  orders = [],
  analytics = null,
  range: controlledRange,
  onRangeChange,
  live = false,
  loading = false,
  printedCard = null,
  followUps = [],
}) {
  const [localRange, setLocalRange] = useState(30)
  const range = controlledRange ?? localRange
  const setRange = onRangeChange ?? setLocalRange
  const [links] = useLinks()
  const [contacts] = useContacts()
  const { t } = useShellText()

  const username = user?.username || ""
  const name = profile?.full_name || username
  const firstName = name.split(/\s+/)[0]
  const score = profile?.completeness_score ?? 0
  // Scans of the printed online code, all time. Not the same thing as visits, so one never stands in for the other.
  const scans = live && analytics ? (analytics.qrTotalScans ?? 0) : (qr?.online?.scan_count ?? 0)
  const openOrders = orders.filter((o) => !["COMPLETED", "CANCELLED"].includes(o.status)).length

  const sampleSeries = useMemo(() => scanSeries(range), [range])
  const sampleTotals = useMemo(() => scanTotals(range), [range])
  const series = live && analytics?.series?.length ? analytics.series : live ? [] : sampleSeries
  const totals = live && analytics?.totals ? analytics.totals : live ? { scans: 0, unique: 0, clicks: 0, saves: 0, scansChange: null, uniqueChange: null, clicksChange: null, savesChange: null } : sampleTotals
  const recentScans = live ? (analytics?.recentScans || []) : RECENT_SCANS

  const hint = totals.scansChange === null ? undefined : t("dashboard.vsPrior", { range })

  const topLinks = useMemo(
    () => links.filter((link) => link.active).sort((a, b) => (b.clicks || 0) - (a.clicks || 0)).slice(0, 5),
    [links],
  )
  const newestContacts = useMemo(
    () => [...contacts].sort((a, b) => (a.daysAgo ?? 0) - (b.daysAgo ?? 0)).slice(0, 5),
    [contacts],
  )
  const newCount = contacts.filter((contact) => contact.isNew).length

  const ordersSummary = t(
    orders.length === 1
      ? (openOrders ? "dashboard.orders.summaryOne" : "dashboard.orders.summaryOneNone")
      : (openOrders ? "dashboard.orders.summaryMany" : "dashboard.orders.summaryManyNone"),
    { count: orders.length, open: openOrders },
  )

  if (loading) return <DashboardSkeleton />

  return (
    <TooltipProvider>
      <PageBody className="@container">
        <PageHeader
          title={firstName ? t("dashboard.welcome", { name: firstName }) : t("dashboard.welcomeNoName")}
          description={t("dashboard.subtitle")}
        >
          {username && (
            <Button variant="secondary" className="h-9 rounded-full px-4" asChild>
              <OwnProfileLink username={username}>
                <ExternalLink data-icon="inline-start" />
                {t("dashboard.publicProfile")}
              </OwnProfileLink>
            </Button>
          )}
          <Button className="h-9 rounded-full px-4" asChild>
            <Link to="/card-design">
              {t("dashboard.designCard")}
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        </PageHeader>

        {/* Things that need attention; both render nothing without data */}
        <OutdatedCardAlert card={printedCard} />
        <FollowUpsPanel items={followUps} />

        {/* Headline numbers */}
        <section className="flex flex-col gap-3" aria-label={t("dashboard.performanceAria", { range })}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h3 className="font-sans text-sm font-medium tracking-tight">{t("dashboard.performance")}</h3>
            <span className="text-sm text-muted-foreground">{t("dashboard.lastDays", { range })}</span>
            {!live && <SampleBadge className="ml-auto" />}
          </div>
          <div className="grid grid-cols-2 gap-3 @2xl:gap-4 @4xl:grid-cols-4">
            <Kpi icon={ScanLine} label={t("dashboard.visits")} value={formatNumber(totals.scans)} change={totals.scansChange} hint={hint} spark={series.map((d) => d.scans)} info={t("dashboard.visitsInfo")} className={KPI} />
            <Kpi icon={Users} label={t("dashboard.unique")} value={formatNumber(totals.unique)} change={totals.uniqueChange} hint={hint} spark={series.map((d) => d.unique)} className={KPI} />
            <Kpi icon={UserPlus} label={t("dashboard.saves")} value={formatNumber(totals.saves)} change={totals.savesChange} hint={hint} spark={series.map((d) => d.saves)} info={t("dashboard.savesInfo")} className={KPI} />
            <Kpi icon={MousePointerClick} label={t("dashboard.clicks")} value={formatNumber(totals.clicks)} change={totals.clicksChange} hint={hint} spark={series.map((d) => d.clicks)} className={KPI} />
          </div>
        </section>

        {/* Chart beside the card itself */}
        <div className="grid gap-4 @4xl:grid-cols-3">
          <Card className={cn(PANEL, "@4xl:col-span-2")}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-base">
                {t("dashboard.chart.title")}
                {!live && <SampleBadge />}
              </CardTitle>
              {totals.scans === 0 && <CardDescription>{t("dashboard.chart.none", { range })}</CardDescription>}
              <CardAction>
                <RangeTabs value={range} onChange={setRange} compact />
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col justify-between gap-4">
              <Suspense fallback={<Skeleton className="h-60 w-full rounded-xl @4xl:h-72" />}>
                <ScansChart data={series} className="h-60 @4xl:h-72" />
              </Suspense>
              <div className="flex items-center justify-between gap-3 border-t pt-4">
                <dl className="flex flex-wrap gap-x-6 gap-y-2 @2xl:gap-x-10">
                  <Figure label={t("dashboard.chart.average")} value={(series.length ? totals.scans / series.length : 0).toFixed(1)} />
                  <Figure label={t("dashboard.unique")} value={formatNumber(totals.unique)} />
                  <Figure label={t("dashboard.chart.saveRate")} value={`${totals.scans ? Math.round((totals.saves / totals.scans) * 100) : 0}%`} />
                </dl>
                <Button variant="ghost" size="sm" className="hidden rounded-full @md:inline-flex" asChild>
                  <Link to="/analytics">
                    {t("dashboard.chart.open")}
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.card.title")}</CardTitle>
              <CardAction>
                <Button variant="ghost" size="sm" className="rounded-full" asChild>
                  <Link to="/card-design">
                    {t("dashboard.card.edit")}
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <div className="relative mx-auto w-full max-w-sm">
                <div aria-hidden="true" className="light-pool absolute inset-x-6 inset-y-4 opacity-40" />
                <div className="relative flex aspect-[7/4] items-stretch gap-4 overflow-hidden rounded-xl bg-linear-to-br from-secondary to-background p-4 shadow-lg ring-1 ring-foreground/10">
                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <span className="text-[11px] font-semibold tracking-tight">QRCard</span>
                    <div className="flex flex-col gap-0.5">
                      <p className="truncate font-sans text-lg leading-tight font-semibold tracking-tight">{name || t("dashboard.card.yourName")}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {[profile?.job_title, profile?.company].filter(Boolean).join(" · ") || t("dashboard.card.addRole")}
                      </p>
                    </div>
                    <ul className="flex flex-col gap-1 font-mono text-[10px] text-muted-foreground">
                      {profile?.phone && <li className="flex items-center gap-1.5"><Phone className="size-3 shrink-0 text-signal" aria-hidden="true" /><span className="truncate">{profile.phone}</span></li>}
                      {profile?.public_email && <li className="flex items-center gap-1.5"><Mail className="size-3 shrink-0 text-signal" aria-hidden="true" /><span className="truncate">{profile.public_email}</span></li>}
                      <li className="flex items-center gap-1.5"><Globe className="size-3 shrink-0 text-signal" aria-hidden="true" /><span className="truncate">qrcard.dev/u/{username || "you"}</span></li>
                    </ul>
                  </div>
                  <div className="flex w-[30%] shrink-0 items-center">
                    <div className="w-full rounded-md bg-paper p-1 text-ink">
                      {qr?.design ? (
                        <StyledQr design={qr.design} value={`https://qrcard.dev/u/${username || "you"}`} size={160} className="[&_canvas]:aspect-square [&_canvas]:h-auto [&_canvas]:w-full [&_svg]:aspect-square [&_svg]:h-auto [&_svg]:w-full aspect-square w-full" />
                      ) : (
                        <QrMatrix value={`https://qrcard.dev/u/${username || "you"}`} className="w-full" />
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-xl bg-muted/60 px-3.5 py-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-background text-signal ring-1 ring-foreground/8">
                  <ScanLine className="size-4" aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium">{t("dashboard.card.scans")}</span>
                  <span className="truncate text-xs text-muted-foreground">{t("dashboard.card.scansNote")}</span>
                </span>
                <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{formatNumber(scans)}</span>
              </div>

              <ul className="flex flex-col divide-y rounded-xl border">
                <CodeRow label={t("dashboard.card.online")} ready={Boolean(qr?.online)} />
                <CodeRow label={t("dashboard.card.offline")} ready={Boolean(qr?.offline)} />
              </ul>

              <Button variant="secondary" className="mt-auto h-9 rounded-full" asChild>
                <Link to="/qr-codes">
                  <QrCode data-icon="inline-start" />
                  {t("dashboard.card.manage")}
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Lists */}
        <div className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.activity.title")}</CardTitle>
              {!live && <CardAction><SampleBadge /></CardAction>}
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              {recentScans.length === 0 ? (
                <Empty className="border py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><ScanLine aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("dashboard.activity.emptyTitle")}</EmptyTitle>
                    <EmptyDescription>{t("dashboard.activity.emptyBody")}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <ul className="flex flex-col gap-3.5">
                  {recentScans.slice(0, 5).map((scan) => {
                    const Icon = activityIcon(scan.action)
                    return (
                      <li key={scan.id} className="flex items-center gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium">{scan.action}</span>
                          <span className="truncate text-xs text-muted-foreground">{scan.device} · {scan.city} · {scan.via}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{timeAgo(scan.minutesAgo, t)}</span>
                      </li>
                    )
                  })}
                </ul>
              )}
              <PanelLink to="/analytics">{t("dashboard.activity.viewAll")}</PanelLink>
            </CardContent>
          </Card>

          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.links.title")}</CardTitle>
              {!live && <CardAction><SampleBadge /></CardAction>}
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              {topLinks.length === 0 ? (
                <Empty className="border py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Link2 aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("dashboard.links.emptyTitle")}</EmptyTitle>
                    <EmptyDescription>{t("dashboard.links.emptyBody")}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button variant="outline" asChild><Link to="/links">{t("dashboard.links.add")}</Link></Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <>
                  <RankedBars
                    unit={t("dashboard.links.unit")}
                    items={topLinks.map((link) => ({ key: link.id, label: link.title, value: link.clicks || 0, icon: LINK_ICON[link.icon] || Link2 }))}
                  />
                  <PanelLink to="/links">{t("dashboard.links.manage")}</PanelLink>
                </>
              )}
            </CardContent>
          </Card>

          <Card className={cn(PANEL, "@2xl:col-span-2 @4xl:col-span-1")}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.contacts.title")}</CardTitle>
              {newCount > 0 && <CardDescription>{t("dashboard.contacts.new", { count: newCount })}</CardDescription>}
              {!live && <CardAction><SampleBadge /></CardAction>}
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              {newestContacts.length === 0 ? (
                <Empty className="border py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><ContactRound aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("dashboard.contacts.emptyTitle")}</EmptyTitle>
                    <EmptyDescription>{t("dashboard.contacts.emptyBody")}</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <>
                  <ul className="flex flex-col gap-3.5">
                    {newestContacts.map((contact) => (
                      <li key={contact.id} className="flex items-center gap-3">
                        <Avatar>
                          <AvatarFallback className="text-xs">{initials(contact.name)}</AvatarFallback>
                        </Avatar>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium">{contact.name || t("dashboard.contacts.unnamed")}</span>
                            {contact.isNew && <Badge variant="secondary">{t("dashboard.contacts.badge")}</Badge>}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">{[contact.role, contact.company].filter(Boolean).join(" · ") || contact.email}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{contactDay(contact.daysAgo ?? 0, t)}</span>
                      </li>
                    ))}
                  </ul>
                  <PanelLink to="/contacts">{t("dashboard.contacts.viewAll", { count: contacts.length })}</PanelLink>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Orders and profile (real) */}
        <div className="grid gap-4 @4xl:grid-cols-3">
          <Card className={cn(PANEL, "@4xl:col-span-2")}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.orders.title")}</CardTitle>
              {orders.length > 0 && <CardDescription>{ordersSummary}</CardDescription>}
              <CardAction>
                <Button variant="ghost" size="sm" className="rounded-full" asChild>
                  <Link to="/orders">
                    {t("dashboard.orders.viewAll")}
                    <ArrowUpRight data-icon="inline-end" />
                  </Link>
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              {orders.length === 0 ? (
                <Empty className="border py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon"><Package aria-hidden="true" /></EmptyMedia>
                    <EmptyTitle>{t("dashboard.orders.emptyTitle")}</EmptyTitle>
                    <EmptyDescription>{t("dashboard.orders.emptyBody")}</EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button className="h-9 rounded-full px-4" asChild>
                      <Link to="/card-design">{t("dashboard.orders.design")}</Link>
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <ul className="flex flex-col divide-y">
                  {orders.slice(0, 4).map((order) => {
                    const status = STATUS[order.status] || STATUS.PENDING
                    return (
                      <li key={order.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 py-3.5 first:pt-0 last:pb-0">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <Package className="size-4" aria-hidden="true" />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="text-sm font-medium">{t("dashboard.orders.cards", { count: order.quantity })}</span>
                          <span className="truncate font-mono text-xs text-muted-foreground">#{String(order.id).slice(0, 8).toUpperCase()} · {formatDate(order.created_at)}</span>
                        </div>
                        <div className="hidden w-40 gap-1 @xl:flex" aria-hidden="true">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <span key={n} className={cn("h-1 flex-1 rounded-full", n <= status.step ? "bg-signal" : "bg-muted")} />
                          ))}
                        </div>
                        <Badge variant={status.variant} className="w-fit">{t(status.label)}</Badge>
                      </li>
                    )
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("dashboard.checklist.title")}</CardTitle>
              {score < 100 && <CardDescription>{t("dashboard.checklist.description")}</CardDescription>}
              <CardAction>
                <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{score}%</span>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Progress value={score} className="h-1.5" aria-label={t("dashboard.checklist.progress")} />
              <ul className="flex flex-col gap-2.5">
                {CHECKLIST.map((item) => {
                  const done = hasField(profile, item.key)
                  return (
                    <li key={item.key} className="flex items-center gap-3 text-sm">
                      {done
                        ? <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><Check className="size-3" aria-hidden="true" /></span>
                        : <CircleDashed className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                      <span className={cn("flex-1", done && "text-muted-foreground")}>{t(item.label)}</span>
                      {done
                        ? <span className="sr-only">{t("dashboard.checklist.done")}</span>
                        : <Link to="/digital-profile" className="text-xs font-medium text-signal underline-offset-4 hover:underline">{t("dashboard.checklist.add", { points: item.points })}</Link>}
                    </li>
                  )
                })}
              </ul>
            </CardContent>
          </Card>
        </div>

        {/* Shortcuts */}
        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="text-base">{t("dashboard.actions.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 @xl:grid-cols-2 @4xl:grid-cols-3 @6xl:grid-cols-5">
              {ACTIONS.map((action) => (
                <li key={action.to + action.title}>
                  <Link to={action.to} className="group/action flex h-full items-center gap-3 rounded-xl border px-3 py-2.5 outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-signal transition-colors group-hover/action:bg-background">
                      <action.icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{t(action.title)}</span>
                    <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/action:translate-x-0.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </PageBody>
    </TooltipProvider>
  )
}

/* A small labelled number under the chart. */
function Figure({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-sans text-base font-semibold tracking-tight tabular-nums">{value}</dd>
    </div>
  )
}

/* The "see everything" link pinned to the bottom of a list panel. */
function PanelLink({ to, children }) {
  return (
    <Link to={to} className="mt-auto inline-flex w-fit items-center gap-1 rounded-sm text-sm font-medium text-signal underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
      {children}
      <ArrowUpRight className="size-3.5" aria-hidden="true" />
    </Link>
  )
}

function CodeRow({ label, ready }) {
  const { t } = useShellText()
  return (
    <li className="flex items-center gap-3 px-3.5 py-2.5">
      <span className="min-w-0 flex-1 text-sm font-medium">{label}</span>
      <Badge variant={ready ? "default" : "outline"}>{t(ready ? "dashboard.card.ready" : "dashboard.card.notGenerated")}</Badge>
    </li>
  )
}

function DashboardSkeleton() {
  const { t } = useShellText()
  return (
    <PageBody className="@container">
      <div className="flex flex-col gap-6" role="status" aria-label={t("dashboard.loading")}>
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        <div className="grid grid-cols-2 gap-3 @2xl:gap-4 @4xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
        </div>
        <div className="grid gap-4 @4xl:grid-cols-3">
          <Skeleton className="h-112 rounded-2xl @4xl:col-span-2" />
          <Skeleton className="h-112 rounded-2xl" />
        </div>
        <div className="grid gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-72 rounded-2xl" />)}
        </div>
      </div>
    </PageBody>
  )
}
