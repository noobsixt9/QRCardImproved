import { publicProfileUrl } from "@/config/surfaces";
import { adminPath } from "@/config/surface-routes"
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowUpRight, Banknote, Briefcase, ChevronDown, CircleAlert, Download,
  ExternalLink, RefreshCw, ScanLine, ShieldCheck, Sparkles, UserPlus, Users,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Kpi, PageBody, PageHeader, PANEL } from "@/components/app/page";
import { DeviceDonut, HoursChart } from "@/components/app/analytics/breakdowns";
import { RankedBars } from "@/components/app/analytics/ranked-bars";
import { ScansChart } from "@/components/app/analytics/scans-chart";
import {
  downloadCsv, formatDay, formatHour, formatNumber, isRange, percent, sourceRows,
} from "@/components/app/analytics/util";
import {
  DAILY_COLUMNS, chartRows, dailyRows, describeWindow, nepalToday, readSelection, selectionKey, selectionParams, weekLabel, windowOf,
} from "@/components/app/admin/analytics-range";
import { AnalyticsRangePicker } from "@/components/app/admin/analytics-range-picker";
import { PersonCell } from "@/components/app/admin/people-parts";
import { initialsOf } from "@/components/app/admin/users-admin";
import { VerifiedIcon } from "@/components/app/verified-icon";
import { formatPaisa } from "@/components/app/print/payment";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useStored } from "@/data/store";
import { cn } from "@/lib/utils";
import { adminAnalyticsApi } from "@/services/saasApi";

const EMPTY_HOURS = Array.from({ length: 24 }, (_, hour) => ({ hour, scans: 0 }));
const PROFILE_TYPE_LABEL = { PERSONAL: "Personal", BUSINESS: "Business", STUDENT: "Student" };

function StatPair({ label, value, hint }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-xl bg-muted/50 px-3.5 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-sans text-xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {hint && <dd className="text-xs text-pretty text-muted-foreground">{hint}</dd>}
    </div>
  );
}

// These cards count what exists on the platform now; they do not follow the chosen range.
function AllTimeBadge() {
  return (
    <CardAction>
      <Badge variant="outline" title="Counts everything on the platform to date, not only the chosen range">All Time</Badge>
    </CardAction>
  );
}

