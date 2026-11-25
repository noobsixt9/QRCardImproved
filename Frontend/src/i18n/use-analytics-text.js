import en from "./analytics.en"
import ne from "./analytics.ne"
import { useTranslation } from "./use-language"

const ANALYTICS_TEXT = { en, ne }

/** Interface text for the Analytics page (the `analytics` namespace). */
export function useAnalyticsText() {
  return useTranslation(ANALYTICS_TEXT)
}
