import en from "./teams.en"
import ne from "./teams.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const TEAMS_TEXT = { en, ne }

/**
 * Interface text for Teams (the `teams` namespace): the Teams page, the invitation page,
 * the team notices in the profile editor and the team lines on the public profile.
 */
export function useTeamsText() {
  return useTranslation(TEAMS_TEXT)
}

/**
 * The message for a failed team request: `(err, fallbackKey) => string`. The server names its
 * refusals with a short code, which has its own wording in both languages. Anything else shows
 * the server's message in English, and the text of `fallbackKey` in Nepali.
 */
export function useTeamsErrorText() {
  const { t, isNepali } = useTeamsText()
  const errorText = useErrorText()
  return (err, fallbackKey) => {
    const key = `error.${err?.body?.code || ""}`
    if (key in en) return t(key)
    if (err?.status === 429) return errorText(err)
    if (!fallbackKey) return errorText(err)
    return isNepali ? t(fallbackKey) : err?.message || t(fallbackKey)
  }
}
