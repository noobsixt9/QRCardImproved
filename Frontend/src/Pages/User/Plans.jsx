import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowUpCircle, CircleAlert, Columns3, FlaskConical, Info, Layers, WalletCards } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader } from "@/components/app/page";
import { refreshPlan } from "@/components/app/plans/plan-store";
import { compareTable, hasComparison } from "@/components/app/plans/plan-compare";
import { PlanCompareTable } from "@/components/app/plans/plan-compare-table";
import { isRenewQuery, planFromQuery, purchaseState, renewTerm, usableMethods } from "@/components/app/plans/purchase";
import { EndPlanNow, RenewalBanner } from "@/components/app/plans/plan-renewal";
import { PurchaseDialog } from "@/components/app/plans/purchase-dialog";
import { downloadPurchaseReceipt } from "@/components/app/plans/purchase-files";
import { PlanCatalog } from "@/components/app/plans/plan-catalog";
import { PendingPurchase, PlanOfferCard, PurchaseHistory } from "@/components/app/plans/purchase-parts";
import { PurchaseSlipDialog } from "@/components/app/plans/purchase-slip";
import { teamCardTarget } from "@/components/app/teams/team-plan";
import { YourPlanCard } from "@/components/app/plans/your-plan-card";
import { openProviderPage } from "@/components/app/print/payment";
import { openOn } from "@/config/surfaces";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlansErrorText, usePlansText } from "@/i18n/use-plans-text";
import { planPurchasesApi, plansApi } from "@/services/saasApi";

// The public list is what the landing page shows; without it the page still lists what can be bought.
const load = () => Promise.all([planPurchasesApi.quote(), planPurchasesApi.list(), plansApi.public().catch(() => null)])
  .then(([quote, purchases, list]) => ({ quote, purchases, catalog: Array.isArray(list) ? list : list?.plans || [], compareConfig: list?.config || null }));

/**
 * Plans & Billing: the plan the account is on, the plans on sale with what each includes, the
 * purchase that is waiting for its payment, and the purchases made so far with their receipts.
 * Every amount comes from the server. There is no automatic renewal, and the page says plainly
 * when plan limits are not being applied yet.
 */
