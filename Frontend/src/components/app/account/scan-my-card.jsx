import { useRef, useState } from "react"
import { Camera, ScanLine } from "lucide-react"
import { toast } from "sonner"
import { CARD_PHOTO_FILE, shrinkPhoto } from "@/components/app/contacts/card-scan"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useProfileText } from "@/i18n/use-profile-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { contactsApi } from "@/services/saasApi"
import { cardToProfile, scanPatch, scanRows } from "./scan-my-card-rules"

/**
 * "Fill From My Paper Card": the owner photographs their own visiting card and chooses which
 * of the details read from it go into the profile editor. Nothing is saved here: the chosen
 * values are put into the form (`onApply({ basic, contact, ne })`), and the owner saves each
 * section as usual. `current` is the form as it stands; `locked` lists fields their team sets.
 */
export function ScanMyCard({ current, locked, onApply }) {
  const { t, toastOptions } = useProfileText()
  const problemText = useUploadProblemText()
  const input = useRef(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [rows, setRows] = useState(null) // null: the photo step; a list: the review step
  const [ticked, setTicked] = useState({})

  const start = () => { setRows(null); setTicked({}); setOpen(true) }

  const choose = async (event) => {
    const file = event.target.files?.[0]
    // Cleared so choosing the same photo again still counts as a change.
    event.target.value = ""
    if (!file) return
    const checked = await checkFile(file, CARD_PHOTO_FILE)
    if (!checked.ok) { toast.error(problemText(checked), toastOptions); return }
    setBusy(true)
    try {
      const card = await contactsApi.scanCard(await shrinkPhoto(file))
      const found = scanRows(cardToProfile(card), current, locked)
      setRows(found)
      setTicked(Object.fromEntries(found.map((row) => [row.key, row.ticked])))
    } catch (err) {
      // Too many scans, the month's allowance used up, or the card could not be read.
      toast.error(err?.status === 429 ? t("scanMine.tooMany") : t("scanMine.failed"), toastOptions)
    } finally {
      setBusy(false)
    }
  }

  const chosen = rows ? rows.filter((row) => ticked[row.key]).length : 0

  const apply = () => {
    onApply(scanPatch(rows, ticked))
    setOpen(false)
    toast.success(t("scanMine.applied", { n: chosen }), { ...toastOptions, description: t("scanMine.appliedHint") })
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <ScanLine className="size-5 shrink-0 text-signal" aria-hidden="true" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="min-w-0 text-sm font-medium">{t("scanMine.title")}</p>
            <p className="text-xs text-pretty text-muted-foreground">{t("scanMine.description")}</p>
          </div>
        </div>
        <Button type="button" variant="secondary" className="h-9 rounded-full px-4" onClick={start}>
          <Camera data-icon="inline-start" />
          {t("scanMine.button")}
        </Button>
      </div>

      <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next) }}>
        <DialogContent className="sm:max-w-md">
          {rows === null ? (
            <>
              <DialogHeader>
                <DialogTitle>{t("scanMine.dialogTitle")}</DialogTitle>
                <DialogDescription>{t("scanMine.dialogDescription")}</DialogDescription>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">{t("scanMine.privacy")}</p>
              <input
                ref={input}
                type="file"
                accept={CARD_PHOTO_FILE.rule.accept}
                capture="environment"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={choose}
              />
              <p role="status" aria-live="polite" className="sr-only">{busy ? t("scanMine.reading") : ""}</p>
              <DialogFooter>
                <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>{t("scanMine.cancel")}</Button>
                <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
                  {busy ? <Spinner data-icon="inline-start" /> : <Camera data-icon="inline-start" />}
                  {busy ? t("scanMine.reading") : t("scanMine.takePhoto")}
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>{t("scanMine.reviewTitle")}</DialogTitle>
                <DialogDescription>{rows.length > 0 ? t("scanMine.reviewDescription") : t("scanMine.nothingNew")}</DialogDescription>
              </DialogHeader>
              {rows.length > 0 && (
                <ul className="flex max-h-[50svh] flex-col divide-y overflow-y-auto rounded-xl border">
                  {rows.map((row) => (
                    <li key={row.key}>
                      <label className="flex cursor-pointer items-start gap-3 p-3">
                        <Checkbox
                          className="mt-0.5"
                          checked={Boolean(ticked[row.key])}
                          onCheckedChange={(value) => setTicked((all) => ({ ...all, [row.key]: value === true }))}
                        />
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="text-xs text-muted-foreground">{t(row.labelKey)}</span>
                          <span className="text-sm font-medium [overflow-wrap:anywhere]">{row.value}</span>
                          {row.replaces && (
                            <span className="text-xs text-pretty text-muted-foreground [overflow-wrap:anywhere]">{t("scanMine.replaces", { value: row.before })}</span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
              {rows.length > 0 && <p className="text-xs text-pretty text-muted-foreground">{t("scanMine.checkNote")}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRows(null)}>{t("scanMine.scanAgain")}</Button>
                {rows.length > 0
                  ? <Button type="button" disabled={chosen === 0} onClick={apply}>{t("scanMine.apply", { n: chosen })}</Button>
                  : <Button type="button" onClick={() => setOpen(false)}>{t("scanMine.close")}</Button>}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
