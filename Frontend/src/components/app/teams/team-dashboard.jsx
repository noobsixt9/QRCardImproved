import { useEffect, useMemo, useState } from "react"
import { BarChart3, Download, MousePointerClick, ScanLine, UserPlus, Users } from "lucide-react"
import { toast } from "sonner"
import { ScansChart } from "@/components/app/analytics/scans-chart"
import { downloadCsv, formatNumber } from "@/components/app/analytics/util"
import { Kpi, PANEL } from "@/components/app/page"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useTeamsErrorText, useTeamsText } from "@/i18n/use-teams-text"
import { teamDashboardApi } from "@/services/saasApi"
import { DASH_RANGES, dashboardCsv, joinedOthers, rankMembers } from "./team-dashboard-utils"
import { formatDay, initialsOf, statusKey } from "./team-utils"

const STATUS_VARIANT = { ACTIVE: "secondary", DEACTIVATED: "destructive" }
const STATS = ["visits", "unique", "contacts", "clicks"]
/* One row on a wide screen: rank, member, four counts, last activity. Stacked on a phone. */
const ROW = "md:grid md:grid-cols-[1.75rem_minmax(0,1fr)_repeat(4,4.5rem)_8rem] md:items-center md:gap-3"

function MemberCell({ member, team, t }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Avatar className="size-8">
        <AvatarFallback className="text-xs" style={{ backgroundColor: `${team.brand_color}22`, color: team.brand_color }}>
          {initialsOf(member.name)}
        </AvatarFallback>
      </Avatar>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="min-w-0 truncate font-medium">{member.name}</span>
          {member.role === "OWNER" && <Badge>{t("role.OWNER")}</Badge>}
          {(member.status !== "ACTIVE" || !member.joined) && (
            <Badge variant={STATUS_VARIANT[member.status] || "outline"}>{t(statusKey(member))}</Badge>
          )}
        </div>
        {member.job_title && <span className="truncate text-xs text-muted-foreground">{member.job_title}</span>}
      </div>
    </div>
  )
}

/**
 * The owner's "Dashboard" tab: the team's totals, visits over time and every member ranked
 * by visits, for the last 7, 30 or 90 days. Everything shown is a count that came from the
 * server; nothing here can name a visitor or one of a member's contacts.
 */
