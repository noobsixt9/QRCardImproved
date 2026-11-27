import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell } from "@/components/app/app-shell";
import { CircleAlert } from "lucide-react";
import { DashboardView } from "@/components/app/dashboard-view";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { API_URL, getHeaders } from "../../config/api";
import { cachedFetch, CACHE } from "../../utils/cache";
import { analyticsApi, profileSaasApi } from "@/services/saasApi";
import { dueFollowUps } from "@/components/app/alerts/follow-ups";
import { useContacts } from "@/data/store";
import { useShellText } from "@/i18n/use-shell-text";

const Dashboard = () => {
  const navigate = useNavigate();
  const { t } = useShellText();
  const [range, setRange] = useState(30);
  const latestRangeRequest = useRef(0);
  const [data, setData] = useState({ user: null, profile: null, qr: null, orders: [], analytics: null });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  // Fetched on its own so a missing endpoint never holds up or breaks the dashboard.
  const [printedCard, setPrintedCard] = useState(null);
  const [contacts] = useContacts();
  const [now] = useState(() => Date.now());
  const followUps = useMemo(() => dueFollowUps(contacts, now), [contacts, now]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!localStorage.getItem("token")) { navigate("/login", { replace: true }); return; }
      try {
        const headers = getHeaders();
        const [user, profile, qr, orders, analytics] = await Promise.all([
          cachedFetch(CACHE.ME,      `${API_URL}/auth/me`, { headers }),
          cachedFetch(CACHE.PROFILE, `${API_URL}/profile`, { headers }),
          cachedFetch(CACHE.QR,      `${API_URL}/qr`,      { headers }),
          cachedFetch(CACHE.ORDERS,  `${API_URL}/orders`,  { headers }),
          analyticsApi.get(30).catch(() => null),
        ]);
        if (cancelled) return;
        setData((previous) => ({
          user,
          profile: profile?.profile || profile,
          qr,
          orders: Array.isArray(orders) ? orders : orders?.orders || [],
          analytics: latestRangeRequest.current === 0 ? analytics : previous.analytics,
        }));
      } catch (error) {
        console.error("Dashboard fetch error:", error.message);
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    if (localStorage.getItem("token")) {
      profileSaasApi.printedCard().then((card) => { if (!cancelled) setPrintedCard(card); }).catch(() => {});
    }
    return () => { cancelled = true; };
  }, [navigate]);

  const handleRangeChange = (nextRange) => {
    const requestId = ++latestRangeRequest.current;
    setRange(nextRange);
    analyticsApi.get(nextRange).then((analytics) => {
      if (requestId === latestRangeRequest.current) setData((prev) => ({ ...prev, analytics }));
    }).catch(() => {});
  };

  return (
    <AppShell title={t("nav.dashboard")}>
      <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
        {failed && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{t("dashboard.loadFailedTitle")}</AlertTitle>
            <AlertDescription>{t("dashboard.loadFailedBody")}</AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => window.location.reload()}>{t("dashboard.reload")}</Button>
            </AlertAction>
          </Alert>
        )}
        <DashboardView {...data} range={range} onRangeChange={handleRangeChange} live loading={loading} printedCard={printedCard} followUps={followUps} />
      </div>
    </AppShell>
  );
};

export default Dashboard;
