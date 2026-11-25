import en from "./public.en"
import ne from "./public.ne"
import { useTranslation } from "./use-language"

const PUBLIC_TEXT = { en, ne }

/** Interface text for the public profile page (the `public` namespace). */
export function usePublicText() {
  return useTranslation(PUBLIC_TEXT)
}
