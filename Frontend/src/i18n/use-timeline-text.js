import en from "./timeline.en"
import ne from "./timeline.ne"
import { useTranslation } from "./use-language"

const TIMELINE_TEXT = { en, ne }

/** Interface text for an order's history on the customer's order (the `timeline` namespace). */
export function useTimelineText() {
  return useTranslation(TIMELINE_TEXT)
}
