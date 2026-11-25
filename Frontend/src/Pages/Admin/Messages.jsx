import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CircleAlert, Inbox, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { idFromParam } from "@/components/app/admin/admin-links";
import { listQuery, STATUS_FILTERS, statusLabel, TOPIC_LABELS, TOPICS } from "@/components/app/admin/message-admin";
import { refreshNewMessageCount, setNewMessageCount } from "@/components/app/admin/message-counts";
import { MessageDetailSheet } from "@/components/app/admin/message-detail-sheet";
import { MessageRow } from "@/components/app/admin/message-list";
import { PeopleConfirm } from "@/components/app/admin/people-parts";
import { useAdminResource } from "@/components/app/admin/use-admin-resource";
import { usePanelOpener } from "@/components/app/admin/use-panel-opener";
import { PageBody, PageHeader, PANEL } from "@/components/app/page";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { adminMessagesApi } from "@/services/saasApi";

/*
 * Messages: what visitors sent QRCard from the site's Contact page. English only.
 *
 * One message's panel is named in the page address (/admin-messages?message=<id>), so a link
 * can be shared and the panel survives a refresh. Opening a message never changes its
 * status: only the panel's buttons do.
 */

const ALL_TOPICS = "ALL";
const fetchMessages = (arg) => adminMessagesApi.list(JSON.parse(arg));
/* An id the server does not know is an answer, not a failure: the panel says "Message Not Found". */
const loadMessage = (id) =>
  adminMessagesApi.get(id).catch((err) => {
    if (err.status === 404 || err.status === 400) return { not_found: true, id };
    throw err;
  });

const AdminMessages = () => {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [topic, setTopic] = useState("");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const list = useAdminResource(fetchMessages, JSON.stringify(listQuery({ status, topic, q, page })), { keepPrevious: true });

  const [searchParams, setSearchParams] = useSearchParams();
  const messageId = idFromParam(searchParams.get("message"));
  const detail = useAdminResource(loadMessage, messageId);
  const opener = usePanelOpener();
  const openMessage = (id) => { opener.remember(); setSearchParams({ message: id }); };
  const closeMessage = () => setSearchParams({}, { replace: true });

  // The list follows the search box a moment after typing stops.
  useEffect(() => {
    const id = setTimeout(() => { setQ(typed.trim()); setPage(1); }, 300);
    return () => clearTimeout(id);
  }, [typed]);

  const data = list.data;
  const messages = data?.messages || [];
  const counts = data?.counts || { all: 0, new: 0, replied: 0, closed: 0 };
  const filtered = Boolean(q || status || topic);
  const missing = Boolean(detail.data?.not_found);
  const message = detail.data && !missing ? detail.data : null;

  // The sidebar's number follows what this page has just been told.
  const newCount = data?.counts?.new;
  useEffect(() => {
    if (typeof newCount === "number") setNewMessageCount(newCount);
  }, [newCount]);

  const change = async (changes, done) => {
    if (!message || busy) return;
    setBusy(true);
    try {
      detail.setData(await adminMessagesApi.update(message.id, changes));
      list.reload();
      toast.success(done);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    if (!message || busy) return;
    setBusy(true);
    try {
      await adminMessagesApi.remove(message.id);
      closeMessage();
      list.reload();
      refreshNewMessageCount();
      toast.success("Message deleted.");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell admin title="Messages">
      <PageBody>
        <PageHeader eyebrow="Content" title="Messages" description="Read and reply to inquiries submitted through the public Contact page.">
          <Button variant="secondary" className="h-10 rounded-full px-4" disabled={list.loading} onClick={list.reload}>
            <RefreshCw data-icon="inline-start" className={list.loading ? "animate-spin" : undefined} />
            Refresh
          </Button>
        </PageHeader>

        {list.error && (
          <Alert variant="destructive">
            <CircleAlert />
            <AlertTitle>Messages Could Not Be Loaded</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {list.error}
              <Button variant="outline" size="sm" onClick={list.reload}>Try Again</Button>
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <ToggleGroup
            type="single"
            variant="outline"
            value={status || "ALL"}
            onValueChange={(value) => { if (value) { setStatus(value === "ALL" ? "" : value); setPage(1); } }}
            aria-label="Filter by status"
            className="flex-wrap"
          >
            {STATUS_FILTERS.map((filter) => (
              <ToggleGroupItem key={filter.label} value={filter.value || "ALL"} className="px-3">
                {filter.label}
                <span className="text-xs text-muted-foreground tabular-nums">{counts[filter.count]}</span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Select value={topic || ALL_TOPICS} onValueChange={(value) => { setTopic(value === ALL_TOPICS ? "" : value); setPage(1); }}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Filter by topic">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value={ALL_TOPICS}>All Topics</SelectItem>
                  {TOPICS.map((value) => <SelectItem key={value} value={value}>{TOPIC_LABELS[value]}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <InputGroup className="sm:w-72">
              <InputGroupAddon><Search /></InputGroupAddon>
              <InputGroupInput type="search" value={typed} onChange={(event) => setTyped(event.target.value.slice(0, 100))} placeholder="Search name, contact or message" aria-label="Search messages" />
            </InputGroup>
          </div>
        </div>

        {!data && list.loading ? (
          <div role="status" aria-label="Loading messages" className="flex flex-col gap-3">
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
          </div>
        ) : !data ? null : messages.length === 0 ? (
          <Empty className="rounded-2xl border py-14">
            <EmptyHeader>
              <EmptyMedia variant="icon"><Inbox /></EmptyMedia>
              <EmptyTitle>{filtered ? "No Messages Match" : "No Messages Yet"}</EmptyTitle>
              {filtered && <EmptyDescription>Try another search, status or topic.</EmptyDescription>}
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className={PANEL}>
            <CardContent>
              <ul className="flex flex-col divide-y divide-border" aria-busy={list.loading || undefined}>
                {messages.map((row) => <MessageRow key={row.id} message={row} onOpen={openMessage} />)}
              </ul>
            </CardContent>
          </Card>
        )}

        {data && (page > 1 || data.has_more) && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground tabular-nums">Page {page} · {data.total} {data.total === 1 ? "message" : "messages"}</p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1 || list.loading} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</Button>
              <Button variant="outline" size="sm" disabled={!data.has_more || list.loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
            </div>
          </div>
        )}
      </PageBody>

      <MessageDetailSheet
        messageId={messageId}
        row={messages.find((row) => row.id === messageId) || null}
        message={message}
        missing={missing}
        error={detail.error}
        loading={detail.loading}
        onRetry={detail.reload}
        onClose={closeMessage}
        onCloseAutoFocus={opener.returnFocus}
        onStatus={(next) => change({ status: next }, `Marked ${statusLabel(next)}.`)}
        onSaveNote={(text) => change({ admin_note: text }, text.trim() ? "Note saved." : "Note cleared.")}
        onDelete={() => setConfirmDelete(true)}
        busy={busy}
      />

      <PeopleConfirm
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
        title="Delete This Message?"
        description="The message and its note are deleted permanently."
        confirmText="Delete Message"
        destructive
      />
    </AppShell>
  );
};

export default AdminMessages;
