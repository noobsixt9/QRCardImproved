import { useState } from "react";
import { Building2, CircleAlert, Crown, RefreshCw, SearchX, Sprout, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { PeopleSkeleton, PeopleStat, PeopleToolbar } from "@/components/app/admin/people-parts";
import { TeamDetailSheet } from "@/components/app/admin/team-detail-sheet";
import { seatLine, TEAM_PLAN_STATE, teamPlanName } from "@/components/app/admin/team-plan-admin";
import { loadTeams, ownerName, PLAN_FILTERS, PLAN_LABELS, seatSummary, useDebounced } from "@/components/app/admin/teams-admin";
import { useAdminResource } from "@/components/app/admin/use-admin-resource";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { formatDate } from "@/components/app/print/order-status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/* The admin panel's team workspaces: find a team, see its members and bulk orders, change its plan. English only. */
const AdminTeams = () => {
  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState("all");
  // The page belongs to one search: typing or filtering starts again at page 1.
  const [paging, setPaging] = useState({ scope: "|all", page: 1 });
  const [viewTarget, setViewTarget] = useState(null);

  const search = useDebounced(query.trim());
  const scope = `${search}|${plan}`;
  const page = paging.scope === scope ? paging.page : 1;
  const { data, error, loading, reload, setData } = useAdminResource(loadTeams, `${page}|${plan}|${search}`, { keepPrevious: true });

  const teams = data?.items || [];
  const totals = data?.totals;
  const meta = data?.meta;
  const filtered = Boolean(search) || plan !== "all";

  // After a plan change in the panel: the row and the tiles follow without another request.
  const applyTeam = (team) => {
    if (!data) return;
    const before = data.items.find((item) => item.id === team.id);
    const byPlan = { ...data.totals.by_plan };
    if (before && before.plan !== team.plan) {
      byPlan[before.plan] = Math.max(0, (byPlan[before.plan] || 0) - 1);
      byPlan[team.plan] = (byPlan[team.plan] || 0) + 1;
    }
    setData({
      ...data,
      items: data.items.map((item) => (item.id === team.id ? { ...item, plan: team.plan, team_plan: team.team_plan, seats: team.seats, order_count: team.order_count } : item)),
      totals: { ...data.totals, by_plan: byPlan },
    });
  };

  return (
    <AppShell admin title="Teams">
      <PageBody>
        <PageHeader
          eyebrow="People"
          title="Teams"
          description="Manage team workspaces, seat limits, and team plan assignments."
        >
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={reload}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Teams Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!data && loading ? (
          <PeopleSkeleton label="Loading teams" />
        ) : data ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <PeopleStat icon={Building2} label="Total Teams" value={totals.teams} />
              <PeopleStat icon={Sprout} label="Starter" value={totals.by_plan.STARTER} />
              <PeopleStat icon={TrendingUp} label="Growth" value={totals.by_plan.GROWTH} />
              <PeopleStat icon={Crown} label="Enterprise" value={totals.by_plan.ENTERPRISE} />
            </div>

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">Team Workspaces</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <PeopleToolbar
                  query={query}
                  onQueryChange={setQuery}
                  placeholder="Search by team name, owner name, username or email"
                  filter={plan}
                  onFilterChange={setPlan}
                  filters={PLAN_FILTERS}
                />

                {teams.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">{filtered ? <SearchX aria-hidden="true" /> : <Building2 aria-hidden="true" />}</EmptyMedia>
                      <EmptyTitle>{filtered ? "No Teams Found" : "No Teams Yet"}</EmptyTitle>
                      {filtered && <EmptyDescription>Try a different search or plan filter.</EmptyDescription>}
                    </EmptyHeader>
                  </Empty>
                ) : (
                  <Table className={cn(loading && "opacity-60")} aria-busy={loading}>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Team</TableHead>
                        <TableHead className="hidden md:table-cell">Owner</TableHead>
                        <TableHead>Team Plan</TableHead>
                        <TableHead className="hidden lg:table-cell">Members</TableHead>
                        <TableHead className="hidden lg:table-cell">Team Orders</TableHead>
                        <TableHead className="hidden xl:table-cell">Created</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {teams.map((team) => (
                        <TableRow key={team.id}>
                          <TableCell className="max-w-40 sm:max-w-64">
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate font-medium">{team.name}</span>
                              {/* On a phone the owner and seats sit under the name, so the row fits. */}
                              <span className="truncate text-xs text-muted-foreground md:hidden">{ownerName(team.owner)}</span>
                              <span className="truncate text-xs text-muted-foreground lg:hidden">{team.seats.total} seats</span>
                            </div>
                          </TableCell>
                          <TableCell className="hidden max-w-56 md:table-cell">
                            <div className="flex min-w-0 flex-col">
                              <span className="truncate">{ownerName(team.owner)}</span>
                              <span className="truncate text-xs text-muted-foreground">{team.owner?.email || team.owner?.phone || "—"}</span>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex min-w-0 flex-col items-start gap-1">
                              <Badge variant={(TEAM_PLAN_STATE[team.team_plan?.state] || TEAM_PLAN_STATE.none).variant}>
                                {team.team_plan?.state === "lapsed" ? `${teamPlanName(team.team_plan)} · Ended` : teamPlanName(team.team_plan)}
                              </Badge>
                              <span className="text-xs text-muted-foreground tabular-nums">{seatLine(team.team_plan)}</span>
                              <span className="text-xs text-muted-foreground">Label: {PLAN_LABELS[team.plan] || team.plan}</span>
                            </div>
                          </TableCell>
                          <TableCell className="hidden text-xs text-muted-foreground lg:table-cell">{seatSummary(team.seats)}</TableCell>
                          <TableCell className="hidden tabular-nums lg:table-cell">{team.order_count}</TableCell>
                          <TableCell className="hidden text-xs text-muted-foreground xl:table-cell">{formatDate(team.created_at)}</TableCell>
                          <TableCell>
                            <div className="flex justify-end">
                              <Button variant="outline" size="sm" className="rounded-full" aria-label={`View ${team.name}`} onClick={() => setViewTarget(team)}>
                                View
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}

                {meta && meta.totalPages > 1 && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-muted-foreground tabular-nums">Page {meta.page} of {meta.totalPages} · {meta.total} teams</span>
                    <div className="flex gap-2">
                      <Button variant="outline" size="sm" className="rounded-full" disabled={loading || meta.page <= 1} onClick={() => setPaging({ scope, page: meta.page - 1 })}>Previous</Button>
                      <Button variant="outline" size="sm" className="rounded-full" disabled={loading || meta.page >= meta.totalPages} onClick={() => setPaging({ scope, page: meta.page + 1 })}>Next</Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </PageBody>

      <TeamDetailSheet target={viewTarget} onClose={() => setViewTarget(null)} onChanged={applyTeam} />
    </AppShell>
  );
};

export default AdminTeams;
