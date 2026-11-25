import { CalendarPlus, ExternalLink, Link2, Pencil, Square } from "lucide-react"
import { PANEL } from "@/components/app/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { useProfileText } from "@/i18n/use-profile-text"
import { usePublicText } from "@/i18n/use-public-text"
import { countdownParts, countdownText, displayUrl } from "./event-utils"
import { useFormatEnd } from "./use-format-end"

/**
 * The running event: its name, link, a live countdown, and the actions.
 * `now` ticks every second from the page; `saving` names the action in flight.
 */
export function EventStatus({ event, now, saving, onEnd, onExtend, onEdit }) {
  const { t } = useProfileText()
  const { t: pt } = usePublicText()
  const formatEnd = useFormatEnd()
  const left = new Date(event.ends_at).getTime() - now
  const parts = countdownParts(left)
  const busy = Boolean(saving)

  return (
    <Card className={PANEL}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
            {t("event.status.live")}
          </Badge>
          <span className="text-xs text-muted-foreground">{t("event.status.ends", { when: formatEnd(event.ends_at) })}</span>
        </div>
        <CardTitle className="text-xl break-words">{event.name}</CardTitle>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        <div role="timer" aria-label={t("event.status.endsIn", { time: countdownText(left, t) })} className="grid grid-cols-4 gap-2 sm:max-w-sm">
          <Unit value={parts.days} label={t("event.unit.days")} />
          <Unit value={parts.hours} label={t("event.unit.hours")} />
          <Unit value={parts.minutes} label={t("event.unit.minutes")} />
          <Unit value={parts.seconds} label={t("event.unit.seconds")} />
        </div>

        <dl className="flex flex-col divide-y rounded-xl border">
          <div className="flex items-center gap-3 px-3 py-2.5">
            <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col">
              <dt className="text-xs text-muted-foreground">{t("event.form.url")}</dt>
              <dd className="truncate text-sm">
                {event.url ? (
                  <a href={event.url} target="_blank" rel="noreferrer" className="underline-offset-4 hover:underline">{displayUrl(event.url)}</a>
                ) : (
                  <span className="text-muted-foreground">{t("event.status.none")}</span>
                )}
              </dd>
            </div>
            {event.url && (
              <Button asChild variant="ghost" size="icon-sm">
                <a href={event.url} target="_blank" rel="noreferrer" aria-label={t("event.status.openLinkAria")}>
                  <ExternalLink />
                </a>
              </Button>
            )}
          </div>
          {event.url && (
            <div className="flex flex-col px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">{t("event.form.label")}</dt>
              <dd className="truncate text-sm">{event.label || pt("event.openLink")}</dd>
            </div>
          )}
        </dl>
      </CardContent>

      <CardFooter className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button variant="destructive" className="h-9 w-full rounded-full px-4 sm:w-auto" disabled={busy} onClick={onEnd}>
          {saving === "end" ? <Spinner data-icon="inline-start" /> : <Square data-icon="inline-start" />}
          {t("event.endNow")}
        </Button>
        <Button variant="outline" className="h-9 w-full rounded-full px-4 sm:w-auto" disabled={busy} onClick={onExtend}>
          {saving === "extend" ? <Spinner data-icon="inline-start" /> : <CalendarPlus data-icon="inline-start" />}
          {t("event.status.extend")}
        </Button>
        <Button variant="outline" className="h-9 w-full rounded-full px-4 sm:w-auto" disabled={busy} onClick={onEdit}>
          <Pencil data-icon="inline-start" />
          {t("event.status.edit")}
        </Button>
      </CardFooter>
    </Card>
  )
}

function Unit({ value, label }) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-xl border bg-muted/40 px-1 py-2.5" aria-hidden="true">
      <span className="font-sans text-2xl font-semibold tracking-tight tabular-nums">{String(value).padStart(2, "0")}</span>
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  )
}
