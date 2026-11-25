import { translate } from "./language"
import en from "./profile.en"
import ne from "./profile.ne"
import { useErrorText } from "./use-common-text"
import { useTranslation } from "./use-language"

const PROFILE_TEXT = { en, ne }

/**
 * Interface text for the My Profile workspace (the `profile` namespace).
 * `tOr(key, fallback, vars)` is `t` for keys built from data (a tab address, a theme id):
 * it answers `fallback` when the namespace has no such key.
 */
export function useProfileText() {
  const text = useTranslation(PROFILE_TEXT)
  return {
    ...text,
    tOr: (key, fallback, vars) => (key in en ? text.t(key, vars) : fallback),
  }
}

/**
 * The English text of a key, for helpers in plain .js files (validators, option lists) that
 * are called without a `t`. Components pass their own `t` to get the chosen language.
 */
export const profileEnglish = (key, vars) => translate(PROFILE_TEXT, "en", key, vars)

/**
 * The message for a failed request in this workspace: `(err, key) => string`.
 * English shows the server's own message, or the text of `key` when it sent none.
 * Nepali shows the text of `key`, since the server only speaks English.
 */
export function useProfileErrorText() {
  const { t, isNepali } = useProfileText()
  const errorText = useErrorText()
  return (err, key) => {
    if (isNepali) return err?.status === 429 ? errorText(err) : t(key)
    return err?.message || t(key)
  }
}
