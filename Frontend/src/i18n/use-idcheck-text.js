import en from "./idcheck.en"
import ne from "./idcheck.ne"
import { useTranslation } from "./use-language"

const IDCHECK_TEXT = { en, ne }

/** Interface text for the public ID check: staff and student IDs (the `idcheck` namespace). */
export function useIdcheckText() {
  return useTranslation(IDCHECK_TEXT)
}
