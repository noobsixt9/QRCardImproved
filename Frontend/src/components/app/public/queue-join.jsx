import { useState } from "react"
import { BellRing, Check, CircleCheck, Copy, ListOrdered, LogOut, TriangleAlert, WifiOff } from "lucide-react"
import { toast } from "sonner"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { publicProfileUrl } from "@/config/surfaces"
import { useQueueErrorText, useQueueText } from "@/i18n/use-queue-text"
import { cn } from "@/lib/utils"
import { PERSON_NAME_MAX, formatEstimate, isOptionalPhone, ticketEnded, ticketLink, waitingText } from "./queue-utils"
import { SectionHeading } from "./section-heading"
import { useQueue } from "./use-queue"

const PANEL = "flex flex-col overflow-hidden rounded-2xl border bg-background"

/** "Now serving 12 · 4 people waiting", in two cells. `nowServing` is null before the first call of the day. */
function QueueNumbers({ queue, tone }) {
  const { t } = useQueueText()
  return (
    <dl className="grid grid-cols-2 divide-x" style={tone.line}>
      <div className="flex flex-col gap-0.5 px-4 py-3" style={tone.line}>
        <dt className="text-xs text-muted-foreground" style={tone.muted}>{t("public.nowServing")}</dt>
        <dd className={cn("font-semibold tabular-nums", queue.nowServing === null ? "text-base" : "text-3xl leading-none")}>
          {queue.nowServing === null ? t("public.notStarted") : queue.nowServing}
        </dd>
      </div>
      <div className="flex flex-col gap-0.5 px-4 py-3" style={tone.line}>
        <dt className="text-xs text-muted-foreground" style={tone.muted}>{t("console.waitingCount")}</dt>
        <dd className="text-base font-medium">{waitingText(queue.waiting, t)}</dd>
      </div>
    </dl>
  )
}

/** The estimated wait, always labelled as an estimate. Says "no wait" when nobody is ahead. */
function EstimateLine({ estimate, tone, className }) {
  const { t } = useQueueText()
  return (
    <p className={cn("text-sm", className)}>
      <span className="text-muted-foreground" style={tone.muted}>{t("public.estimate")}: </span>
      <span className="font-medium">{estimate ? formatEstimate(estimate, t) : t("public.noWait")}</span>
    </p>
  )
}

/* Mounted only while its queue's form is open, so each opening starts empty. */
function JoinForm({ queue, onJoin, onCancel, tone }) {
  const { t, isNepali } = useQueueText()
  const errorText = useQueueErrorText()
  const labelClass = isNepali ? "leading-snug" : undefined
  const [name, setName] = useState("")
  const [phone, setPhone] = useState("")
  const [phoneError, setPhoneError] = useState("")
  const [formError, setFormError] = useState("")
  const [sending, setSending] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (!isOptionalPhone(phone)) {
      setPhoneError(t("public.phoneInvalid"))
      return
    }
    try {
      setSending(true)
      setFormError("")
      await onJoin(queue.id, { name, phone })
    } catch (err) {
      setFormError(errorText(err, "public.joinFailed"))
      setSending(false)
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 border-t px-4 py-4" style={tone.line} noValidate>
      <FieldGroup className="gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor={`queue-name-${queue.id}`} className={labelClass}>{t("public.name")}</FieldLabel>
            <Input
              id={`queue-name-${queue.id}`}
              autoComplete="name"
              maxLength={PERSON_NAME_MAX}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field data-invalid={phoneError ? true : undefined}>
            <FieldLabel htmlFor={`queue-phone-${queue.id}`} className={labelClass}>{t("public.phone")}</FieldLabel>
            <Input
              id={`queue-phone-${queue.id}`}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98XXXXXXXX"
              maxLength={30}
              value={phone}
              aria-invalid={Boolean(phoneError)}
              onChange={(event) => { setPhone(event.target.value); setPhoneError("") }}
            />
            {phoneError && <FieldError>{phoneError}</FieldError>}
          </Field>
        </div>
        <FieldDescription style={tone.muted}>{t("public.fieldsHelp")}</FieldDescription>
        {formError && <FieldError>{formError}</FieldError>}
      </FieldGroup>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" className="h-11 min-w-36 flex-1 rounded-full" style={tone.primaryButton} disabled={sending}>
          {sending ? t("public.joining") : t("public.getNumber")}
        </Button>
        <Button type="button" variant="secondary" size="lg" className="h-11 rounded-full px-5" style={tone.secondaryButton} onClick={onCancel} disabled={sending}>
          {t("public.cancel")}
        </Button>
      </div>
    </form>
  )
}

