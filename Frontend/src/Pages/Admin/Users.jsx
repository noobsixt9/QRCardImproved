import { useMemo, useState } from "react";
import { VerifiedIcon } from "@/components/app/verified-icon"
import { useSearchParams } from "react-router-dom";
import { CircleAlert, Download, Gauge, Package, Plus, RefreshCw, UserCheck, Users, UserSearch } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { AddUserDialog } from "@/components/app/admin/add-user-dialog";
import { idFromParam } from "@/components/app/admin/admin-links";
import { saveBlob } from "@/components/app/admin/orders-desk";
import {
  PeopleConfirm, PeopleSkeleton, PeopleStat, PersonCell,
} from "@/components/app/admin/people-parts";
import { useLastValue } from "@/components/app/admin/people-use-last-value";
import { UserDetailSheet } from "@/components/app/admin/user-detail-sheet";
import { AudienceSummary, ExportUsersDialog, UserFilters, UsersPager } from "@/components/app/admin/user-filters";
import {
  apiFilters, CLEARED, count, EXPORT_MAX_ROWS, filtersFromParams, hasFilters, joinedDate, paramsFromFilters,
} from "@/components/app/admin/user-filters-rules";
import { useUserList } from "@/components/app/admin/user-filters-use-list";
import { initialsOf as initials, PROFILE_TYPES } from "@/components/app/admin/users-admin";
import { formatPaisa } from "@/components/app/print/payment";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { adminUserListApi, adminUsersApi } from "@/services/saasApi";
import { getAuthSession } from "../../utils/auth";
import { accountContact } from "@/components/app/auth/phone-format";

const displayName = (user) => user.full_name || user.username;

const statusTarget = (user) => ({ id: user.id, is_active: user.is_active, username: user.username });

const hasBadge = (user) => Boolean(user.verified_work || user.verified_student);

/* The words under a person's name on a phone, where the table's other columns are not shown. */
const workLine = (user) => [user.job_title, user.company].filter(Boolean).join(" · ");

function StatusBadges({ user }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge variant={user.is_active ? "outline" : "destructive"}>{user.is_active ? "Active" : "Deactivated"}</Badge>
      {user.role === "ADMIN" && <Badge>Admin</Badge>}
      {!user.is_verified && <Badge variant="secondary">Email Unverified</Badge>}
    </div>
  );
}

function RowActions({ user, ownId, onView, onToggle, compact = false }) {
  return (
    <div className={cn("flex gap-2", compact ? "justify-start" : "justify-end")}>
      <Button variant="outline" size="sm" className="rounded-full" aria-label={`View @${user.username}`} onClick={() => onView(user)}>
        View
      </Button>
      <Button
        variant={user.is_active ? "destructive" : "secondary"}
        size="sm"
        className="rounded-full"
        disabled={user.id === ownId}
        onClick={() => onToggle(statusTarget(user))}
      >
        {user.is_active ? "Deactivate" : "Reactivate"}
      </Button>
    </div>
  );
}

