import en from "./verify.en"
import ne from "./verify.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const VERIFY_TEXT = { en, ne }

/** Interface text for the verified email badge and its editor section (the `verify` namespace). */
export function useVerifyText() {
  return useTranslation(VERIFY_TEXT)
}

/**
 * The message for a failed verification request. The server names its refusals with a short
 * code, which has its own wording in both languages; anything else falls back to the shared
 * error text.
 */
export function useVerifyErrorText() {
  const { t } = useVerifyText()
  const errorText = useErrorText()
  return (err) => {
    const key = `error.${err?.body?.code || ""}`
    return key in en ? t(key) : errorText(err)
  }
}
