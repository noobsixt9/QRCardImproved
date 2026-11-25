import en from "./landing.en"
import ne from "./landing.ne"
import { useTranslation } from "./use-language"

const LANDING_TEXT = { en, ne }

/** Interface text for the marketing landing page (the `landing` namespace). */
export function useLandingText() {
  return useTranslation(LANDING_TEXT)
}
