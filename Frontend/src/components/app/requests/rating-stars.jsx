import { Star } from "lucide-react"
import { useRequestsText } from "@/i18n/use-requests-text"
import { cn } from "@/lib/utils"

/** A rating out of five as stars, read out as "4 out of 5". Half ratings round to the nearest star. */
export function RatingStars({ rating, className, starClassName = "size-4" }) {
  const { t } = useRequestsText()
  const filled = Math.round(Number(rating) || 0)
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)} role="img" aria-label={t("feedback.outOfFive", { n: rating })}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={cn(starClassName, n <= filled ? "fill-signal text-signal" : "text-muted-foreground/40")}
          aria-hidden="true"
        />
      ))}
    </span>
  )
}
