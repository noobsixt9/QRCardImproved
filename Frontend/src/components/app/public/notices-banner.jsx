import { Megaphone, Tag } from "lucide-react"
import { useBizinfoText } from "@/i18n/use-bizinfo-text"
import { cn } from "@/lib/utils"
import { activeNotices, describeDay, nepalNow } from "./business-days"

/**
 * The business's running offers and notices, as banners above the rest of its details.
 * An offer takes the accent colour; a notice is neutral. Each says when it ends, in
 * the calendar the business chose. Only what is running today in Nepal is shown, so a
 * page left open past midnight drops an ended one without a reload.
 */
export function NoticesBanner({ business, now, tone }) {
  const { t, lang } = useBizinfoText()
  const notices = activeNotices(business.notices, now)
  if (notices.length === 0) return null
  const today = nepalNow(now).date
  return (
    <ul className="flex flex-col gap-3" aria-label={t("notices.aria")}>
      {notices.map((notice, index) => {
        const offer = notice.kind === "OFFER"
        const Icon = offer ? Tag : Megaphone
        const ends = describeDay(notice.ends_on, { style: business.date_style, lang, t, today })
        return (
          <li
            key={notice.id || index}
            className={cn("flex flex-col gap-1.5 rounded-2xl border p-4", offer ? "border-signal/35 bg-signal/10" : "bg-background")}
            style={offer ? tone.feature : tone.panel}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span
                className={cn("flex items-center gap-1.5 text-xs font-medium", offer ? "text-signal" : "text-muted-foreground")}
                style={offer ? tone.accentText : tone.muted}
              >
                <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                {t(offer ? "notice.offer" : "notice.notice")}
              </span>
              {ends && (
                <span className="text-xs text-muted-foreground" style={tone.muted} title={ends.title}>
                  {t("notice.until", { date: ends.text })}
                </span>
              )}
            </div>
            <h2 className="text-base leading-snug font-medium break-words">{notice.title}</h2>
            {notice.text && (
              <p className="text-sm break-words whitespace-pre-line text-muted-foreground" style={tone.muted}>{notice.text}</p>
            )}
          </li>
        )
      })}
    </ul>
  )
}