const AdminUsers = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  // The filters, the sort and the page live in the address, so a filtered view can be bookmarked.
  const filters = filtersFromParams(searchParams);
  const filtered = hasFilters(filters);
  const { users, meta, error, loading, loadedOnce, facets, facetsCurrent, facetsError, reload, applyAccount } = useUserList(filters);

  // The detail panel of one user (the row it was opened from), and the signed-in admin's own id.
  // A link from another admin page names the user in the address instead: /admin-users?user=<id>.
  const [viewTarget, setViewTarget] = useState(null);
  const linkedId = idFromParam(searchParams.get("user"));
  // One object for as long as the link and the list stay the same: the panel keys on it.
  const linkedTarget = useMemo(
    () => (linkedId ? users.find((user) => user.id === linkedId) || { id: linkedId } : null),
    [users, linkedId],
  );
  const closeDetail = () => {
    setViewTarget(null);
    if (searchParams.has("user")) setSearchParams(paramsFromFilters(filters), { replace: true });
  };
  const [ownId]                     = useState(() => getAuthSession()?.user?.id ?? null);

  // Deactivate/Reactivate confirm dialog, from a row
  const [confirmTarget, setConfirmTarget] = useState(null); // { id, is_active, username }
  const [showAddUser, setShowAddUser]     = useState(false);

  // The export: asked first, then made by the server for everything the filters match.
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting]   = useState(false);
  const [exportNote, setExportNote] = useState("");

  // Any change other than the page itself goes back to page 1.
  const changeFilters = (patch) => {
    const next = { ...filters, ...patch, page: patch.page ?? 1 };
    setSearchParams(paramsFromFilters(next), { replace: patch.page === undefined });
  };

  const accountChanged = (account) => {
    applyAccount(account);
    // The tiles and the Audience count accounts, so they are asked for again.
    reload();
  };

  // Called after the confirm dialog
  const handleConfirmToggle = async () => {
    const { id, is_active, username } = confirmTarget;
    setConfirmTarget(null);
    try {
      accountChanged(await adminUsersApi.setStatus(id, !is_active));
      toast.success(`The account of @${username} was ${is_active ? "deactivated" : "reactivated"}.`);
    } catch (err) {
      // For example the only active admin: the server says why.
      toast.error(err.message);
    }
  };

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const file = await adminUserListApi.exportCsv(apiFilters(filters));
      saveBlob(file.blob, file.filename);
      if (file.truncated) {
        setExportNote(`Exports hold the newest ${count(EXPORT_MAX_ROWS)} rows.`);
        toast.warning(`Exported ${count(file.rows)} of ${count(file.total)} users.`);
      } else {
        setExportNote("");
        toast.success(`Exported ${count(file.rows)} ${file.rows === 1 ? "user" : "users"}. The file contains personal details.`);
      }
      setExportOpen(false);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  // Keep dialog content in place while it animates closed
  const confirmed = useLastValue(confirmTarget);
  const totals = facets?.totals;
  const matching = meta?.total ?? 0;

  return (
    <AppShell admin title="Users & Profiles">
      <PageBody>
        <PageHeader
          eyebrow="People"
          title="Users & Profiles"
          description="Search, filter, verify, and manage user accounts and public profiles."
        >
          <Button variant="outline" className="h-10 rounded-full px-4" disabled={!loadedOnce || matching === 0} onClick={() => setExportOpen(true)}>
            <Download data-icon="inline-start" />
            Export
          </Button>
          <Button variant="secondary" className="h-10 rounded-full px-4" onClick={reload}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
          <Button className="h-10 rounded-full px-4" onClick={() => setShowAddUser(true)}>
            <Plus data-icon="inline-start" />
            Add User
          </Button>
        </PageHeader>

        {error && (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>Users Did Not Load</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {!loadedOnce && !error ? (
          <PeopleSkeleton label="Loading users" />
        ) : (
          <>
            {totals && (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <PeopleStat icon={Users}     label="Total Users"        value={count(totals.users)}                 note={`${count(totals.badged)} verified`} />
                <PeopleStat icon={UserCheck} label="Active Accounts"    value={count(totals.active)}                note={`${count(totals.deactivated)} deactivated`} />
                <PeopleStat icon={Gauge}     label="Average Completion" value={`${totals.average_completion}%`} />
                <PeopleStat icon={Package}   label="Total Orders"       value={count(totals.orders)} />
              </div>
            )}

            <Card className={PANEL}>
              <CardHeader>
                <CardTitle className="text-xl tracking-tight">
                  Accounts and Profiles ({count(matching)}{filtered && totals ? ` of ${count(totals.users)}` : ""})
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <UserFilters filters={filters} onChange={changeFilters} facets={facets} />

                <AudienceSummary facets={facets} error={facetsError} stale={!facetsCurrent} filtered={filtered} />

                {(exportNote || matching > EXPORT_MAX_ROWS) && (
                  <Alert>
                    <CircleAlert aria-hidden="true" />
                    <AlertTitle>Export Limit</AlertTitle>
                    <AlertDescription>
                      {exportNote || `Exports hold the newest ${count(EXPORT_MAX_ROWS)} rows.`}
                    </AlertDescription>
                  </Alert>
                )}

                {users.length === 0 ? (
                  <Empty className="border">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><UserSearch aria-hidden="true" /></EmptyMedia>
                      <EmptyTitle>{loading ? "Loading Users" : "No Users Found"}</EmptyTitle>
                      {!loading && matching > 0 && <EmptyDescription>Page {filters.page} does not exist.</EmptyDescription>}
                    </EmptyHeader>
                    {!loading && (matching > 0 || filtered) && (
                      <Button variant="outline" size="sm" onClick={() => changeFilters(matching > 0 ? { page: 1 } : CLEARED)}>
                        {matching > 0 ? "Go to the First Page" : "Clear All Filters"}
                      </Button>
                    )}
                  </Empty>
                ) : (
                  <div className={cn("flex flex-col gap-4 transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
                    {/* Phones: one card per user */}
                    <ul className="flex flex-col gap-3 md:hidden">
                      {users.map(user => (
                        <li key={user.id} className="flex flex-col gap-3 rounded-2xl border p-3">
                          <PersonCell
                            initials={initials(user.username)}
                            name={displayName(user)}
                            note={`@${user.username} · ${accountContact(user) || "No email"}`}
                            after={hasBadge(user) ? <VerifiedIcon className="size-4 shrink-0 text-signal" role="img" aria-hidden={undefined} aria-label="Verified badge" /> : null}
                          />
                          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                            <dt className="text-muted-foreground">Profession</dt>
                            <dd className="truncate">{user.job_title || "—"}</dd>
                            <dt className="text-muted-foreground">Company</dt>
                            <dd className="truncate">{user.company || "—"}</dd>
                            <dt className="text-muted-foreground">Plan</dt>
                            <dd className="truncate">{user.plan_name}</dd>
                            <dt className="text-muted-foreground">Joined</dt>
                            <dd>{joinedDate(user.created_at)}</dd>
                          </dl>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadges user={user} />
                            <Badge variant="outline">{PROFILE_TYPES[user.profile_type] || "Personal"}</Badge>
                          </div>
                          <RowActions user={user} ownId={ownId} onView={setViewTarget} onToggle={setConfirmTarget} compact />
                        </li>
                      ))}
                    </ul>

                    {/* Wider screens: the table */}
                    <div className="hidden md:block">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>User</TableHead>
                            <TableHead className="hidden lg:table-cell">Profession</TableHead>
                            <TableHead className="hidden lg:table-cell">Company</TableHead>
                            <TableHead className="hidden xl:table-cell">Plan</TableHead>
                            <TableHead className="hidden xl:table-cell">Type</TableHead>
                            <TableHead>Status</TableHead>
                            <TableHead className="hidden 2xl:table-cell">Activity</TableHead>
                            <TableHead className="hidden xl:table-cell">Joined</TableHead>
                            <TableHead className="text-right">Action</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {users.map(user => (
                            <TableRow key={user.id}>
                              <TableCell className="max-w-56 xl:max-w-64">
                                <PersonCell
                                  initials={initials(user.username)}
                                  name={displayName(user)}
                                  note={`@${user.username} · ${accountContact(user) || "No email"}`}
                                  after={hasBadge(user) ? <VerifiedIcon className="size-4 shrink-0 text-signal" role="img" aria-hidden={undefined} aria-label="Verified badge" /> : null}
                                />
                                {/* Until the Profession and Company columns appear */}
                                {workLine(user) && <p className="mt-1 truncate pl-11 text-xs text-muted-foreground lg:hidden">{workLine(user)}</p>}
                              </TableCell>
                              <TableCell className="hidden max-w-40 truncate lg:table-cell">{user.job_title || <span className="text-muted-foreground">—</span>}</TableCell>
                              <TableCell className="hidden max-w-40 truncate lg:table-cell">{user.company || <span className="text-muted-foreground">—</span>}</TableCell>
                              <TableCell className="hidden xl:table-cell">
                                <Badge variant={user.plan_is_own ? "secondary" : "outline"}>{user.plan_name}</Badge>
                              </TableCell>
                              <TableCell className="hidden xl:table-cell">
                                <Badge variant="outline">{PROFILE_TYPES[user.profile_type] || "Personal"}</Badge>
                              </TableCell>
                              <TableCell><StatusBadges user={user} /></TableCell>
                              <TableCell className="hidden 2xl:table-cell">
                                <div className="flex flex-col text-xs tabular-nums">
                                  <span className="font-medium text-foreground">{count(user.scan_count)} visits · {count(user.order_count)} {user.order_count === 1 ? "order" : "orders"}</span>
                                  <span className="text-muted-foreground">
                                    {user.profile_completion || 0}% complete · {user.credit_balance > 0 ? `${formatPaisa(user.credit_balance)} credit` : "no credit"}
                                  </span>
                                </div>
                              </TableCell>
                              <TableCell className="hidden text-xs whitespace-nowrap text-muted-foreground xl:table-cell">{joinedDate(user.created_at)}</TableCell>
                              <TableCell>
                                <RowActions user={user} ownId={ownId} onView={setViewTarget} onToggle={setConfirmTarget} />
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                )}

                <UsersPager meta={meta} loading={loading} onPage={(page) => changeFilters({ page })} />
              </CardContent>
            </Card>
          </>
        )}
      </PageBody>

      <UserDetailSheet
        target={viewTarget || linkedTarget}
        ownId={ownId}
        onClose={closeDetail}
        onAccountChanged={accountChanged}
      />

      <AddUserDialog
        open={showAddUser}
        onOpenChange={setShowAddUser}
        onCreated={() => { setShowAddUser(false); reload(); }}
      />

      <ExportUsersDialog
        open={exportOpen}
        total={matching}
        exporting={exporting}
        onConfirm={exportCsv}
        onClose={() => setExportOpen(false)}
      />

      {/* ── Deactivate / Reactivate Confirm ── */}
      <PeopleConfirm
        open={!!confirmTarget}
        onClose={() => setConfirmTarget(null)}
        onConfirm={handleConfirmToggle}
        title={confirmed?.is_active ? "Deactivate Account" : "Reactivate Account"}
        description={confirmed?.is_active
          ? `@${confirmed?.username} is signed out and their profile stops opening. Nothing is deleted.`
          : `@${confirmed?.username} can sign in again.`}
        confirmText={confirmed?.is_active ? "Deactivate Account" : "Reactivate Account"}
        destructive={!!confirmed?.is_active}
      />
    </AppShell>
  );
};

export default AdminUsers;