/** One open queue: its numbers, the estimate for someone joining now, and the way in. */
function OpenQueue({ queue, open, onOpen, onClose, onJoin, preview, tone }) {
  const { t } = useQueueText()
  return (
    <li className={PANEL} style={tone.panel}>
      <div className="flex flex-col gap-1 px-4 pt-3.5 pb-3">
        <h3 className="text-base font-semibold break-words">{queue.name}</h3>
        {queue.note && <p className="text-sm break-words text-muted-foreground" style={tone.muted}>{queue.note}</p>}
      </div>
      <div className="border-t" style={tone.line}>
        <QueueNumbers queue={queue} tone={tone} />
      </div>
      <div className="flex flex-col gap-1 border-t px-4 py-3" style={tone.line}>
        <EstimateLine estimate={queue.estimate} tone={tone} />
        {queue.estimate && <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("public.estimateNote")}</p>}
      </div>
      {open && !queue.full ? (
        <JoinForm queue={queue} onJoin={onJoin} onCancel={onClose} tone={tone} />
      ) : (
        <div className="flex flex-col gap-2 border-t px-4 py-3" style={tone.line}>
          <Button
            type="button"
            size="lg"
            className="h-11 rounded-full"
            style={queue.full ? undefined : tone.primaryButton}
            onClick={onOpen}
            disabled={queue.full || preview}
            title={preview ? t("public.previewOff") : undefined}
            aria-label={queue.full ? undefined : t("public.joinQueue", { queue: queue.name })}
          >
            <ListOrdered data-icon="inline-start" />
            {t(queue.full ? "public.full" : "public.join")}
          </Button>
          {queue.full && <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("public.fullBody")}</p>}
        </div>
      )}
    </li>
  )
}

const ENDED_TEXT = {
  SERVED: ["ticket.served", "ticket.servedBody"],
  CANCELLED: ["ticket.cancelled", "ticket.cancelledBody"],
  EXPIRED: ["ticket.expired", "ticket.expiredBody"],
}

/**
 * The visitor's own ticket: their number in large type, how many are ahead, the estimate,
 * and a clear change of colour with "It Is Your Turn" once the counter calls them.
 */
