import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleAlert, Download, FilterX, RefreshCw, ScrollText, Search } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { idFromParam } from "@/components/app/admin/admin-links";
import { ALL, EMPTY_FILTERS, EXPORT_MAX_ROWS, actionLabel, actorName, exportQuery, formatWhen, isFiltered, listQuery, targetLabel } from "@/components/app/admin/audit-admin";
import { ActionBadge, AuditDetailSheet } from "@/components/app/admin/audit-detail-sheet";
import { saveBlob } from "@/components/app/admin/orders-desk";
import { useAdminResource } from "@/components/app/admin/use-admin-resource";
import { usePanelOpener } from "@/components/app/admin/use-panel-opener";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminAuditApi } from "@/services/saasApi";

/*
 * Audit Log: every change an admin made and every export or download, newest first.
 * English only. Read-only: there is nothing on this page, or on the server, that edits or
 * removes a line.
 *
 * One line's panel is named in the page address (/admin-audit-log?entry=<id>), so a link can
 * be shared and the panel survives a refresh. The list is filtered and paged by the server.
 */

const fetchEntries = (arg) => adminAuditApi.list(JSON.parse(arg));
const fetchFacets = () => adminAuditApi.facets();
/* An id the server does not know is an answer, not a failure: the panel says "Entry Not Found". */
const loadEntry = (id) =>
  adminAuditApi.get(id).catch((err) => {
    if (err.status === 404 || err.status === 400) return { not_found: true, id };
    throw err;
  });

const count = (value) => Number(value || 0).toLocaleString("en-IN");

