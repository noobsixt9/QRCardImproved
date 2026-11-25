import { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronDown, Download, Info, Link2, MousePointerClick, ScanLine, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Kpi, PageBody, PageHeader, PANEL } from "@/components/app/page";
import { DeviceDonut, HoursChart } from "@/components/app/analytics/breakdowns";
import { RangeTabs } from "@/components/app/analytics/range-tabs";
import { RankedBars } from "@/components/app/analytics/ranked-bars";
import { RecentScans } from "@/components/app/analytics/recent-scans";
import { ScansChart } from "@/components/app/analytics/scans-chart";
import {
  actionLabel, cityLabel, countText, dayText, deviceLabel, hourRangeText, hourText, sourceLabel,
} from "@/components/app/analytics/text";
import { downloadCsv, formatNumber, isRange, percent, SCAN_COLUMNS, scanRows, sourceRows } from "@/components/app/analytics/util";
import { useAnalyticsText } from "@/i18n/use-analytics-text";
import { LINK_ICON } from "@/components/app/profile/link-icons";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { useLinks, useStored } from "@/data/store";
import { cn } from "@/lib/utils";
import { analyticsApi } from "@/services/saasApi";

const EMPTY_HOURS = Array.from({ length: 24 }, (_, hour) => ({ hour, scans: 0 }));

