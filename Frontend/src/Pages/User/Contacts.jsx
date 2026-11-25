import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  BellRing, CalendarCheck, Camera, CheckCheck, ChevronLeft, ChevronRight, ContactRound, Download, QrCode, Search, SearchX, Tags,
  Trash2, UserPlus, UserRoundPlus, X,
} from "lucide-react";
import { toast } from "sonner";
import { AppShell } from "@/components/app/app-shell";
import { SCAN_FAILED_KEY, cardToContact, shrinkPhoto } from "@/components/app/contacts/card-scan";
import { ContactDialog } from "@/components/app/contacts/contact-dialog";
import { ContactSheet } from "@/components/app/contacts/contact-sheet";
import { ContactsTable } from "@/components/app/contacts/contacts-table";
import { SOURCES, daysSince, downloadCsv, downloadVCard, sourceText, tagText } from "@/components/app/contacts/contact-utils";
import { followUpState, metPlaces } from "@/components/app/contacts/follow-up";
import { NumberRequests } from "@/components/app/contacts/number-requests";
import { ScanCardDialog } from "@/components/app/contacts/scan-card-dialog";
import { usePlanFeatureOff, usePlanFeaturePrompt, usePlanLimit } from "@/components/app/plans/use-plan-limit";
import { useAccessRequests } from "@/components/app/contacts/use-access-requests";
import { Kpi, PANEL, PageBody, PageHeader } from "@/components/app/page";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CONTACT_TAGS } from "@/data/sample";
import { useContacts } from "@/data/store";
import { useContactsErrorText, useContactsText } from "@/i18n/use-contacts-text";
import { contactsApi } from "@/services/saasApi";

const PAGE_SIZE = 10;
const UNTAGGED = "untagged";
const FOLLOW_UP_FILTERS = [
  { value: "due", labelKey: "filter.followUp.due" },
  { value: "upcoming", labelKey: "filter.followUp.upcoming" },
  { value: "done", labelKey: "filter.followUp.done" },
  { value: "none", labelKey: "filter.followUp.none" },
];

const percent = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** Headline numbers for the KPI row, worked out from the stored contacts. */
function summarise(contacts) {
  const days = contacts.map(daysSince);
  const within = (from, to) => days.filter((d) => d >= from && d < to).length;
  const thisWeek = within(0, 7);
  const lastWeek = within(7, 14);
  const bySource = (source) => contacts.filter((c) => c.source === source).length;
  const followUps = contacts.map(followUpState);
  return {
    followUpsDue: followUps.filter((state) => state === "due").length,
    followUpsScheduled: followUps.filter((state) => state === "upcoming").length,
    total: contacts.length,
    last30: within(0, 30),
    thisWeek,
    weekChange: lastWeek ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null,
    lastWeek,
    printed: bySource("Printed card"),
    shared: bySource("Shared link"),
    // Running total over the last 30 days, oldest first.
    totalTrend: Array.from({ length: 30 }, (_, i) => days.filter((d) => d >= 29 - i).length),
    // New contacts per day over the last 14 days, oldest first.
    dailyTrend: Array.from({ length: 14 }, (_, i) => days.filter((d) => d === 13 - i).length),
  };
}

