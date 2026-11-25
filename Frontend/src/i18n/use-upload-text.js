import { problemText } from "@/lib/file-check"
import { translate } from "./language"
import en from "./upload.en"
import ne from "./upload.ne"
import { useTranslation } from "./use-language"

const UPLOAD_TEXT = { en, ne }

/** Interface text for files that cannot be uploaded (the `upload` namespace). */
export function useUploadText() {
  return useTranslation(UPLOAD_TEXT)
}

/**
 * `(result) => string`: the sentence for a failed checkFile() result in the chosen
 * language, or "" for a result that passed.
 */
export function useUploadProblemText() {
  const { t } = useUploadText()
  return (result) => {
    const found = problemText(result)
    return found ? t(found.key, found.vars) : ""
  }
}

/** The same sentence in English, for the screens that stay English (admin, the card designer). */
export function uploadProblemEnglish(result) {
  const found = problemText(result)
  return found ? translate(UPLOAD_TEXT, "en", found.key, found.vars) : ""
}
