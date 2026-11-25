import en from "./cards.en"
import ne from "./cards.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const CARDS_TEXT = { en, ne }

/** Interface text for additional cards, NFC tags and the offline card (the `cards` namespace). */
export function useCardsText() {
  return useTranslation(CARDS_TEXT)
}

/**
 * The message for a failed card request. The server names its refusals with a short code,
 * which has its own wording in both languages; anything else falls back to the shared error text.
 */
export function useCardsErrorText() {
  const { t } = useCardsText()
  const errorText = useErrorText()
  return (err) => {
    const key = `error.${err?.body?.code || ""}`
    return key in en ? t(key) : errorText(err)
  }
}
