import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { teamCardTarget } from "@/components/app/teams/team-plan";
import { openOn } from "@/config/surfaces";
import { ArrowRight, CircleAlert } from "lucide-react";
import { LanguageSwitch } from "@/components/app/language-switch";
import { planCheckoutPath, usableMethods } from "@/components/app/plans/purchase";
import { Logo } from "@/components/landing/primitives";
import { PlanCatalog } from "@/components/app/plans/plan-catalog";
import { planText } from "@/components/landing/pricing-plans";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlansText } from "@/i18n/use-plans-text";
import { cn } from "@/lib/utils";
import { planPurchasesApi, plansApi } from "@/services/saasApi";
import { answerPlanChoice } from "@/components/app/auth/finish-sign-in";
import { afterPlanChoice, takeNext } from "@/lib/after-signup";

/*
 * The first page of a new account: choose a plan. The sign-in pages send an account here for
 * as long as the server says it has not answered (`needs_plan_choice`); choosing Free, skipping
 * or going on to pay is the answer, saved on the account, so it is asked once.
 *
 * Every plan the landing page's pricing section lists is here, under the same two tabs
 * (Individuals, Teams & Business). Free needs nothing more; an account plan on sale leads to
 * its checkout on Plans & Billing; a pay-per-order product (printed cards) starts on Free and
 * is paid for when ordering; a team plan on sale leads to the Teams page, where the team is
 * created and the plan is bought per member (an enterprise plan leads to the contact page). Plans not on sale yet are shown, marked, and cannot be chosen. Skipping is the
 * same as choosing Free: every account starts on the default plan.
 */
const Welcome = () => {
  const navigate = useNavigate();
  const { t, isNepali } = usePlansText();
  const [state, setState] = useState({ status: "loading", plans: [], purchasable: [], enforced: false, canPay: true });

  useEffect(() => {
    let cancelled = false;
    // The public list says what each plan is; the quote says which can be bought today.
    Promise.allSettled([plansApi.public(), planPurchasesApi.quote()]).then(([list, quote]) => {
      if (cancelled) return;
      if (list.status !== "fulfilled") {
        setState({ status: "error", plans: [], purchasable: [], enforced: false, canPay: true });
        return;
      }
      const all = Array.isArray(list.value) ? list.value : list.value?.plans || [];
      setState({
        status: "ready",
        plans: all,
        purchasable: quote.status === "fulfilled" ? (quote.value?.plans || []).map((plan) => plan.key) : [],
        enforced: quote.status === "fulfilled" ? Boolean(quote.value?.enforced) : false,
        // Is any payment method set up on the server? Without one a paid plan cannot be chosen here.
        canPay: quote.status === "fulfilled" ? usableMethods(quote.value?.methods).length > 0 : true,
      });
    });
    return () => { cancelled = true; };
  }, []);

  // Free or skipped: on to wherever they were heading before signing in (a team invitation,
  // a card to save), else the dashboard.
  const goOn = () => {
    answerPlanChoice();
    navigate(afterPlanChoice(takeNext()), { replace: true });
  };
  const choose = (plan) => {
    // A team plan: the team is made first; the plan itself is arranged with QRCard.
    if (plan.kind === "TEAM") { answerPlanChoice(); takeNext(); const team = teamCardTarget(plan); openOn(team.surface, team.path, navigate, { replace: true }); return; }
    if (!state.purchasable.includes(plan.key)) { goOn(); return; }
    // Going to pay is an answer too. The checkout is the destination now.
    answerPlanChoice();
    takeNext();
    navigate(planCheckoutPath(plan.key), { replace: true });
  };

  const actionOf = (plan) => {
    const onClick = () => choose(plan);
    if (plan.billing === "FREE") return { label: t("welcome.chooseFree"), onClick, primary: true, highlight: true, badge: t("welcome.startHere") };
    // Printed cards are paid for per order: the account itself starts on Free.
    if (plan.kind === "PRODUCT") return { label: t("welcome.chooseFree"), note: t("welcome.printNote"), onClick: goOn };
    // On sale: the Teams page with its checkout (the team is created first). Enterprise: the contact page.
    if (plan.kind === "TEAM") { const team = teamCardTarget(plan); return { label: t(team.labelKey), note: team.noteKey ? t(team.noteKey) : undefined, primary: team.primary, onClick }; }
    if (!state.purchasable.includes(plan.key)) return { label: t("welcome.notYet"), disabled: true };
    // On sale, but there is no way to pay yet: said here instead of at a checkout that cannot finish.
    if (!state.canPay) return { label: t("welcome.notYet"), note: t("limit.noPayment.short"), disabled: true };
    return { label: t("welcome.choosePaid", { plan: planText(plan, isNepali).name }), onClick };
  };

  return (
    <div className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased">
      <header className="flex items-center justify-between gap-3 px-5 py-4 sm:px-8">
        <Logo className="text-lg" />
        <LanguageSwitch />
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12">
        <div className="flex max-w-2xl flex-col gap-3">
          <p className="text-sm font-medium text-signal">{t("welcome.eyebrow")}</p>
          <h1 className={cn("font-sans text-3xl font-medium tracking-tight sm:text-4xl", isNepali && "leading-snug")}>{t("welcome.title")}</h1>
          <p className="text-base leading-relaxed text-pretty text-muted-foreground">{t("welcome.description")}</p>
        </div>

        {state.status === "error" && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{t("welcome.errorTitle")}</AlertTitle>
            <AlertDescription>{t("welcome.errorBody")}</AlertDescription>
          </Alert>
        )}

        {state.status === "ready" && !state.enforced && state.purchasable.length > 0 && (
          <Alert>
            <CircleAlert aria-hidden="true" />
            <AlertTitle>{t("welcome.testingTitle")}</AlertTitle>
            <AlertDescription>{t("welcome.testingBody")}</AlertDescription>
          </Alert>
        )}

        {state.status === "loading" ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" role="status" aria-label={t("welcome.loading")}>
            <Skeleton className="h-96 rounded-3xl" />
            <Skeleton className="h-96 rounded-3xl" />
            <Skeleton className="h-96 rounded-3xl max-xl:hidden" />
          </div>
        ) : state.plans.length > 0 && (
          <PlanCatalog plans={state.plans} actionOf={actionOf} />
        )}

        <div className="flex flex-col items-center gap-2 text-center">
          <Button type="button" variant="ghost" className="rounded-full" onClick={goOn}>
            {t("welcome.skip")}
            <ArrowRight data-icon="inline-end" />
          </Button>
        </div>
      </main>
    </div>
  );
};

export default Welcome;
