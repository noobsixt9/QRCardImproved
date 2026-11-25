import en from "./legal.en"
import ne from "./legal.ne"
import { useTranslation } from "./use-language"

const LEGAL_TEXT = { en, ne }

/** Text of the Privacy Policy and the Terms of Service (the `legal` namespace). English is the authoritative version. */
export function useLegalText() {
  return useTranslation(LEGAL_TEXT)
}