const Plans = () => {
  const { t, isNepali, containerProps } = usePlansText();
  const errorText = usePlansErrorText();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [state, setState] = useState({ status: "loading", quote: null, purchases: [], catalog: [], compareConfig: null, error: null });
  const [buying, setBuying] = useState(null); // the plan in the checkout
  const [lastBuying, setLastBuying] = useState(null); // kept while the checkout closes
  const [startMonths, setStartMonths] = useState(null); // the term the checkout opens on (a renewal: the one last paid for)
  const [slipOpen, setSlipOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(""); // "" | "pay" | "check" | "cancel"
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [notOnSale, setNotOnSale] = useState("");
  // The plan named in the address is opened once, when the first answer arrives.
  const asked = useRef(searchParams.get("plan"));
  // `?plan=KEY&renew=1` (the reminder emails): the same checkout, opened on the term last paid for.
  const renewAsked = useRef(isRenewQuery(searchParams.get("renew")));
  const checkedOnce = useRef(false);

  const reload = useCallback(() => load()
    .then((data) => { setState({ status: "ready", ...data, error: null }); return data; })
    .catch((err) => { setState((prev) => ({ ...prev, status: prev.quote ? "ready" : "error", error: { message: err.message, status: err.status } })); return null; }), []);

  const openCheckout = (plan, months = null) => { setStartMonths(months); setLastBuying(plan); setBuying(plan); };

  useEffect(() => {
    let live = true;
    reload().then(async (data) => {
      if (!live || !data) return;
      // An online payment that was started and never came back: ask the provider once.
      if (!checkedOnce.current && data.quote.pending && purchaseState(data.quote.pending) === "CONFIRMING") {
        checkedOnce.current = true;
        const result = await planPurchasesApi.recheck(data.quote.pending.id).catch(() => null);
        if (live && result) { await reload(); if (result.outcome === "PAID") refreshPlan(); }
        return;
      }
      const wanted = asked.current;
      asked.current = null;
      if (!wanted) return;
      // The address has done its job: a reload should not open the checkout again.
      setSearchParams({}, { replace: true });
      const plan = planFromQuery(data.quote.plans, wanted);
      if (!plan) setNotOnSale(String(wanted).slice(0, 24));
      // With no payment method set up the checkout would be a dead end: the page says why instead.
      else if (!data.quote.pending && plan.relation !== "indefinite" && usableMethods(data.quote.methods).length > 0) openCheckout(plan, renewAsked.current ? renewTerm(plan, data.purchases)?.months ?? null : null);
    });
    return () => { live = false; };
  }, [reload, setSearchParams]);

  const { quote, purchases, catalog, compareConfig } = state;
  // No payment method is set up on the server: nothing can be bought, and the buttons say so.
  const noPayment = Boolean(quote) && usableMethods(quote.methods).length === 0;

  // What each card of the plan list does here. A plan on sale opens its checkout.
  const actionOf = (plan) => {
    const offer = quote.plans.find((item) => item.key === plan.key);
    const mine = quote.current.key === plan.key;
    // A team plan on sale opens its checkout on the Teams page; an enterprise one leads to the contact page.
    if (plan.kind === "TEAM") { const team = teamCardTarget(plan); return { label: t(team.labelKey), note: team.noteKey ? t(team.noteKey) : undefined, primary: team.primary, onClick: () => { setUpgradeOpen(false); openOn(team.surface, team.path, navigate); } }; }
    if (plan.kind === "PRODUCT") return { label: t("billing.orderPrints"), note: t("billing.orderPrintsNote"), onClick: () => { setUpgradeOpen(false); navigate("/printing-order"); } };
    if (offer) {
      const blocked = noPayment ? t("limit.noPayment.short") : pending ? t("offer.blockedPending") : offer.relation === "indefinite" ? t("offer.forever") : "";
      return {
        label: offer.relation === "extend" ? t("offer.extend") : t("billing.upgradeTo", { plan: offer.name || plan.name }),
        note: blocked || undefined, disabled: Boolean(blocked), onClick: () => { setUpgradeOpen(false); openCheckout(offer); },
        primary: true, highlight: mine, badge: mine ? t("offer.current") : undefined,
      };
    }
    if (mine || plan.billing === "FREE") return { label: mine ? t("offer.current") : t("billing.included"), disabled: true, highlight: mine, badge: mine ? t("offer.current") : undefined };
    return { label: t("welcome.notYet"), disabled: true };
  };
  const pending = quote?.pending || null;
  const bank = quote?.methods.find((method) => method.id === "BANK_TRANSFER") || null;

  const onStarted = (_purchase, { openSlip }) => {
    setBuying(null);
    reload().then(() => { if (openSlip) setSlipOpen(true); });
  };

  const pay = async () => {
    if (!pending || busy) return;
    setBusy("pay");
    try {
      const provider = pending.payment_method;
      openProviderPage(provider, await planPurchasesApi.startPayment(pending.id, provider));
      // The browser is leaving for the provider's page.
    } catch (err) {
      toast.error(errorText(err, "error.paymentNotStarted"));
      setBusy("");
      reload().then((data) => { if (data && !data.quote.pending) refreshPlan(); });
    }
  };

  const check = async () => {
    if (!pending || busy) return;
    setBusy("check");
    try {
      const result = await planPurchasesApi.recheck(pending.id);
      if (result.outcome === "PAID") { toast.success(t("pending.paidToast")); refreshPlan(); }
      else toast.message(isNepali ? t("pending.notYet") : result.message || t("pending.notYet"));
    } catch (err) {
      toast.error(errorText(err, "error.checkFailed"));
    } finally {
      await reload();
      setBusy("");
    }
  };

  const cancel = async () => {
    if (!pending || busy) return;
    setConfirmCancel(false);
    setBusy("cancel");
    try {
      await planPurchasesApi.cancel(pending.id);
      toast.success(t("pending.cancelledToast"));
    } catch (err) {
      toast.error(errorText(err, "error.cancelFailed"));
    } finally {
      const data = await reload();
      // Cancelling asks the provider first: the purchase may turn out to have been paid.
      if (data && !data.quote.pending) refreshPlan();
      setBusy("");
    }
  };

  const receipt = async (purchase) => {
    setDownloading(purchase.id);
    try {
      await downloadPurchaseReceipt(purchase.id);
    } catch (err) {
      toast.error(errorText(err, "error.receipt"));
    } finally {
      setDownloading("");
    }
  };

  // The browser's Back button can bring this page back as it was left, still "opening".
  useEffect(() => {
    const onShow = (event) => { if (event.persisted) setBusy(""); };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  return (
    <AppShell title={t("billing.title")}>
      <PageBody>
        <div {...containerProps()} className="flex flex-col gap-6">
          <PageHeader title={t("billing.title")} description={t("billing.description")}>
            {/* Every plan, in a window of its own; choosing one that is on sale goes on to its checkout. */}
            {quote && (
              <Button type="button" className="h-10 rounded-full px-5" onClick={() => setUpgradeOpen(true)}>
                <ArrowUpCircle data-icon="inline-start" />
                {t("billing.upgradeAccount")}
              </Button>
            )}
          </PageHeader>

          {state.status === "loading" && (
            <div className="flex flex-col gap-4" role="status" aria-label={t("billing.loading")}>
              <Skeleton className="h-24 rounded-2xl" />
              <div className="grid gap-4 lg:grid-cols-3">
                <Skeleton className="h-96 rounded-2xl" />
                <Skeleton className="h-96 rounded-2xl" />
                <Skeleton className="h-96 rounded-2xl" />
              </div>
            </div>
          )}

          {state.error && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>{t("billing.loadFailed.title")}</AlertTitle>
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                {errorText(state.error, "billing.loadFailed.body")}
                <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={reload}>{t("card.retry")}</Button>
              </AlertDescription>
            </Alert>
          )}

          {quote && (
            <>
              {!quote.enforced && (
                <Alert>
                  <FlaskConical aria-hidden="true" />
                  <AlertTitle>{t("billing.notEnforced.title")}</AlertTitle>
                  <AlertDescription>{t("billing.notEnforced.body")}</AlertDescription>
                </Alert>
              )}

              {/* Plans are on sale but there is no way to pay for one: said here, not found out at checkout. */}
              {noPayment && quote.plans.length > 0 && !pending && (
                <Alert>
                  <WalletCards aria-hidden="true" />
                  <AlertTitle>{t("limit.noPayment.title")}</AlertTitle>
                  <AlertDescription>{t("limit.noPayment.body")}</AlertDescription>
                </Alert>
              )}

              {notOnSale && (
                <Alert>
                  <Info aria-hidden="true" />
                  <AlertTitle>{t("billing.notOnSale.title", { plan: notOnSale })}</AlertTitle>
                  <AlertDescription>{t("billing.notOnSale.body")}</AlertDescription>
                </Alert>
              )}

              {/* "Your plan ends on …" with Renew inside the reminder window; "it ended on …" afterwards. */}
              <RenewalBanner
                renewal={quote.renewal}
                blocked={pending ? t("offer.blockedPending") : noPayment ? t("limit.noPayment.short") : ""}
                onRenew={(key) => { const plan = planFromQuery(quote.plans, key); if (plan) openCheckout(plan, renewTerm(plan, purchases)?.months ?? null); }}
              />

              {pending && (
                <PendingPurchase
                  purchase={pending}
                  busy={busy}
                  onPay={pay}
                  onCheck={check}
                  onSlip={() => setSlipOpen(true)}
                  onCancel={() => setConfirmCancel(true)}
                />
              )}

              <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
                <div className="flex flex-col gap-4">
                  <YourPlanCard billingLink={false} />
                  <EndPlanNow current={quote.current} blocked={pending ? t("offer.blockedPending") : ""} onEnded={reload} />
                </div>
                <PurchaseHistory purchases={purchases} downloading={downloading} onReceipt={receipt} />
              </div>
            </>
          )}
        </div>
      </PageBody>

      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent {...containerProps()} aria-describedby={undefined} className="max-h-[92svh] overflow-y-auto sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle>{t("billing.upgrade.title")}</DialogTitle>
          </DialogHeader>
          {quote && (catalog.length > 0 ? (
            <PlanCatalog
              plans={catalog}
              actionOf={actionOf}
              below={(audience) => (
                <div className="flex flex-col items-center gap-4">
                  {audience === "individuals" && hasComparison(compareTable(catalog, compareConfig, audience)) && (
                    <Button type="button" variant="outline" className="rounded-full" aria-expanded={comparing} onClick={() => setComparing((open) => !open)}>
                      <Columns3 data-icon="inline-start" />
                      {t(comparing ? "compare.hide" : "compare.show")}
                    </Button>
                  )}
                  {(comparing || audience === "teams") && (
                    <PlanCompareTable className="w-full" plans={catalog} config={compareConfig} audience={audience} currentKey={quote.current.key} stickyClassName="bg-popover" />
                  )}
                </div>
              )}
            />
          ) : quote.plans.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Layers aria-hidden="true" /></EmptyMedia>
                <EmptyTitle>{t("billing.none.title")}</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {quote.plans.map((plan) => (
                <PlanOfferCard key={plan.id} plan={plan} config={quote.config} current={quote.current} blocked={noPayment ? t("limit.noPayment.short") : pending ? t("offer.blockedPending") : ""} onBuy={(chosen) => { setUpgradeOpen(false); openCheckout(chosen); }} />
              ))}
            </div>
          ))}
        </DialogContent>
      </Dialog>

      <PurchaseDialog plan={buying} shown={lastBuying} quote={quote} startMonths={startMonths} onOpenChange={(open) => { if (!open) setBuying(null); }} onStarted={onStarted} />

      <PurchaseSlipDialog
        purchase={slipOpen && pending ? pending : null}
        shown={pending}
        bank={bank}
        onOpenChange={(open) => { if (!open) setSlipOpen(false); }}
        onUploaded={() => { reload(); }}
      />

      <AlertDialog open={confirmCancel} onOpenChange={(open) => { if (!open) setConfirmCancel(false); }}>
        <AlertDialogContent {...containerProps()}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pending.cancelConfirm.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pending.cancelConfirm.body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("pending.cancelConfirm.keep")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={cancel}>{t("pending.cancel")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
};

export default Plans;
