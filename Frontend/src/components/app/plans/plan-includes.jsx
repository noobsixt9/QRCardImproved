import { Check, Minus } from "lucide-react"
import { includedItems } from "@/components/app/plans/purchase"
import { usePlansText } from "@/i18n/use-plans-text"
import { cn } from "@/lib/utils"

/**
 * What a plan includes, in words: its monthly allowances, its caps and its switches, in the
 * order of the server's config. A limit or switch this page has no words for yet is shown with
 * the server's own (English) label, so nothing a plan carries is ever left out.
 */
export function PlanIncludes({ plan, config, className }) {
  const { t } = usePlansText()
  const items = includedItems(plan, config)

  const words = (item) => {
    if (item.kind === "feature") {
      const key = `include.${item.key}`
      const text = t(key)
      return text === key ? item.label : text
    }
    const key = item.count === null ? `include.${item.key}.any` : `include.${item.key}`
    const text = t(key, { count: item.count ?? "" })
    if (text !== key) return text
    return item.count === null ? t("include.fallbackAny", { label: item.label }) : t("include.fallback", { count: item.count, unit: item.unit })
  }

  return (
    <ul className={cn("flex flex-col gap-2 text-sm", className)}>
      {items.map((item) => {
        const off = item.kind === "feature" && !item.on
        const Icon = off ? Minus : Check
        return (
          <li key={item.key} className={cn("flex items-start gap-2.5", off && "text-muted-foreground")}>
            <Icon className={cn("mt-0.5 size-4 shrink-0", off ? "text-muted-foreground" : "text-signal")} aria-hidden="true" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {words(item)}
              {off && <span className="sr-only"> ({t("include.notIncluded")})</span>}
              {off && <span aria-hidden="true"> · {t("include.notIncluded")}</span>}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
