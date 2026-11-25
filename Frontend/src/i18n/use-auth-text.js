import { translate } from "./language"
import en from "./auth.en"
import ne from "./auth.ne"
import { useTranslation } from "./use-language"

const AUTH_TEXT = { en, ne }

/** Interface text for the signed-out forms (the `auth` namespace): the frame, sign-up, log-in, password reset. */
export function useAuthText() {
  return useTranslation(AUTH_TEXT)
}

/** The same text in English, for the screens that stay English (the admin sign-in page). */
export const authEnglish = (key, vars) => translate(AUTH_TEXT, "en", key, vars)
