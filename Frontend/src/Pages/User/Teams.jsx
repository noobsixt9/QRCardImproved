import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Crown, Search, Upload, UserCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { Kpi, PageBody, PageHeader, PANEL } from "@/components/app/page";
import { BrandLock } from "@/components/app/teams/brand-lock";
import { CreateTeam } from "@/components/app/teams/create-team";
import { IdCheckPanel } from "@/components/app/teams/id-check-panel";
import { AddMemberDialog, BulkImportDialog, InviteLinksDialog } from "@/components/app/teams/member-dialogs";
import { MemberView } from "@/components/app/teams/member-view";
import { MembersTable } from "@/components/app/teams/members-table";
import { PlanTab } from "@/components/app/teams/plan-tab";
import { TeamOrder } from "@/components/app/teams/team-order";
import { TeamDashboard } from "@/components/app/teams/team-dashboard";
import { planWords } from "@/components/app/plans/purchase";
import { isPlanKey } from "@/components/app/teams/team-plan";
import { TeamPlanBanner } from "@/components/app/teams/team-plan-parts";
import { JOINED, cardUrl, copyText, inviteUrl, statusKey } from "@/components/app/teams/team-utils";
import { useTeamPlan } from "@/components/app/teams/use-team-plan";
import { useTeamActionErrorText } from "@/components/app/teams/use-team-plan-text";
import { useTeamMembership } from "@/components/app/teams/use-team-membership";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useShellText } from "@/i18n/use-shell-text";
import { usePlansText } from "@/i18n/use-plans-text";
import { useIdcheckText } from "@/i18n/use-idcheck-text";
import { useTeamsText } from "@/i18n/use-teams-text";
import { teamsApi } from "@/services/saasApi";

/**
 * The Teams page. One of three things, by who is looking:
 *   - the owner of a team: members, Brand Lock and the team's plan (seats, expiry, buying);
 *   - a member of someone else's team: what the team controls, its plan read-only, and Leave Team;
 *   - anyone else: the form that creates a team.
 * /team?plan=KEY opens the checkout of that team plan, after the team is created when there is none;
 * /team?tab=plan opens the Team Plan tab (where the payment return page leads).
 */
