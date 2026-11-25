import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { RANGES } from "./util"

/**
 * The 7 / 30 / 90 day switch. `compact` shows "7D" instead of "7 Days".
 * `text` (optional) gives the words in the page's language: { aria, itemAria(days),
 * label(days), short(days) }. Without it the switch is English (the admin pages).
 */
export function RangeTabs({ value, onChange, compact = false, className, text }) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={0}
      value={String(value)}
      onValueChange={(next) => next && onChange(Number(next))}
      // english-ok: the default for the admin pages; customer pages pass `text`
      aria-label={text?.aria || "Date range"}
      className={className}
    >
      {/* The English below is the default for the admin pages; customer pages pass `text`. */}
      {RANGES.map((range) => (
        <ToggleGroupItem key={range.days} value={String(range.days)} aria-label={text?.itemAria?.(range.days) || `Last ${range.days} days` /* english-ok: admin default */} className="px-2.5 tabular-nums">
          {compact ? text?.short?.(range.days) || range.short : text?.label?.(range.days) || range.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
