import en from "./phone.en"
import ne from "./phone.ne"
import { useTranslation } from "./use-language"

const PHONE_TEXT = { en, ne }

/** Interface text for signing in with a mobile number and an SMS code (the `phone` namespace). */
export function usePhoneText() {
  return useTranslation(PHONE_TEXT)
}