const Analytics = () => {
  // This page's words (the `analytics` namespace), and dates and hours in the chosen language.
  const { t, lang, toastOptions } = useAnalyticsText();
  const day = (iso, long) => dayText(iso, t, lang, long);
  const hourOf = (hour) => hourText(hour, t, lang);
  const [stored, setRange] = useStored("analyticsRange", 30);
  const range = isRange(stored) ? stored : 30;
  const [links] = useLinks();
  const [live, setLive] = useState(null);
  const [loading, setLoading] = useState(true);

  // Said in whichever language is showing when the request fails, without re-running the request for it.
  const loadFailed = useEffectEvent(() => toast.error(t("page.loadFailed"), toastOptions));

  useEffect(() => {
    let alive = true;
    analyticsApi
      .get(range)
      .then((res) => { if (alive) setLive(res); })
      .catch(() => { if (alive) loadFailed(); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [range]);

  const series = live?.series || [];
  const totals = live?.totals || { scans: 0, unique: 0, clicks: 0, saves: 0, returning: 0, scansChange: null, uniqueChange: null, clicksChange: null, savesChange: null };
  const devices = live?.devices || [{ name: "iPhone", value: 0 }, { name: "Android", value: 0 }, { name: "Desktop", value: 0 }];
  const cities = live?.cities || [];
  const hours = live?.hours || EMPTY_HOURS;
  const recentScans = live?.recentScans || [];
  // The server's source rows, named in the chosen language.
  const sources = sourceRows(live?.sources).map((row) => ({ ...row, label: sourceLabel(row.key, t, row.label) }));
  // Days and hours are cut in the server's reporting time zone.
  const zone = !live?.timezone || live.timezone === "Asia/Kathmandu" ? t("zone.nepal") : live.timezone;

  const best = series.length ? series.reduce((top, row) => (row.scans > top.scans ? row : top), series[0]) : { date: new Date().toISOString().slice(0, 10), scans: 0 };
  const average = series.length ? totals.scans / series.length : 0;
  const peak = hours.reduce((top, row) => (row.scans > top.scans ? row : top), hours[0]);

  // Clicks in the selected period, so this list adds up to the Link Clicks number above.
  const rankedLinks = useMemo(() => {
    const inRange = live?.linkClicks?.byLink || {};
    return links.map((link) => ({ ...link, clicks: inRange[link.id] || 0 })).sort((a, b) => b.clicks - a.clicks);
  }, [links, live]);
  const removedLinkClicks = live?.linkClicks?.other || 0;
  const linkClicks = rankedLinks.reduce((n, link) => n + link.clicks, 0) + removedLinkClicks;
  const hint = totals.scansChange === null ? t("hint.noEarlier") : t("hint.vsPrevious", { days: range });
  const column = (key, label) => ({ key, label: t(`column.${label}`) });

  const exports = [
    {
      label: t("export.daily"),
      file: `qrcard-daily-visits-${range}d`,
      columns: [column("date", "date"), column("scans", "visits"), column("unique", "unique"), column("clicks", "clicks"), column("saves", "saves")],
      rows: series,
    },
    {
      label: t("export.sources"),
      file: `qrcard-sources-${range}d`,
      columns: [column("label", "source"), column("visits", "visits"), column("share", "share")],
      rows: sources.map((row) => ({ ...row, share: percent(row.visits, totals.scans) })),
    },
    {
      label: t("export.devices"),
      file: `qrcard-devices-${range}d`,
      columns: [column("name", "device"), column("value", "visits"), column("share", "share")],
      rows: devices.map((d) => ({ ...d, name: deviceLabel(d.name, t), share: percent(d.value, totals.scans) })),
    },
    {
      label: t("export.cities"),
      file: `qrcard-cities-${range}d`,
      columns: [column("city", "city"), column("scans", "visits"), column("share", "share")],
      rows: cities.map((c) => ({ ...c, city: cityLabel(c.city, t), share: percent(c.scans, totals.scans) })),
    },
    {
      label: t("export.hours"),
      file: `qrcard-hours-${range}d`,
      columns: [column("label", "hour"), column("scans", "visits")],
      rows: hours.map((h) => ({ ...h, label: hourOf(h.hour) })),
    },
    {
      label: t("export.links"),
      file: `qrcard-links-${range}d`,
      columns: [column("title", "link"), column("url", "url"), column("status", "status"), column("clicks", "linkClicks"), column("share", "share")],
      rows: rankedLinks.map((l) => ({ ...l, clicks: l.clicks || 0, status: l.active ? t("status.visible") : t("status.hidden"), share: percent(l.clicks || 0, linkClicks) })),
    },
    {
      label: t("export.recent"),
      file: "qrcard-recent-activity",
      columns: SCAN_COLUMNS.map((c) => column(c.key, c.key === "via" ? "source" : c.key)),
      rows: scanRows(recentScans).map((scan) => ({ ...scan, action: actionLabel(scan.action, t), device: deviceLabel(scan.device, t), city: cityLabel(scan.city, t), via: sourceLabel(scan.source, t, scan.via) })),
    },
  ];

  const exportOne = (item) => {
    const count = downloadCsv(item.file, item.columns, item.rows);
    toast.success(t("export.done", { label: item.label }), { ...toastOptions, description: countText(t, "export.rows", count, { file: item.file }) });
  };
  const rangeText = {
    aria: t("range.aria"),
    itemAria: (days) => t("range.itemAria", { days }),
    label: (days) => t("range.days", { days }),
    short: (days) => t("range.short", { days }),
  };

  return (
    <AppShell title={t("page.title")}>
      <PageBody>
        <PageHeader title={t("page.title")} description={t("page.description")}>
          <RangeTabs value={range} onChange={(r) => { setLoading(true); setRange(r); }} text={rangeText} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className="h-9 rounded-full px-4">
                <Download data-icon="inline-start" />
                {t("export.button")}
                <ChevronDown data-icon="inline-end" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>{t("range.lastDays", { days: range })}</DropdownMenuLabel>
              <DropdownMenuGroup>
                {exports.slice(0, 5).map((item) => (
                  <DropdownMenuItem key={item.label} onSelect={() => exportOne(item)}>{item.label}</DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>{t("export.allData")}</DropdownMenuLabel>
              <DropdownMenuGroup>
                {exports.slice(5).map((item) => (
                  <DropdownMenuItem key={item.label} onSelect={() => exportOne(item)} disabled={item.rows.length === 0}>{item.label}</DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </PageHeader>

        {!loading && live && !live.hasEvents && (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>{t("empty.title")}</AlertTitle>
            <AlertDescription>
              {t("empty.body")}
            </AlertDescription>
          </Alert>
        )}

        {loading && !live ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32 rounded-2xl" />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={ScanLine} label={t("metric.visits")} value={formatNumber(totals.scans)} change={totals.scansChange} hint={hint} spark={series.map((d) => d.scans)} info={t("info.visits")} />
            <Kpi icon={Users} label={t("metric.unique")} value={formatNumber(totals.unique)} change={totals.uniqueChange} hint={hint} spark={series.map((d) => d.unique)} info={t("info.unique")} />
            <Kpi icon={UserPlus} label={t("metric.saves")} value={formatNumber(totals.saves)} change={totals.savesChange} hint={hint} spark={series.map((d) => d.saves)} info={t("info.saves")} />
            <Kpi icon={MousePointerClick} label={t("metric.clicks")} value={formatNumber(totals.clicks)} change={totals.clicksChange} hint={hint} spark={series.map((d) => d.clicks)} info={t("info.clicks")} />
          </div>
        )}

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className={cn(PANEL, "lg:col-span-2")}>
            <CardHeader>
              <CardTitle className="text-base">{t("overTime.title")}</CardTitle>
              {totals.scans > 0 && (
                <CardDescription>
                  {t("overTime.summary", { day: day(best.date), count: formatNumber(best.scans) })}
                </CardDescription>
              )}
            </CardHeader>
            <CardContent className="flex flex-1 flex-col gap-4">
              <ScansChart data={series} series={["scans", "unique"]} className="h-72" labels={{ scans: t("metric.visits"), unique: t("metric.unique") }} dayOf={day} />
              <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t pt-4">
                <Figure label={t("overTime.average")} value={average.toFixed(1)} />
                <Figure label={t("metric.unique")} value={formatNumber(totals.unique)} />
                <Figure label={t("metric.returning")} value={formatNumber(totals.returning || 0)} />
              </dl>
            </CardContent>
            <CardFooter className="items-start gap-2.5 text-xs text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
              <p className="text-pretty">{t("info.offline")}</p>
            </CardFooter>
          </Card>

          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("sources.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <RankedBars
                unit={t("sources.unitVisits")}
                items={sources.map((row) => ({ key: row.key, label: row.label, value: row.visits, muted: row.key === "unknown" }))}
              />
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          <Card className={PANEL}>
            <CardHeader>
              <CardTitle className="text-base">{t("devices.title")}</CardTitle>
            </CardHeader>
            <CardContent>
              <DeviceDonut rows={devices} centerLabel={t("metric.visits")} nameOf={(name) => deviceLabel(name, t)} />
            </CardContent>
          </Card>

          <Card className={cn(PANEL, "lg:col-span-2")}>
            <CardHeader>
              <CardTitle className="text-base">{t("hours.title")}</CardTitle>
              <CardDescription>
                {peak.scans > 0 ? t("hours.busiest", { from: hourOf(peak.hour), to: hourOf(peak.hour + 1), zone }) : t("hours.none")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <HoursChart rows={hours} className="h-64" label={t("metric.visits")} hourOf={hourOf} rangeOf={(hour) => hourRangeText(hour, t, lang)} />
            </CardContent>
          </Card>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-3">
          <RecentScans scans={recentScans} className="lg:col-span-2" />

          <div className="flex flex-col gap-4">
            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("cities.title")}</CardTitle>
              </CardHeader>
              <CardContent>
                {cities.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">{t("cities.none")}</p>
                ) : (
                  <RankedBars numbered unit={t("sources.unitVisits")} items={cities.map((c) => ({ key: c.city, label: cityLabel(c.city, t), value: c.scans, muted: c.city === "Unknown" }))} />
                )}
              </CardContent>
            </Card>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-base">{t("links.title")}</CardTitle>
                <CardAction>
                  <Button variant="ghost" size="sm" className="rounded-full" asChild>
                    <Link to="/links">
                      {t("links.manage")}
                      <ArrowUpRight data-icon="inline-end" />
                    </Link>
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {rankedLinks.length === 0 ? (
                  <Empty className="border py-8">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Link2 aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>{t("links.emptyTitle")}</EmptyTitle>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button variant="outline" asChild><Link to="/links">{t("links.add")}</Link></Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  <RankedBars
                    unit={t("links.unitClicks")}
                    items={[
                      ...rankedLinks.map((link) => ({
                        key: link.id,
                        label: link.title,
                        value: link.clicks || 0,
                        icon: LINK_ICON[link.icon] || Link2,
                        muted: !link.active,
                        badge: link.active ? null : <Badge variant="outline">{t("links.hidden")}</Badge>,
                      })),
                      ...(removedLinkClicks > 0
                        ? [{ key: "removed", label: t("links.removed"), value: removedLinkClicks, icon: Link2, muted: true }]
                        : []),
                    ]}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </PageBody>
    </AppShell>
  );
};

/* A small labelled number under the chart. */
function Figure({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-sans text-base font-semibold tracking-tight tabular-nums">{value}</dd>
    </div>
  );
}

export default Analytics;
