import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CircleAlert, CircleCheck, CircleX, Clock, CreditCard, Package, RefreshCw, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PANEL } from "@/components/app/page";
import { shortId } from "@/components/app/print/order-status";
import { refreshPlan } from "@/components/app/plans/plan-store";
import { planDate } from "@/components/app/plans/use-plan-limit";
import { purchaseLine } from "@/components/app/teams/team-plan";
import { formatPaisa, methodLabelKey, openProviderPage, startPayment } from "@/components/app/print/payment";
import { TestModeBadge } from "@/components/app/print/payment-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { usePlansText } from "@/i18n/use-plans-text";
import { usePrintErrorText, usePrintText } from "@/i18n/use-print-text";
import { cn } from "@/lib/utils";
import { paymentsApi, planPurchasesApi } from "@/services/saasApi";

const PROVIDERS = { esewa: "ESEWA", khalti: "KHALTI" };

/* What each ending looks like. The title and description are text keys in the `print` namespace. */
const VIEWS = {
  PAID: {
    icon: CircleCheck,
    tone: "bg-signal/15 text-signal",
    titleKey: "return.paid.title",
    descriptionKey: "return.paid.body",
  },
  FAILED: {
    icon: CircleX,
    tone: "bg-destructive/10 text-destructive",
    titleKey: "return.failed.title",
    descriptionKey: "return.failed.body",
  },
  PENDING: {
    icon: Clock,
    tone: "bg-muted text-foreground",
    titleKey: "return.pending.title",
    descriptionKey: "return.pending.body",
  },
};

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-6 py-2.5">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

/**
 * Where eSewa and Khalti send the customer back to:
 *   /payment/esewa/success/:reference?data=…   /payment/esewa/failure/:reference
 *   /payment/khalti/return/:reference?pidx=…
 * Nothing in the address is believed. It is handed to the server, which asks the
 * provider, and this page shows what the server answers.
 *
 * The same addresses serve both things that are paid online: a print order and a plan
 * purchase. The server's answer says which (`target`), and carries `order` or `purchase`.
 */
