import en from "./share.en"
import ne from "./share.ne"
import { useTranslation } from "./use-language"

const SHARE_TEXT = { en, ne }

/** Interface text for the QR & Share page (the `share` namespace). */
export function useShareText() {
  return useTranslation(SHARE_TEXT)
}
