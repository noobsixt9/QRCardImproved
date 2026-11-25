import { useState } from "react"
import { Link } from "react-router-dom"
import {
  CalendarClock, CalendarPlus, Check, Info, Mail, MessageCircle, MessageSquare, Phone, Trash2, X,
} from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import {
  MAX_DAYS_AHEAD, MAX_OWNER_NOTE, addDays, buildIcs, downloadTextFile, formatNepalDateTime, formatNepalDay, nepalDateKey,
  splitNepal, telLink, timeProblem, toNepalIso, whatsappLink,
} from "@/components/app/public/appointment-utils"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { useRequestsErrorText, useRequestsText } from "@/i18n/use-requests-text"
import { RequestsEmpty, RequestsError, RequestsLoading, SETTINGS_PATH } from "./requests-empty"

const STATUS_VARIANT = { PENDING: "default", PROPOSED: "secondary", CONFIRMED: "secondary", DECLINED: "outline", CANCELLED: "outline" }
const GROUPS = ["pending", "upcoming", "past"]
const PAST_SHOWN = 10

/** The time that matters for a request right now: the offer while one is open, otherwise the time asked for or agreed. */
const effectiveTime = (item) => (item.status === "PROPOSED" && item.proposed_at ? item.proposed_at : item.preferred_at)
const timeOf = (value) => new Date(value).getTime() || 0

function sortGroup(group, items) {
  const rows = [...items]
  if (group === "past") return rows.sort((a, b) => timeOf(b.created_at) - timeOf(a.created_at))
  return rows.sort((a, b) => timeOf(effectiveTime(a)) - timeOf(effectiveTime(b)))
}

