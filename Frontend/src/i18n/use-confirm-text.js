import en from "./confirm.en"
import ne from "./confirm.ne"
import { useTranslation } from "./use-language"

const CONFIRM_TEXT = { en, ne }

/** Interface text for confirming an email sign-up (the `confirm` namespace). */
export function useConfirmText() {
  return useTranslation(CONFIRM_TEXT)
}
