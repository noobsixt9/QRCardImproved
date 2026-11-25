import { CalendarX, Clock } from "lucide-react"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { usePublicText } from "@/i18n/use-public-text"
import {
  closureOn, describeDay, describeDays, nepalNow, nextOpen, normalizeClosures, openState, upcomingClosures,
} from "./business-days"
import { DAY_KEYS, formatClock } from "./helpers"
import { SectionHeading } from "./section-heading"

/**
 * While the business is closed: why, when a holiday closure covers today ("Closed
 * today — Tihar"), and when it next opens, skipping closed days. Nothing while it is
 * open or the hours do not say. `rows` are the normalized weekly hours.
 */
export function ClosedNote({ rows, business, now, tone }) {
  const { t, lang } = useBizinfoText()
  const { t: publicT } = usePublicText()
  const { open, closure } = openState(rows, business.closures, now)
  if (open !== false) return null
  const next = nextOpen(rows, business.closures, now)
  if (!closure && !next) return null

  let opens = ""
  if (next) {
    const when = next.offset === 0
      ? t("when.today")
      : next.offset === 1
        ? t("when.tomorrow")
        : next.offset < 7
          ? publicT(DAY_KEYS[next.day])
          : describeDay(next.date, { style: business.date_style, lang, t, today: nepalNow(now).date })?.text
    // Midnight is not a time anyone reads as an opening time, so a 24-hour day is named alone.
    opens = next.minutes === 0 ? t("open.on", { when }) : t("open.at", { when, time: formatClock(next.minutes, publicT) })
  }

  return (
    <div className="flex flex-col gap-0.5 text-sm">
      {closure && (
        <p className="flex items-start gap-2 font-medium">
          <CalendarX className="mt-0.5 size-4 shrink-0 text-muted-foreground" style={tone.muted} aria-hidden="true" />
          <span className="min-w-0 break-words">
            {closure.reason ? t("closure.todayReason", { reason: closure.reason }) : t("closure.today")}
          </span>
        </p>
      )}
      {opens && <p className="text-muted-foreground" style={tone.muted}>{opens}</p>}
    </div>
  )
}

/** Closures that begin within the next 14 days: "Closed Kartik 15–17 (1–3 Nov) for Tihar". */
export function UpcomingClosures({ business, now, tone }) {
  const { t, lang } = useBizinfoText()
  const today = nepalNow(now).date
  const upcoming = upcomingClosures(normalizeClosures(business.closures), today)
  if (upcoming.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 text-sm" aria-label={t("closure.upcomingAria")}>
      {upcoming.map((closure, index) => {
        const days = describeDays(closure.from, closure.to, { style: business.date_style, lang, t, today })
        if (!days) return null
        return (
          <li key={`${closure.from}-${index}`} className="flex items-start gap-2 text-muted-foreground" style={tone.muted} title={days.title}>
            <CalendarX className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {closure.reason
                ? t("closure.upcomingReason", { dates: days.text, reason: closure.reason })
                : t("closure.upcoming", { dates: days.text })}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * For a business that lists closures but no weekly hours: today's closure and the
 * ones coming up, under the same heading the hours would have. Nothing otherwise.
 */
export function ClosuresOnly({ business, now, tone }) {
  const { t } = usePublicText()
  const today = nepalNow(now).date
  const closures = normalizeClosures(business.closures)
  if (!closureOn(closures, today) && upcomingClosures(closures, today).length === 0) return null
  return (
    <section className="flex flex-col gap-3" aria-label={t("hours.aria")}>
      <SectionHeading icon={Clock} title={t("hours.title")} tone={tone} />
      <ClosedNote rows={[]} business={business} now={now} tone={tone} />
      <UpcomingClosures business={business} now={now} tone={tone} />
    </section>
  )
}
