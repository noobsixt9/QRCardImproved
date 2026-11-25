import en from "./queue.en"
import ne from "./queue.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const QUEUE_TEXT = { en, ne }

/**
 * Interface text for the `queue` namespace: queue tokens (owner console, display screen,
 * the visitor's Join the Queue block and ticket), the Table QR chip and order note on a
 * public profile, and "Save to My QRCard".
 */
export function useQueueText() {
  return useTranslation(QUEUE_TEXT)
}

/**
 * The message for a failed request: `(err, key) => string`.
 * English shows the server's message, or the text under `key` when it sent none.
 * Nepali shows the app's own wording, since the server only speaks English: the text for
 * the server's short refusal code when there is one (`error.code.<code>`), otherwise `key`.
 */
export function useQueueErrorText() {
  const { t, isNepali } = useQueueText()
  const commonError = useErrorText()
  return (err, key) => {
    if (!isNepali) return err?.message || t(key)
    const code = typeof err?.body?.code === "string" ? `error.code.${err.body.code}` : ""
    if (code && Object.hasOwn(ne, code)) return t(code)
    return err?.status === 429 ? commonError(err) : t(key)
  }
}
