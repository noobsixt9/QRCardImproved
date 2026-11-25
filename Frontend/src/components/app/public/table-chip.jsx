import { Armchair } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { useQueueText } from "@/i18n/use-queue-text"

/**
 * "You are at Table 4": shown when the profile was opened from a table's own QR code and
 * that table is on the business's published list. It only reflects the address the page was
 * opened with; nothing about the visitor is stored.
 */
export function TableChip({ table, tone = {} }) {
  const { t, isNepali, containerProps } = useQueueText()
  if (!table) return null
  return (
    <div className="flex justify-center" {...containerProps()}>
      <Badge
        variant="outline"
        className={isNepali ? "h-auto min-h-7 max-w-full gap-1.5 rounded-full px-3 py-1 text-sm" : "h-7 max-w-full gap-1.5 rounded-full px-3 text-sm"}
        style={tone.accentBadge}
      >
        <Armchair className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">{t("table.chip", { label: table.label })}</span>
      </Badge>
    </div>
  )
}
