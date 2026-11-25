import { useState } from "react"
import { Link } from "react-router-dom"
import {
  BellRing, Check, CircleAlert, ListOrdered, MonitorUp, Phone, Plus, RotateCw, SkipForward, Store, Trash2, Undo2, UserRoundPlus,
  UsersRound, WifiOff,
} from "lucide-react"
import { toast } from "sonner"
import { PANEL } from "@/components/app/page"
import { PERSON_NAME_MAX, isOptionalPhone } from "@/components/app/public/queue-utils"
import { Alert, AlertDescription } from "@/components/ui/alert"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useQueueErrorText, useQueueText } from "@/i18n/use-queue-text"
import { useQueueConsole, useQueues } from "./use-queues"

const NAME_MAX = 40
const NOTE_MAX = 160
const MINUTES = { min: 1, max: 120 }
const WAITING = { min: 1, max: 500 }
/** How long the Undo button stays on a toast. */
const UNDO_MS = 6000

const wholeNumber = (value, { min, max }) => {
  const n = Number(value)
  return /^\d+$/.test(String(value).trim()) && n >= min && n <= max ? n : null
}

function Loading({ label }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label={label}>
      <Skeleton className="h-16 rounded-2xl" />
      <Skeleton className="h-72 rounded-2xl" />
    </div>
  )
}

/** The name field and button that make a new queue. */
function CreateQueue({ onCreate, remaining, max }) {
  const { t } = useQueueText()
  const errorText = useQueueErrorText()
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (!name.trim()) {
      setError(t("create.nameRequired"))
      return
    }
    setBusy(true)
    try {
      await onCreate(name.trim())
      setName("")
      toast.success(t("create.done"))
    } catch (err) {
      setError(errorText(err, "create.failed"))
    } finally {
      setBusy(false)
    }
  }

  if (remaining <= 0) return <p className="text-sm text-muted-foreground">{t("create.limit", { max })}</p>

  return (
    <form onSubmit={submit} noValidate>
      <Field data-invalid={error ? true : undefined}>
        <FieldLabel htmlFor="queue-new-name">{t("create.label")}</FieldLabel>
        <div className="flex flex-wrap gap-2">
          <Input
            id="queue-new-name"
            className="min-w-40 flex-1"
            placeholder={t("create.placeholder")}
            maxLength={NAME_MAX}
            value={name}
            aria-invalid={Boolean(error)}
            onChange={(event) => { setName(event.target.value); setError("") }}
          />
          <Button type="submit" className="rounded-full px-4" disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
            {t("create.button")}
          </Button>
        </div>
        {error ? <FieldError>{error}</FieldError> : <FieldDescription>{t("create.limit", { max })}</FieldDescription>}
      </Field>
    </form>
  )
}

