import { ArrowUpRight, CalendarClock, Clock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePublicText } from "@/i18n/use-public-text"
import { formatUntil } from "./helpers"

/** Featured banner shown while the owner has event mode switched on. */
export function EventBanner({ event, now, tone, onOpen }) {
  const { t, lang } = usePublicText()
  return (
    <section
      aria-label={t("event.aria")}
      className="flex flex-col gap-4 rounded-2xl border border-signal/35 bg-signal/10 p-4"
      style={tone.feature}
    >
      <div className="flex items-start gap-3">
        <span
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-signal text-signal-foreground"
          style={tone.primaryButton}
          aria-hidden="true"
        >
          <CalendarClock className="size-5" />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="text-xs font-medium text-signal" style={tone.accentText}>{t("event.label")}</p>
          <h2 className="text-lg leading-snug font-medium break-words">{event.name}</h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground" style={tone.muted}>
            <Clock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t("event.until", { when: formatUntil(event.endsAt, now, t, lang) })}</span>
          </p>
        </div>
      </div>
      {event.url && (
        <Button size="lg" className="h-11 w-full rounded-full" style={tone.primaryButton} asChild>
          <a href={event.url} target="_blank" rel="noreferrer noopener" onClick={onOpen}>
            <span className="truncate">{event.label}</span>
            <ArrowUpRight data-icon="inline-end" />
          </a>
        </Button>
      )}
    </section>
  )
}
