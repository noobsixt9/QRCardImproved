import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { useBizmediaText } from "@/i18n/use-bizmedia-text"
import { useErrorText } from "@/i18n/use-common-text"
import { useUploadProblemText } from "@/i18n/use-upload-text"
import { checkFile } from "@/lib/file-check"
import { shrinkImage } from "./business-media"

/**
 * Picks one picture and stores it. Unlike the avatar or the CV, the upload only answers
 * with the file's address: `onUploaded(url)` puts it into the Business section, and it is
 * saved (to the draft) with the rest of that section. `busy` is true while it uploads.
 * `rule` is `{ rule, maxBytes }` for checkFile().
 */
export function useMediaUpload({ rule, upload, onUploaded, message }) {
  const inputRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const { t, toastOptions } = useBizmediaText()
  const errorText = useErrorText()
  const problemText = useUploadProblemText()
  // The section can be edited while a photo uploads, so the result goes to the newest
  // callback, not to the one from the moment the file was picked.
  const latest = useRef(onUploaded)
  useEffect(() => { latest.current = onUploaded })

  const choose = () => inputRef.current?.click()

  const onPick = async (e) => {
    const picked = e.target.files?.[0]
    e.target.value = ""
    if (!picked) return
    // The file as it was picked is checked first (name, declared type, first bytes). Its size
    // is not: a large photo is made smaller below, and the result is checked against the cap.
    const original = await checkFile(picked, { rule: rule.rule })
    if (!original.ok) { toast.error(problemText(original), toastOptions); return }
    setBusy(true)
    try {
      const file = await shrinkImage(picked, { maxBytes: rule.maxBytes })
      const shrunk = await checkFile(file, rule)
      if (!shrunk.ok) { toast.error(problemText(shrunk), toastOptions); return }
      const data = await upload(file)
      if (!data?.url) { toast.error(t("upload.notReturned"), toastOptions); return }
      latest.current(data.url)
      if (message) toast.success(message, toastOptions)
    } catch (err) {
      toast.error(errorText(err), toastOptions)
    } finally {
      setBusy(false)
    }
  }

  return { inputRef, busy, choose, onPick }
}
