import { PlanRemaining } from "@/components/app/plans/plan-remaining"
import { useRef } from "react"
import { Camera } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Spinner } from "@/components/ui/spinner"
import { useContactsText } from "@/i18n/use-contacts-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { CARD_PHOTO_FILE } from "./card-scan"

/**
 * Says what happens to the photo, then opens the camera (phones) or a file
 * picker (computers). `onPhoto(file)` receives the chosen image once it has passed
 * the file check (a JPEG, PNG or WebP photo, by name and by contents); `busy` is
 * true while it is being read.
 */
export function ScanCardDialog({ open, onOpenChange, busy, remaining, onPhoto, onTypeInstead }) {
  const { t, toastOptions } = useContactsText()
  const problemText = useUploadProblemText()
  const input = useRef(null)

  const choose = async (event) => {
    const file = event.target.files?.[0]
    // Cleared so choosing the same photo again still counts as a change.
    event.target.value = ""
    if (!file) return
    // The photo as it was picked is checked before it is shrunk and sent.
    const checked = await checkFile(file, CARD_PHOTO_FILE)
    if (!checked.ok) { toast.error(problemText(checked), toastOptions); return }
    onPhoto(file)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) onOpenChange(next) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("scan.title")}</DialogTitle>
          <DialogDescription>{t("scan.privacy")}</DialogDescription>
        </DialogHeader>
        {/* "3 of 5 left this month": only sent while plan limits are enforced. */}
        {remaining && <PlanRemaining feature="card_scan" />}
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
        <p role="status" aria-live="polite" className="sr-only">{busy ? t("scan.readingStatus") : ""}</p>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onTypeInstead}>{t("scan.typeInstead")}</Button>
          <Button type="button" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Spinner data-icon="inline-start" /> : <Camera data-icon="inline-start" />}
            {busy ? t("scan.reading") : t("scan.takePhoto")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
