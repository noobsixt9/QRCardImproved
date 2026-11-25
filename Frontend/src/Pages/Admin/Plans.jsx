import { useState } from "react";
import { CircleAlert, ExternalLink, Globe, Layers, Plus, RefreshCw, Star, TriangleAlert, Users, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PeopleConfirm } from "@/components/app/admin/people-parts";
import { useLastValue } from "@/components/app/admin/people-use-last-value";
import { movedOrder } from "@/components/app/admin/plan-admin";
import { PlanCard } from "@/components/app/admin/plan-card";
import { PlanDialog } from "@/components/app/admin/plan-dialog";
import { PlanPurchases } from "@/components/app/admin/plan-purchases";
import { PlanReadiness } from "@/components/app/admin/plan-readiness";
import { PlanUsage } from "@/components/app/admin/plan-usage";
import { useAdminResource } from "@/components/app/admin/use-admin-resource";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { audienceOf, hasAnnualPrice } from "@/components/landing/pricing-plans";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminPlansApi } from "@/services/saasApi";

/** What the confirmation says for each action that needs one. */
function confirmText(ask) {
  if (!ask) return { title: "", description: "", confirm: "", destructive: false };
  const { plan } = ask;
  if (ask.kind === "default") {
    return {
      title: `Make ${plan.name} the Default Plan`,
      description: `Accounts without an active plan move to ${plan.name} now.`,
      confirm: "Make Default",
      destructive: false,
    };
  }
  if (ask.kind === "deactivate") {
    return {
      title: `Deactivate ${plan.name}`,
      description: plan.assigned_accounts > 0
        ? `Its ${plan.assigned_accounts} ${plan.assigned_accounts === 1 ? "account moves" : "accounts move"} to the default plan. Nothing is deleted.`
        : `${plan.name} ${plan.show_on_landing ? "is hidden from pricing" : "becomes inactive"}. Nothing is deleted.`,
      confirm: "Deactivate",
      destructive: true,
    };
  }
  return {
    title: `Delete ${plan.name}`,
    description: `${plan.name} is deleted permanently.`,
    confirm: "Delete Plan",
    destructive: true,
  };
}

/** Why a plan cannot be deleted, known before asking the server. */
function deleteBlocker(plan) {
  if (plan.is_default) return `${plan.name} is the default plan, and the default plan cannot be deleted. Make another plan the default first.`;
  if (plan.assigned_accounts > 0) {
    return `${plan.assigned_accounts} ${plan.assigned_accounts === 1 ? "account is" : "accounts are"} assigned to ${plan.name}. Move them to another plan first (open each account from Users & Profiles), or deactivate the plan instead: that stops new assignments and puts those accounts on the default plan.`;
  }
  return "";
}

/* One figure of the summary strip. */
function Stat({ icon: Icon, label, value, note }) {
  return (
    <div className={`${PANEL} flex min-w-0 items-center gap-3 rounded-2xl p-4`}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-signal">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-sans text-xl font-semibold tracking-tight tabular-nums">{value}</span>
        <span className="truncate text-xs text-muted-foreground" title={note || label}>{label}{note ? ` · ${note}` : ""}</span>
      </div>
    </div>
  );
}


/*
 * The admin panel's plans: the account plans people are on (limits, who is on them, who is using
 * the AI budget) and every entry of the landing page's pricing section, which is drawn from
 * this list. English only.
 */
