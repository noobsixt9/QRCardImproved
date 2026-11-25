import en from "./identity.en"
import ne from "./identity.ne"
import { useTranslation } from "./use-language"

const IDENTITY_TEXT = { en, ne }

/** Interface text for choosing a username and typing an email address (the `identity` namespace). */
export function useIdentityText() {
  return useTranslation(IDENTITY_TEXT)
}
