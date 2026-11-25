import en from "./contacts.en"
import ne from "./contacts.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const CONTACTS_TEXT = { en, ne }

/** Interface text for the Contacts area (the `contacts` namespace). */
export function useContactsText() {
  return useTranslation(CONTACTS_TEXT)
}

/**
 * The message for a failed request in the Contacts area: `(err, key) => string`.
 * English shows the server's message, or the text under `key` when it sent none.
 * Nepali shows the text under `key`, since the server only speaks English.
 */
export function useContactsErrorText() {
  const { t, isNepali } = useContactsText()
  const errorText = useErrorText()
  return (err, key) => {
    if (!isNepali) return err?.message || t(key)
    return err?.status === 429 ? errorText(err) : t(key)
  }
}