export function TeamDashboard({ team }) {
  const { t } = useTeamsText()
  const errorText = useTeamsErrorText()
  const [range, setRange] = useState(30)
  const [round, setRound] = useState(0)
  // `key` says which request the stored answer belongs to, so a stale one is never shown.
  const [state, setState] = useState({ key: "", data: null, error: null })
  const key = `${team.id}|${range}|${round}`

  useEffect(() => {
    let alive = true
    teamDashboardApi
      .get(team.id, range)
      .then((data) => { if (alive) setState({ key, data, error: null }) })
      .catch((error) => { if (alive) setState({ key, data: null, error }) })
    return () => { alive = false }
  }, [team.id, range, key])

  const loaded = state.key === key
  const data = loaded ? state.data : null
  const members = useMemo(() => data?.members || [], [data])
  const { ranked, waiting } = useMemo(() => rankMembers(members), [members])
  // The chart component names its two series `scans` and `unique`.
  const series = useMemo(() => (data?.series || []).map((day) => ({ date: day.date, scans: day.visits, unique: day.unique })), [data])

  const rangeSwitch = (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={String(range)}
      onValueChange={(next) => next && setRange(Number(next))}
      aria-label={t("dash.rangeAria")}
    >
      {DASH_RANGES.map((days) => (
        <ToggleGroupItem key={days} value={String(days)} className="px-2.5 tabular-nums">{t(`dash.range.${days}`)}</ToggleGroupItem>
      ))}
    </ToggleGroup>
  )

  const exportCsv = () => {
    const { columns, rows } = dashboardCsv(members, {
      rank: t("dash.csv.rank"), name: t("dash.csv.name"), jobTitle: t("dash.csv.jobTitle"), role: t("dash.csv.role"),
      status: t("dash.csv.status"), visits: t("dash.col.visits"), unique: t("dash.csv.unique"),
      contacts: t("dash.csv.contacts"), clicks: t("dash.csv.clicks"), last: t("dash.col.last"),
      roleOf: (member) => t(`role.${member.role}`),
      statusOf: (member) => t(statusKey(member)),
    })
    downloadCsv(`qrcard-team-${range}d`, columns, rows)
    toast.success(t("dash.exported"))
  }

  if (!loaded) {
    return (
      <div className="flex flex-col gap-4" role="status" aria-label={t("dash.loading")}>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
        </div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    )
  }

  if (!data) {
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
          {errorText(state.error, "dash.loadFailed")}
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => setRound((n) => n + 1)}>{t("page.retry")}</Button>
        </AlertDescription>
      </Alert>
    )
  }

  const waitingList = waiting.length > 0 && (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("dash.pendingTitle")}</CardTitle>
        <CardDescription>{t("dash.pendingDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y rounded-xl border">
          {waiting.map((member) => (
            <li key={member.id} className="p-3.5">
              <MemberCell member={member} team={team} t={t} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )

  if (joinedOthers(members) === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Empty className="border py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon"><BarChart3 /></EmptyMedia>
            <EmptyTitle>{t("dash.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("dash.emptyBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
        {waitingList}
      </div>
    )
  }

  const totals = data.totals || {}
  const hint = t("dash.kpi.hint", { days: range })
  const kpis = [
    { key: "visits", icon: ScanLine },
    { key: "unique", icon: Users },
    { key: "contacts", icon: UserPlus },
    { key: "clicks", icon: MousePointerClick },
  ]

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {rangeSwitch}
        <Button variant="outline" className="h-9 rounded-full px-4" onClick={exportCsv}>
          <Download data-icon="inline-start" />
          {t("dash.export")}
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(({ key: stat, icon }) => (
          <Kpi key={stat} icon={icon} label={t(`dash.kpi.${stat}`)} value={formatNumber(totals[stat])} hint={hint} info={t(`dash.info.${stat}`)} />
        ))}
      </div>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("dash.chartTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ScansChart
            data={series}
            series={["scans", "unique"]}
            labels={{ scans: t("dash.series.visits"), unique: t("dash.series.unique") }}
          />
        </CardContent>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("dash.rankTitle")}</CardTitle>
          <CardDescription>{t("dash.rankDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-hidden rounded-xl border">
            <div className={`hidden bg-muted/40 px-3.5 py-2 text-xs font-medium text-muted-foreground ${ROW}`} aria-hidden="true">
              <span>#</span>
              <span>{t("dash.col.member")}</span>
              {STATS.map((stat) => <span key={stat} className="text-right">{t(`dash.col.${stat}`)}</span>)}
              <span className="text-right">{t("dash.col.last")}</span>
            </div>
            <ol className="flex flex-col divide-y">
              {ranked.map((member) => (
                <li key={member.id} className={`flex flex-col gap-3 p-3.5 ${ROW}`}>
                  <span className="hidden text-sm text-muted-foreground tabular-nums md:block" aria-label={t("dash.rankAria", { rank: member.rank })}>
                    {member.rank}
                  </span>
                  <MemberCell member={member} team={team} t={t} />
                  <dl className="grid grid-cols-4 gap-2 md:contents">
                    {STATS.map((stat) => (
                      <div key={stat} className="flex flex-col gap-0.5 md:items-end">
                        <dt className="text-xs text-muted-foreground md:sr-only">{t(`dash.col.${stat}`)}</dt>
                        <dd className="text-sm font-medium tabular-nums">{formatNumber(member[stat])}</dd>
                      </div>
                    ))}
                  </dl>
                  <span className="text-xs text-muted-foreground md:text-right">
                    <span className="md:hidden">{t("dash.col.last")}: </span>
                    {formatDay(member.last_activity) || t("dash.noActivity")}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </CardContent>
      </Card>

      {waitingList}
    </div>
  )
}