const PaymentReturn = () => {
  const { provider: providerSlug, outcome: returnedAs, reference } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t, isNepali } = usePrintText();
  const errorText = usePrintErrorText();
  const { t: plansText } = usePlansText();
  const provider = PROVIDERS[providerSlug] || null;
  // Read once: the address is cleaned after the first check.
  const [returned] = useState(() => ({ data: searchParams.get("data"), pidx: searchParams.get("pidx") }));

  const [state, setState] = useState({ phase: "checking", result: null, error: null });
  const [retrying, setRetrying] = useState(false);

  /* Asks the server what became of this payment. `first` uses what the provider sent back with the browser. */
  const check = useCallback(async (first) => {
    // An address that names no provider we know is shown as not found, without asking.
    if (!provider) return;
    try {
      let result;
      if (first && provider === "ESEWA" && returnedAs === "success" && returned.data) {
        result = await paymentsApi.verifyEsewa(reference, returned.data);
      } else if (first && provider === "KHALTI" && returned.pidx) {
        result = await paymentsApi.verifyKhalti(reference, returned.pidx);
      } else {
        result = await paymentsApi.recheck({ reference, ...(first && returnedAs === "failure" ? { abandoned: true } : {}) });
      }
      setState({ phase: "done", result, error: null });
      // A plan that has just become active: everything that shows the account's plan reads it again.
      if (result?.target === "PLAN_PURCHASE" && result.outcome === "PAID") refreshPlan();
    } catch (err) {
      setState((prev) => ({ phase: "error", result: prev.result, error: { message: err.message, status: err.status } }));
    }
  }, [provider, returnedAs, reference, returned]);

  useEffect(() => {
    let live = true;
    check(true).then(() => {
      // The provider's answer is no longer needed in the address or the browser history.
      if (live && window.location.search) navigate(window.location.pathname, { replace: true });
    });
    return () => { live = false; };
  }, [check, navigate]);

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setRetrying(false); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  const checkAgain = async () => {
    setState((prev) => ({ ...prev, phase: "checking" }));
    await check(false);
  };

  const phase = provider ? state.phase : "error";
  const error = provider ? state.error : { status: 404 };
  const result = state.result;
  const order = result?.order;
  // Set instead of `order` when the payment was for a plan purchase.
  const purchase = result?.target === "PLAN_PURCHASE" ? result.purchase : null;
  const payment = result?.payment;
  const providerKey = methodLabelKey(payment?.provider || provider);
  const providerName = providerKey ? t(providerKey) : "—";

  const tryAgain = async () => {
    if ((!order?.id && !purchase?.id) || !provider || retrying) return;
    setRetrying(true);
    try {
      if (purchase) openProviderPage(provider, await planPurchasesApi.startPayment(purchase.id, provider));
      else await startPayment(order.id, provider);
    } catch (err) {
      toast.error(errorText(err, "error.paymentNotStarted"));
      setRetrying(false);
    }
  };

  const checking = phase === "checking";
  // The provider could not be reached: the payment may well have gone through.
  const unreachable = phase === "error" && (error?.status === 502 || error?.status === 503 || !error?.status);
  const view = phase === "done" ? VIEWS[result?.outcome] || VIEWS.PENDING : unreachable ? VIEWS.PENDING : null;
  const Icon = view?.icon || CircleAlert;
  // The server answers in English only, so Nepali shows the page's own wording for each ending.
  const planView = purchase ? { PAID: "return.paid", FAILED: "return.failed", PENDING: "return.pending" }[result?.outcome] || "return.pending" : "";
  // A team plan purchase is named with its seats (teams/team-plan.js).
  const teamLine = purchase?.team_id ? purchaseLine({ ...purchase, plan: { name: purchase.plan_name } }) : null;
  const purchaseMonths = purchase ? (purchase.months === 1 ? plansText("buy.months.one") : plansText("buy.months.many", { count: purchase.months })) : "";
  const viewTitle = !view ? ""
    : purchase && result?.outcome === "PAID" && purchase.ends_at
      ? (purchase.team_id ? plansText("teamplan.return.paid.title") : plansText("return.paid.title", { plan: purchase.plan_name, date: planDate(purchase.ends_at, isNepali) }))
    : t(view.titleKey);
  const viewDescription = !view ? ""
    : phase === "error" ? errorText(error, "return.unreachable")
    : purchase && result?.outcome === "PAID" ? ""
    : purchase ? (isNepali ? plansText(`${planView}.body`) : result?.message || plansText(`${planView}.body`))
    : isNepali ? t(view.descriptionKey) : result?.message || t(view.descriptionKey);

  return (
    <AppShell title={t("return.title")}>
      <PageBody className="max-w-xl">
        <Card className={PANEL}>
          {checking && !result ? (
            <>
              <CardHeader className="items-center text-center" role="status">
                <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted"><Spinner className="size-5" /></span>
                <CardTitle className="text-xl">{t("return.checking.title")}</CardTitle>
                <CardDescription>{t("return.checking.body", { provider: providerName })}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <Skeleton className="h-5 w-full" />
                <Skeleton className="h-5 w-2/3" />
              </CardContent>
            </>
          ) : view ? (
            <>
              <CardHeader className="items-center text-center">
                <span className={cn("mx-auto flex size-12 items-center justify-center rounded-full", view.tone)}>
                  <Icon className="size-6" aria-hidden="true" />
                </span>
                <CardTitle className="flex flex-wrap items-center justify-center gap-2 text-xl">
                  {viewTitle}
                  {payment?.test_mode && <TestModeBadge localized />}
                </CardTitle>
                {viewDescription && (
                  <CardDescription className="text-pretty">
                    {viewDescription}
                  </CardDescription>
                )}
              </CardHeader>
              {purchase && (
                <CardContent>
                  <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4">
                    <Row label={plansText("history.plan")}>{teamLine ? plansText(teamLine.key, teamLine.values) : `${purchase.plan_name} · ${purchaseMonths}`}</Row>
                    {result?.outcome === "PAID" && purchase.starts_at && purchase.ends_at && (
                      <Row label={plansText("return.period")}>{plansText("history.period", { from: planDate(purchase.starts_at, isNepali), to: planDate(purchase.ends_at, isNepali) })}</Row>
                    )}
                    <Row label={result?.outcome === "PAID" ? t("return.amountPaid") : t("return.amountDue")}>
                      <span className="tabular-nums">{formatPaisa(payment?.amount ?? purchase.amount)}</span>
                    </Row>
                    <Row label={t("return.method")}>{providerName}</Row>
                    {result?.outcome === "PAID" && payment?.provider_ref && (
                      <Row label={t("return.providerReference", { provider: providerName })}><span className="font-mono text-xs">{payment.provider_ref}</span></Row>
                    )}
                    {payment?.reference && <Row label={t("return.reference")}><span className="font-mono text-xs">{payment.reference}</span></Row>}
                  </dl>
                  {payment?.test_mode && (
                    <p className="mt-3 text-center text-xs text-pretty text-muted-foreground">
                      {t("return.testMode", { provider: providerName })}
                    </p>
                  )}
                </CardContent>
              )}
              {order && (
                <CardContent>
                  <dl className="flex flex-col divide-y rounded-xl bg-muted/50 px-4">
                    <Row label={t("return.order")}><span className="font-mono">{shortId(order.id)}</span></Row>
                    <Row label={result?.outcome === "PAID" ? t("return.amountPaid") : t("return.amountDue")}>
                      <span className="tabular-nums">{formatPaisa(payment?.amount ?? order.total_amount)}</span>
                    </Row>
                    <Row label={t("return.method")}>{providerName}</Row>
                    {result?.outcome === "PAID" && payment?.provider_ref && (
                      <Row label={t("return.providerReference", { provider: providerName })}><span className="font-mono text-xs">{payment.provider_ref}</span></Row>
                    )}
                    {payment?.reference && <Row label={t("return.reference")}><span className="font-mono text-xs">{payment.reference}</span></Row>}
                  </dl>
                  {payment?.test_mode && (
                    <p className="mt-3 text-center text-xs text-pretty text-muted-foreground">
                      {t("return.testMode", { provider: providerName })}
                    </p>
                  )}
                </CardContent>
              )}
              <CardFooter className="flex-col items-stretch gap-2 sm:flex-row sm:justify-center">
                {view === VIEWS.PENDING && (
                  <Button type="button" className="h-9 rounded-full px-4" disabled={checking} onClick={checkAgain}>
                    {checking ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
                    {checking ? t("return.checkingButton") : t("return.checkAgain")}
                  </Button>
                )}
                {view === VIEWS.FAILED && ((order?.payment_status === "UNPAID" && order?.status !== "CANCELLED") || purchase?.status === "PENDING") && (
                  <Button type="button" className="h-9 rounded-full px-4" disabled={retrying} onClick={tryAgain}>
                    {retrying ? <Spinner data-icon="inline-start" /> : <RotateCcw data-icon="inline-start" />}
                    {retrying ? t("return.opening", { provider: providerName }) : t("return.tryAgain")}
                  </Button>
                )}
                {purchase ? (
                  <Button variant={view === VIEWS.PAID ? "default" : "outline"} className="h-9 rounded-full px-4" asChild>
                    {/* A team plan purchase is finished, resumed and receipted on the Teams page. */}
                    <Link to={purchase.team_id ? "/team?tab=plan" : "/plans"}>
                      <CreditCard data-icon="inline-start" />
                      {purchase.team_id ? plansText("teamplan.return.back") : plansText("return.backToPlans")}
                    </Link>
                  </Button>
                ) : (
                  <Button variant={view === VIEWS.PAID ? "default" : "outline"} className="h-9 rounded-full px-4" asChild>
                    <Link to="/orders">
                      <Package data-icon="inline-start" />
                      {t("return.viewOrders")}
                    </Link>
                  </Button>
                )}
              </CardFooter>
            </>
          ) : (
            <>
              <CardHeader className="items-center text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
                  <CircleAlert className="size-6" aria-hidden="true" />
                </span>
                <CardTitle className="text-xl">{error?.status === 404 ? t("return.notFound.title") : t("return.unverified.title")}</CardTitle>
                <CardDescription className="text-pretty">
                  {error?.status === 404
                    ? t("return.notFound.body")
                    : t("return.unverified.body")}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Alert>
                  <CircleAlert aria-hidden="true" />
                  <AlertTitle>{t("return.safe.title")}</AlertTitle>
                  <AlertDescription>
                    {t("return.safe.body")}
                  </AlertDescription>
                </Alert>
              </CardContent>
              {/* What this payment was for is not known here, so both places are offered. */}
              <CardFooter className="flex-col items-stretch gap-2 sm:flex-row sm:justify-center">
                <Button className="h-9 rounded-full px-4" asChild>
                  <Link to="/orders">
                    <Package data-icon="inline-start" />
                    {t("return.viewOrders")}
                  </Link>
                </Button>
                <Button variant="outline" className="h-9 rounded-full px-4" asChild>
                  <Link to="/plans">
                    <CreditCard data-icon="inline-start" />
                    {plansText("return.backToPlans")}
                  </Link>
                </Button>
              </CardFooter>
            </>
          )}
        </Card>
      </PageBody>
    </AppShell>
  );
};

export default PaymentReturn;
