import en from "./requests.en"
import ne from "./requests.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const REQUESTS_TEXT = { en, ne }

/**
 * Interface text for appointment requests and private feedback (the `requests` namespace):
 * the owner's Requests page, the two settings in the profile editor, and the visitor's
 * dialogs on the public profile.
 */
export function useRequestsText() {
  return useTranslation(REQUESTS_TEXT)
}

/**
 * The message for a failed request: `(err, key) => string`.
 * English shows the server's message, or the text under `key` when it sent none.
 * Nepali shows the app's own wording, since the server only speaks English: the text for
 * the server's short refusal code when there is one (`error.code.<code>`), otherwise `key`.
 */
export function useRequestsErrorText() {
  const { t, isNepali } = useRequestsText()
  const commonError = useErrorText()
  return (err, key) => {
    if (!isNepali) return err?.message || t(key)
    const code = typeof err?.body?.code === "string" ? `error.code.${err.body.code}` : ""
    if (code && Object.hasOwn(ne, code)) return t(code)
    return err?.status === 429 ? commonError(err) : t(key)
  }
}
