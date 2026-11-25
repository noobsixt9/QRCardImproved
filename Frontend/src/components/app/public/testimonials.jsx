import { useState } from "react"
import { Quote, Star } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useFormsText } from "@/i18n/use-forms-text"
import { cn } from "@/lib/utils"
import { SectionHeading } from "./section-heading"
import { readTestimonials } from "./testimonial-utils"

const FIRST = 3
const CLAMP_AT = 180

function Stars({ rating, tone }) {
  const { t } = useFormsText()
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={t("testimonials.outOfFive", { n: rating })}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn("size-4", n <= rating ? "fill-signal text-signal" : "text-muted-foreground/40")}
          style={n <= rating && tone.themed ? { color: tone.accent, fill: tone.accent } : n > rating ? tone.muted : undefined}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}

/** One customer's words. Always plain text: what they typed is never read as markup. */
function Testimonial({ item, tone }) {
  const { t } = useFormsText()
  const [expanded, setExpanded] = useState(false)
  const long = item.comment.length > CLAMP_AT || item.comment.split("\n").length > 4
  return (
    <li className="flex flex-col gap-2 px-4 py-3.5" style={tone.line}>
      <Stars rating={item.rating} tone={tone} />
      <blockquote className={cn("text-sm text-pretty break-words whitespace-pre-line", long && !expanded && "line-clamp-4")}>
        {item.comment}
      </blockquote>
      {long && (
        <button
          type="button"
          className="self-start rounded-sm text-xs font-medium text-signal underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
          style={tone.accentText}
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          {t(expanded ? "testimonials.readLess" : "testimonials.readMore")}
        </button>
      )}
      <p className="text-xs text-muted-foreground" style={tone.muted}>
        <span className="font-medium break-words">{item.display_name || t("testimonials.aCustomer")}</span>
        {item.month && item.year ? ` · ${t("testimonials.when", { month: t(`month.${item.month}`), year: item.year })}` : ""}
      </p>
    </li>
  )
}

/**
 * "What Customers Say" on a business profile: feedback each customer allowed to be shown
 * and the owner chose to show. `testimonials` is the `testimonials` part of the public
 * profile ({ items, summary } or null). A number appears only when the server sent one,
 * and it is then the average of ALL ratings of the last 12 months, worded exactly so.
 */
export function Testimonials({ testimonials, tone = {} }) {
  const { t, containerProps } = useFormsText()
  const [all, setAll] = useState(false)
  const { items, summary } = readTestimonials(testimonials)

  if (items.length === 0) return null
  const shown = all ? items : items.slice(0, FIRST)

  return (
    <section className="flex flex-col gap-3" aria-label={t("testimonials.title")} {...containerProps()}>
      <SectionHeading icon={Quote} title={t("testimonials.title")} tone={tone} />
      {summary && (
        <p className="text-sm text-muted-foreground" style={tone.muted}>
          {t("testimonials.summary", { average: summary.average.toFixed(1), count: summary.count, months: summary.months })}
        </p>
      )}
      <ul className="flex flex-col divide-y overflow-hidden rounded-2xl border bg-background" style={tone.panel}>
        {shown.map((item, index) => <Testimonial key={`${index}-${item.year}-${item.month}`} item={item} tone={tone} />)}
      </ul>
      {items.length > FIRST && (
        <Button
          type="button"
          variant="ghost"
          className="h-10 self-center rounded-full px-4 text-muted-foreground"
          style={tone.muted}
          aria-expanded={all}
          onClick={() => setAll((v) => !v)}
        >
          {all ? t("testimonials.showFewer") : t("testimonials.showAll", { n: items.length })}
        </Button>
      )}
      <p className="text-center text-xs text-pretty text-muted-foreground" style={tone.muted}>{t("testimonials.permission")}</p>
    </section>
  )
}