const Contacts = () => {
  const { t } = useContactsText();
  const errorText = useContactsErrorText();
  // A sentence with a count: "<key>.one" for 1, "<key>.other" for the rest, with {n} filled in.
  const counted = (key, n, vars) => t(`${key}.${n === 1 ? "one" : "other"}`, { n, ...vars });
  const [contacts, setContacts] = useContacts();
  const requests = useAccessRequests();
  // Other pages can link straight to a view: ?tab=requests, ?followUp=due, ?metAt=<event name>.
  const [params] = useSearchParams();

  const [tab, setTab] = useState(() => (params.get("tab") === "requests" ? "requests" : "contacts"));
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("all");
  const [source, setSource] = useState("all");
  const [followUp, setFollowUp] = useState(() =>
    FOLLOW_UP_FILTERS.some((f) => f.value === params.get("followUp")) ? params.get("followUp") : "all");
  const [place, setPlace] = useState(() => params.get("metAt")?.trim() || "all");
  const [sort, setSort] = useState({ key: "added", dir: "desc" });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState([]);
  const [sheet, setSheet] = useState({ open: false, id: null });
  // `prefill` holds what was read from a paper card, for a new contact only.
  const [dialog, setDialog] = useState({ open: false, id: null, prefill: null });
  const [scan, setScan] = useState({ open: false, busy: false });
  const [deleting, setDeleting] = useState({ open: false, items: [] });

  const stats = useMemo(() => summarise(contacts), [contacts]);
  const places = useMemo(() => metPlaces(contacts), [contacts]);
  // The filter is worth showing once several contacts share a place, or while one is applied.
  const showPlaces = place !== "all" || places.some((p) => p.count > 1);
  const placeOptions = place === "all" || places.some((p) => p.name === place) ? places : [{ name: place, count: 0 }, ...places];
  const newCount = contacts.filter((c) => c.isNew).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = contacts.filter((c) => {
      if (tag === UNTAGGED ? c.tags.length > 0 : tag !== "all" && !c.tags.includes(tag)) return false;
      if (source !== "all" && c.source !== source) return false;
      if (followUp !== "all" && followUpState(c) !== followUp) return false;
      if (place !== "all" && (c.metAt || "").trim() !== place) return false;
      if (!q) return true;
      return [c.name, c.role, c.company, c.email, c.phone, c.note, c.metAt].some((field) => field?.toLowerCase().includes(q));
    });
    const direction = sort.dir === "asc" ? 1 : -1;
    return rows.sort((a, b) =>
      sort.key === "name"
        ? direction * a.name.localeCompare(b.name)
        // "Added" descending means newest first, which is the fewest days ago.
        : direction * (daysSince(b) - daysSince(a)) || a.name.localeCompare(b.name),
    );
  }, [contacts, query, tag, source, followUp, place, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const rows = filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  // Only count selected contacts that still exist and are in the filtered list.
  const selectedIds = selected.filter((id) => filtered.some((c) => c.id === id));
  const selection = !selectedIds.length ? "none" : selectedIds.length === filtered.length ? "all" : "some";

  const filtering = query.trim() !== "" || tag !== "all" || source !== "all" || followUp !== "all" || place !== "all";
  const viewing = contacts.find((c) => c.id === sheet.id) || null;
  const editing = contacts.find((c) => c.id === dialog.id) || null;
  // Kept as a snapshot so the dialog still reads correctly while it closes.
  const doomed = deleting.items;

  const nameOf = (id) => contacts.find((c) => c.id === id)?.name || t("contact.fallbackName");
  const patch = (ids, change) => {
    setContacts((list) => list.map((c) => (ids.includes(c.id) ? { ...c, ...(typeof change === "function" ? change(c) : change) } : c)));
    if (ids.length === 1) {
      const target = contacts.find((c) => c.id === ids[0]);
      const payload = typeof change === "function" ? change(target || {}) : change;
      contactsApi.update(ids[0], payload).catch(() => {});
    }
  };

  const changeFilter = (setter) => (value) => { setter(value); setPage(0); };
  const clearFilters = () => { setQuery(""); setTag("all"); setSource("all"); setFollowUp("all"); setPlace("all"); setPage(0); };

  const changeSort = (key) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "name" ? "asc" : "desc" }));
    setPage(0);
  };

  /* ---------- actions ---------- */

  // Opening a contact is what marks it as seen; the sidebar badge reads the same store.
  const openContact = (id) => {
    patch([id], { isNew: false });
    setSheet({ open: true, id });
  };

  const markAllSeen = async () => {
    const ids = contacts.filter((c) => c.isNew).map((c) => c.id);
    if (!ids.length) return;
    setContacts((list) => list.map((c) => ({ ...c, isNew: false })));
    try {
      await contactsApi.bulk({ ids, action: "mark_seen" });
      toast.success(counted("toast.seen", newCount));
    } catch {
      toast.error(t("toast.seenFailed"));
    }
  };

  const setNew = (id, isNew) => {
    patch([id], { isNew });
    toast.success(t(isNew ? "toast.markedNew" : "toast.markedSeen", { name: nameOf(id) }));
  };

  const toggleTag = (id, name) => {
    const had = contacts.find((c) => c.id === id)?.tags.includes(name);
    patch([id], (c) => ({ tags: CONTACT_TAGS.filter((tagName) => (tagName === name ? !had : c.tags.includes(tagName))) }));
    toast.success(t(had ? "toast.untagged" : "toast.tagged", { name: nameOf(id), tag: tagText(name, t) }));
  };

  const bulkTag = async (name) => {
    setContacts((list) =>
      list.map((c) => (selectedIds.includes(c.id) ? { ...c, tags: CONTACT_TAGS.filter((tagName) => tagName === name || c.tags.includes(tagName)) } : c)),
    );
    try {
      const fresh = await contactsApi.bulk({ ids: selectedIds, action: "add_tag", tag: name });
      setContacts(fresh);
      toast.success(counted("toast.bulkTagged", selectedIds.length, { tag: tagText(name, t) }));
    } catch {
      toast.error(t("toast.bulkTagFailed"));
    }
  };

  const bulkClearTags = async () => {
    setContacts((list) => list.map((c) => (selectedIds.includes(c.id) ? { ...c, tags: [] } : c)));
    try {
      const fresh = await contactsApi.bulk({ ids: selectedIds, action: "clear_tags" });
      setContacts(fresh);
      toast.success(counted("toast.tagsCleared", selectedIds.length));
    } catch {
      toast.error(t("toast.tagsClearFailed"));
    }
  };

  const bulkSeen = async () => {
    setContacts((list) => list.map((c) => (selectedIds.includes(c.id) ? { ...c, isNew: false } : c)));
    try {
      const fresh = await contactsApi.bulk({ ids: selectedIds, action: "mark_seen" });
      setContacts(fresh);
      toast.success(counted("toast.seen", selectedIds.length));
    } catch {
      toast.error(t("toast.seenFailed"));
    }
  };

  const followUpDone = (id) => {
    patch([id], { followUpDone: true });
    toast.success(t("toast.followUpDone", { name: nameOf(id) }));
  };

  const bulkFollowUpDone = async () => {
    // Only contacts that have a follow-up waiting change; the rest are left alone.
    const ids = selectedIds.filter((id) => {
      const state = followUpState(contacts.find((c) => c.id === id));
      return state === "due" || state === "upcoming";
    });
    if (!ids.length) {
      toast.info(t("toast.noOpenFollowUp"));
      return;
    }
    const before = contacts;
    setContacts((list) => list.map((c) => (ids.includes(c.id) ? { ...c, followUpDone: true, followUpDue: false } : c)));
    try {
      const fresh = await contactsApi.bulk({ ids, action: "follow_up_done" });
      if (Array.isArray(fresh)) setContacts(fresh);
      toast.success(counted("toast.followUpsDone", ids.length));
    } catch {
      setContacts(before);
      toast.error(t("toast.followUpsDoneFailed"));
    }
  };

  const saveToPhone = (id) => {
    const contact = contacts.find((c) => c.id === id);
    if (!contact) return;
    downloadVCard(contact);
    toast.success(t("toast.vcardDownloaded"));
  };

  const exportCsv = () => {
    downloadCsv(filtered);
    toast.success(counted("toast.exported", filtered.length));
  };

  const saveContact = async (values) => {
    try {
      if (editing) {
        const updated = await contactsApi.update(editing.id, values);
        // The sent values fill in anything the server's reply leaves out.
        setContacts((list) => list.map((c) => (c.id === editing.id ? { ...c, ...values, ...updated } : c)));
        toast.success(t("toast.updated", { name: values.name }));
      } else {
        const created = await contactsApi.create({ ...values, isNew: false });
        setContacts((list) => [{ ...values, ...created }, ...list]);
        toast.success(t("toast.added", { name: values.name }));
      }
      setDialog((d) => ({ ...d, open: false }));
    } catch (err) {
      toast.error(errorText(err, "toast.saveFailed"));
    }
  };

  const askDelete = (ids) => setDeleting({ open: true, items: contacts.filter((c) => ids.includes(c.id)) });

  const confirmDelete = async () => {
    const removed = doomed;
    const ids = removed.map((c) => c.id);
    setContacts((list) => list.filter((c) => !ids.includes(c.id)));
    setSelected((list) => list.filter((id) => !ids.includes(id)));
    if (ids.includes(sheet.id)) setSheet((s) => ({ ...s, open: false }));
    setDeleting((d) => ({ ...d, open: false }));
    try {
      if (ids.length === 1) await contactsApi.remove(ids[0]);
      else await contactsApi.bulk({ ids, action: "delete" });
      toast.success(removed.length === 1 ? t("toast.deletedOne", { name: removed[0].name }) : t("toast.deletedMany", { n: removed.length }));
    } catch {
      setContacts((list) => [...removed, ...list]);
      toast.error(t("toast.deleteFailed"));
    }
  };

  const openAdd = () => setDialog({ open: true, id: null, prefill: null });
  const editContact = (id) => setDialog({ open: true, id, prefill: null });

  const typeInstead = () => {
    setScan({ open: false, busy: false });
    openAdd();
  };

  // The photo is read on the server and comes back as fields for the form. Nothing is saved until the user saves it.
  const scanPlan = usePlanLimit("card_scan");
  const exportOff = usePlanFeatureOff("contacts_export");
  const exportPrompt = usePlanFeaturePrompt("contacts_export");
  const scanPhoto = async (file) => {
    setScan({ open: true, busy: true });
    try {
      const card = await contactsApi.scanCard(await shrinkPhoto(file));
      setScan({ open: false, busy: false });
      setDialog({ open: true, id: null, prefill: cardToContact(card) });
      scanPlan.refresh();
    } catch (err) {
      setScan({ open: false, busy: false });
      // The month's plan allowance is used up: the upgrade prompt says so, and nothing opens over it
      // (Add Contact is still there for typing the details in).
      if (scanPlan.report(err?.body)) return;
      toast.error(t(SCAN_FAILED_KEY), err?.status === 429 ? { description: t("scan.tooMany") } : undefined);
      openAdd();
    }
  };

  // The empty state has a link in the middle of its sentence; {link} marks where it goes.
  const [emptyBefore, emptyAfter = ""] = t("empty.body").split("{link}");

  return (
    <AppShell title={t("page.title")}>
      <PageBody>
        <PageHeader title={t("page.title")} description={t("page.description")}>
          {newCount > 0 && (
            <Button variant="outline" className="h-9 rounded-full px-4" onClick={markAllSeen}>
              <CheckCheck data-icon="inline-start" />
              {t("page.markAllSeen")}
            </Button>
          )}
          <Button variant="outline" className="h-9 rounded-full px-4" onClick={() => setScan({ open: true, busy: false })}>
            <Camera data-icon="inline-start" />
            {t("page.scanCard")}
          </Button>
        </PageHeader>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi
            icon={ContactRound}
            label={t("kpi.total")}
            value={stats.total}
            hint={t("kpi.totalHint", { n: stats.last30 })}
            spark={stats.totalTrend}
          />
          <Kpi
            icon={UserRoundPlus}
            label={t("kpi.newThisWeek")}
            value={stats.thisWeek}
            change={stats.weekChange}
            hint={t("kpi.newThisWeekHint", { n: stats.lastWeek })}
            spark={stats.dailyTrend}
          />
          <Kpi
            icon={QrCode}
            label={t("kpi.printed")}
            value={stats.printed}
            hint={t("kpi.printedHint", { percent: percent(stats.printed, stats.total), shared: stats.shared })}
          />
          <Kpi
            icon={BellRing}
            label={t("kpi.followUpsDue")}
            value={stats.followUpsDue}
            hint={stats.followUpsScheduled ? t("kpi.moreScheduled", { n: stats.followUpsScheduled }) : undefined}
          />
        </div>

        <Tabs value={tab} onValueChange={setTab} className="gap-4">
          <TabsList>
            <TabsTrigger value="contacts" className="px-3">{t("tabs.contacts")}</TabsTrigger>
            <TabsTrigger value="requests" className="px-3">
              {t("tabs.requests")}
              {requests.pending > 0 && (
                <Badge className="h-4.5 min-w-4.5 px-1 tabular-nums" aria-label={t("tabs.pendingAria", { n: requests.pending })}>{requests.pending}</Badge>
              )}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="requests">
            <NumberRequests requests={requests} />
          </TabsContent>
          <TabsContent value="contacts">

        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="text-base">{t("list.title")}</CardTitle>
            {contacts.length > 0 && (
              <CardDescription>
                {newCount
                  ? counted("list.summaryNew", contacts.length, { unopened: newCount })
                  : counted("list.summaryOpened", contacts.length)}
              </CardDescription>
            )}
          </CardHeader>

          {contacts.length === 0 ? (
            <CardContent>
              <Empty className="border py-12">
                <EmptyHeader>
                  <EmptyMedia variant="icon"><ContactRound /></EmptyMedia>
                  <EmptyTitle>{t("empty.title")}</EmptyTitle>
                  <EmptyDescription>
                    {emptyBefore}<Link to="/qr-codes">{t("empty.linkText")}</Link>{emptyAfter}
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="flex-row flex-wrap justify-center">
                  <Button className="h-9 rounded-full px-4" onClick={openAdd}>
                    <UserPlus data-icon="inline-start" />
                    {t("toolbar.addContact")}
                  </Button>
                </EmptyContent>
              </Empty>
            </CardContent>
          ) : (
            <>
              <CardContent className="flex flex-col gap-4">
                {/* Toolbar: search and filters on the left, actions on the right. */}
                <div className="flex flex-col gap-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <InputGroup className="h-9 sm:max-w-xs">
                      <InputGroupAddon><Search /></InputGroupAddon>
                      <InputGroupInput
                        type="search"
                        value={query}
                        onChange={(e) => changeFilter(setQuery)(e.target.value)}
                        placeholder={t("toolbar.searchPlaceholder")}
                        aria-label={t("toolbar.searchAria")}
                        className="[&::-webkit-search-cancel-button]:hidden"
                      />
                      {query && (
                        <InputGroupAddon align="inline-end">
                          <InputGroupButton size="icon-xs" aria-label={t("toolbar.clearSearch")} onClick={() => changeFilter(setQuery)("")}>
                            <X />
                          </InputGroupButton>
                        </InputGroupAddon>
                      )}
                    </InputGroup>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                      <Button variant="outline" className="h-9 rounded-full px-4" onClick={exportOff ? exportPrompt : exportCsv} disabled={!filtered.length}>
                        <Download data-icon="inline-start" />
                        {t("toolbar.exportCsv")}
                      </Button>
                      <Button className="h-9 rounded-full px-4" onClick={openAdd}>
                        <UserPlus data-icon="inline-start" />
                        {t("toolbar.addContact")}
                      </Button>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
                      <Select value={tag} onValueChange={changeFilter(setTag)}>
                        <SelectTrigger className="w-full data-[size=default]:h-9 sm:w-36" aria-label={t("filter.tagAria")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="all">{t("filter.allTags")}</SelectItem>
                          </SelectGroup>
                          <SelectSeparator />
                          <SelectGroup>
                            {CONTACT_TAGS.map((name) => <SelectItem key={name} value={name}>{tagText(name, t)}</SelectItem>)}
                            <SelectItem value={UNTAGGED}>{t("filter.untagged")}</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <Select value={source} onValueChange={changeFilter(setSource)}>
                        <SelectTrigger className="w-full data-[size=default]:h-9 sm:w-44" aria-label={t("filter.sourceAria")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="all">{t("filter.allSources")}</SelectItem>
                          </SelectGroup>
                          <SelectSeparator />
                          <SelectGroup>
                            {SOURCES.map((name) => <SelectItem key={name} value={name}>{sourceText(name, t)}</SelectItem>)}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <Select value={followUp} onValueChange={changeFilter(setFollowUp)}>
                        <SelectTrigger className="w-full data-[size=default]:h-9 sm:w-44" aria-label={t("filter.followUpAria")}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="all">{t("filter.allFollowUps")}</SelectItem>
                          </SelectGroup>
                          <SelectSeparator />
                          <SelectGroup>
                            {FOLLOW_UP_FILTERS.map((f) => <SelectItem key={f.value} value={f.value}>{t(f.labelKey)}</SelectItem>)}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      {showPlaces && (
                        <Select value={place} onValueChange={changeFilter(setPlace)}>
                          <SelectTrigger className="w-full min-w-0 data-[size=default]:h-9 sm:w-52" aria-label={t("filter.placeAria")}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectGroup>
                              <SelectItem value="all">{t("filter.allPlaces")}</SelectItem>
                            </SelectGroup>
                            <SelectSeparator />
                            <SelectGroup>
                              {placeOptions.map((p) => <SelectItem key={p.name} value={p.name}>{p.name}</SelectItem>)}
                            </SelectGroup>
                          </SelectContent>
                        </Select>
                      )}
                  </div>
                </div>

                {selectedIds.length > 0 && (
                  <div
                    role="region"
                    aria-label={t("bulk.aria")}
                    className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/50 px-3 py-2"
                  >
                    <span className="mr-auto text-sm font-medium tabular-nums" aria-live="polite">
                      {t("bulk.selected", { n: selectedIds.length })}
                    </span>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm">
                          <Tags data-icon="inline-start" />
                          {t("bulk.tag")}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuLabel>{t("bulk.addTag")}</DropdownMenuLabel>
                        <DropdownMenuGroup>
                          {CONTACT_TAGS.map((name) => (
                            <DropdownMenuItem key={name} onSelect={() => bulkTag(name)}>{tagText(name, t)}</DropdownMenuItem>
                          ))}
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                          <DropdownMenuItem onSelect={bulkClearTags}>{t("bulk.removeAllTags")}</DropdownMenuItem>
                        </DropdownMenuGroup>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    <Button variant="outline" size="sm" onClick={bulkSeen}>
                      <CheckCheck data-icon="inline-start" />
                      {t("bulk.markSeen")}
                    </Button>
                    <Button variant="outline" size="sm" onClick={bulkFollowUpDone}>
                      <CalendarCheck data-icon="inline-start" />
                      {t("bulk.followUpDone")}
                    </Button>
                    <Button variant="destructive" size="sm" onClick={() => askDelete(selectedIds)}>
                      <Trash2 data-icon="inline-start" />
                      {t("bulk.delete")}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setSelected([])}>{t("bulk.clear")}</Button>
                  </div>
                )}

                {filtered.length === 0 ? (
                  <Empty className="border py-12">
                    <EmptyHeader>
                      <EmptyMedia variant="icon"><SearchX /></EmptyMedia>
                      <EmptyTitle>{t("empty.noMatchTitle")}</EmptyTitle>
                      {query.trim() && <EmptyDescription>{t("empty.noMatchQuery", { query: query.trim() })}</EmptyDescription>}
                    </EmptyHeader>
                    <EmptyContent>
                      <Button variant="outline" className="h-9 rounded-full px-4" onClick={clearFilters}>
                        <X data-icon="inline-start" />
                        {t("empty.clearFilters")}
                      </Button>
                    </EmptyContent>
                  </Empty>
                ) : (
                  <div className="overflow-hidden rounded-xl border">
                    <ContactsTable
                      rows={rows}
                      selectedIds={selectedIds}
                      selection={selection}
                      sort={sort}
                      onSort={changeSort}
                      onToggle={(id, on) => setSelected((list) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id)))}
                      onToggleAll={(on) => setSelected(on ? filtered.map((c) => c.id) : [])}
                      onOpen={openContact}
                      onEdit={editContact}
                      onToggleTag={toggleTag}
                      onSetNew={setNew}
                      onFollowUpDone={followUpDone}
                      onSaveToPhone={saveToPhone}
                      onDelete={(id) => askDelete([id])}
                    />
                  </div>
                )}
              </CardContent>

              {filtered.length > 0 && (
                <CardFooter className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground tabular-nums">
                    {t(filtering ? "list.showingFiltered" : "list.showing", {
                      from: currentPage * PAGE_SIZE + 1,
                      to: currentPage * PAGE_SIZE + rows.length,
                      total: filtered.length,
                      all: contacts.length,
                    })}
                  </p>
                  {pageCount > 1 && (
                    <nav aria-label={t("list.pagesAria")} className="flex items-center gap-2">
                      <Button variant="outline" size="sm" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
                        <ChevronLeft data-icon="inline-start" />
                        {t("list.previous")}
                      </Button>
                      <span className="text-sm text-muted-foreground tabular-nums">{t("list.pageOf", { page: currentPage + 1, count: pageCount })}</span>
                      <Button variant="outline" size="sm" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>
                        {t("list.next")}
                        <ChevronRight data-icon="inline-end" />
                      </Button>
                    </nav>
                  )}
                </CardFooter>
              )}
            </>
          )}
        </Card>
          </TabsContent>
        </Tabs>
      </PageBody>

      <ContactSheet
        open={sheet.open}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
        contact={viewing}
        onUpdate={(change) => viewing && patch([viewing.id], change)}
        onEdit={() => viewing && editContact(viewing.id)}
        onDelete={() => viewing && askDelete([viewing.id])}
      />

      <ContactDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        contact={editing}
        prefill={dialog.prefill}
        contacts={contacts}
        onSave={saveContact}
      />

      <ScanCardDialog
        open={scan.open}
        onOpenChange={(open) => setScan((s) => ({ ...s, open }))}
        busy={scan.busy}
        remaining={scanPlan.remaining}
        onPhoto={scanPhoto}
        onTypeInstead={typeInstead}
      />

      <AlertDialog open={deleting.open} onOpenChange={(open) => setDeleting((d) => ({ ...d, open }))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {doomed.length === 1 ? t("delete.titleOne", { name: doomed[0].name }) : t("delete.titleMany", { n: doomed.length })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {doomed.length === 1 ? t("delete.bodyOne") : t("delete.bodyMany")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("delete.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              <Trash2 data-icon="inline-start" />
              {t("delete.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppShell>
  );
};

export default Contacts;
