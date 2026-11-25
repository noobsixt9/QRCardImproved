import { useState } from "react"
import { Link } from "react-router-dom"
import { ArrowRight, Printer, TriangleAlert } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { useShareText } from "@/i18n/use-share-text"
import { cn } from "@/lib/utils"
import {
  changedFields, changeSignature, formatOrderDate, readDismissed, saveDismissed,
} from "./outdated-card"

/**
 * Warns that the newest printed order no longer matches the profile.
 * `card` is the answer of GET /profile/printed-card; anything else renders nothing.
 */
export function OutdatedCardAlert({ card, className }) {
  const [dismissed, setDismissed] = useState(readDismissed)
  const { t, isNepali } = useShareText()
  const changes = changedFields(card)
  if (changes.length === 0) return null
  const signature = changeSignature(card, changes)
  if (dismissed === signature) return null
  const orderedOn = formatOrderDate(card?.ordered_at, isNepali)

  return (
    <Alert className={cn("min-w-0", className)}>
      <TriangleAlert aria-hidden="true" />
      <AlertTitle>{t("outdated.title")}</AlertTitle>
      <AlertDescription className="flex min-w-0 flex-col items-start gap-3 text-pretty">
        <span>
          {orderedOn ? t("outdated.changedSince", { date: orderedOn }) : t("outdated.changedNoDate")}
        </span>
        <ul className="flex w-full min-w-0 flex-col gap-1.5">
          {changes.map((item) => (
            <li key={item.field} className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-medium text-foreground">{isNepali && item.labelKey ? t(item.labelKey) : item.label}:</span>
              <span className="min-w-0 break-words">{item.printed || t("outdated.notOnCard")}</span>
              <ArrowRight className="size-3 shrink-0" aria-hidden="true" />
              <span className="sr-only">{t("outdated.isNow")}</span>
              <span className="min-w-0 break-words text-foreground">{item.current || t("outdated.removed")}</span>
            </li>
          ))}
        </ul>
        <span className="flex flex-wrap gap-2">
          <Button size="sm" asChild>
            <Link to="/card-design" className="no-underline!">
              <Printer data-icon="inline-start" />
              {t("outdated.reorder")}
            </Link>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => { saveDismissed(signature); setDismissed(signature) }}>
            {t("outdated.dismiss")}
          </Button>
        </span>
      </AlertDescription>
    </Alert>
  )
}