/** "Suggest Another Time": a date and time (Nepal time) and a short note back to the customer. */
function ProposeDialog({ item, onClose, onSubmit }) {
  const { t } = useRequestsText()
  const errorText = useRequestsErrorText()
  const [today] = useState(() => nepalDateKey())
  const [form, setForm] = useState(() => ({ ...splitNepal(effectiveTime(item)), note: "" }))
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const set = (key) => (e) => {
    const value = e.target.value
    setForm((current) => ({ ...current, [key]: value }))
    setError("")
  }

  const submit = async (e) => {
    e.preventDefault()
    const problem = timeProblem(form.date, form.time)
    if (problem) {
      setError(t(`form.errorTime.${problem}`, { days: MAX_DAYS_AHEAD }))
      return
    }
    setSaving(true)
    try {
      await onSubmit({ action: "propose", proposed_at: toNepalIso(form.date, form.time), note: form.note.trim() })
      onClose()
    } catch (err) {
      setError(errorText(err, "owner.failed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-4">
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="rq-date">{t("form.date")}</FieldLabel>
              <Input id="rq-date" type="date" min={today} max={addDays(today, MAX_DAYS_AHEAD)} value={form.date} aria-invalid={Boolean(error)} onChange={set("date")} />
            </Field>
            <Field data-invalid={error ? true : undefined}>
              <FieldLabel htmlFor="rq-time">{t("form.time")}</FieldLabel>
              <Input id="rq-time" type="time" step={300} value={form.time} aria-invalid={Boolean(error)} onChange={set("time")} />
            </Field>
          </div>
          {error ? <FieldError>{error}</FieldError> : <FieldDescription>{t("owner.proposeTimeHelp")}</FieldDescription>}
        </div>
        <Field>
          <FieldLabel htmlFor="rq-note">{t("owner.noteLabel")}</FieldLabel>
          <Textarea id="rq-note" rows={2} maxLength={MAX_OWNER_NOTE} value={form.note} onChange={set("note")} placeholder={t("owner.proposeNotePlaceholder")} />
          <FieldDescription>{t("owner.noteHelp", { name: item.name })}</FieldDescription>
        </Field>
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("form.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          {t("owner.proposeSend")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** Declining (or calling off a confirmed appointment), with an optional note for the customer. */
function DeclineDialog({ item, onClose, onSubmit }) {
  const { t } = useRequestsText()
  const errorText = useRequestsErrorText()
  const [note, setNote] = useState("")
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      await onSubmit({ action: "decline", note: note.trim() })
      onClose()
    } catch (err) {
      setError(errorText(err, "owner.failed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="rq-decline-note">{t("owner.noteLabel")}</FieldLabel>
          <Textarea id="rq-decline-note" rows={2} maxLength={MAX_OWNER_NOTE} value={note} onChange={(e) => { setNote(e.target.value); setError("") }} placeholder={t("owner.declineNotePlaceholder")} />
          <FieldDescription>{t("owner.noteHelp", { name: item.name })}</FieldDescription>
        </Field>
        {error && <FieldError>{error}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("owner.keep")}</Button>
        <Button type="submit" variant="destructive" className="rounded-full px-5" disabled={saving}>
          {saving && <Spinner data-icon="inline-start" />}
          {t(item.status === "CONFIRMED" ? "owner.cancelAppointment" : "owner.decline")}
        </Button>
      </DialogFooter>
    </form>
  )
}

function AppointmentRow({ item, businessName, working, onConfirm, onPropose, onDecline, onRemove }) {
  const { t } = useRequestsText()
  const when = formatNepalDateTime(item.preferred_at, t)
  const proposed = formatNepalDateTime(item.proposed_at, t)
  const open = item.group !== "past"
  const can = (action) => open && item.actions?.includes(action)
  const name = item.name || t("owner.unnamed")

  const messageKey = !open ? "wa.other" : item.status === "CONFIRMED" ? "wa.confirmed" : item.status === "PROPOSED" ? "wa.proposed" : "wa.pending"
  const whatsapp = whatsappLink(item.phone, t(messageKey, { name, business: businessName, when, proposed }))
  const tel = telLink(item.phone)

  const addToCalendar = () => {
    const ics = buildIcs({
      id: item.id,
      start: item.preferred_at,
      summary: item.service ? t("ics.summaryService", { name, service: item.service }) : t("ics.summary", { name }),
      description: [t("ics.phone", { phone: item.phone }), item.note ? t("ics.note", { note: item.note }) : ""].filter(Boolean).join("\n"),
    })
    if (ics) downloadTextFile(`appointment-${item.id.slice(0, 8)}.ics`, ics, "text/calendar;charset=utf-8")
  }

  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-0 font-medium break-words">{name}</span>
          <Badge variant={STATUS_VARIANT[item.status] || "outline"}>{t(`owner.status.${item.status}`)}</Badge>
          {item.service && <Badge variant="outline" className="max-w-full"><span className="truncate">{item.service}</span></Badge>}
        </div>

        {item.status === "PROPOSED" ? (
          <>
            <p className="flex items-start gap-1.5 text-sm font-medium">
              <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{t("owner.youSuggested", { when: proposed })}</span>
            </p>
            <p className="pl-5.5 text-sm text-muted-foreground">{t("owner.askedFor", { when })}</p>
          </>
        ) : (
          <p className="flex items-start gap-1.5 text-sm font-medium">
            <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{when}</span>
          </p>
        )}

        {item.note && (
          <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
            <MessageSquare className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words whitespace-pre-line">{item.note}</span>
          </p>
        )}
        {item.owner_note && <p className="pl-5.5 text-sm break-words">{t("owner.yourNote", { note: item.owner_note })}</p>}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="flex min-w-0 items-center gap-1.5">
            <Phone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            {tel ? <a href={tel} className="underline-offset-4 hover:underline">{item.phone}</a> : <span>{item.phone}</span>}
          </span>
          {item.email && (
            <span className="flex min-w-0 items-center gap-1.5">
              <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <a href={`mailto:${item.email}`} className="truncate underline-offset-4 hover:underline">{item.email}</a>
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("owner.sent", { when: formatNepalDay(item.created_at, t) })}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {can("confirm") && (
          <Button size="sm" disabled={Boolean(working)} onClick={onConfirm}>
            {working === "confirm" ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            {t(item.status === "PROPOSED" ? "owner.markConfirmed" : "owner.confirm")}
          </Button>
        )}
        {can("propose") && (
          <Button variant="outline" size="sm" disabled={Boolean(working)} onClick={onPropose}>
            <CalendarClock data-icon="inline-start" />
            {t(item.status === "PENDING" ? "owner.propose" : "owner.changeTime")}
          </Button>
        )}
        {can("decline") && (
          <Button variant="outline" size="sm" disabled={Boolean(working)} onClick={onDecline}>
            <X data-icon="inline-start" />
            {t(item.status === "CONFIRMED" ? "owner.cancelAppointment" : "owner.decline")}
          </Button>
        )}
        {open && item.status === "CONFIRMED" && (
          <Button variant="outline" size="sm" onClick={addToCalendar}>
            <CalendarPlus data-icon="inline-start" />
            {t("owner.addToCalendar")}
          </Button>
        )}
        {whatsapp && (
          <Button variant="outline" size="sm" asChild>
            <a href={whatsapp} target="_blank" rel="noreferrer noopener">
              <MessageCircle data-icon="inline-start" />
              {t("owner.whatsapp")}
            </a>
          </Button>
        )}
        {tel && (
          <Button variant="outline" size="sm" asChild>
            <a href={tel}>
              <Phone data-icon="inline-start" />
              {t("owner.call")}
            </a>
          </Button>
        )}
        {!open && (
          <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={Boolean(working)} onClick={onRemove}>
            {working === "remove" ? <Spinner data-icon="inline-start" /> : <Trash2 data-icon="inline-start" />}
            {t("owner.remove")}
          </Button>
        )}
      </div>
    </li>
  )
}

/**
 * The Appointments tab: requests grouped into Needs Reply, Upcoming and Past, each a card
 * with what the customer asked for and what the owner can do next. `data` is useAppointments().
 */
export function AppointmentsTab({ data }) {
  const { status, items, businessName, isBusiness, enabled, retry, decide, remove } = data
  const { t } = useRequestsText()
  const errorText = useRequestsErrorText()
  const [busy, setBusy] = useState(null)
  // Which dialog is open and for which request: { kind: "propose" | "decline" | "remove", item }.
  const [dialog, setDialog] = useState(null)
  const [showAllPast, setShowAllPast] = useState(false)

  if (status === "loading") return <RequestsLoading label={t("state.loadingAppointments")} />
  if (status === "error") return <RequestsError onRetry={retry} />
  if (items.length === 0) return <RequestsEmpty kind="appointments" isBusiness={isBusiness} enabled={enabled} icon={CalendarClock} />

  const closeDialog = () => setDialog(null)
  const dialogItem = dialog?.item

  const confirm = async (item) => {
    setBusy({ id: item.id, action: "confirm" })
    try {
      await decide(item.id, { action: "confirm" })
      toast.success(t("owner.confirmed", { name: item.name }))
    } catch (err) {
      toast.error(errorText(err, "owner.failed"))
    } finally {
      setBusy(null)
    }
  }

  const removeItem = async (item) => {
    setBusy({ id: item.id, action: "remove" })
    try {
      await remove(item.id)
      toast.success(t("owner.removed"))
    } catch (err) {
      toast.error(errorText(err, "owner.removeFailed"))
    } finally {
      setBusy(null)
    }
  }

  const submitDialog = async (body) => {
    await decide(dialogItem.id, body)
    toast.success(t(body.action === "propose" ? "owner.proposed" : "owner.declined", { name: dialogItem.name }))
  }

  return (
    <div className="flex flex-col gap-4">
      {!enabled && (
        <Alert>
          <Info />
          <AlertTitle>{t("owner.offTitle")}</AlertTitle>
          <AlertDescription>
            {t("owner.offBody")}{" "}
            <Link to={SETTINGS_PATH} className="font-medium underline underline-offset-4">{t("empty.openProfile")}</Link>
          </AlertDescription>
        </Alert>
      )}

      {GROUPS.map((group) => {
        const all = sortGroup(group, items.filter((item) => item.group === group))
        // The empty "Needs Reply" card stays, so it is plain that nothing is waiting.
        if (all.length === 0 && group !== "pending") return null
        const rows = group === "past" && !showAllPast ? all.slice(0, PAST_SHOWN) : all
        return (
          <Card key={group} className={PANEL}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                {t(`group.${group}.title`)}
                {all.length > 0 && <Badge variant={group === "pending" ? "default" : "secondary"} className="tabular-nums">{all.length}</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {all.length === 0 ? (
                <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">{t("group.pending.empty")}</p>
              ) : (
                <ul className="flex flex-col divide-y rounded-xl border">
                  {rows.map((item) => (
                    <AppointmentRow
                      key={item.id}
                      item={item}
                      businessName={businessName}
                      working={busy?.id === item.id ? busy.action : null}
                      onConfirm={() => confirm(item)}
                      onPropose={() => setDialog({ kind: "propose", item })}
                      onDecline={() => setDialog({ kind: "decline", item })}
                      onRemove={() => setDialog({ kind: "remove", item })}
                    />
                  ))}
                </ul>
              )}
              {group === "past" && all.length > PAST_SHOWN && (
                <Button variant="outline" className="h-9 self-center rounded-full px-4" aria-expanded={showAllPast} onClick={() => setShowAllPast((v) => !v)}>
                  {showAllPast ? t("group.past.showLess") : t("group.past.showAll", { n: all.length })}
                </Button>
              )}
            </CardContent>
          </Card>
        )
      })}

      <Dialog open={dialog?.kind === "propose"} onOpenChange={(open) => { if (!open) closeDialog() }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("owner.proposeTitle")}</DialogTitle>
            <DialogDescription>{t("owner.proposeDescription", { name: dialogItem?.name || "" })}</DialogDescription>
          </DialogHeader>
          {dialog?.kind === "propose" && <ProposeDialog item={dialogItem} onClose={closeDialog} onSubmit={submitDialog} />}
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "decline"} onOpenChange={(open) => { if (!open) closeDialog() }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t(dialogItem?.status === "CONFIRMED" ? "owner.cancelTitle" : "owner.declineTitle")}</DialogTitle>
            <DialogDescription>{t("owner.declineDescription", { name: dialogItem?.name || "" })}</DialogDescription>
          </DialogHeader>
          {dialog?.kind === "decline" && <DeclineDialog item={dialogItem} onClose={closeDialog} onSubmit={submitDialog} />}
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog?.kind === "remove"} onOpenChange={(open) => { if (!open) closeDialog() }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("owner.removeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("owner.removeBody", { name: dialogItem?.name || "" })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("form.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => removeItem(dialogItem)}>{t("owner.remove")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
