import { useEffect, useState } from "react"
import { ArrowRight, Printer } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useShellText } from "@/i18n/use-shell-text"
import { profileSaasApi } from "@/services/saasApi"

/** Old and new value of one detail. An empty side reads "Empty". */
function Values({ from, to }) {
  const { t } = useShellText()
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      <span className="min-w-0 truncate text-muted-foreground">{from || t("publish.empty")}</span>
      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-label={t("publish.changesTo")} />
      <span className="min-w-0 truncate font-medium">{to || t("publish.empty")}</span>
    </span>
  )
}

/** Looks up whether a printed card exists. Mounted only while the dialog is open. */
function PrintedCardReminder({ details }) {
  const [hasOrder, setHasOrder] = useState(false)
  const { t } = useShellText()

  useEffect(() => {
    let cancelled = false
    profileSaasApi.printedCard()
      .then((card) => { if (!cancelled) setHasOrder(Boolean(card?.has_order)) })
      .catch(() => { /* the reminder is a courtesy; publishing does not depend on it */ })
    return () => { cancelled = true }
  }, [])

  if (!hasOrder) return null
  return (
    <Alert>
      <Printer />
      <AlertTitle>{t("publish.printedTitle")}</AlertTitle>
      <AlertDescription>
        {t("publish.printedBody", { details: details.join(", ") })}
      </AlertDescription>
    </Alert>
  )
}

/**
 * Confirms a publish: lists every changed detail as old → new, and reminds an
 * owner with printed cards that paper does not update. `changes` are the rows of
 * describeChanges(); `printed` is the list of printed details, already in the chosen language.
 */
export function PublishDialog({ open, onOpenChange, changes, printed, publishing, onPublish }) {
  const count = changes.length
  const { t } = useShellText()
  // A row's text key where it has one, otherwise the text it already carries (what the owner typed).
  const text = (key, fallback) => (key ? t(key) : fallback)
  return (
    <Dialog open={open} onOpenChange={publishing ? undefined : onOpenChange}>
      <DialogContent className="font-sans sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t(count === 1 ? "publish.titleOne" : "publish.titleMany")}</DialogTitle>
          <DialogDescription>{t("publish.body")}</DialogDescription>
        </DialogHeader>

        <ul className="flex max-h-72 flex-col divide-y overflow-y-auto rounded-xl border">
          {changes.map((change) => (
            <li key={change.id} className="flex min-w-0 flex-col gap-0.5 px-3 py-2.5">
              {change.note ? (
                <span className="text-sm font-medium">{change.noteKey ? t(change.noteKey, { label: text(change.labelKey, change.label) }) : `${change.label} ${change.note}`}</span>
              ) : (
                <>
                  <span className="text-xs text-muted-foreground">{text(change.labelKey, change.label)}</span>
                  <Values from={text(change.fromKey, change.from)} to={text(change.toKey, change.to)} />
                </>
              )}
            </li>
          ))}
        </ul>

        {open && printed.length > 0 && <PrintedCardReminder details={printed} />}

        <DialogFooter>
          <Button type="button" variant="outline" className="rounded-full" onClick={() => onOpenChange(false)} disabled={publishing}>
            {t("publish.notYet")}
          </Button>
          <Button type="button" className="rounded-full px-5" onClick={onPublish} disabled={publishing}>
            {publishing && <Spinner data-icon="inline-start" />}
            {publishing ? t("publish.publishing") : t("publish.now")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
