import en from "./privateinfo.en"
import ne from "./privateinfo.ne"
import { useTranslation } from "./use-language"

const PRIVATEINFO_TEXT = { en, ne }

/** Interface text for "About You (Private)" in My Profile (the `privateinfo` namespace). */
export function usePrivateinfoText() {
  return useTranslation(PRIVATEINFO_TEXT)
}
