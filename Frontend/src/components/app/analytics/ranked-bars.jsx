import { cn } from "@/lib/utils"
import { formatNumber, percent } from "./util"

/**
 * A ranked list with a bar per row. `items` is a list of
 * { key, label, sub?, note?, value, icon?, badge?, muted? }, already in order.
 * `sub` is cut to one line; `note` is a sentence and wraps.
 * Bars are scaled to the largest value; the percentage is the share of the total.
 */
export function RankedBars({ items, unit = "", numbered = false, className }) {
  const max = Math.max(1, ...items.map((item) => item.value))
  const total = items.reduce((n, item) => n + item.value, 0)
  return (
    <ol className={cn("flex flex-col gap-3.5", className)}>
      {items.map((item, i) => (
        <li key={item.key} className="flex items-center gap-3">
          {item.icon ? (
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <item.icon className="size-4" aria-hidden="true" />
            </span>
          ) : numbered ? (
            <span className="w-4 shrink-0 text-center font-mono text-xs text-muted-foreground tabular-nums" aria-hidden="true">{i + 1}</span>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn("text-sm font-medium", item.note ? "text-pretty" : "truncate", item.muted && "text-muted-foreground")}>{item.label}</span>
                {item.badge}
              </span>
              <span className="flex shrink-0 items-baseline gap-2 text-sm tabular-nums">
                <span className="font-medium">{formatNumber(item.value)}{unit && <span className="sr-only"> {unit}</span>}</span>
                <span className="w-9 text-right text-xs text-muted-foreground">{percent(item.value, total)}%</span>
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className={cn("h-full rounded-full", item.muted ? "bg-chart-3" : "bg-chart-1")} style={{ width: `${(item.value / max) * 100}%` }} />
            </div>
            {item.sub && <span className="truncate text-xs text-muted-foreground">{item.sub}</span>}
            {item.note && <span className="text-xs text-pretty text-muted-foreground">{item.note}</span>}
          </div>
        </li>
      ))}
    </ol>
  )
}
