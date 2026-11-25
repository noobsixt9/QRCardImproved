import en from "./forms.en"
import ne from "./forms.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const FORMS_TEXT = { en, ne }

/**
 * Interface text for testimonials and custom inquiry forms (the `forms` namespace): the
 * visitor's side on a public business profile, the owner's Inquiries tab and the controls
 * on the Feedback tab, and the settings in the profile editor's Business section.
 */
export function useFormsText() {
  return useTranslation(FORMS_TEXT)
}

/**
 * The message for a failed request: `(err, key) => string`.
 * English shows the server's message, or the text under `key` when it sent none.
 * Nepali shows the app's own wording, since the server only speaks English: the text for
 * the server's short refusal code when there is one (`error.code.<code>`), otherwise `key`.
 */
export function useFormsErrorText() {
  const { t, isNepali } = useFormsText()
  const commonError = useErrorText()
  return (err, key) => {
    if (!isNepali) return err?.message || t(key)
    const code = typeof err?.body?.code === "string" ? `error.code.${err.body.code}` : ""
    if (code && Object.hasOwn(ne, code)) return t(code)
    return err?.status === 429 ? commonError(err) : t(key)
  }
}
