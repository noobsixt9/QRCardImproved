import { useRef, useState } from "react"
import { toast } from "sonner"
import { syncLiveProfile } from "@/data/draft-store"
import { useProfileErrorText, useProfileText } from "@/i18n/use-profile-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { profileFrom } from "./profile-extras"

/**
 * One uploaded profile file that saves, and goes live, the moment it is chosen;
 * uploads are never part of the draft. `field` is the
 * profile column that holds its URL; `rule` is `{ rule, maxBytes }` for checkFile(); `onChange(url | null)` receives the result.
 * `busy` is "upload", "remove" or "".
 */
export function useFileUpload({ rule, field, upload, remove, onChange, messages }) {
  const inputRef = useRef(null)
  const [busy, setBusy] = useState("")
  const { t } = useProfileText()
  const errorText = useProfileErrorText()
  const problemText = useUploadProblemText()

  const choose = () => inputRef.current?.click()

  const onPick = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return
    // Name, size, declared type and first bytes are checked before anything is sent.
    const checked = await checkFile(file, rule)
    if (!checked.ok) { toast.error(problemText(checked)); return }
    setBusy("upload")
    try {
      const data = await upload(file)
      const url = profileFrom(data)[field]
      if (!url) { toast.error(t("upload.notReturned")); return }
      syncLiveProfile(data)
      onChange(url)
      toast.success(messages.uploaded)
    } catch (err) {
      // A refusal because of the plan (the brochure switch) has already been explained by the upgrade prompt.
      if (!err?.planRefusal) toast.error(errorText(err, "upload.failed"))
    } finally {
      setBusy("")
    }
  }

  const clear = async () => {
    setBusy("remove")
    try {
      syncLiveProfile(await remove())
      onChange(null)
      toast.success(messages.removed)
    } catch (err) {
      toast.error(errorText(err, "upload.removeFailed"))
    } finally {
      setBusy("")
    }
  }

  return { inputRef, busy, choose, onPick, clear }
}