const AdminPlans = () => {
  const { data, error, loading, reload } = useAdminResource(adminPlansApi.list, "plans");
  const [dialog, setDialog] = useState(null); // null | "new" | the plan being edited
  const [dialogRound, setDialogRound] = useState(0); // a fresh form each time the dialog opens
  const [ask, setAsk] = useState(null); // { kind: "default" | "deactivate" | "delete", plan }
  const [audience, setAudience] = useState("individuals"); // which tab of the pricing section is shown
  const [lang, setLang] = useState("en"); // which wording the cards show
  const [annual, setAnnual] = useState(false); // which price the cards show
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState(null); // { title, message }
  const shownDialog = useLastValue(dialog);
  const shownAsk = useLastValue(ask);
  const text = confirmText(shownAsk);

  const plans = data?.plans || [];
  // The same two tabs as the landing page: account plans and products, or team tiers.
  const shown = plans.filter((plan) => audienceOf(plan) === audience);
  const counts = { individuals: plans.filter((plan) => audienceOf(plan) === "individuals").length, teams: plans.filter((plan) => audienceOf(plan) === "teams").length };
  // The landing page highlights the middle card of the plans visitors can see on a tab.
  const listed = shown.filter((plan) => plan.show_on_landing && plan.is_active);
  const featuredId = listed[1]?.id;
  // A new entry belongs to the tab being looked at.
  const newKind = audience === "teams" ? "TEAM" : "ACCOUNT";

  const openDialog = (target) => {
    setDialogRound((current) => current + 1);
    setDialog(target);
  };

  const run = async (work, done, failedTitle) => {
    setBusy(true);
    setRefusal(null);
    try {
      await work();
      toast.success(done);
    } catch (err) {
      // The server's own words say why (the default plan, accounts still on the plan).
      setRefusal({ title: failedTitle, message: err.message });
    } finally {
      setBusy(false);
      reload();
    }
  };

  const confirm = () => {
    const { kind, plan } = ask;
    setAsk(null);
    if (kind === "default") run(() => adminPlansApi.setDefault(plan.id), `${plan.name} is now the default plan.`, "The Default Plan Was Not Changed");
    else if (kind === "deactivate") run(() => adminPlansApi.setActive(plan.id, false), `${plan.name} was deactivated.`, "The Plan Was Not Deactivated");
    else run(() => adminPlansApi.remove(plan.id), `${plan.name} was deleted.`, "The Plan Was Not Deleted");
  };

  const setActive = (plan, isActive) => {
    if (!isActive) setAsk({ kind: "deactivate", plan });
    else run(() => adminPlansApi.setActive(plan.id, true), `${plan.name} is active again.`, "The Plan Was Not Activated");
  };

  const askDelete = (plan) => {
    const blocker = deleteBlocker(plan);
    if (blocker) setRefusal({ title: `${plan.name} Cannot Be Deleted`, message: blocker });
    else setAsk({ kind: "delete", plan });
  };

  const createLandingPlans = () => run(
    () => adminPlansApi.createLandingPlans(),
    "The six landing page plans were created. The pricing section now reads from them.",
    "The Landing Page Plans Were Not Created",
  );

  // Swaps an entry with its neighbour on screen and saves the order of every entry.
  const move = (plan, step) => {
    const ids = movedOrder(plans, shown, plan.id, step);
    if (ids) run(() => adminPlansApi.reorder(ids), `${plan.name} was moved ${step < 0 ? "up" : "down"}.`, "The Order Was Not Saved");
  };

  return (
    <AppShell admin title="Plans">
      <PageBody>
        <PageHeader
          eyebrow="People"
          title="Plans"
          description="Configure account and team plans, pricing, feature limits, and purchases."
        >
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={reload}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
          <Button variant="secondary" className="h-10 rounded-full px-4" asChild>
            <a href="/#pricing" target="_blank" rel="noopener noreferrer" className="no-underline!">
              <ExternalLink data-icon="inline-start" />
              View Pricing Section
            </a>
          </Button>
          <Button className="h-10 rounded-full px-4" disabled={!data} onClick={() => openDialog("new")}>
            <Plus data-icon="inline-start" />
            New Entry
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Plans Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!data && loading ? (
          <div className="flex flex-col gap-6" role="status" aria-label="Loading plans">
            <Skeleton className="h-20 rounded-2xl" />
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Skeleton className="h-[30rem] rounded-3xl" />
              <Skeleton className="h-[30rem] rounded-3xl" />
              <Skeleton className="h-[30rem] rounded-3xl" />
            </div>
          </div>
        ) : data ? (
          <>
            {plans.length > 0 && (
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <Stat icon={Layers} label="Entries" value={plans.length} note={`${plans.filter((plan) => plan.is_active).length} active`} />
                <Stat icon={Globe} label="On the Landing Page" value={plans.filter((plan) => plan.show_on_landing && plan.is_active).length} />
                <Stat icon={Star} label="Default Plan" value={plans.find((plan) => plan.is_default)?.name || "None"} />
                <Stat
                  icon={Users}
                  label="Accounts on an Assigned Plan"
                  value={plans.filter((plan) => plan.kind === "ACCOUNT" && !plan.is_default).reduce((sum, plan) => sum + (plan.accounts || 0), 0).toLocaleString("en-US")}
                />
              </div>
            )}

            <PlanReadiness />

            {plans.length > 0 && !data.has_default && (
              <Alert>
                <TriangleAlert aria-hidden="true" />
                <AlertTitle>No Default Plan</AlertTitle>
                <AlertDescription>
                  {data.fallback_accounts.toLocaleString("en-US")} {data.fallback_accounts === 1 ? "account has" : "accounts have"} no plan and no limits. Set a default plan.
                </AlertDescription>
              </Alert>
            )}

            {refusal && (
              <Alert variant="destructive">
                <CircleAlert aria-hidden="true" />
                <AlertTitle>{refusal.title}</AlertTitle>
                <AlertDescription>
                  <p>{refusal.message}</p>
                  <Button type="button" variant="outline" size="sm" className="mt-3 rounded-full" onClick={() => setRefusal(null)}>Dismiss</Button>
                </AlertDescription>
              </Alert>
            )}

            {plans.length === 0 ? (
              <Empty className="border">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><Layers aria-hidden="true" /></EmptyMedia>
                  <EmptyTitle>No Plans Yet</EmptyTitle>
                  <EmptyDescription>Create the six landing page plans, or add your own.</EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center">
                  <Button className="h-10 rounded-full px-4" disabled={busy} onClick={createLandingPlans}>
                    {busy ? <Spinner data-icon="inline-start" /> : <Wand2 data-icon="inline-start" />}
                    Create the Landing Page Plans
                  </Button>
                  <Button variant="outline" className="h-10 rounded-full px-4" disabled={busy} onClick={() => openDialog("new")}>
                    <Plus data-icon="inline-start" />
                    New Entry
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <div className="flex flex-col gap-4">
                {/* The pricing section's own controls, centred as they are there. */}
                <div className="flex flex-col items-center gap-3">
                  <ToggleGroup type="single" variant="outline" spacing={0} value={audience} onValueChange={(value) => value && setAudience(value)} aria-label="Which plans to show">
                    <ToggleGroupItem value="individuals" className="px-4">
                      Individuals
                      <span className="text-xs text-muted-foreground tabular-nums">{counts.individuals}</span>
                    </ToggleGroupItem>
                    <ToggleGroupItem value="teams" className="px-4">
                      Teams &amp; Business
                      <span className="text-xs text-muted-foreground tabular-nums">{counts.teams}</span>
                    </ToggleGroupItem>
                  </ToggleGroup>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {shown.some(hasAnnualPrice) && (
                      <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={annual ? "annual" : "monthly"} onValueChange={(value) => value && setAnnual(value === "annual")} aria-label="Price shown on the cards">
                        <ToggleGroupItem value="monthly" className="px-3">Monthly</ToggleGroupItem>
                        <ToggleGroupItem value="annual" className="px-3">Annual</ToggleGroupItem>
                      </ToggleGroup>
                    )}
                    <ToggleGroup type="single" variant="outline" size="sm" spacing={0} value={lang} onValueChange={(value) => value && setLang(value)} aria-label="Language shown on the cards">
                      <ToggleGroupItem value="en" className="px-3">EN</ToggleGroupItem>
                      <ToggleGroupItem value="ne" className="px-3" aria-label="Nepali">ने</ToggleGroupItem>
                    </ToggleGroup>
                  </div>
                </div>

                {shown.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><Layers aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>{audience === "teams" ? "No Team Tiers Yet" : "No Plans Here Yet"}</EmptyTitle>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button variant="outline" className="h-10 rounded-full px-4" disabled={busy} onClick={() => openDialog("new")}>
                        <Plus data-icon="inline-start" />
                        New Entry
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  <div className="grid gap-x-4 gap-y-8 lg:grid-cols-3">
                    {shown.map((plan, index) => (
                      <PlanCard
                        key={plan.id}
                        plan={plan}
                        config={data.config}
                        lang={lang}
                        annual={annual}
                        featured={plan.id === featuredId}
                        busy={busy || loading}
                        canMove={{ up: index > 0, down: index < shown.length - 1 }}
                        onMove={move}
                        onEdit={openDialog}
                        onSetDefault={(target) => setAsk({ kind: "default", plan: target })}
                        onSetActive={setActive}
                        onDelete={askDelete}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            <PlanPurchases />

            <PlanUsage currentPeriod={data.period} />
          </>
        ) : null}
      </PageBody>

      <PlanDialog
        target={dialog}
        shown={shownDialog}
        round={dialogRound}
        kind={newKind}
        config={data?.config}
        onClose={() => setDialog(null)}
        onSaved={() => { setDialog(null); setRefusal(null); reload(); }}
      />

      <PeopleConfirm
        open={Boolean(ask)}
        onClose={() => setAsk(null)}
        onConfirm={confirm}
        title={text.title}
        description={text.description}
        confirmText={text.confirm}
        destructive={text.destructive}
      />
    </AppShell>
  );
};

export default AdminPlans;
