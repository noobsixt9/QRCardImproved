import { CircleAlert } from "lucide-react"
import { useAdminResource } from "@/components/app/admin/use-admin-resource"
import { eventWhen, historyKey, historyLine, lineTone, sortedHistory } from "@/components/app/print/order-history"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { useTimelineText } from "@/i18n/use-timeline-text"
import { cn } from "@/lib/utils"
import { orderHistoryApi } from "@/services/saasApi"

// The key is "<order id>|<what changed>": the history is loaded again when the order changes.
const fetchHistory = (key) => orderHistoryApi.mine(key.split("|")[0])

const DOT = {
  good: "bg-signal",
  bad: "bg-destructive",
  note: "bg-foreground",
  plain: "bg-muted-foreground/50",
}

/**
 * The history of one of the customer's own orders: every public line, oldest first, in
 * their language (Bikram Sambat dates in Nepali). It never names a person at QRCard: a line
 * is by "You" or by "QRCard". Notes are shown as plain text.
 */
export function OrderHistory({ order }) {
  const { t, lang } = useTimelineText()
  const history = useAdminResource(fetchHistory, historyKey(order))
  const events = sortedHistory(history.data)
  const rebuilt = events.some((event) => event.reconstructed)

  return (
    <section className="flex flex-col gap-3" aria-labelledby="order-history-title">
      <h3 id="order-history-title" className="font-sans text-sm font-semibold tracking-tight">{t("title")}</h3>

      {history.error && !history.data ? (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertDescription className="flex flex-col items-start gap-3">
            {t("error")}
            <Button type="button" variant="outline" size="sm" onClick={history.reload}>{t("retry")}</Button>
          </AlertDescription>
        </Alert>
      ) : !history.data ? (
        <div role="status" aria-label={t("loading")} className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ol className="flex flex-col" aria-busy={history.loading || undefined}>
          {events.map((event, index) => {
            const line = historyLine(event, t)
            const last = index === events.length - 1
            return (
              <li key={event.id} className="flex gap-3">
                <div className="flex flex-col items-center" aria-hidden="true">
                  <span className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", DOT[lineTone(event)])} />
                  {!last && <span className="w-px flex-1 bg-border" />}
                </div>
                <div className={cn("flex min-w-0 flex-1 flex-col gap-1", !last && "pb-4")}>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-sm font-medium [overflow-wrap:anywhere]">{line.title}</span>
                    {event.reconstructed && <Badge variant="outline" className="text-muted-foreground">{t("reconstructed.badge")}</Badge>}
                  </div>
                  {line.detail && <p className="text-sm text-pretty text-muted-foreground [overflow-wrap:anywhere]">{line.detail}</p>}
                  {line.note && <p className="rounded-lg bg-muted/60 px-3 py-2 text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">{line.note}</p>}
                  <p className="text-xs text-muted-foreground tabular-nums">
                    <time dateTime={new Date(event.at).toISOString()}>{eventWhen(event.at, lang)}</time>
                    {" · "}
                    {line.by}
                  </p>
                </div>
              </li>
            )
          })}
        </ol>
      )}

      {rebuilt && <p className="text-xs text-pretty text-muted-foreground">{t("reconstructed.note")}</p>}
    </section>
  )
}
