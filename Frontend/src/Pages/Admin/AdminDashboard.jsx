import { useNewMessageCount } from "@/components/app/admin/message-counts";
import { adminPath } from "@/config/surface-routes"
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, ChartNoAxesCombined, CircleAlert, Eye, Package, RefreshCw, UserPlus } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import {
  AttentionStrip, MoneySummary, OrderPipeline, PlatformSnapshot, RecentOrders, TrendChart,
} from "@/components/app/admin/dashboard-parts";
import { Kpi, PageBody, PageHeader, PANEL } from "@/components/app/page";
import { formatPaisa } from "@/components/app/print/payment";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminAnalyticsApi } from "@/services/saasApi";
import { API_URL, getHeaders } from "../../config/api";

const RANGE = 30;
const number = (value) => (value || 0).toLocaleString("en-US");
// Whole rupees for an axis or a tooltip; the series arrives in paisa.
const rupees = (paisa) => formatPaisa(Math.round(paisa || 0));

/* The four trends the chart can show: which field of the daily series, and how to print it. */
const METRICS = [
  { id: "scans", label: "Visits", format: number },
  { id: "signups", label: "Sign-Ups", format: number },
  { id: "orders", label: "Orders", format: number },
  { id: "revenue", label: "Revenue", format: rupees },
];

const today = () =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kathmandu" }).format(new Date());

const AdminDashboard = () => {
  const [stats, setStats] = useState(null);
  const [trends, setTrends] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);
  const [metric, setMetric] = useState("scans");
  // Messages from the site's Contact page still marked New (the sidebar shows the same number).
  const newMessages = useNewMessageCount(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError("");
      // The trends are a second request: the page still shows its counts if that one fails.
      const [main, analytics] = await Promise.allSettled([
        fetch(`${API_URL}/admin/dashboard`, { headers: getHeaders() }).then(async (res) => {
          const result = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(result.message || "The dashboard could not be loaded.");
          return result.data;
        }),
        adminAnalyticsApi.get(RANGE),
      ]);
      if (cancelled) return;
      if (main.status === "fulfilled") setStats(main.value);
      else setError(main.reason?.message || "The dashboard could not be loaded.");
      setTrends(analytics.status === "fulfilled" ? analytics.value : null);
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [round]);

  const totals = trends?.totals;
  const series = trends?.series || [];
  const spark = (key) => (series.length > 1 ? series.map((day) => day[key] || 0) : undefined);
  const active = METRICS.find((m) => m.id === metric) || METRICS[0];
  const chartData = series.map((day) => ({ date: day.date, value: day[active.id] || 0 }));
  const compare = `vs the ${RANGE} days before`;

  const platform = stats ? [
    { label: "Accounts", value: number(stats.total_users), note: `${number(stats.active_users)} active`, to: adminPath("users") },
    { label: "Team Workspaces", value: number(stats.total_teams), to: adminPath("teams") },
    { label: "Contacts Captured", value: number(stats.total_contacts), to: adminPath("analytics") },
    { label: "Profile Visits", value: number(stats.total_scans), to: adminPath("analytics") },
    { label: "Active Coupons", value: number(stats.active_coupons), to: adminPath("coupons") },
    { label: "New Messages", value: number(newMessages), to: adminPath("messages") },
  ] : [];

  return (
    <AppShell admin title="Dashboard">
      <PageBody>
        <PageHeader
          eyebrow={today()}
          title="Overview"
          description="Platform activity, print orders, and pending items across QRCard."
        >
          <Button variant="secondary" className="h-10 rounded-full px-4" disabled={loading} onClick={() => setRound((r) => r + 1)}>
            <RefreshCw data-icon="inline-start" className={loading ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Dashboard Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {loading && !stats ? (
          <DashboardSkeleton />
        ) : stats && (
          <>
            <AttentionStrip counts={stats.needs_action} />

            {/* The last 30 days against the 30 before, from the same counts the Analytics page uses. */}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi
                icon={Banknote}
                label="Revenue, 30 Days"
                value={totals ? rupees(totals.revenue) : formatPaisa(stats.money?.paid_revenue_30_days?.amount || 0)}
                change={totals?.revenueChange}
                hint={totals ? compare : undefined}
                spark={spark("revenue")}
                info="Paid orders, incl. delivery and test-mode payments."
              />
              <Kpi
                icon={UserPlus}
                label="New Sign-Ups"
                value={totals ? number(totals.signups) : "—"}
                change={totals?.signupsChange}
                hint={totals ? compare : "Trend unavailable"}
                spark={spark("signups")}
              />
              <Kpi
                icon={Eye}
                label="Profile Visits"
                value={totals ? number(totals.scans) : "—"}
                change={totals?.scansChange}
                hint={totals ? `${number(totals.unique)} estimated unique visitors` : "Trend unavailable"}
                spark={spark("scans")}
                info="Excludes owners' own views and bots."
              />
              <Kpi
                icon={Package}
                label="Orders Placed"
                value={totals ? number(totals.orders) : "—"}
                change={totals?.ordersChange}
                hint={totals ? compare : "Trend unavailable"}
                spark={spark("orders")}
              />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <Card className={`${PANEL} xl:col-span-2`}>
                <CardHeader>
                  <CardTitle className="text-lg tracking-tight">Last 30 Days</CardTitle>
                  <CardAction>
                    <Button variant="ghost" size="sm" className="rounded-full" asChild>
                      <Link to={adminPath("analytics")}>
                        <ChartNoAxesCombined data-icon="inline-start" />
                        Analytics
                      </Link>
                    </Button>
                  </CardAction>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={metric}
                    onValueChange={(value) => { if (value) setMetric(value); }}
                    aria-label="Which trend to show"
                    className="flex-wrap justify-start"
                  >
                    {METRICS.map((m) => (
                      <ToggleGroupItem key={m.id} value={m.id} className="px-3">{m.label}</ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  {chartData.length > 1 ? (
                    <TrendChart data={chartData} label={active.label} format={active.format} />
                  ) : (
                    <p className="flex h-64 items-center justify-center rounded-xl border border-dashed text-sm text-muted-foreground">
                      The trend could not be loaded.
                    </p>
                  )}
                </CardContent>
              </Card>

              <OrderPipeline orders={stats.orders} />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <RecentOrders orders={stats.recent_orders || []} className="xl:col-span-2" />
              <div className="flex flex-col gap-4">
                <MoneySummary money={stats.money} />
                <PlatformSnapshot rows={platform} />
              </div>
            </div>
          </>
        )}
      </PageBody>
    </AppShell>
  );
};

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-8" role="status" aria-label="Loading the dashboard">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-3xl" />)}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Skeleton className="h-96 rounded-3xl xl:col-span-2" />
        <Skeleton className="h-96 rounded-3xl" />
      </div>
    </div>
  );
}

export default AdminDashboard;
