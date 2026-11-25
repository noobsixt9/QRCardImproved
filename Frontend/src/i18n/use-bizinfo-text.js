import en from "./bizinfo.en"
import ne from "./bizinfo.ne"
import { useTranslation } from "./use-language"

const BIZINFO_TEXT = { en, ne }

/**
 * Interface text for business info (the `bizinfo` namespace): offers and notices, holiday
 * closures, branches and Bikram Sambat dates, both in the editor and on the public page.
 */
export function useBizinfoText() {
  return useTranslation(BIZINFO_TEXT)
}