function Ticket({ ticket, stale, onLeave, onDismiss, onCopyLink, copied, tone }) {
  const { t, isNepali } = useQueueText()
  const errorText = useQueueErrorText()
  const [confirming, setConfirming] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const called = ticket.status === "CALLED"
  const waiting = ticket.status === "WAITING"
  const skipped = ticket.status === "SKIPPED"
  const ended = ticketEnded(ticket)
  const queue = ticket.queue

  const leave = async () => {
    setLeaving(true)
    try {
      await onLeave()
    } catch (err) {
      toast.error(errorText(err, "ticket.leaveFailed"))
      setLeaving(false)
    }
  }

  // Called: the whole ticket takes the accent colour, so the change is seen across a room.
  const calledStyle = tone.themed ? tone.primaryButton : undefined
  const heading = called ? "ticket.yourTurn" : skipped ? "ticket.skipped" : ended ? ENDED_TEXT[ticket.status][0] : ""
  const body = called ? "ticket.yourTurnBody" : skipped ? "ticket.skippedBody" : ended ? ENDED_TEXT[ticket.status][1] : ""

  return (
    <div className={PANEL} style={tone.panel}>
      <div
        className={cn("flex flex-col items-center gap-2 px-4 py-6 text-center", called && "bg-signal text-signal-foreground")}
        style={called ? calledStyle : undefined}
        role="status"
        aria-live="polite"
      >
        {queue && <p className={cn("text-sm font-medium break-words", !called && "text-muted-foreground")} style={called ? undefined : tone.muted}>{queue.name}</p>}
        <p className="text-xs tracking-wide uppercase opacity-80">{t("ticket.yourNumber")}</p>
        <p className={cn("font-sans text-7xl leading-none font-semibold tabular-nums", (ended || skipped) && "opacity-50")}>{ticket.number}</p>
        {heading && (
          <p className={cn("mt-2 flex items-center justify-center gap-2 text-xl font-semibold", isNepali ? "leading-snug" : "leading-tight")}>
            {called && <BellRing className="size-5 shrink-0 motion-safe:animate-bounce" aria-hidden="true" />}
            {ticket.status === "SERVED" && <CircleCheck className="size-5 shrink-0" aria-hidden="true" />}
            {skipped && <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />}
            {t(heading)}
          </p>
        )}
        {body && <p className="max-w-xs text-sm text-pretty opacity-90">{t(body)}</p>}
        {waiting && (
          <p className="mt-1 text-base font-medium">
            {ticket.ahead > 0 ? t(ticket.ahead === 1 ? "ticket.ahead.one" : "ticket.ahead.other", { n: ticket.ahead }) : t("ticket.next")}
          </p>
        )}
      </div>

      {waiting && queue && (
        <>
          <div className="border-t" style={tone.line}>
            <QueueNumbers queue={queue} tone={tone} />
          </div>
          <div className="flex flex-col gap-1 border-t px-4 py-3" style={tone.line}>
            {ticket.estimate && <EstimateLine estimate={ticket.estimate} tone={tone} />}
            {ticket.estimate && <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("public.estimateNote")}</p>}
            <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("ticket.keepOpen")}</p>
            {!queue.isOpen && <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("ticket.closedNote")}</p>}
          </div>
        </>
      )}

      {queue?.note && !ended && (
        <p className="border-t px-4 py-3 text-sm break-words text-muted-foreground" style={{ ...tone.line, ...tone.muted }}>{queue.note}</p>
      )}

      {stale && !ended && (
        <p className="flex items-center gap-2 border-t px-4 py-2.5 text-xs text-muted-foreground" style={{ ...tone.line, ...tone.muted }}>
          <WifiOff className="size-3.5 shrink-0" aria-hidden="true" />
          {t("ticket.offline")}
        </p>
      )}

      <div className="flex flex-col gap-2 border-t px-4 py-3" style={tone.line}>
        {ended ? (
          <Button type="button" variant="secondary" size="lg" className="h-11 rounded-full" style={tone.secondaryButton} onClick={onDismiss}>
            {t("ticket.done")}
          </Button>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" className="h-10 min-w-40 flex-1 rounded-full" style={tone.secondaryButton} onClick={onCopyLink}>
                {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
                {t("ticket.copyLink")}
              </Button>
              <Button type="button" variant="secondary" className="h-10 min-w-32 flex-1 rounded-full" style={tone.secondaryButton} onClick={() => setConfirming(true)} disabled={leaving}>
                <LogOut data-icon="inline-start" />
                {t("ticket.leave")}
              </Button>
            </div>
            <p className="text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("ticket.linkHelp")}</p>
          </>
        )}
      </div>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent className="font-sans">
          <AlertDialogHeader>
            <AlertDialogTitle className={isNepali ? "leading-snug" : undefined}>{t("ticket.leaveTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("ticket.leaveBody", { n: ticket.number })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("ticket.stay")}</AlertDialogCancel>
            <AlertDialogAction onClick={leave}>{t("ticket.leaveConfirm")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/**
 * "Join the Queue" on a business profile. Shows the business's open queues (numbers and
 * counts only) and lets a visitor take a number; once they hold one it shows their ticket
 * instead, which follows the line on its own and tells them when it is their turn.
 * Renders nothing when no queue is open and the visitor holds no ticket. In a `preview`
 * nothing is fetched, so nothing shows.
 */
export function QueueJoin({ username, tone = {}, preview = false }) {
  const { t, containerProps, toastOptions } = useQueueText()
  const { ready, queues, ticket, stale, join, leave, dismiss, token } = useQueue(username, !preview)
  const [openId, setOpenId] = useState("")
  const [copied, setCopied] = useState(false)

  if (!ready || (!ticket && queues.length === 0)) return null

  const handleJoin = async (queueId, person) => {
    const mine = await join(queueId, person)
    setOpenId("")
    if (mine) toast.success(t("public.joined", { n: mine.number }), toastOptions)
  }

  const handleLeave = async () => {
    await leave()
    toast.success(t("ticket.left"), toastOptions)
  }

  const copyLink = async () => {
    const held = token()
    if (!held) return
    try {
      await navigator.clipboard.writeText(ticketLink(publicProfileUrl(username), held))
      setCopied(true)
      toast.success(t("ticket.linkCopied"), toastOptions)
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast.error(t("ticket.linkCopyFailed"), toastOptions)
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label={t("public.aria")} {...containerProps()}>
      <SectionHeading icon={ListOrdered} title={t("public.title")} tone={tone} />
      {ticket ? (
        <Ticket ticket={ticket} stale={stale} onLeave={handleLeave} onDismiss={dismiss} onCopyLink={copyLink} copied={copied} tone={tone} />
      ) : (
        <ul className="flex flex-col gap-3">
          {queues.map((queue) => (
            <OpenQueue
              key={queue.id}
              queue={queue}
              open={openId === queue.id}
              onOpen={() => setOpenId(queue.id)}
              onClose={() => setOpenId("")}
              onJoin={handleJoin}
              preview={preview}
              tone={tone}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
