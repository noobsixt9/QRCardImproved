import { useState } from "react"
import { BellRing, CalendarClock, Check, CircleCheck, Clock, Undo2, X } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { useContactsText } from "@/i18n/use-contacts-text"
import { cn } from "@/lib/utils"
import { daysFromToday, followUpPhraseText, followUpState, formatDayText, fromDateInput, snoozedDate, toDateInput } from "./follow-up"

const SNOOZE_DAYS = 3

const STATE_BADGE = {
  due: { labelKey: "followUp.state.due", variant: "destructive", icon: BellRing },
  upcoming: { labelKey: "followUp.state.upcoming", variant: "secondary", icon: Clock },
  done: { labelKey: "followUp.state.done", variant: "outline", icon: CircleCheck },
}

/**
 * The follow-up reminder for one contact, inside the detail sheet.
 * `onUpdate(change)` saves `followUpAt` / `followUpDone`.
 */
export function FollowUpBlock({ contact, onUpdate }) {
  const { t, lang } = useContactsText()
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState("")
  const [error, setError] = useState("")

  const state = followUpState(contact)
  const badge = STATE_BADGE[state]
  const BadgeIcon = badge?.icon
  const day = formatDayText(contact.followUpAt, t, lang)

  const openPicker = () => {
    setPicked(toDateInput(contact.followUpAt) || toDateInput(daysFromToday(3)))
    setError("")
    setPicking(true)
  }

  const saveDate = (event) => {
    event.preventDefault()
    const followUpAt = fromDateInput(picked)
    if (!followUpAt) {
      setError(t("followUp.pickDate"))
      return
    }
    onUpdate({ followUpAt, followUpDone: false })
    setPicking(false)
    toast.success(t("toast.followUpSet", { day: formatDayText(followUpAt, t, lang) }))
  }

  const markDone = () => {
    onUpdate({ followUpDone: true })
    toast.success(t("toast.followUpDone", { name: contact.name }))
  }

  const undo = () => {
    onUpdate({ followUpDone: false })
    toast.success(t("toast.followUpReopened"))
  }

  const snooze = () => {
    const followUpAt = snoozedDate(contact.followUpAt, SNOOZE_DAYS)
    onUpdate({ followUpAt, followUpDone: false })
    toast.success(t("toast.followUpMoved", { day: formatDayText(followUpAt, t, lang) }))
  }

  const clear = () => {
    onUpdate({ followUpAt: null, followUpDone: false })
    setPicking(false)
    toast.success(t("toast.followUpCleared"))
  }

  return (
    <section
      aria-labelledby="follow-up-heading"
      className={cn("flex flex-col gap-3 rounded-xl border p-3.5", state === "due" && "border-destructive/40 bg-destructive/5")}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="follow-up-heading" className="flex items-center gap-1.5 font-sans text-sm font-medium tracking-tight">
          <CalendarClock className="size-3.5 text-muted-foreground" aria-hidden="true" />
          {t("followUp.title")}
        </h3>
        {badge && (
          <Badge variant={badge.variant}>
            <BadgeIcon data-icon="inline-start" />
            {t(badge.labelKey)}
          </Badge>
        )}
      </div>

      {state === "none" ? (
        <p className="text-sm text-muted-foreground">{t("followUp.none")}</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          <p className={cn("text-sm font-medium", state === "done" && "text-muted-foreground line-through")}>{day}</p>
          {state !== "done" && (
            <p className={cn("text-xs", state === "due" ? "font-medium text-destructive" : "text-muted-foreground")}>
              {followUpPhraseText(contact.followUpAt, t)}
            </p>
          )}
        </div>
      )}

      {picking ? (
        <form onSubmit={saveDate} noValidate>
          <Field data-invalid={!!error}>
            <FieldLabel htmlFor="follow-up-date">{t("followUp.dateLabel")}</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id="follow-up-date"
                type="date"
                value={picked}
                onChange={(e) => { setPicked(e.target.value); setError("") }}
                aria-invalid={!!error}
                className="min-w-0 flex-1 basis-36"
              />
              <Button type="submit" size="sm">{t("followUp.saveDate")}</Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setPicking(false)}>{t("followUp.cancel")}</Button>
            </div>
            {error && <FieldError>{error}</FieldError>}
          </Field>
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {state === "done" && (
            <Button type="button" variant="outline" size="sm" onClick={undo}>
              <Undo2 data-icon="inline-start" />
              {t("followUp.undo")}
            </Button>
          )}
          {(state === "due" || state === "upcoming") && (
            <>
              <Button type="button" size="sm" onClick={markDone}>
                <Check data-icon="inline-start" />
                {t("followUp.markDone")}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={snooze}>
                <Clock data-icon="inline-start" />
                {t("followUp.snooze", { n: SNOOZE_DAYS })}
              </Button>
            </>
          )}
          <Button type="button" variant="outline" size="sm" onClick={openPicker}>
            <CalendarClock data-icon="inline-start" />
            {t("followUp.setDate")}
          </Button>
          {state !== "none" && (
            <Button type="button" variant="ghost" size="sm" onClick={clear}>
              <X data-icon="inline-start" />
              {t("followUp.clear")}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
