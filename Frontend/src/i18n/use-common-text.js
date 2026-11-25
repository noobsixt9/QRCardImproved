import en from "./common.en"
import ne from "./common.ne"
import { useTranslation } from "./use-language"

const COMMON_TEXT = { en, ne }

/** Interface text shared across the app (the `common` namespace): Save, Cancel, generic errors. */
export function useCommonText() {
  return useTranslation(COMMON_TEXT)
}

/**
 * The message to show for a failed request. English shows the server's own message;
 * the server only speaks English, so Nepali shows the app's own wording instead.
 */
export function useErrorText() {
  const { t, isNepali } = useCommonText()
  return (err, fallbackKey = "error.generic") => {
    if (isNepali) return t(err?.status === 429 ? "error.tooManyRequests" : fallbackKey)
    return err?.message || t(fallbackKey)
  }
}
