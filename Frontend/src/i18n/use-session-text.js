import { translate } from "./language"
import en from "./session.en"
import ne from "./session.ne"
import { useTranslation } from "./use-language"

const SESSION_TEXT = { en, ne }

/** Interface text for the signed-in session (the `session` namespace): signed-in devices, password date, the "session ended" message. */
export function useSessionText() {
  return useTranslation(SESSION_TEXT)
}

/** The same text in English, for the screens that stay English (the admin sign-in page). */
export function sessionEnglish(key, vars) {
  return translate(SESSION_TEXT, "en", key, vars)
}

/** The sentence for a sign-in page opened with `?session=<reason>`; "" when there is none. */
export function sessionEndedKey(reason) {
  if (reason === "deactivated") return "ended.deactivated"
  return reason === "ended" ? "ended.message" : ""
}
