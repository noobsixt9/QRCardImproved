import { useState } from "react"
import { Link } from "react-router-dom"
import {
  CheckCheck, ChevronLeft, ChevronRight, ClipboardList, Download, Info, Mail, MessageCircle, Phone, Search, Store, Trash2, X,
} from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { downloadTextFile, formatNepalDay, nepalDateKey, whatsappDigits } from "@/components/app/public/appointment-utils"
import { MAX_OWNER_NOTE, STATUSES, answerSummary, answerText, contactLink, readAnswers } from "@/components/app/public/inquiry-utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useFormsErrorText, useFormsText } from "@/i18n/use-forms-text"
import { useRequestsText } from "@/i18n/use-requests-text"
import { cn } from "@/lib/utils"
import { formsApi } from "@/services/saasApi"
import { RequestsError, RequestsLoading, SETTINGS_PATH } from "./requests-empty"

const STATUS_KEYS = { NEW: "inbox.status.new", CONTACTED: "inbox.status.contacted", CLOSED: "inbox.status.closed" }
const STATUS_VARIANT = { NEW: "default", CONTACTED: "secondary", CLOSED: "outline" }

/** Why the tab is empty, and how to get the first inquiry: not a business, no form switched on, or nothing yet. */
function InquiriesEmpty({ isBusiness, enabled }) {
  const { t } = useFormsText()
  const reason = !isBusiness ? "notBusiness" : !enabled ? "off" : "none"
  return (
    <Empty className="border py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">{reason === "none" ? <ClipboardList /> : <Store />}</EmptyMedia>
        <EmptyTitle>{t(`inbox.empty.${reason}.title`)}</EmptyTitle>
        {reason !== "none" && <EmptyDescription>{t(`inbox.empty.${reason}.body`)}</EmptyDescription>}
      </EmptyHeader>
      {reason !== "none" && (
        <EmptyContent>
          <Button asChild variant="outline" className="h-9 rounded-full px-4">
            <Link to={reason === "notBusiness" ? "/digital-profile" : SETTINGS_PATH}>{t("inbox.empty.openProfile")}</Link>
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )
}

/** Ways to answer the visitor from what they left: call or email, and WhatsApp for a Nepali mobile. */
function ContactActions({ contact, size = "sm" }) {
  const { t } = useFormsText()
  const link = contactLink(contact)
  const whatsapp = link.kind === "phone" ? whatsappDigits(contact) : ""
  if (!link.href) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button asChild variant="outline" size={size}>
        <a href={link.href}>
          {link.kind === "email" ? <Mail data-icon="inline-start" /> : <Phone data-icon="inline-start" />}
          {t(link.kind === "email" ? "inbox.email" : "inbox.call")}
        </a>
      </Button>
      {whatsapp && (
        <Button asChild variant="outline" size={size}>
          <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer noopener">
            <MessageCircle data-icon="inline-start" />
            WhatsApp
          </a>
        </Button>
      )}
    </div>
  )
}

/* The detail of one inquiry. Mounted per inquiry (keyed by id), so the note starts from what is saved. */
function InquiryDetail({ item, busy, onUpdate, onDelete }) {
  const { t } = useFormsText()
  const { t: tr } = useRequestsText()
  const [note, setNote] = useState(item.owner_note || "")
  const answers = readAnswers(item.answers)
  const words = { yes: t("inquiry.yes"), no: t("inquiry.no") }
  const noteChanged = note.trim() !== (item.owner_note || "").trim()

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-2">
        <div className="flex flex-col gap-2">
          <p className="text-sm break-all text-muted-foreground">{item.contact}</p>
          <ContactActions contact={item.contact} />
          <p className="text-xs text-muted-foreground">{t("inbox.received", { date: formatNepalDay(item.created_at, tr) })}</p>
        </div>

        {answers.length > 0 ? (
          <dl className="flex flex-col divide-y rounded-xl border">
            {answers.map((answer, index) => (
              <div key={`${answer.id}-${index}`} className="flex flex-col gap-1 px-4 py-3">
                <dt className="text-xs font-medium break-words text-muted-foreground">{answer.label}</dt>
                <dd className="text-sm break-words whitespace-pre-line">{answerText(answer.value, words)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">{t("inbox.noAnswers")}</p>
        )}

        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="inq-status">{t("inbox.statusLabel")}</FieldLabel>
            <Select value={item.status} onValueChange={(status) => onUpdate({ status }, "inbox.statusSaved")} disabled={busy}>
              <SelectTrigger id="inq-status" className="h-10 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {STATUSES.map((status) => <SelectItem key={status} value={status}>{t(STATUS_KEYS[status])}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="inq-note">{t("inbox.noteLabel")}</FieldLabel>
            <Textarea id="inq-note" rows={3} maxLength={MAX_OWNER_NOTE} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("inbox.notePlaceholder")} />
          </Field>
        </FieldGroup>
      </div>
      <SheetFooter className="flex-row flex-wrap justify-between gap-2">
        <Button variant="ghost" className="text-muted-foreground" disabled={busy} onClick={onDelete}>
          <Trash2 data-icon="inline-start" />
          {t("inbox.delete")}
        </Button>
        <Button disabled={busy || !noteChanged} onClick={() => onUpdate({ owner_note: note.trim() }, "inbox.noteSaved")}>
          {busy && <Spinner data-icon="inline-start" />}
          {t("inbox.saveNote")}
        </Button>
      </SheetFooter>
    </>
  )
}

/**
 * The Inquiries tab: what visitors sent through the business's own inquiry form, newest
 * first, with a status filter, search, a detail view with every answer, a status and a
 * private note, mark-as-read, delete and a CSV export. `data` is useInquiries().
 */
export function InquiriesTab({ data }) {
  const {
    status, items, unread, counts, allCount, isBusiness, enabled, page, totalPages, total, filter, search,
    retry, goToPage, setFilter, setSearch, update, markAllRead, remove,
  } = data
  const { t } = useFormsText()
  const { t: tr } = useRequestsText()
  const errorText = useFormsErrorText()
  const [busy, setBusy] = useState("")
  const [openId, setOpenId] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [draftSearch, setDraftSearch] = useState("")

  if (status === "loading") return <RequestsLoading label={t("inbox.loading")} />
  if (status === "error") return <RequestsError onRetry={retry} />
  if (allCount === 0 && !filter && !search) return <InquiriesEmpty isBusiness={isBusiness} enabled={enabled} />

  const opened = items.find((item) => item.id === openId) || null
  const words = { yes: t("inquiry.yes"), no: t("inquiry.no") }

  const run = async (action, work, doneKey, failedKey) => {
    setBusy(action)
    try {
      await work()
      if (doneKey) toast.success(t(doneKey))
      return true
    } catch (err) {
      toast.error(errorText(err, failedKey))
      return false
    } finally {
      setBusy("")
    }
  }

  // Opening an inquiry is reading it: the unread marker goes without a second tap.
  const open = (item) => {
    setOpenId(item.id)
    if (!item.is_read) update(item.id, { is_read: true }).catch(() => {})
  }

  const exportCsv = () => run("export", async () => {
    const file = await formsApi.exportInquiries()
    downloadTextFile(`qrcard-inquiries-${nepalDateKey()}.csv`, file.csv, "text/csv;charset=utf-8")
  }, null, "inbox.exportFailed")

  const submitSearch = (e) => {
    e.preventDefault()
    setSearch(draftSearch)
  }

  return (
    <div className="flex flex-col gap-4">
      {!enabled && (
        <Alert>
          <Info />
          <AlertTitle>{t("inbox.offTitle")}</AlertTitle>
          <AlertDescription>
            {t("inbox.offBody")}{" "}
            <Link to={isBusiness ? SETTINGS_PATH : "/digital-profile"} className="font-medium underline underline-offset-4">{t("inbox.empty.openProfile")}</Link>
          </AlertDescription>
        </Alert>
      )}

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {t("inbox.title")}
            {unread > 0 && <Badge className="tabular-nums">{t("inbox.unreadBadge", { n: unread })}</Badge>}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {unread > 0 && (
              <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={() => run("all", markAllRead, "inbox.allRead", "inbox.readFailed")}>
                {busy === "all" ? <Spinner data-icon="inline-start" /> : <CheckCheck data-icon="inline-start" />}
                {t("inbox.markAllRead")}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={Boolean(busy)} onClick={exportCsv}>
              {busy === "export" ? <Spinner data-icon="inline-start" /> : <Download data-icon="inline-start" />}
              {t("inbox.export")}
            </Button>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={filter || "ALL"}
              onValueChange={(value) => { if (value) setFilter(value === "ALL" ? "" : value) }}
              aria-label={t("inbox.filterAria")}
              className="flex-wrap justify-start"
            >
              <ToggleGroupItem value="ALL" className="px-3 tabular-nums">{t("inbox.filter.all")} · {allCount}</ToggleGroupItem>
              {STATUSES.map((key) => (
                <ToggleGroupItem key={key} value={key} className="px-3 tabular-nums">{t(STATUS_KEYS[key])} · {counts[key]}</ToggleGroupItem>
              ))}
            </ToggleGroup>
            <form onSubmit={submitSearch} role="search" className="sm:w-64">
              <InputGroup className="h-9">
                <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
                <InputGroupInput
                  type="search"
                  value={draftSearch}
                  onChange={(e) => setDraftSearch(e.target.value)}
                  placeholder={t("inbox.searchPlaceholder")}
                  aria-label={t("inbox.searchAria")}
                  maxLength={80}
                  enterKeyHint="search"
                />
                {(draftSearch || search) && (
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton size="icon-xs" aria-label={t("inbox.searchClear")} onClick={() => { setDraftSearch(""); setSearch("") }}>
                      <X />
                    </InputGroupButton>
                  </InputGroupAddon>
                )}
              </InputGroup>
            </form>
          </div>

          {items.length === 0 ? (
            <p className="rounded-xl border px-4 py-8 text-center text-sm text-muted-foreground">{t("inbox.noMatches")}</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {items.map((item) => (
                <li key={item.id} className={cn("flex flex-col gap-3 p-4", !item.is_read && "bg-signal/5")}>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="min-w-0 text-sm font-medium break-words">{item.name}</span>
                      <Badge variant={STATUS_VARIANT[item.status] || "outline"}>{t(STATUS_KEYS[item.status] || STATUS_KEYS.NEW)}</Badge>
                      {!item.is_read && <Badge variant="secondary">{t("inbox.unread")}</Badge>}
                      <span className="ml-auto text-xs text-muted-foreground">{formatNepalDay(item.created_at, tr)}</span>
                    </div>
                    <p className="text-sm break-all text-muted-foreground">{item.contact}</p>
                    {answerSummary(item.answers, words).map((line, index) => (
                      <p key={index} className="text-sm break-words">
                        <span className="text-muted-foreground">{line.label}: </span>
                        {line.text}
                      </p>
                    ))}
                    {item.owner_note && (
                      <p className="text-xs break-words text-muted-foreground">{t("inbox.noteLine", { note: item.owner_note })}</p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" onClick={() => open(item)}>
                      <ClipboardList data-icon="inline-start" />
                      {t("inbox.view")}
                    </Button>
                    <ContactActions contact={item.contact} />
                  </div>
                </li>
              ))}
            </ul>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
                <ChevronLeft data-icon="inline-start" />
                {t("inbox.previous")}
              </Button>
              <span className="text-sm text-muted-foreground tabular-nums">{t("inbox.page", { page, pages: totalPages, total })}</span>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => goToPage(page + 1)}>
                {t("inbox.next")}
                <ChevronRight data-icon="inline-end" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Sheet open={Boolean(opened)} onOpenChange={(next) => { if (!next) setOpenId(null) }}>
        <SheetContent aria-describedby={undefined} className="gap-4 data-[side=right]:w-full data-[side=right]:sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="break-words">{opened ? opened.name : t("inbox.title")}</SheetTitle>
          </SheetHeader>
          {opened && (
            <InquiryDetail
              key={opened.id}
              item={opened}
              busy={Boolean(busy)}
              onUpdate={(body, doneKey) => run("update", () => update(opened.id, body), doneKey, "inbox.updateFailed")}
              onDelete={() => setDeleting(opened)}
            />
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={Boolean(deleting)} onOpenChange={(next) => { if (!next) setDeleting(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("inbox.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("inbox.deleteBody", { name: deleting?.name || "" })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("inquiry.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                const target = deleting
                const done = await run("remove", () => remove(target.id), "inbox.deleted", "inbox.deleteFailed")
                if (done) setOpenId(null)
              }}
            >
              {t("inbox.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
