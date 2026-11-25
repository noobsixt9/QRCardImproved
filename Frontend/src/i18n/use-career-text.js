import en from "./career.en"
import ne from "./career.ne"
import { useTranslation } from "./use-language"

const CAREER_TEXT = { en, ne }

/**
 * Interface text for "Open to Work" and "Request CV" (the `career` namespace): the editor
 * section, the public profile and the CV rows of the request inbox.
 */
export function useCareerText() {
  return useTranslation(CAREER_TEXT)
}