const AdminAnalytics = () => {
  // The range lives in the address bar (?range=30 or ?from=…&to=…), so it can be bookmarked
  // and survives a refresh. With nothing there, the quick range used last time.
  const [searchParams, setSearchParams] = useSearchParams();
  const [stored, setStored] = useStored("adminAnalyticsRange", 30);
  const today = nepalToday();
  const selection = readSelection(searchParams, today, isRange(stored) ? stored : 30);
  const [round, setRound] = useState(0);
  const key = `${selectionKey(selection)}#${round}`;
  // The last answer and the last failure, each with the request it belongs to. The numbers
  // of the previous range stay on screen while the next one loads.
  const [result, setResult] = useState({ key: "", data: null });
  const [failure, setFailure] = useState({ key: "", message: "", refused: false });
  const data = result.data;
  const loading = result.key !== key && failure.key !== key;
  const error = failure.key === key ? failure : null;
  const { kind, range, from, to } = selection;

  useEffect(() => {
    let alive = true;
    adminAnalyticsApi
      .get(kind === "custom" ? { from, to } : range)
      .then((res) => {
        if (alive) setResult({ key, data: res });
      })
      .catch((err) => {
        if (alive) setFailure({ key, message: err.message || "Could not load platform analytics", refused: err.status === 400 });
      });
    return () => { alive = false; };
  }, [key, kind, range, from, to]);

  const choose = (next) => {
    if (next.kind === "range") setStored(next.range);
    setSearchParams(selectionParams(next));
    // A fresh request even for a range that failed a moment ago.
    setRound((r) => r + 1);
  };

  // Every word about the period comes from the window sent with the numbers on screen.
  const shown = windowOf(data);
  const period = describeWindow(shown);
  const chart = chartRows(data);

  const series = data?.series || [];
  const totals = data?.totals || {
    scans: 0, unique: 0, clicks: 0, saves: 0, returning: 0,
    scansChange: null, uniqueChange: null, clicksChange: null, savesChange: null,
    signups: 0, signupsChange: null, orders: 0, ordersChange: null, revenue: 0, revenueChange: null,
  };
  const devices = data?.devices || [{ name: "iPhone", value: 0 }, { name: "Android", value: 0 }, { name: "Desktop", value: 0 }];
  const cities = data?.cities || [];
  const hours = data?.hours || EMPTY_HOURS;
  const topProfiles = data?.top_profiles || [];
  const adoption = data?.adoption || {};
  const sources = useMemo(() => sourceRows(data?.sources), [data]);
  const zone = !data?.timezone || data.timezone === "Asia/Kathmandu" ? "Nepal time" : data.timezone;

  const best = series.length
    ? series.reduce((top, row) => (row.scans > top.scans ? row : top), series[0])
    : { date: new Date().toISOString().slice(0, 10), scans: 0 };
  const average = series.length ? totals.scans / series.length : 0;
  const peak = hours.reduce((top, row) => (row.scans > top.scans ? row : top), hours[0]);

  const changeHint = (change) => (change === null || change === undefined ? "No earlier data" : period.versus);

  const exports = [
    {
      label: "Daily Platform Activity",
      file: `qrcard-admin-daily-${period.file}`,
      columns: DAILY_COLUMNS,
      rows: dailyRows(series),
    },
    {
      label: "Top Public Profiles",
      file: `qrcard-admin-top-profiles-${period.file}`,
      columns: [
        { key: "username", label: "Username" },
        { key: "full_name", label: "Name" },
        { key: "profile_type", label: "Profile Type" },
        { key: "company", label: "Company" },
        { key: "scans", label: "Visits" },
        { key: "unique", label: "Estimated Unique Visitors" },
        { key: "clicks", label: "Link Clicks" },
        { key: "saves", label: "Connections Made" },
      ],
      rows: topProfiles,
    },
    {
      label: "Visits by Source",
      file: `qrcard-admin-sources-${period.file}`,
      columns: [{ key: "label", label: "Source" }, { key: "visits", label: "Visits" }, { key: "share", label: "Share (%)" }],
      rows: sources.map((row) => ({ ...row, share: percent(row.visits, totals.scans) })),
    },
    {
      label: "Cities",
      file: `qrcard-admin-cities-${period.file}`,
      columns: [{ key: "city", label: "City" }, { key: "scans", label: "Visits" }, { key: "share", label: "Share (%)" }],
      rows: cities.map((c) => ({ ...c, share: percent(c.scans, totals.scans) })),
    },
  ];

  const exportOne = (item) => {
    const count = downloadCsv(item.file, item.columns, item.rows);
    toast.success(`${item.label} exported`, { description: `${count} row${count === 1 ? "" : "s"} saved as ${item.file}.csv` });
  };

  return (
    <AppShell admin title="Analytics">
      <PageBody>
        <PageHeader
          eyebrow="Overview"
          title="Platform Analytics"
          description="Visits, estimated unique visitors, connections, and account signups across all profiles."
        >
          <AnalyticsRangePicker selection={selection} today={today} limits={data?.limits} onChange={choose} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-9 rounded-full px-4" disabled={!data}>
                <Download data-icon="inline-start" />
                Export CSV
                <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 font-sans">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Export · {period.short}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                {exports.map((item) => (
                  <DropdownMenuItem key={item.file} onClick={() => exportOne(item)} className="justify-between">
                    <span>{item.label}</span>
                    <span className="text-xs text-muted-foreground tabular-nums">{item.rows.length}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="secondary" className="h-9 rounded-full px-4" disabled={loading} onClick={() => setRound((r) => r + 1)}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </PageHeader>

        {data && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-muted/50 px-4 py-3 text-sm" aria-live="polite">
            <span className="font-medium text-pretty tabular-nums">{period.headline || "Custom period"}</span>
            {loading && (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <Spinner aria-label="Loading the new range" />
                Loading the new range…
              </span>
            )}
          </div>
        )}

        {selection.problem && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>The Dates in This Link Could Not Be Used</AlertTitle>
            <AlertDescription>{selection.problem} Showing the last {selection.range} days instead.</AlertDescription>
          </Alert>
        )}

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{error.refused ? "That Range Could Not Be Used" : "Analytics Did Not Load"}</AlertTitle>
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        )}

        {!data && loading ? (
          <AnalyticsSkeleton />
        ) : !data ? null : (
          <div className={cn("flex flex-col gap-6 transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
            {/* 4 Headline KPIs */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi
                label="Platform Visits"
                value={formatNumber(totals.scans)}
                change={totals.scansChange}
                hint={`${formatNumber(totals.unique)} estimated unique visitors · ${changeHint(totals.scansChange)}`}
                spark={series.map((d) => d.scans)}
                icon={ScanLine}
              />
              <Kpi
                label="Connections Made"
                value={formatNumber(totals.saves)}
                change={totals.savesChange}
                hint={`${formatNumber(totals.clicks)} link clicks · ${changeHint(totals.savesChange)}`}
                spark={series.map((d) => d.saves)}
                icon={Users}
              />
              <Kpi
                label="New Signups"
                value={formatNumber(totals.signups)}
                change={totals.signupsChange}
                hint={`${changeHint(totals.signupsChange)} · ${formatNumber(adoption.users?.total || 0)} users all time`}
                spark={series.map((d) => d.signups)}
                icon={UserPlus}
              />
              <Kpi
                label="Paid Revenue"
                value={formatPaisa(totals.revenue)}
                change={totals.revenueChange}
                hint={`${formatNumber(totals.orders)} orders placed · ${changeHint(totals.revenueChange)}`}
                spark={series.map((d) => Math.round((d.revenue || 0) / 100))}
                icon={Banknote}
              />
            </div>

            {/* Daily Trend Chart */}
            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">{chart.weekly ? "Weekly Platform Traffic" : "Daily Platform Traffic"}</CardTitle>
              </CardHeader>
              <CardContent>
                <ScansChart data={chart.rows} series={["scans", "unique"]} labelFor={chart.weekly ? weekLabel : undefined} />
              </CardContent>
              <CardFooter className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-muted-foreground">Peak Day</div>
                  <div className="mt-0.5 text-sm font-medium tabular-nums">
                    {formatDay(best.date)} · {best.scans} {best.scans === 1 ? "visit" : "visits"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Daily Average</div>
                  <div className="mt-0.5 text-sm font-medium tabular-nums">{average.toFixed(1)} visits / day</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Returning Visitors</div>
                  <div className="mt-0.5 text-sm font-medium tabular-nums">
                    {formatNumber(totals.returning)} ({percent(totals.returning, totals.unique)}%)
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Busiest Hour</div>
                  <div className="mt-0.5 text-sm font-medium tabular-nums">
                    {peak.scans > 0 ? `${formatHour(peak.hour)} (${peak.scans})` : "No visits yet"}
                  </div>
                </div>
              </CardFooter>
            </Card>

            {/* Sources, Devices, Cities, Hours */}
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Visits by Source</CardTitle>
                </CardHeader>
                <CardContent>
                  <RankedBars
                    unit="visits"
                    items={sources.map((s) => ({ key: s.key, label: s.label, value: s.visits, muted: s.key === "unknown" }))}
                  />
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Devices</CardTitle>
                </CardHeader>
                <CardContent>
                  <DeviceDonut rows={devices} />
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Top Cities</CardTitle>
                </CardHeader>
                <CardContent>
                  {cities.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">No city data recorded in this period.</p>
                  ) : (
                    <RankedBars
                      numbered
                      unit="visits"
                      items={cities.map((c) => ({ key: c.city, label: c.city, value: c.scans, muted: c.city === "Unknown" }))}
                    />
                  )}
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="text-xl tracking-tight">Visits by Time of Day</CardTitle>
                  <CardDescription>{zone}</CardDescription>
                </CardHeader>
                <CardContent>
                  <HoursChart rows={hours} />
                </CardContent>
              </Card>
            </div>

            {/* Module Adoption Across the Platform */}
            <div className="grid gap-4 xl:grid-cols-3">
              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg tracking-tight">
                    <ShieldCheck className="size-4 text-signal" aria-hidden="true" />
                    Profiles &amp; Trust Badges
                  </CardTitle>
                  <AllTimeBadge />
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-2 gap-2.5">
                    <StatPair label="Personal Profiles" value={formatNumber(adoption.profiles?.personal || 0)} hint={`${adoption.profiles?.average_completion || 0}% avg completion`} />
                    <StatPair label="Business Profiles" value={formatNumber(adoption.profiles?.business || 0)} hint={`${formatNumber(adoption.features?.payment_qr || 0)} with payment QR`} />
                    <StatPair label="Student Profiles" value={formatNumber(adoption.profiles?.student || 0)} hint={`${formatNumber(adoption.features?.cv_uploaded || 0)} with CV uploaded`} />
                    <StatPair label="Visibility" value={`${formatNumber(adoption.profiles?.public_count || 0)} Public`} hint={`${formatNumber(adoption.profiles?.private_count || 0)} set to private`} />
                    <StatPair label="Verified Workplace" value={formatNumber(adoption.verifications?.work_active || 0)} />
                    <StatPair label="Verified Student" value={formatNumber(adoption.verifications?.student_active || 0)} hint={`${formatNumber(adoption.verifications?.admin_verified || 0)} granted by admin`} />
                  </dl>
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg tracking-tight">
                    <Briefcase className="size-4 text-signal" aria-hidden="true" />
                    CRM, Requests &amp; Business Tools
                  </CardTitle>
                  <AllTimeBadge />
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-2 gap-2.5">
                    <StatPair label="Saved Contacts" value={formatNumber(adoption.networking?.contacts_total || 0)} />
                    <StatPair label="Profile Links" value={formatNumber(adoption.networking?.links_total || 0)} hint={`${formatNumber(adoption.networking?.cards_total || 0)} total card slots`} />
                    <StatPair label="Number / CV Requests" value={formatNumber(adoption.networking?.access_requests_total || 0)} hint={`${formatNumber(adoption.networking?.access_requests_pending || 0)} pending reply`} />
                    <StatPair label="Appointments" value={formatNumber(adoption.features?.appointments_total || 0)} hint={`${formatNumber(adoption.features?.appointments_pending || 0)} awaiting reply`} />
                    <StatPair
                      label="Private Feedback"
                      value={formatNumber(adoption.features?.feedback_total || 0)}
                      hint={adoption.features?.feedback_avg_rating ? `Avg ${adoption.features.feedback_avg_rating} / 5 rating` : "No ratings yet"}
                    />
                    <StatPair
                      label="Open to Work / Events"
                      value={formatNumber(adoption.profiles?.open_to_work || 0)}
                      hint={`${formatNumber(adoption.profiles?.event_mode_active || 0)} active event banners`}
                    />
                  </dl>
                </CardContent>
              </Card>

              <Card className={PANEL}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-lg tracking-tight">
                    <Sparkles className="size-4 text-signal" aria-hidden="true" />
                    Teams &amp; Referral Program
                  </CardTitle>
                  <AllTimeBadge />
                </CardHeader>
                <CardContent>
                  <dl className="grid grid-cols-2 gap-2.5">
                    <StatPair
                      label="Team Workspaces"
                      value={formatNumber(adoption.teams?.total || 0)}
                      hint={`${adoption.teams?.starter || 0} Starter · ${adoption.teams?.growth || 0} Growth · ${adoption.teams?.enterprise || 0} Ent.`}
                    />
                    <StatPair
                      label="Team Seats"
                      value={formatNumber(adoption.teams?.active_members || 0)}
                      hint={`${formatNumber(adoption.teams?.invited_members || 0)} pending invites`}
                    />
                    <StatPair
                      label="Referred Signups"
                      value={formatNumber(adoption.referrals?.referred_users || 0)}
                      hint={`${formatNumber(adoption.referrals?.codes_issued || 0)} codes issued`}
                    />
                    <StatPair
                      label="Referral Rewards"
                      value={formatNumber(adoption.referrals?.rewards_count || 0)}
                      hint={`${formatPaisa(adoption.referrals?.credit_earned_paisa || 0)} earned`}
                    />
                    <StatPair
                      label="Credit Redeemed"
                      value={formatPaisa(adoption.referrals?.credit_spent_paisa || 0)}
                    />
                    <StatPair
                      label="Admin Credit Net"
                      value={formatPaisa(adoption.referrals?.credit_admin_net_paisa || 0)}
                    />
                  </dl>
                </CardContent>
              </Card>
            </div>

            {/* Top Performing Public Profiles */}
            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Most Visited Public Profiles</CardTitle>
                <CardAction>
                  <Button variant="ghost" size="sm" className="rounded-full" asChild>
                    <Link to={adminPath("users")}>
                      All Users
                      <ArrowUpRight data-icon="inline-end" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {topProfiles.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><ScanLine aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>No Profile Visits in This Period</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Profile</TableHead>
                        <TableHead className="hidden md:table-cell">Type</TableHead>
                        <TableHead className="text-right">Visits</TableHead>
                        <TableHead className="hidden sm:table-cell text-right">Unique</TableHead>
                        <TableHead className="hidden lg:table-cell text-right">Link Clicks</TableHead>
                        <TableHead className="text-right">Connections</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {topProfiles.map((item) => (
                        <TableRow key={item.user_id}>
                          <TableCell className="max-w-56">
                            <div className="flex items-center gap-2">
                              <PersonCell
                                initials={initialsOf(item.username)}
                                name={item.full_name}
                                note={`@${item.username}${item.company ? ` · ${item.company}` : ""}`}
                              />
                              {item.verified && (
                                <VerifiedIcon className="size-4 shrink-0 text-signal" role="img" aria-hidden={undefined} aria-label="Verified badge" />
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="hidden md:table-cell">
                            <Badge variant="secondary">{PROFILE_TYPE_LABEL[item.profile_type] || "Personal"}</Badge>
                          </TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{formatNumber(item.scans)}</TableCell>
                          <TableCell className="hidden sm:table-cell text-right text-muted-foreground tabular-nums">{formatNumber(item.unique)}</TableCell>
                          <TableCell className="hidden lg:table-cell text-right text-muted-foreground tabular-nums">{formatNumber(item.clicks)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatNumber(item.saves)}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button variant="outline" size="sm" className="rounded-full" asChild>
                                <Link to={adminPath("users", `?q=${encodeURIComponent(item.username)}`)}>Inspect</Link>
                              </Button>
                              <Button variant="ghost" size="sm" className="rounded-full" asChild>
                                <a href={publicProfileUrl(item.username)} target="_blank" rel="noreferrer" aria-label={`Open public card for @${item.username}`}>
                                  <ExternalLink className="size-4" />
                                </a>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </PageBody>
    </AppShell>
  );
};

function AnalyticsSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading platform analytics">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
      </div>
      <Skeleton className="h-96 rounded-3xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
    </div>
  );
}

export default AdminAnalytics;