const Teams = () => {
  const { t } = useTeamsText();
  const { t: idText } = useIdcheckText();
  const { t: shellText } = useShellText();
  const { t: planText, isNepali } = usePlansText();
  const errorText = useTeamActionErrorText();
  const [searchParams, setSearchParams] = useSearchParams();
  // The team plan named in the address: kept until its checkout has been opened once.
  const [askedPlan, setAskedPlan] = useState(() => { const key = String(searchParams.get("plan") || "").toUpperCase(); return isPlanKey(key) ? key : ""; });
  const [tab, setTab] = useState(askedPlan || searchParams.get("tab") === "plan" ? "plan" : "directory");
  const { membership, loading: membershipLoading, reload: reloadMembership } = useTeamMembership();

  // `round` is bumped to load the owner's team again.
  const [state, setState] = useState({ team: null, loaded: false, failed: false, round: 0 });
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  // Invitation tokens handed to this page (the server returns each once), by member id.
  const [inviteLinks, setInviteLinks] = useState({});
  const [linksResult, setLinksResult] = useState(null);
  const [busyId, setBusyId] = useState("");
  const [switchingOff, setSwitchingOff] = useState(null);
  const [removing, setRemoving] = useState(null);

  useEffect(() => {
    let alive = true;
    teamsApi
      .get()
      .then((team) => { if (alive) setState((s) => ({ ...s, team: team || null, loaded: true, failed: false })); })
      .catch(() => { if (alive) setState((s) => ({ ...s, loaded: true, failed: true })); });
    return () => { alive = false; };
  }, [state.round]);

  const team = state.team;
  const teamPlan = useTeamPlan(team?.id || "");
  const reloadTeamPlan = teamPlan.reload;
  // The address has done its job: a reload should not open the checkout again.
  const onAsked = useCallback(() => { setAskedPlan(""); setSearchParams({}, { replace: true }); }, [setSearchParams]);
  const setTeam = (next) => setState((s) => ({ ...s, team: typeof next === "function" ? next(s.team) : next }));
  const replaceMember = (member) =>
    setTeam((prev) => (prev ? { ...prev, members: prev.members.map((m) => (m.id === member.id ? member : m)) } : prev));

  const members = useMemo(() => team?.members || [], [team]);
  const filteredMembers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      [m.name, m.email, m.job_title, t(`role.${m.role}`), t(statusKey(m)), m.card_username]
        .some((field) => String(field || "").toLowerCase().includes(q)));
  }, [members, query, t]);

  const activeCount = members.filter((m) => m.status === "ACTIVE").length;
  const pendingCount = members.filter((m) => m.status === "INVITED").length;
  const peopleCount = members.filter((m) => JOINED.includes(m.status) || m.status === "INVITED").length;
  const planView = teamPlan.view;
  const seatLimit = planView?.seats.limit ?? null;
  const planName = planView?.plan ? planWords(planView.plan, isNepali).name : planText("teamplan.none.name");

  const copy = async (value, doneKey) => {
    if (await copyText(value)) toast.success(t(doneKey));
    else toast.error(t("members.copyFailed"));
  };

  const rememberLinks = (invited) =>
    setInviteLinks((prev) => ({ ...prev, ...Object.fromEntries(invited.map((person) => [person.id, person.token])) }));

  const onInvited = ({ member, invite_token, email_sent }) => {
    setTeam((prev) => ({ ...prev, members: [...prev.members.filter((m) => m.id !== member.id), member] }));
    reloadTeamPlan();
    const invited = [{ id: member.id, name: member.name, email: member.email, token: invite_token }];
    rememberLinks(invited);
    setLinksResult({ invited, emailSent: email_sent });
  };

  const onImported = (result) => {
    setTeam(result.team);
    const invited = (result.invited || []).map((person) => ({ id: person.member_id, name: person.name, email: person.email, token: person.invite_token }));
    rememberLinks(invited);
    const noSeat = (result.skipped || []).filter((person) => person.reason === "SEAT_LIMIT").length;
    setLinksResult({ invited, emailConfigured: result.email_configured, skipped: (result.skipped || []).length - noSeat, noSeat, seatLimit: result.seat_limit });
    reloadTeamPlan();
  };

  const resend = async (member) => {
    try {
      setBusyId(member.id);
      onInvited(await teamsApi.resendInvite(team.id, member.id));
      toast.success(t("members.resent", { name: member.name }));
    } catch (err) {
      toast.error(errorText(err, "members.resendFailed"));
    } finally {
      setBusyId("");
    }
  };

  const setCardActive = async (member, on) => {
    try {
      setBusyId(member.id);
      replaceMember(await teamsApi.updateMember(team.id, member.id, { status: on ? "ACTIVE" : "DEACTIVATED" }));
      toast.success(t(on ? "members.reactivated" : "members.deactivated", { name: member.name }));
      reloadTeamPlan();
    } catch (err) {
      toast.error(errorText(err, "members.updateFailed"));
    } finally {
      setBusyId("");
      setSwitchingOff(null);
    }
  };

  const remove = async (member) => {
    try {
      setBusyId(member.id);
      await teamsApi.removeMember(team.id, member.id);
      setTeam((prev) => ({ ...prev, members: prev.members.filter((m) => m.id !== member.id) }));
      toast.success(t("members.removed", { name: member.name }));
      reloadTeamPlan();
    } catch (err) {
      toast.error(errorText(err, "members.removeFailed"));
    } finally {
      setBusyId("");
      setRemoving(null);
    }
  };

  const loading = !state.loaded || membershipLoading;
  // A member of someone else's team. The owner's own membership row is not this view.
  const memberOnly = !team && membership && !membership.is_owner ? membership : null;

  return (
    <AppShell title={shellText("nav.teams")}>
      <PageBody>
        <PageHeader
          eyebrow={t("page.eyebrow")}
          title={team ? team.name : memberOnly ? t("member.title") : t("page.title")}
          description={t(team ? "page.descriptionOwner" : memberOnly ? "page.descriptionMember" : "page.descriptionNew")}
        >
          {team && (
            <>
              <Button variant="outline" className="h-9 rounded-full px-4" onClick={() => setBulkOpen(true)}>
                <Upload data-icon="inline-start" />
                {t("members.bulk")}
              </Button>
              <Button className="h-9 rounded-full px-4" onClick={() => setAddOpen(true)}>
                <UserPlus data-icon="inline-start" />
                {t("members.add")}
              </Button>
            </>
          )}
        </PageHeader>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-3" role="status" aria-label={t("page.loading")}>
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}
          </div>
        ) : state.failed ? (
          <Alert variant="destructive">
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              {t("page.loadFailed")}
              <Button variant="outline" size="sm" className="rounded-full" onClick={() => setState((s) => ({ ...s, loaded: false, round: s.round + 1 }))}>
                {t("page.retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : memberOnly ? (
          <MemberView membership={memberOnly} onLeft={reloadMembership} />
        ) : !team ? (
          <CreateTeam onCreated={(created) => { setTeam(created); reloadMembership(); }} />
        ) : (
          <>
            <TeamPlanBanner view={planView} onOpen={() => setTab("plan")} />

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi icon={Users} label={t("kpi.seats")} value={peopleCount} hint={!planView ? "" : seatLimit === null ? planText("teamplan.kpi.noCap") : planText("teamplan.kpi.seats", { used: planView.seats.used, limit: seatLimit })} />
              <Kpi icon={UserCheck} label={t("kpi.active")} value={activeCount} />
              <Kpi icon={UserPlus} label={t("kpi.pending")} value={pendingCount} />
              <Kpi icon={Crown} label={t("kpi.plan")} value={planView ? planName : "—"} hint={planView ? planText(`teamplan.kpi.${planView.state}`) : ""} />
            </div>

            <TeamOrder team={team} />

            <Tabs value={tab} onValueChange={setTab} className="gap-5">
              <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit sm:max-w-full">
                <TabsTrigger value="directory">{t("tab.directory", { count: members.length })}</TabsTrigger>
                <TabsTrigger value="dashboard">{t("tab.dashboard")}</TabsTrigger>
                <TabsTrigger value="brand">{t("tab.brand")}</TabsTrigger>
                <TabsTrigger value="plan">{t("tab.plan")}</TabsTrigger>
                {/* Verified Staff / student IDs: its text is the `idcheck` namespace. */}
                <TabsTrigger value="idcheck">{idText("tab.title")}</TabsTrigger>
              </TabsList>

              <TabsContent value="directory">
                <Card className={PANEL}>
                  <CardHeader>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <CardTitle className="text-base">{t("members.title")}</CardTitle>
                      <InputGroup className="h-9 sm:max-w-xs">
                        <InputGroupAddon><Search /></InputGroupAddon>
                        <InputGroupInput
                          placeholder={t("members.search")}
                          aria-label={t("members.search")}
                          value={query}
                          onChange={(e) => setQuery(e.target.value)}
                        />
                      </InputGroup>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {filteredMembers.length === 0 ? (
                      <Empty className="border py-10">
                        <EmptyHeader>
                          <EmptyMedia variant="icon"><Users /></EmptyMedia>
                          <EmptyTitle>{t("members.emptyTitle")}</EmptyTitle>
                          <EmptyDescription>{t("members.emptyBody")}</EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      <MembersTable
                        team={team}
                        members={filteredMembers}
                        inviteLinks={inviteLinks}
                        busyId={busyId}
                        onToggle={(member, on) => (on ? setCardActive(member, true) : setSwitchingOff(member))}
                        onCopyCard={(member) => copy(cardUrl(member.card_username), "members.cardCopied")}
                        onCopyInvite={(member) => copy(inviteUrl(inviteLinks[member.id]), "members.inviteCopied")}
                        onResend={resend}
                        onRemove={setRemoving}
                      />
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="dashboard">
                <TeamDashboard team={team} />
              </TabsContent>

              <TabsContent value="brand">
                <BrandLock key={team.id} team={team} onChange={setTeam} />
              </TabsContent>

              <TabsContent value="idcheck">
                <IdCheckPanel teamId={team.id} />
              </TabsContent>

              <TabsContent value="plan">
                <PlanTab team={team} plan={teamPlan} ask={askedPlan} onAsked={onAsked} />
              </TabsContent>
            </Tabs>
          </>
        )}
      </PageBody>

      {team && (
        <>
          <AddMemberDialog open={addOpen} onOpenChange={setAddOpen} teamId={team.id} onInvited={onInvited} />
          <BulkImportDialog open={bulkOpen} onOpenChange={setBulkOpen} teamId={team.id} onImported={onImported} />
          <InviteLinksDialog result={linksResult} onClose={() => setLinksResult(null)} />

          <AlertDialog open={Boolean(switchingOff)} onOpenChange={(open) => { if (!open) setSwitchingOff(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("deactivate.title", { name: switchingOff?.name })}</AlertDialogTitle>
                <AlertDialogDescription>{t("deactivate.body", { name: switchingOff?.name })}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={Boolean(busyId)}
                  onClick={(event) => { event.preventDefault(); if (switchingOff) setCardActive(switchingOff, false); }}
                >
                  {t("deactivate.confirm")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("removeDialog.title", { name: removing?.name })}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t(removing?.has_account ? "removeDialog.bodyJoined" : "removeDialog.bodyInvited", { name: removing?.name })}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  disabled={Boolean(busyId)}
                  onClick={(event) => { event.preventDefault(); if (removing) remove(removing); }}
                >
                  {t("removeDialog.confirm")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </AppShell>
  );
};

export default Teams;