const AdminAuditLog = () => {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [typed, setTyped] = useState("");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const list = useAdminResource(fetchEntries, JSON.stringify(listQuery(filters, page)), { keepPrevious: true });
  const facets = useAdminResource(fetchFacets, "facets");

  const [searchParams, setSearchParams] = useSearchParams();
  const entryId = idFromParam(searchParams.get("entry"));
  const detail = useAdminResource(loadEntry, entryId);
  const opener = usePanelOpener();
  const openEntry = (id) => { opener.remember(); setSearchParams({ entry: id }); };
  const closeEntry = () => setSearchParams({}, { replace: true });

  const setFilter = (name, value) => { setFilters((current) => ({ ...current, [name]: value })); setPage(1); };

  // The list follows the search box a moment after typing stops.
  useEffect(() => {
    const id = setTimeout(() => { setFilters((current) => (current.q === typed.trim() ? current : { ...current, q: typed.trim() })); setPage(1); }, 300);
    return () => clearTimeout(id);
  }, [typed]);

  const entries = list.data?.data || [];
  const meta = list.data?.meta;
  const filtered = isFiltered(filters);
  const missing = Boolean(detail.data?.not_found);
  const entry = detail.data && !missing ? detail.data : null;
  const clear = () => { setFilters(EMPTY_FILTERS); setTyped(""); setPage(1); };

  const exportCsv = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const file = await adminAuditApi.exportCsv(exportQuery(filters));
      saveBlob(file.blob, file.filename);
      if (file.truncated) toast.warning(`Exported the newest ${count(file.rows)} of ${count(file.total)} entries: one export stops at ${count(EXPORT_MAX_ROWS)} rows. Narrow the dates and export again to get the rest.`);
      else toast.success(`Exported ${count(file.rows)} ${file.rows === 1 ? "entry" : "entries"}.`);
      list.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <AppShell admin title="Audit Log">
      <PageBody>
        <PageHeader eyebrow="Account" title="Audit Log" description="Chronological record of administrative actions across accounts, orders, payments, and settings.">
          <Button variant="secondary" className="h-10 rounded-full px-4" disabled={list.loading} onClick={list.reload}>
            <RefreshCw data-icon="inline-start" className={list.loading ? "animate-spin" : undefined} />
            Refresh
          </Button>
          <Button className="h-10 rounded-full px-4" disabled={exporting || !meta || meta.total === 0} onClick={exportCsv}>
            {exporting ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
            {exporting ? "Exporting…" : "Export CSV"}
          </Button>
        </PageHeader>

        {list.error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>The Audit Log Could Not Be Loaded</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {list.error}
              <Button variant="outline" size="sm" onClick={list.reload}>Try Again</Button>
            </AlertDescription>
          </Alert>
        )}

        <Card className={PANEL}>
          <CardContent>
            <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6">
              <Field className="sm:col-span-2 xl:col-span-2">
                <FieldLabel htmlFor="audit-search">Search</FieldLabel>
                <InputGroup>
                  <InputGroupAddon><Search /></InputGroupAddon>
                  <InputGroupInput id="audit-search" type="search" value={typed} onChange={(event) => setTyped(event.target.value.slice(0, 100))} placeholder="Summary, admin, target ID or IP" />
                </InputGroup>
              </Field>
              <Field>
                <FieldLabel htmlFor="audit-actor">Admin</FieldLabel>
                <Select value={filters.actor || ALL} onValueChange={(value) => setFilter("actor", value === ALL ? "" : value)}>
                  <SelectTrigger id="audit-actor" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={ALL}>All Admins</SelectItem>
                      {(facets.data?.actors || []).map((actor) => <SelectItem key={actor.id} value={actor.id}>{actor.email || actor.id}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="audit-action">Action</FieldLabel>
                <Select value={filters.action || ALL} onValueChange={(value) => setFilter("action", value === ALL ? "" : value)}>
                  <SelectTrigger id="audit-action" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={ALL}>All Actions</SelectItem>
                      {(facets.data?.actions || []).map((action) => <SelectItem key={action} value={action}>{actionLabel(action)}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="audit-target">Target Type</FieldLabel>
                <Select value={filters.target_type || ALL} onValueChange={(value) => setFilter("target_type", value === ALL ? "" : value)}>
                  <SelectTrigger id="audit-target" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={ALL}>All Targets</SelectItem>
                      {(facets.data?.target_types || []).map((type) => <SelectItem key={type} value={type}>{targetLabel(type)}</SelectItem>)}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
              <div className="grid grid-cols-2 gap-3 sm:col-span-2 xl:col-span-1 xl:grid-cols-1">
                <Field>
                  <FieldLabel htmlFor="audit-from">From</FieldLabel>
                  <Input id="audit-from" type="date" value={filters.from} max={filters.to || undefined} onChange={(event) => setFilter("from", event.target.value)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="audit-to">To</FieldLabel>
                  <Input id="audit-to" type="date" value={filters.to} min={filters.from || undefined} onChange={(event) => setFilter("to", event.target.value)} />
                </Field>
              </div>
            </FieldGroup>
            {filtered && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground tabular-nums">{meta ? `${count(meta.total)} matching ${meta.total === 1 ? "entry" : "entries"}` : ""}</p>
                <Button variant="ghost" size="sm" className="rounded-full" onClick={clear}>
                  <FilterX data-icon="inline-start" />
                  Clear Filters
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {!list.data && list.loading ? (
          <div role="status" aria-label="Loading the audit log" className="flex flex-col gap-3">
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 w-full rounded-2xl" />)}
          </div>
        ) : !list.data ? null : entries.length === 0 ? (
          <Empty className="rounded-2xl border py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon"><ScrollText /></EmptyMedia>
              <EmptyTitle>{filtered ? "No Entries Match" : "No Entries Yet"}</EmptyTitle>
              {filtered && <EmptyDescription>Try other filters or a wider range of dates.</EmptyDescription>}
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className={PANEL}>
            <CardContent>
              <Table aria-busy={list.loading || undefined}>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead className="hidden md:table-cell">Admin</TableHead>
                    <TableHead className="hidden lg:table-cell">Summary</TableHead>
                    <TableHead className="sr-only">Open</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {entries.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">{formatWhen(row.at)}</TableCell>
                      <TableCell className="align-top whitespace-normal">
                        <div className="flex min-w-0 flex-col items-start gap-1.5">
                          <ActionBadge action={row.action} />
                          {/* On smaller screens the admin and the summary are folded in here. */}
                          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere] md:hidden">{actorName(row)}</span>
                          <span className="text-sm text-pretty [overflow-wrap:anywhere] lg:hidden">{row.summary}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden max-w-56 align-top text-sm whitespace-normal [overflow-wrap:anywhere] md:table-cell">{actorName(row)}</TableCell>
                      <TableCell className="hidden align-top text-sm whitespace-normal text-pretty [overflow-wrap:anywhere] lg:table-cell">{row.summary}</TableCell>
                      <TableCell className="align-top text-right">
                        <Button variant="outline" size="sm" className="rounded-full" aria-label={`View entry: ${row.summary}`} onClick={() => openEntry(row.id)}>View</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground tabular-nums">Page {meta.page} of {count(meta.totalPages)} · {count(meta.total)} {meta.total === 1 ? "entry" : "entries"}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1 || list.loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= meta.totalPages || list.loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        )}
      </PageBody>

      <AuditDetailSheet
        entryId={entryId}
        row={entries.find((row) => row.id === entryId) || null}
        entry={entry}
        missing={missing}
        error={detail.error}
        loading={detail.loading}
        onRetry={detail.reload}
        onClose={closeEntry}
        onCloseAutoFocus={opener.returnFocus}
      />
    </AppShell>
  );
};

export default AdminAuditLog;
