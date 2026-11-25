import en from "./contact.en"
import ne from "./contact.ne"
import { useTranslation } from "./use-language"

const CONTACT_TEXT = { en, ne }

/** Interface text for the site's Contact page (the `contact` namespace). */
export function useContactText() {
  return useTranslation(CONTACT_TEXT)
}