/* Mounted only while open, so every opening starts empty. */
function PersonForm({ onAdd, onClose }) {
  const { t } = useQueueText()
  const errorText = useQueueErrorText()
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [phoneError, setPhoneError] = useState("")
  const [formError, setFormError] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (!isOptionalPhone(phone)) {
      setPhoneError(t("person.phoneInvalid"))
      return
    }
    setBusy(true)
    try {
      await onAdd({ ...(name.trim() ? { name: name.trim() } : {}), ...(phone.trim() ? { phone: phone.trim() } : {}) })
      onClose()
    } catch (err) {
      setFormError(errorText(err, "console.actionFailed"))
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="queue-person-name">{t("person.name")}</FieldLabel>
          <Input id="queue-person-name" autoComplete="off" maxLength={PERSON_NAME_MAX} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field data-invalid={phoneError ? true : undefined}>
          <FieldLabel htmlFor="queue-person-phone">{t("person.phone")}</FieldLabel>
          <Input
            id="queue-person-phone"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            placeholder="98XXXXXXXX"
            maxLength={30}
            value={phone}
            aria-invalid={Boolean(phoneError)}
            onChange={(event) => { setPhone(event.target.value); setPhoneError("") }}
          />
          {phoneError && <FieldError>{phoneError}</FieldError>}
        </Field>
        {formError && <FieldError>{formError}</FieldError>}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>{t("person.cancel")}</Button>
        <Button type="submit" className="rounded-full px-5" disabled={busy}>
          {busy ? <Spinner data-icon="inline-start" /> : <UserRoundPlus data-icon="inline-start" />}
          {t("person.add")}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** One person in the Waiting or Skipped list, with what can be done about them. */
function TicketRow({ ticket, skipped, disabled, onCall, onRequeue, onRemove }) {
  const { t } = useQueueText()
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-muted text-lg font-semibold tabular-nums">{ticket.number}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={ticket.name ? "text-sm font-medium break-words" : "text-sm text-muted-foreground"}>{ticket.name || t("console.noName")}</span>
        {ticket.phone && (
          <a href={`tel:${ticket.phone}`} className="flex w-fit items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline">
            <Phone className="size-3" aria-hidden="true" />
            <span className="tabular-nums">{ticket.phone}</span>
          </a>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
        <Button variant="outline" size="sm" disabled={disabled} onClick={onCall} aria-label={t("console.callAria", { n: ticket.number })}>
          <BellRing data-icon="inline-start" />
          {t("console.call")}
        </Button>
        {skipped && (
          <Button variant="outline" size="sm" disabled={disabled} onClick={onRequeue} aria-label={t("console.requeueAria", { n: ticket.number })}>
            <Undo2 data-icon="inline-start" />
            {t("console.requeue")}
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" disabled={disabled} onClick={onRemove} aria-label={t("console.removeAria", { n: ticket.number })}>
          <Trash2 />
        </Button>
      </div>
    </li>
  )
}

/** Name, minutes per person, the limit and the note; and deleting the queue. Keyed by the queue, so it starts from its saved values. */
function QueueSettings({ queue, onSave, onDelete }) {
  const { t } = useQueueText()
  const errorText = useQueueErrorText()
  const [form, setForm] = useState({ name: queue.name, minutes: String(queue.minutes_per_person), max: String(queue.max_waiting), note: queue.note || "" })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }))
    setErrors((current) => ({ ...current, [key]: undefined }))
  }

  const submit = async (event) => {
    event.preventDefault()
    const minutes = wholeNumber(form.minutes, MINUTES)
    const max = wholeNumber(form.max, WAITING)
    const found = {}
    if (!form.name.trim()) found.name = t("create.nameRequired")
    if (minutes === null) found.minutes = t("settings.numberInvalid", MINUTES)
    if (max === null) found.max = t("settings.numberInvalid", WAITING)
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      await onSave({ name: form.name.trim(), minutes_per_person: minutes, max_waiting: max, note: form.note.trim() })
      toast.success(t("settings.saved"))
    } catch (err) {
      toast.error(errorText(err, "settings.failed"))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className={PANEL}>
      <CardHeader>
        <CardTitle className="text-base">{t("settings.title")}</CardTitle>
      </CardHeader>
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <CardContent>
          <FieldGroup>
            <Field data-invalid={errors.name ? true : undefined}>
              <FieldLabel htmlFor="queue-set-name">{t("settings.name")}</FieldLabel>
              <Input id="queue-set-name" maxLength={NAME_MAX} value={form.name} aria-invalid={Boolean(errors.name)} onChange={set("name")} />
              {errors.name && <FieldError>{errors.name}</FieldError>}
            </Field>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field data-invalid={errors.minutes ? true : undefined}>
                <FieldLabel htmlFor="queue-set-minutes">{t("settings.minutes")}</FieldLabel>
                <Input id="queue-set-minutes" inputMode="numeric" maxLength={3} value={form.minutes} aria-invalid={Boolean(errors.minutes)} onChange={set("minutes")} />
                {errors.minutes ? <FieldError>{errors.minutes}</FieldError> : <FieldDescription>{t("settings.minutesHelp")}</FieldDescription>}
              </Field>
              <Field data-invalid={errors.max ? true : undefined}>
                <FieldLabel htmlFor="queue-set-max">{t("settings.max")}</FieldLabel>
                <Input id="queue-set-max" inputMode="numeric" maxLength={3} value={form.max} aria-invalid={Boolean(errors.max)} onChange={set("max")} />
                {errors.max ? <FieldError>{errors.max}</FieldError> : <FieldDescription>{t("settings.maxHelp")}</FieldDescription>}
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="queue-set-note">{t("settings.note")}</FieldLabel>
              <Textarea id="queue-set-note" rows={2} maxLength={NOTE_MAX} placeholder={t("settings.notePlaceholder")} value={form.note} onChange={set("note")} />
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="flex flex-wrap justify-between gap-2">
          <Button type="submit" className="rounded-full px-5" disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : <Check data-icon="inline-start" />}
            {t("settings.save")}
          </Button>
          <Button type="button" variant="ghost" className="rounded-full text-muted-foreground" onClick={() => setDeleting(true)}>
            <Trash2 data-icon="inline-start" />
            {t("settings.delete")}
          </Button>
        </CardFooter>
      </form>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("settings.deleteBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("person.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>{t("settings.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

/**
 * The console of one queue, made for a receptionist's phone or a tablet on the counter:
 * the number now being served in large type, Call Next as the one big button, and the
 * people waiting and skipped underneath.
 */
function QueueConsole({ queueId, onSync, onDeleted }) {
  const { t } = useQueueText()
  const errorText = useQueueErrorText()
  const { status, data, stale, act, addPerson, update, remove } = useQueueConsole(queueId)
  const [busy, setBusy] = useState("")
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState(null)

  if (status === "loading") return <Loading label={t("state.loading")} />
  if (status !== "ready" || !data) {
    return (
      <Alert>
        <CircleAlert />
        <AlertDescription>{t(status === "missing" ? "error.code.not_found" : "state.errorBody")}</AlertDescription>
      </Alert>
    )
  }

  const { queue, current, waiting, skipped } = data
  const currentId = current ? current.id : null

  const undo = async (steps) => {
    try {
      await act({ action: "undo", steps })
      toast.success(t("console.undone"))
    } catch {
      toast.error(t("console.undoFailed"))
    }
  }

  /** Sends one tap. `message(result)` words the toast; a tap that can be taken back gets an Undo button. */
  const run = async (name, body, message) => {
    setBusy(name)
    try {
      const result = await act(body)
      const steps = Array.isArray(result?.undo) ? result.undo : []
      toast.success(message(result), steps.length ? { duration: UNDO_MS, action: { label: t("console.undo"), onClick: () => undo(steps) } } : undefined)
    } catch (err) {
      toast.error(errorText(err, "console.actionFailed"))
    } finally {
      setBusy("")
    }
  }

  const callNext = () => run("call_next", { action: "call_next", current: currentId }, (result) =>
    (result?.called ? t("console.toast.called", { n: result.called }) : t("console.toast.noneLeft")))
  const callTicket = (ticket) => run(`call-${ticket.id}`, { action: "call_ticket", current: currentId, ticket_id: ticket.id }, () => t("console.toast.called", { n: ticket.number }))
  const requeue = (ticket) => run(`requeue-${ticket.id}`, { action: "requeue", ticket_id: ticket.id }, () => t("console.toast.requeued", { n: ticket.number }))
  const removeTicket = (ticket) => run(`remove-${ticket.id}`, { action: "remove", ticket_id: ticket.id }, () => t("console.toast.removed", { n: ticket.number }))

  const toggleOpen = async (next) => {
    setBusy("open")
    try {
      const result = await update({ is_open: next })
      onSync(result.queue)
      toast.success(t(next ? "console.opened" : "console.closedToast"))
    } catch (err) {
      toast.error(errorText(err, "settings.failed"))
    } finally {
      setBusy("")
    }
  }

  const saveSettings = async (payload) => {
    const result = await update(payload)
    onSync(result.queue)
  }

  const deleteQueue = async () => {
    try {
      await remove()
      toast.success(t("settings.deleted"))
      onDeleted(queueId)
    } catch (err) {
      toast.error(errorText(err, "settings.deleteFailed"))
    }
  }

  const working = Boolean(busy)
  const nobodyLeft = !current && waiting.length === 0

  return (
    <div className="flex flex-col gap-4">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <span className="min-w-0 break-words">{queue.name}</span>
            <Badge variant={queue.is_open ? "default" : "outline"}>{t(queue.is_open ? "list.open" : "list.closed")}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Field orientation="horizontal">
            <FieldContent>
              <FieldLabel htmlFor="queue-open">{t("console.openLabel")}</FieldLabel>
              <FieldDescription>{t("console.openHelp")}</FieldDescription>
            </FieldContent>
            <Switch id="queue-open" checked={queue.is_open} onCheckedChange={toggleOpen} disabled={busy === "open"} />
          </Field>

          {stale && (
            <Alert>
              <WifiOff />
              <AlertDescription>{t("console.stale")}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-col items-center gap-1 rounded-2xl bg-signal/10 px-4 py-6 text-center" role="status" aria-live="polite">
            <span className="text-sm font-medium text-muted-foreground">{t("console.nowServing")}</span>
            {current ? (
              <>
                <span className="font-sans text-8xl leading-none font-semibold tabular-nums">{current.number}</span>
                {current.name && <span className="max-w-full text-base font-medium break-words">{current.name}</span>}
              </>
            ) : (
              <span className="py-4 text-2xl font-semibold text-muted-foreground">{t("console.nobody")}</span>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3">
            <div className="flex flex-col rounded-xl border px-4 py-3">
              <dt className="text-xs text-muted-foreground">{t("console.waitingCount")}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{waiting.length}</dd>
            </div>
            <div className="flex flex-col rounded-xl border px-4 py-3">
              <dt className="text-xs text-muted-foreground">{t("console.servedCount")}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{data.served}</dd>
            </div>
          </dl>

          <Button size="lg" className="h-16 rounded-2xl text-lg" onClick={callNext} disabled={working || nobodyLeft}>
            {busy === "call_next" ? <Spinner data-icon="inline-start" /> : <BellRing data-icon="inline-start" />}
            {t(current || waiting.length === 0 ? "console.callNext" : "console.callFirst")}
          </Button>

          <div className="grid grid-cols-3 gap-2">
            <Button
              variant="outline"
              className="h-12 rounded-xl px-2"
              disabled={working || !current}
              onClick={() => run("recall", { action: "recall" }, () => t("console.toast.recalled", { n: current.number }))}
            >
              <RotateCw data-icon="inline-start" />
              <span className="truncate">{t("console.recall")}</span>
            </Button>
            <Button
              variant="outline"
              className="h-12 rounded-xl px-2"
              disabled={working || !current}
              onClick={() => run("skip", { action: "skip" }, () => t("console.toast.skipped", { n: current.number }))}
            >
              <SkipForward data-icon="inline-start" />
              <span className="truncate">{t("console.skip")}</span>
            </Button>
            <Button
              variant="outline"
              className="h-12 rounded-xl px-2"
              disabled={working || !current}
              onClick={() => run("serve", { action: "serve" }, () => t("console.toast.served", { n: current.number }))}
            >
              <Check data-icon="inline-start" />
              <span className="truncate">{t("console.serve")}</span>
            </Button>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="h-11 min-w-36 flex-1 rounded-full" onClick={() => setAdding(true)}>
              <UserRoundPlus data-icon="inline-start" />
              {t("console.addPerson")}
            </Button>
            <Button variant="secondary" className="h-11 min-w-36 flex-1 rounded-full" asChild>
              <Link to={`/queue-display/${queue.id}`} target="_blank" rel="noreferrer" title={t("console.displayHelp")}>
                <MonitorUp data-icon="inline-start" />
                {t("console.display")}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UsersRound className="size-4 text-signal" aria-hidden="true" />
            {t("console.waitingTitle")}
            <Badge variant="secondary" className="tabular-nums">{waiting.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {waiting.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("console.waitingEmpty")}</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-xl border">
              {waiting.map((ticket) => (
                <TicketRow key={ticket.id} ticket={ticket} disabled={working} onCall={() => callTicket(ticket)} onRemove={() => setRemoving(ticket)} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {skipped.length > 0 && (
        <Card className={PANEL}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <SkipForward className="size-4 text-signal" aria-hidden="true" />
              {t("console.skippedTitle")}
              <Badge variant="secondary" className="tabular-nums">{skipped.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y rounded-xl border">
              {skipped.map((ticket) => (
                <TicketRow
                  key={ticket.id}
                  ticket={ticket}
                  skipped
                  disabled={working}
                  onCall={() => callTicket(ticket)}
                  onRequeue={() => requeue(ticket)}
                  onRemove={() => setRemoving(ticket)}
                />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <QueueSettings key={queue.id} queue={queue} onSave={saveSettings} onDelete={deleteQueue} />

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("person.title")}</DialogTitle>
            <DialogDescription>{t("person.description")}</DialogDescription>
          </DialogHeader>
          {adding && (
            <PersonForm
              onAdd={async (payload) => {
                const result = await addPerson(payload)
                if (result?.ticket) toast.success(t("console.toast.added", { n: result.ticket.number }))
              }}
              onClose={() => setAdding(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(removing)} onOpenChange={(open) => { if (!open) setRemoving(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("console.removeTitle", { n: removing?.number ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("console.removeBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("person.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (removing) removeTicket(removing) }}>{t("console.remove")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/**
 * The Queue tab of the Requests page: the owner's queues (up to three), and the console of
 * the one selected. For Business profiles; anyone else is told how to switch.
 */
export function QueueTab() {
  const { t } = useQueueText()
  const { status, isBusiness, queues, maxQueues, retry, create, sync, drop } = useQueues()
  const [picked, setPicked] = useState("")

  if (status === "loading") return <Loading label={t("state.loading")} />
  if (status === "error") {
    return (
      <Empty className="border py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon"><CircleAlert /></EmptyMedia>
          <EmptyTitle>{t("state.errorTitle")}</EmptyTitle>
          <EmptyDescription>{t("state.errorBody")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" className="h-9 rounded-full px-4" onClick={retry}>
            <RotateCw data-icon="inline-start" />
            {t("state.retry")}
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  if (!isBusiness && queues.length === 0) {
    return (
      <Empty className="border py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon"><Store /></EmptyMedia>
          <EmptyTitle>{t("empty.notBusiness.title")}</EmptyTitle>
          <EmptyDescription>{t("empty.notBusiness.body")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild variant="outline" className="h-9 rounded-full px-4">
            <Link to="/digital-profile">{t("empty.openProfile")}</Link>
          </Button>
        </EmptyContent>
      </Empty>
    )
  }

  const handleCreate = async (name) => {
    const queue = await create(name)
    if (queue?.id) setPicked(queue.id)
  }

  if (queues.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Empty className="border py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon"><ListOrdered /></EmptyMedia>
            <EmptyTitle>{t("empty.none.title")}</EmptyTitle>
            <EmptyDescription>{t("empty.none.body")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
        <Card className={PANEL}>
          <CardContent>
            <CreateQueue onCreate={handleCreate} remaining={maxQueues} max={maxQueues} />
          </CardContent>
        </Card>
      </div>
    )
  }

  const selected = queues.find((queue) => queue.id === picked) || queues[0]

  return (
    <div className="flex flex-col gap-4">
      <Card className={PANEL}>
        <CardHeader>
          <CardTitle className="text-base">{t("list.title")}</CardTitle>
          <CardDescription>{t("list.description")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {queues.length > 1 && (
            <ToggleGroup
              type="single"
              variant="outline"
              value={selected.id}
              onValueChange={(value) => value && setPicked(value)}
              className="w-full flex-wrap"
              aria-label={t("list.title")}
            >
              {queues.map((queue) => (
                <ToggleGroupItem key={queue.id} value={queue.id} className="h-auto min-h-10 min-w-28 flex-1 gap-2 py-1.5">
                  <span className="min-w-0 truncate">{queue.name}</span>
                  <span className={queue.is_open ? "size-2 shrink-0 rounded-full bg-signal" : "size-2 shrink-0 rounded-full bg-muted-foreground/40"} aria-hidden="true" />
                  <span className="sr-only">{t(queue.is_open ? "list.open" : "list.closed")}</span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          <CreateQueue onCreate={handleCreate} remaining={maxQueues - queues.length} max={maxQueues} />
        </CardContent>
      </Card>

      <QueueConsole key={selected.id} queueId={selected.id} onSync={sync} onDeleted={(id) => { drop(id); setPicked("") }} />
    </div>
  )
}
